import { createT } from '@ologic/shared';
import { msg } from '@ologic/shared';
import { z } from 'zod';
import type { FormField, T } from '@ologic/shared';
import { defineBlock } from '../types';
import { localHref, Placeholder } from '../util';

export function Field({ f, id, t }: { f: FormField; id: string; t: T }) {
  const common = { id, name: f.name, required: f.required, 'aria-describedby': f.help ? `${id}-aide` : undefined };
  const label = <>{f.label}{f.required && <span className="ol-required" aria-hidden="true"> *</span>}</>;
  const help = f.help && <small id={`${id}-aide`}>{f.help}</small>;
  const cls = `ol-field${f.half ? ' ol-field-half' : ''}`;
  if (f.type === 'checkbox') return <div className={cls}><label className="ol-check"><input type="checkbox" {...common} /> {label}</label>{help}</div>;
  if (f.type === 'radio' || f.type === 'checkboxes')
    return (
      <fieldset className={cls}>
        <legend>{label}</legend>
        {f.options.map((o, i) => (
          <label key={o} className="ol-check"><input type={f.type === 'radio' ? 'radio' : 'checkbox'} name={f.name} value={o} required={f.type === 'radio' && f.required} /> {f.optionLabels?.[i] ?? o}</label>
        ))}
        {help}
      </fieldset>
    );
  return (
    <div className={cls}>
      <label htmlFor={id}>{label}</label>
      {f.type === 'textarea' ? (
        <textarea {...common} rows={5} placeholder={f.placeholder} />
      ) : f.type === 'select' ? (
        <select {...common} defaultValue=""><option value="">{f.placeholder || t('Choisir…')}</option>{f.options.map((o, i) => <option key={o} value={o}>{f.optionLabels?.[i] ?? o}</option>)}</select>
      ) : (
        <input {...common} type={f.type} step={f.type === 'number' ? 'any' : undefined} placeholder={f.placeholder} />
      )}
      {help}
    </div>
  );
}

export const form = defineBlock({
  type: 'form',
  label: 'Formulaire',
  icon: 'ClipboardList',
  description: "Formulaire créé dans l'éditeur de formulaires",
  schema: z.object({
    formId: z.string().max(64).default(''),
    display: z.enum(['inline', 'button', 'link']).default('inline'),
    triggerLabel: z.string().max(120).default(''),
    buttonStyle: z.enum(['solid', 'outline']).default('solid'),
    modalTitle: z.string().max(200).default(''),
  }),
  defaults: { formId: '', display: 'inline', triggerLabel: '', buttonStyle: 'solid', modalTitle: '' },
  defaultSpan: 6,
  fields: [
    { key: 'formId', label: 'Formulaire à afficher', kind: 'form' },
    { key: 'display', label: 'Affichage', kind: 'select', options: [{ value: 'inline', label: 'Dans la page' }, { value: 'button', label: 'Bouton ouvrant une fenêtre' }, { value: 'link', label: 'Lien ouvrant une fenêtre' }] },
    { key: 'triggerLabel', label: 'Texte du bouton ou du lien', kind: 'text', help: 'Pour l’affichage en bouton ou en lien. Vide : le nom du formulaire.' },
    { key: 'buttonStyle', label: 'Style du bouton', kind: 'select', when: { key: 'display', is: 'button' }, options: [{ value: 'solid', label: 'Plein' }, { value: 'outline', label: 'Contour' }] },
    { key: 'modalTitle', label: 'Titre de la fenêtre', kind: 'text', help: 'Pour l’affichage en bouton ou en lien. Vide : le texte du bouton.' },
  ],
  render: ({ props, ctx, blockId }) => {
    const t = createT(ctx.lang);
    const def = ctx.forms.find((f) => f._id === props.formId);
    if (!def) return <Placeholder ctx={ctx} text={msg('Choisissez un formulaire dans le panneau Contenu')} />;
    const sent = ctx.formSent === def._id;
    const content = (
      <form className="ol-form" id={`form-${def._id}`} method="post" action={localHref(ctx, `/forms/${def._id}`)} data-captcha={def.captcha ? localHref(ctx, `/forms/${def._id}/captcha`) : undefined}>
        <input type="hidden" name="_page" value={ctx.path} />
        <div className="ol-hp" aria-hidden="true"><label>{t('Ne pas remplir')} <input type="text" name="_site_web" tabIndex={-1} autoComplete="off" /></label></div>
        {def.fields.map((f) => <Field t={t} key={f.id} f={f} id={`${blockId}-${f.name}`} />)}
        {def.captcha && ctx.mode === 'public' && <p className="ol-field ol-nojs">{t('Ce formulaire nécessite JavaScript.')}</p>}
        <p className="ol-form-status" role="status" data-state={sent ? 'ok' : ctx.formError === def._id ? 'error' : undefined}>
          {sent ? def.successMessage : ctx.formError === def._id ? t("Le formulaire n'a pas été envoyé. Vérifiez les champs et réessayez.") : ''}
        </p>
        <button type="submit" className="ol-button ol-button-solid">{def.submitLabel}</button>
      </form>
    );
    if (props.display === 'inline') return content;
    const label = props.triggerLabel || def.name;
    const title = props.modalTitle || label;
    return (
      <div className="ol-form-modal">
        <button type="button" data-modal="" aria-haspopup="dialog" className={props.display === 'link' ? 'ol-modal-link' : `ol-button ol-button-${props.buttonStyle}`}>{label}</button>
        {ctx.mode === 'public' && (
          <dialog className="ol-modal" aria-label={title}>
            <button type="button" data-modal-close="" className="ol-modal-close" aria-label={t('Fermer')}>×</button>
            <h2>{title}</h2>
            {content}
          </dialog>
        )}
      </div>
    );
  },
});
