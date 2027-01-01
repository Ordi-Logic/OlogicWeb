import { Check, Copy, Download, Plus, Printer, Send, Sparkles, Square, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import type { AiChatSummary, AiChatView, AiEntry, AiEvent } from '@ologic/shared';
import { api, streamAi, useApi } from '../api';
import { Button, confirmAction, SelectField, showError, toast } from '../ui';
import { tr } from '../i18n';
import { useAiConfig } from './aiConfig';
import { Markdown } from './Markdown';
import './assistant.css';

/** Listes à relire après une action; les saisies en cours ne sont pas touchées. */
const REFRESH = ['pages', 'posts', 'themes', 'categories', 'settings', 'editor', 'trash'];

export function Assistant() {
  const [open, setOpen] = useState(false);
  return (
    <>
      {!open && <button type="button" className="ai-fab" onClick={() => setOpen(true)}><Sparkles size={18} /> {tr('Assistant IA')}</button>}
      {/* Reste monté une fois fermé : une réponse en cours continue. */}
      <Panel open={open} onClose={() => setOpen(false)} />
    </>
  );
}

function Panel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [started, setStarted] = useState(false);
  if (open && !started) setStarted(true);
  if (!started) return null;
  return <aside className="ai-panel" hidden={!open} aria-label={tr('Assistant IA')}><Conversation onClose={onClose} /></aside>;
}

function Conversation({ onClose }: { onClose: () => void }) {
  const client = useQueryClient();
  const { configs, list, config, choose, options } = useAiConfig();
  const chats = useApi<AiChatSummary[]>('ai/chats');
  const [chat, setChat] = useState<AiChatView | null>(null);
  const [live, setLive] = useState<{ entries: AiEntry[]; text: string } | null>(null);
  const [input, setInput] = useState('');
  const abort = useRef<AbortController>(null);
  const end = useRef<HTMLDivElement>(null);
  const busy = live !== null;
  const entries = [...(chat?.entries ?? []), ...(live?.entries ?? [])];
  const chatConfig = chat ? list.find((c) => c._id === chat.configId) : config;

  // Les accolades comptent : un effet ne doit rien renvoyer, et « scrollIntoView » renvoie parfois une promesse.
  useEffect(() => {
    void end.current?.scrollIntoView({ block: 'nearest' });
  }, [entries.length, live?.text, chat?.pending]);

  const refresh = () => REFRESH.forEach((k) => void client.invalidateQueries({ queryKey: [k] }));

  const run = async (url: string, body: unknown, added: AiEntry[]) => {
    const controller = new AbortController();
    abort.current = controller;
    setLive({ entries: added, text: '' });
    setChat((c) => c && { ...c, pending: null });
    let id = chat?._id;
    const before = chat;
    // La demande revient dans le champ si la conversation ne la montre pas.
    const restore = () => setInput((i) => i || (added[0]?.type === 'user' ? added[0].text : ''));
    let acted = false;
    const onEvent = (e: AiEvent) => {
      if (e.type === 'chat') id = e.id;
      else if (e.type === 'text') setLive((l) => l && { ...l, text: l.text + e.text });
      else if (e.type === 'tool') {
        acted = true;
        setLive((l) => l && { text: '', entries: [...l.entries, ...(l.text ? [{ type: 'assistant', text: l.text } as const] : []), e.entry] });
      } else if (e.type === 'done') {
        setChat(e.chat);
        setLive(null);
      }
      // Une erreur figure aussi dans la conversation renvoyée par « done ».
    };
    try {
      await streamAi(url, body, onEvent, controller.signal);
    } catch (e) {
      if (!controller.signal.aborted) {
        showError(e);
      }
      if (!id) restore();
      else {
        // Le serveur finit d'enregistrer ce qui était commencé.
        await new Promise((r) => setTimeout(r, 500));
        const fresh = await api.get<AiChatView>(`/api/ai/chats/${id}`).catch(() => null);
        setChat(fresh ?? before);
        if (!fresh) restore();
      }
    } finally {
      setLive(null);
      if (acted) refresh();
      void client.invalidateQueries({ queryKey: ['ai'] });
    }
  };

  const send = () => {
    const message = input.trim();
    if (!message || busy || !chatConfig) return;
    setInput('');
    void run(chat ? `/api/ai/chats/${chat._id}/messages` : '/api/ai/chats', chat ? { message } : { configId: chatConfig._id, message }, [{ type: 'user', text: message }]);
  };
  const decide = (approve: boolean) => void run(`/api/ai/chats/${chat!._id}/confirm`, { callId: chat!.pending!.callId, approve }, []);
  const openChat = async (id: string) => {
    if (!id) return setChat(null);
    await api.get<AiChatView>(`/api/ai/chats/${id}`).then(setChat, showError);
  };
  const remove = async () => {
    if (!chat || !(await confirmAction({ title: tr('Supprimer cette conversation?'), text: tr('Ce qui a été créé sur le site est conservé.'), action: tr('Supprimer'), danger: true }))) return;
    await api.del(`/api/ai/chats/${chat._id}`).then(() => { setChat(null); return client.invalidateQueries({ queryKey: ['ai'] }); }, showError);
  };

  return (
    <>
      <header>
        <h2>{tr('Assistant IA')}</h2>
        <Button variant="ghost" icon={<Plus size={17} />} aria-label={tr('Nouvelle conversation')} title={tr('Nouvelle conversation')} disabled={busy || !chat} onClick={() => setChat(null)} />
        {chat && <Button variant="ghost" icon={<Trash2 size={17} />} aria-label={tr('Supprimer la conversation')} title={tr('Supprimer la conversation')} disabled={busy} onClick={remove} />}
        <Button variant="ghost" icon={<X size={18} />} aria-label={tr('Fermer')} onClick={onClose} />
      </header>
      {configs.data && !list.length ? (
        <p className="ai-empty">{tr('Aucune configuration IA. Ajoutez votre clé dans « Mon compte », ou demandez à quelqu’un de partager la sienne.')} <Link className="btn" to="/compte" onClick={onClose}>{tr('Mon compte')}</Link></p>
      ) : (
        <>
          <div className="ai-selects">
            {!chat && options.length > 0 && <SelectField label={tr('Configuration IA')} value={config?._id ?? ''} options={options} onChange={choose} />}
            {(chats.data?.length ?? 0) > 0 && <SelectField label={tr('Conversation')} value={chat?._id ?? ''} disabled={busy} options={[{ value: '', label: tr('Nouvelle conversation') }, ...chats.data!.map((c) => ({ value: c._id, label: c.title }))]} onChange={(id) => void openChat(id)} />}
          </div>
          <div className="ai-log" aria-live="polite">
            {!entries.length && <p className="hint">{tr('Demandez un article, une page, un thème ou un rapport. Ce qui est créé reste en brouillon, et rien n’est publié sans votre accord.')}</p>}
            {entries.map((e, i) => <Entry key={i} entry={e} />)}
            {live?.text && <div className="ai-msg ai-assistant"><Markdown text={live.text} /></div>}
            {busy && !live.text && <p className="loading">{tr('L’assistant travaille…')}</p>}
            {chat?.pending && !busy && (
              <div className="ai-confirm" role="group" aria-label={tr('Action à confirmer')}>
                <strong>{chat.pending.summary}</strong>
                {chat.pending.detail && <span>{chat.pending.detail}</span>}
                {chat.pending.link && <EntryLink link={chat.pending.link} />}
                <div className="row">
                  <Button variant="primary" onClick={() => decide(true)}>{tr('Confirmer')}</Button>
                  <Button onClick={() => decide(false)}>{tr('Refuser')}</Button>
                </div>
              </div>
            )}
            <div ref={end} />
          </div>
          <form onSubmit={(e) => { e.preventDefault(); send(); }}>
            <textarea aria-label={tr('Votre demande')} placeholder={tr('Votre demande')} rows={3} value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
            {busy
              ? <Button icon={<Square size={15} />} aria-label={tr('Arrêter')} title={tr('Arrêter')} onClick={() => abort.current?.abort()} />
              : <Button type="submit" variant="primary" icon={<Send size={16} />} aria-label={tr('Envoyer')} title={tr('Envoyer')} disabled={!input.trim() || !chatConfig} />}
          </form>
          {chatConfig && chatConfig.limit > 0 && <p className="hint">{tr('{used} jetons utilisés sur {limit} ce mois-ci.', { used: chatConfig.used, limit: chatConfig.limit })}</p>}
        </>
      )}
    </>
  );
}

