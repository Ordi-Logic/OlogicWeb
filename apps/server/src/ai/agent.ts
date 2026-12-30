import { ZodError } from 'zod';
import type { AiEntry, AiEvent, AiPending, T } from '@ologic/shared';
import type { AiChatDoc, AiConfigDoc, Store, UserDoc } from '../store';
import type { AiConfigs } from './configs';
import { ProviderError, type Provider } from './providers';
import { toolSpecs, type Plan, type Tool, type ToolContext } from './tools';

const MAX_TURNS = 20;
const MAX_RESULT = 30_000;

export interface Session {
  chat: AiChatDoc;
  config: AiConfigDoc;
  user: UserDoc;
  provider: Provider;
  tools: Tool[];
  call: ToolContext['call'];
  t: T;
  emit: (event: AiEvent) => void;
  /** Coupe aussi la réponse en cours du fournisseur. */
  signal?: AbortSignal;
  /** Vrai dès que le navigateur ne suit plus : plus rien n'est demandé au fournisseur. */
  gone: () => boolean;
}

const reason = (e: unknown) =>
  e instanceof ZodError ? e.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') : e instanceof Error ? e.message : String(e);

export function createAgent(store: Store, configs: AiConfigs) {
  const save = async (chat: AiChatDoc) => {
    chat.updatedAt = new Date().toISOString();
    // La conversation peut avoir été supprimée pendant la réponse : elle ne revient pas.
    await store.aiChats.replaceOne({ _id: chat._id }, chat);
  };
  const context = (s: Session): ToolContext => ({ call: s.call, t: s.t, created: new Set(s.chat.created) });

  /** Ce que la personne voit d'une action en attente. */
  async function pendingView(s: Pick<Session, 'chat' | 'tools' | 'call' | 't'>): Promise<AiPending | null> {
    const next = s.chat.pending?.calls[0];
    if (!next) return null;
    const tool = s.tools.find((x) => x.name === next.name);
    let plan: Plan | undefined;
    try {
      plan = await tool?.plan?.(tool.input.parse(next.input) as never, { call: s.call, t: s.t, created: new Set(s.chat.created) });
    } catch { /* la cible a disparu : l'action reste refusable */ }
    return { callId: next.id, name: next.name, summary: plan?.summary ?? next.name, detail: plan?.detail ?? '', ...(plan?.link && { link: plan.link }) };
  }

  /**
   * Exécute les appels d'outils en attente, dans l'ordre. S'arrête devant une action à confirmer : vrai.
   * `decision` porte sur le premier appel de la file.
   */
  async function drain(s: Session, decision?: boolean): Promise<boolean> {
    const { chat } = s;
    const pending = chat.pending!;
    while (pending.calls.length) {
      const call = pending.calls[0]!;
      const approved = decision;
      decision = undefined;
      const tool = s.tools.find((x) => x.name === call.name);
      let content: string;
      let isError = false;
      let entry: AiEntry;
      try {
        if (approved === false) {
          content = 'The person refused this action. Do not retry it unless they ask.';
          entry = { type: 'tool', name: call.name, ok: false, summary: s.t('Action refusée') };
        } else {
          if (!approved && s.gone()) throw new Error(s.t('Interrompu'));
          if (!tool) throw new Error(`Unknown or forbidden tool: ${call.name}`);
          const input = tool.input.parse(call.input) as never;
          let stamp = call.stamp;
          if (!approved) {
            const plan = await tool.plan?.(input, context(s));
            stamp = plan?.stamp;
            if (plan?.confirm) {
              call.stamp = stamp;
              await save(chat);
              return true;
            }
          }
          // Retiré de la file avant d'agir : une confirmation ne sert qu'une fois.
          // Si le serveur s'arrête pendant l'action, l'historique garde un résultat pour cet appel.
          if (approved) await save({ ...chat, pending: { calls: pending.calls.slice(1), results: [...pending.results, { id: call.id, content: 'Interrupted: the outcome is unknown.', isError: true }] } });
          const out = await tool.run(input, context(s), stamp);
          if (out.created) chat.created.push(out.created);
          content = JSON.stringify(out.data) ?? 'null';
          if (content.length > MAX_RESULT) content = `${content.slice(0, MAX_RESULT)}… (truncated)`;
          entry = { type: 'tool', name: call.name, ok: true, summary: out.summary, ...(out.link && { link: out.link }) };
        }
      } catch (e) {
        content = `Error: ${reason(e).slice(0, 2000)}`;
        isError = true;
        entry = { type: 'tool', name: call.name, ok: false, summary: reason(e).slice(0, 300) };
      }
      pending.calls.shift();
      pending.results.push({ id: call.id, content, isError });
      chat.entries.push(entry);
      s.emit({ type: 'tool', entry });
      await save(chat);
    }
    chat.messages.push(...s.provider.toolResults(pending.results));
    chat.pending = null;
    await save(chat);
    return false;
  }

  /** Les appels encore en attente sont refusés : la personne a écrit autre chose. */
  async function abandon(s: Session) {
    while (s.chat.pending) await drain(s, false);
  }

  /** Demande au fournisseur jusqu'à sa réponse finale ou à une confirmation. */
  async function loop(s: Session) {
    const { chat } = s;
    const say = (text: string) => {
      chat.entries.push({ type: 'error', text });
    };
    for (let n = 0; ; n++) {
      if (s.gone()) return;
      if (n === MAX_TURNS) return say(s.t('Arrêt après {max} étapes. Écrivez « continue » pour poursuivre.', { max: MAX_TURNS }));
      await configs.assertWithinLimit(s.config, s.user);
      let partial = '';
      let turn;
      try {
        turn = await s.provider.run({ system: chat.system, messages: chat.messages, tools: toolSpecs(s.tools), signal: s.signal, onText: (text) => { partial += text; s.emit({ type: 'text', text }); } });
      } catch (e) {
        if (partial) chat.entries.push({ type: 'assistant', text: partial });
        throw e;
      }
      await configs.record(s.config, s.user, turn.tokens);
      if (turn.text) chat.entries.push({ type: 'assistant', text: turn.text });
      if (turn.message) chat.messages.push(turn.message);
      if (turn.stop === 'refusal') return say(s.t('Le modèle a refusé de répondre à cette demande.'));
      if (turn.stop === 'length') return say(s.t('La réponse a été coupée : elle était trop longue.'));
      if (turn.stop !== 'tools') return;
      chat.pending = { calls: turn.calls.map((c) => ({ ...c })), results: [] };
      if (await drain(s)) return;
    }
  }

  return { loop, drain, abandon, pendingView, save };
}

/** Message d'un échec pour la personne; `null` : erreur à journaliser. */
export function failure(e: unknown, t: T): string | null {
  if (e instanceof ProviderError) {
    if (e.status === 401 || e.status === 403) return t('Le fournisseur d’IA refuse la clé : {reason}', { reason: e.reason });
    return t('Erreur du fournisseur d’IA ({status}) : {reason}', { status: e.status, reason: e.reason });
  }
  return null;
}
