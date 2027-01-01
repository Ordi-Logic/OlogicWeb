import { useState } from 'react';
import { AI_DEFAULT_MODEL, AI_PROVIDER_LABELS, AI_PROVIDERS, AI_SHARE_ROLES, ROLE_LABELS, type AiConfigInput, type AiConfigView, type AiProviderKind, type Role } from '@ologic/shared';
import { api, useAction, useApi } from '../api';
import { Button, confirmAction, Field, Loader, Modal, NumberField, SelectField, showError, TextField, Toggle, toast } from '../ui';
import { tr, trx } from '../i18n';
import { useFormDialog } from './Unsaved';

type Person = { _id: string; name: string; roles: Role[] };
const BLANK: AiConfigInput = { name: '', provider: 'anthropic', model: AI_DEFAULT_MODEL, baseUrl: '', apiKey: '', share: { userIds: [], roles: [] }, monthlyLimit: 0 };
const shared = (c: AiConfigView) => (c.share?.userIds.length ?? 0) + (c.share?.roles.length ?? 0) > 0;

export function AiCard() {
  const configs = useApi<AiConfigView[]>('ai/configs');
  const [editing, setEditing] = useState<AiConfigView | 'new' | null>(null);
  const remove = useAction((id: string) => api.del(`/api/ai/configs/${id}`), 'ai');
  return (
    <section className="card narrow">
      <h2>{tr('Assistant IA')}</h2>
      <p className="hint">{tr('Votre clé d’API reste sur le serveur, chiffrée. Si vous partagez une configuration, les personnes choisies s’en servent sans voir la clé, et leur consommation vous est facturée.')}</p>
      <Loader query={configs}>{() => configs.data!.map((c) => (
        <div key={c._id} className="ai-config">
          <p><strong>{c.name}</strong> <span className="hint">{trx(AI_PROVIDER_LABELS[c.provider])}, {c.model}{!c.own && `. ${tr('Partagée par {name}', { name: c.ownerName })}`}{c.own && shared(c) && `. ${tr('Partagée')}`}</span></p>
          {c.readable === false && <p className="error">{tr('La clé enregistrée ne peut plus être lue : saisissez-la de nouveau.')}</p>}
          <p className="hint">{c.limit ? tr('{used} jetons utilisés sur {limit} ce mois-ci.', { used: c.used, limit: c.limit }) : tr('{used} jetons utilisés ce mois-ci.', { used: c.used })}</p>
          {c.own && c.usage?.some((u) => u.name) && <ul className="hint">{c.usage.map((u) => <li key={u.userId}>{tr('{name} : {tokens} jetons, {requests} demandes', { name: u.name, tokens: u.tokens, requests: u.requests })}</li>)}</ul>}
          {c.own && (
            <div className="row">
              <Button onClick={() => setEditing(c)}>{tr('Modifier')}</Button>
              <Button variant="ghost" onClick={async () => { if (await confirmAction({ title: tr('Retirer cette configuration?'), text: tr('Sa clé sera effacée, et les personnes avec qui elle est partagée ne pourront plus s’en servir.'), action: tr('Retirer'), danger: true })) remove.mutate(c._id, { onError: showError }); }}>{tr('Retirer')}</Button>
            </div>
          )}
        </div>
      ))}</Loader>
      <Button variant="primary" onClick={() => setEditing('new')}>{tr('Ajouter une configuration')}</Button>
      {editing && <ConfigForm config={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </section>
  );
}

function ConfigForm({ config, onClose }: { config: AiConfigView | null; onClose: () => void }) {
  const [d, setD] = useState<AiConfigInput>(config ? { name: config.name, provider: config.provider, model: config.model, baseUrl: config.baseUrl ?? '', apiKey: '', share: config.share!, monthlyLimit: config.monthlyLimit ?? 0 } : BLANK);
  const people = useApi<Person[]>('ai/people');
  const save = useAction((c: AiConfigInput) => (config ? api.put(`/api/ai/configs/${config._id}`, c) : api.post('/api/ai/configs', c)), 'ai');
  const models = useAction(() => api.post<{ models: string[] }>('/api/ai/models', { id: config?._id, provider: d.provider, baseUrl: d.baseUrl, apiKey: d.apiKey }));
  const set = (patch: Partial<AiConfigInput>) => setD((x) => ({ ...x, ...patch }));
  const share = (patch: Partial<AiConfigInput['share']>) => set({ share: { ...d.share, ...patch } });
  const flip = <T,>(list: T[], v: T, on: boolean) => (on ? [...list, v] : list.filter((x) => x !== v));
  const isShared = d.share.userIds.length + d.share.roles.length > 0;
  const submit = () => save.mutate({ ...d, name: d.name.trim() || trx(AI_PROVIDER_LABELS[d.provider]) }, { onSuccess: () => { toast(tr('Configuration IA enregistrée')); onClose(); }, onError: showError });
  const { close } = useFormDialog(d, onClose, () => { if (!save.isPending && d.model.trim()) submit(); });
  return (
    <Modal title={tr('Configuration IA')} onClose={close} footer={<><Button onClick={close}>{tr('Annuler')}</Button><Button variant="primary" busy={save.isPending} disabled={!d.model.trim()} onClick={submit}>{tr('Enregistrer')}</Button></>}>
      <TextField label={tr('Nom')} value={d.name} placeholder={trx(AI_PROVIDER_LABELS[d.provider])} onChange={(name) => set({ name })} />
      <SelectField label={tr('Fournisseur')} value={d.provider} options={AI_PROVIDERS.map((p) => ({ value: p, label: trx(AI_PROVIDER_LABELS[p]) }))} onChange={(v) => { models.reset(); set({ provider: v as AiProviderKind, model: v === 'anthropic' ? AI_DEFAULT_MODEL : '', baseUrl: '' }); }} />
      {d.provider === 'compatible' && <TextField label={tr('Adresse du serveur')} value={d.baseUrl} placeholder="https://exemple.com/v1" help={tr('Ollama, LM Studio, Mistral, OpenRouter… Un serveur du réseau local doit être permis par AI_ALLOW_PRIVATE_HOSTS dans .env.')} onChange={(baseUrl) => set({ baseUrl })} />}
      <TextField label={tr('Clé d’API')} type="password" autoComplete="new-password" value={d.apiKey} help={config?.hasKey ? tr('Enregistrée. Laissez vide pour la conserver.') : d.provider === 'compatible' ? tr('Vide si le serveur n’en demande pas.') : undefined} onChange={(apiKey) => set({ apiKey })} />
      <Field label={tr('Modèle')}>{(id) => <><input id={id} list={`${id}-list`} value={d.model} onChange={(e) => set({ model: e.target.value })} /><datalist id={`${id}-list`}>{models.data?.models.map((m) => <option key={m} value={m} />)}</datalist></>}</Field>
      <Button busy={models.isPending} onClick={() => models.mutate(undefined, { onSuccess: (r) => toast(tr('Clé acceptée : {n} modèles offerts, à choisir dans le champ « Modèle ».', { n: r.models.length })), onError: showError })}>{tr('Essayer la clé et charger les modèles')}</Button>
      <fieldset className="field checklist">
        <legend>{tr('Partager avec')}</legend>
        {AI_SHARE_ROLES.map((r) => <Toggle key={r} label={tr('Tout le rôle « {role} »', { role: trx(ROLE_LABELS[r]) })} checked={d.share.roles.includes(r)} onChange={(on) => share({ roles: flip(d.share.roles, r, on) })} />)}
        {people.data?.map((p) => <Toggle key={p._id} label={p.name} checked={d.share.userIds.includes(p._id)} onChange={(on) => share({ userIds: flip(d.share.userIds, p._id, on) })} />)}
      </fieldset>
      {isShared && <NumberField label={tr('Limite de jetons par personne et par mois')} help={tr('0 : sans limite.')} min={0} max={1_000_000_000} value={d.monthlyLimit} onChange={(monthlyLimit) => set({ monthlyLimit })} />}
    </Modal>
  );
}
