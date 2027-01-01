// Formulaire d'inscription à une activité : dans le bloc Activité et, pour les champs, sur la page de l'activité.
import { createT, type FormField, type T } from '@ologic/shared';
import { Field } from '../form';
import { activityHref } from '../events/list';
import type { ActivitySummary, RenderContext } from '../types';
import { localHref } from '../util';

/** Préfixe des champs ajoutés : un libellé « Note » ou « Courriel » ne doit pas écraser les champs fixes. */
export const ANSWER_PREFIX = 'q_';

/** Ce qui est demandé à tous, membres compris. */
export function SignupDetails({ t, max, capacity, fields, name, phone, id = 'a' }: { t: T; max: number; capacity: number; fields: FormField[]; name?: string; phone?: string; id?: string }) {
  return (
    <>
      {/* Membre connecté : son nom est proposé. Le formulaire d'un visiteur a déjà son champ. */}
      {name !== undefined && <div className="ol-field"><label htmlFor={`${id}-name`}>{t('Nom')}</label><input id={`${id}-name`} name="name" autoComplete="name" maxLength={200} defaultValue={name} required /></div>}
      <div className="ol-field"><label htmlFor={`${id}-phone`}>{t('Téléphone (facultatif)')}</label><input id={`${id}-phone`} name="phone" type="tel" autoComplete="tel" maxLength={40} defaultValue={phone} /></div>
      {max > 1 && (
        <div className="ol-field">
          <label htmlFor={`${id}-persons`}>{t('Nombre de personnes')}</label>
          <input id={`${id}-persons`} name="persons" type="number" min={1} max={max} defaultValue={1} required />
          {capacity > 0 && <small>{t('Un groupe qui dépasse les places disponibles va au complet sur la liste d’attente.')}</small>}
        </div>
      )}
      {fields.length > 0 && <div className="ol-fields">{fields.map((f) => <Field key={f.id} t={t} f={{ ...f, name: ANSWER_PREFIX + f.name }} id={`${id}-q-${f.name}`} />)}</div>}
      <div className="ol-field"><label htmlFor={`${id}-note`}>{t('Note (facultative)')}</label><textarea id={`${id}-note`} name="note" rows={3} maxLength={1000} /></div>
    </>
  );
}

export function SignupForm({ activity: a, ctx, blockId }: { activity: ActivitySummary; ctx: RenderContext; blockId: string }) {
  const t = createT(ctx.lang);
  const state = ctx.signups?.[a._id];
  const action = activityHref(ctx, a._id);
  if (state?.mine)
    return (
      <>
        <p className="ol-form-status" role="status" data-state="ok">{state.mine.status === 'confirmed' ? t('Vous êtes inscrit à cette activité.') : t('Vous êtes sur la liste d’attente.')}</p>
        <p><a href={action}>{t('Gérer mon inscription')}<span className="ol-sr-only"> : {a.title}</span></a></p>
      </>
    );
  if (!a.signup) return a.expired ? <p>{t('Les inscriptions sont fermées.')}</p> : null;
  const submit = <button type="submit" className="ol-button ol-button-solid">{a.full ? t('Rejoindre la liste d’attente') : t('S’inscrire')}</button>;
  const details = <SignupDetails t={t} id={blockId} max={state?.maxPersons ?? 1} capacity={state?.capacity ?? 0} fields={state?.fields ?? []} name={ctx.viewer ? (state?.name ?? '') : undefined} phone={state?.phone} />;
  if (ctx.viewer)
    return (
      <form className="ol-member" method="post" action={action}>
        <input type="hidden" name="_page" value={ctx.path} />
        {details}
        {submit}
      </form>
    );
  if (a.access === 'members') return <p><a href={localHref(ctx, `/espace-membre/connexion?suite=${encodeURIComponent(ctx.path)}`)}>{t('Connectez-vous pour vous inscrire.')}</a></p>;
  return (
    <form className="ol-form" method="post" action={action} data-captcha={`${action}/captcha`}>
      <div className="ol-hp" aria-hidden="true"><label>{t('Ne pas remplir')} <input type="text" name="_site_web" tabIndex={-1} autoComplete="off" /></label></div>
      <div className="ol-field"><label htmlFor={`${blockId}-name`}>{t('Nom')}</label><input id={`${blockId}-name`} name="name" autoComplete="name" maxLength={200} required /></div>
      <div className="ol-field"><label htmlFor={`${blockId}-email`}>{t('Courriel')}</label><input id={`${blockId}-email`} name="email" type="email" autoComplete="email" required /></div>
      {details}
      <p className="ol-field ol-nojs">{t('Ce formulaire nécessite JavaScript.')}</p>
      <p className="ol-form-status" role="status" />
      {submit}
    </form>
  );
}
