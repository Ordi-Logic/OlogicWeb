import { Sparkles } from 'lucide-react';
import { useState } from 'react';
import type { AiAction, Tokens } from '@ologic/shared';
import { api, useAction } from '../api';
import { Button, Modal, SelectField, showError, TextArea } from '../ui';
import { tr } from '../i18n';
import { useAiConfig } from './aiConfig';

const LABELS: Record<AiAction, string> = { write: tr('Rédiger'), rephrase: tr('Reformuler'), fix: tr('Corriger les fautes'), shorten: tr('Raccourcir'), excerpt: tr('Résumer l’article'), theme: tr('Composer le thème') };
export interface AiAnswer { text?: string; tokens?: Omit<Tokens, 'parts'> }

/** Bouton d'un éditeur : une proposition de l'IA, appliquée seulement si on l'accepte, puis enregistrée comme d'habitude. */
export function AiAssist({ actions, text, onResult }: { actions: AiAction[]; text: () => string; onResult: (answer: AiAnswer, action: AiAction) => void }) {
  const { list, config, choose, options } = useAiConfig();
  const [open, setOpen] = useState(false);
  if (!list.length) return null;
  return (
    <>
      <button type="button" className="ai-assist-btn" title={tr('Assistant IA')} aria-label={tr('Assistant IA')} onClick={() => setOpen(true)}><Sparkles size={15} /></button>
      {open && <AssistModal actions={actions} source={text()} configId={config!._id} options={options} choose={choose} onClose={() => setOpen(false)} onResult={onResult} />}
    </>
  );
}

function AssistModal({ actions, source, configId, options, choose, onClose, onResult }: { actions: AiAction[]; source: string; configId: string; options: { value: string; label: string }[]; choose: (id: string) => void; onClose: () => void; onResult: (answer: AiAnswer, action: AiAction) => void }) {
  const [action, setAction] = useState<AiAction>(source ? actions.find((a) => a !== 'write') ?? actions[0]! : actions[0]!);
  const [instruction, setInstruction] = useState('');
  const ask = useAction(() => api.post<AiAnswer>('/api/ai/complete', { configId, action, instruction, text: action === 'write' ? '' : source }), 'ai');
  const answer = ask.data;
  const needsInstruction = action === 'write' || action === 'theme';
  const missing = needsInstruction ? !instruction.trim() : !source;
  return (
    <Modal wide title={tr('Assistant IA')} onClose={onClose}
      footer={<><Button onClick={onClose}>{tr('Annuler')}</Button><Button busy={ask.isPending} disabled={missing} onClick={() => ask.mutate(undefined, { onError: showError })}>{answer ? tr('Recommencer') : tr('Proposer')}</Button><Button variant="primary" disabled={!answer || ask.isPending} onClick={() => { onResult(answer!, action); onClose(); }}>{tr('Utiliser')}</Button></>}>
      {options.length > 1 && <SelectField label={tr('Configuration IA')} value={configId} options={options} onChange={choose} />}
      {actions.length > 1 && <SelectField label={tr('Action')} value={action} options={actions.map((a) => ({ value: a, label: LABELS[a] }))} onChange={(v) => { setAction(v as AiAction); ask.reset(); }} />}
      <TextArea label={needsInstruction ? tr('Que voulez-vous?') : tr('Consigne (facultative)')} value={instruction} onChange={setInstruction} />
      {/* HTML nettoyé par le serveur, qui n'y laisse aucune image absente du texte de départ. */}
      {answer?.text && (action === 'excerpt' ? <p className="ai-preview">{answer.text}</p> : <div className="ai-preview" dangerouslySetInnerHTML={{ __html: answer.text }} />)}
      {answer?.tokens && <div className="ai-preview row">{Object.entries(answer.tokens.colors).map(([name, color]) => <span key={name} className="ai-swatch" style={{ background: color }} title={`${name} ${color}`} />)}<span>{answer.tokens.fontHeading} / {answer.tokens.fontBody}</span></div>}
    </Modal>
  );
}