function EntryLink({ link }: { link: string }) {
  return link.startsWith('/admin/')
    ? <Link to={link.slice('/admin'.length)}>{tr('Ouvrir')}</Link>
    : <a href={link} target="_blank" rel="noreferrer">{tr('Aperçu')}</a>;
}

function Entry({ entry }: { entry: AiEntry }) {
  if (entry.type === 'user') return <div className="ai-msg ai-user">{entry.text}</div>;
  if (entry.type === 'error') return <div className="ai-msg ai-error" role="alert">{entry.text}</div>;
  if (entry.type === 'tool') return <div className={entry.ok ? 'ai-tool' : 'ai-tool ai-failed'}>{entry.ok ? <Check size={13} /> : <X size={13} />}<span>{entry.summary}</span>{entry.link && <EntryLink link={entry.link} />}</div>;
  return <Answer text={entry.text} />;
}

/** Une réponse se copie, se télécharge en Markdown ou s'imprime : de quoi garder un rapport. */
function Answer({ text }: { text: string }) {
  const body = useRef<HTMLDivElement>(null);
  const save = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
    a.download = `${tr('rapport')}-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const print = () => {
    const area = document.createElement('div');
    area.className = 'ai-print';
    area.append(...[...body.current!.childNodes].map((n) => n.cloneNode(true)));
    document.body.append(area);
    window.addEventListener('afterprint', () => area.remove(), { once: true });
    window.print();
  };
  return (
    <div className="ai-msg ai-assistant">
      <div ref={body}><Markdown text={text} /></div>
      <div className="ai-actions">
        <button type="button" title={tr('Copier')} aria-label={tr('Copier')} onClick={() => navigator.clipboard.writeText(text).then(() => toast(tr('Copié')), showError)}><Copy size={13} /></button>
        <button type="button" title={tr('Télécharger')} aria-label={tr('Télécharger')} onClick={save}><Download size={13} /></button>
        <button type="button" title={tr('Imprimer')} aria-label={tr('Imprimer')} onClick={print}><Printer size={13} /></button>
      </div>
    </div>
  );
}
