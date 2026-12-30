import Anthropic from '@anthropic-ai/sdk';
import { ProviderError, type Provider, type ProviderOptions, type Turn } from './types';

/** Modèles qui acceptent le relais automatique après un refus. */
const WITH_FALLBACK = /^claude-(opus-5|sonnet-5-[56]|fable-5-[12])/;

export function anthropicProvider({ apiKey, model, fetch }: ProviderOptions): Provider {
  // Uniquement la clé de la personne : rien ne vient des variables d'environnement du serveur.
  const client = new Anthropic({ apiKey, authToken: null, baseURL: 'https://api.anthropic.com', fetch });
  const failed = (e: unknown): never => {
    if (e instanceof Anthropic.APIError) throw new ProviderError(e.status ?? 502, e.message);
    throw e;
  };
  return {
    userMessage: (text) => ({ role: 'user', content: text }),
    toolResults: (results) => [{ role: 'user', content: results.map((r) => ({ type: 'tool_result', tool_use_id: r.id, content: r.content, is_error: r.isError })) }],
    async run({ system, messages, tools, onText, signal }) {
      try {
        const stream = client.beta.messages.stream(
          {
            model,
            max_tokens: 32000,
            system,
            messages: messages as Anthropic.Beta.BetaMessageParam[],
            ...(tools.length ? { tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.schema as Anthropic.Beta.BetaTool.InputSchema })) } : {}),
            cache_control: { type: 'ephemeral' },
            ...(WITH_FALLBACK.test(model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
          },
          { signal },
        );
        stream.on('text', onText);
        const res = await stream.finalMessage();
        const u = res.usage;
        const tokens = u.input_tokens + u.output_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
        const text = res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
        const calls = res.content.flatMap((b) => (b.type === 'tool_use' ? [{ id: b.id, name: b.name, input: b.input }] : []));
        const stop: Turn['stop'] = res.stop_reason === 'tool_use' ? 'tools' : res.stop_reason === 'refusal' ? 'refusal' : res.stop_reason === 'end_turn' || res.stop_reason === 'stop_sequence' ? 'end' : 'length';
        // Une réponse interrompue n'est pas gardée : ses appels d'outils resteraient sans résultat.
        const keep = stop === 'tools' || stop === 'end';
        return { text, calls: stop === 'tools' ? calls : [], message: keep && res.content.length ? { role: 'assistant', content: res.content } : undefined, tokens, stop };
      } catch (e) {
        return failed(e);
      }
    },
    async listModels() {
      try {
        const ids: string[] = [];
        for await (const m of client.models.list({ limit: 100 })) ids.push(m.id);
        return ids;
      } catch (e) {
        return failed(e);
      }
    },
  };
}
