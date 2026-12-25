import { z } from 'zod';
import type { FormField } from '@ologic/shared';
import { defineBlock } from '../types';
import { Placeholder } from '../util';

function Field({ f, id }: { f: FormField; id: string }) {
  const common = { id, name: f.name, required: f.required, 'aria-describedby': f.help ? `${id}-aide` : undefined };
  const label = <>{f.label}{f.required && <span className="ol-required" aria-hidden="true"> *</span>}</>;
  const help = f.help && <small id={`${id}-aide`}>{f.help}</small>;
  const cls = `ol-field${f.half ? ' ol-field-half' : ''}`;
  if (f.type === 'checkbox') return <div className={cls}><label className="ol-check"><input type="checkbox" {...common} /> {label}</label>{help}</div>;
  if (f.type === 'radio' || f.type === 'checkboxes')
    return (
      <fieldset className={cls}>
        <legend>{label}</legend>
        {f.options.map((o) => (
          <label key={o} className="ol-check"><input type={f.type === 'radio' ? 'radio' : 'checkbox'} name={f.name} value={o} required={f.type === 'radio' && f.required} /> {o}</label>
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
        <select {...common} defaultValue=""><option value="">{f.placeholder || 'Choisir…'}</option>{f.options.map((o) => <option key={o}>{o}</option>)}</select>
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
  schema: z.object({ formId: z.string().max(64).default('') }),
  defaults: { formId: '' },
  defaultSpan: 6,
  fields: [{ key: 'formId', label: 'Formulaire à afficher', kind: 'form' }],
  render: ({ props, ctx, blockId }) => {
    const def = ctx.forms.find((f) => f._id === props.formId);
    if (!def) return <Placeholder ctx={ctx}>Choisissez un formulaire dans le panneau Contenu</Placeholder>;
    const sent = ctx.formSent === def._id;
    return (
      <form className="ol-form" id={`form-${def._id}`} method="post" action={`/forms/${def._id}`}>
        <input type="hidden" name="_page" value={ctx.path} />
        <div className="ol-hp" aria-hidden="true"><label>Ne pas remplir <input type="text" name="_site_web" tabIndex={-1} autoComplete="off" /></label></div>
        {def.fields.map((f) => <Field key={f.id} f={f} id={`${blockId}-${f.name}`} />)}
        <p className="ol-form-status" role="status" data-state={sent ? 'ok' : ctx.formError === def._id ? 'error' : undefined}>
          {sent ? def.successMessage : ctx.formError === def._id ? "Le formulaire n'a pas été envoyé. Vérifiez les champs et réessayez." : ''}
        </p>
        <button type="submit" className="ol-button ol-button-solid">{def.submitLabel}</button>
      </form>
    );
  },
});
