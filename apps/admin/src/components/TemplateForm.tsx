import { RefreshCw } from 'lucide-react';
import { templateOf, templateProps } from '@ologic/blocks';
import type { BlockTemplate, TemplateField } from '@ologic/shared';
import { useApi } from '../api';
import { ImageInput } from './MediaPicker';
import { Button, SelectField, TextArea, TextField } from '../ui';
import { tr } from '../i18n';

export function TemplateInput({ field, label = field.label, value, onChange }: { field: TemplateField; label?: string; value: string; onChange: (v: string) => void }) {
  if (field.type === 'image') return <ImageInput label={label} help={field.target ? tr('Sans choix, l\'image du modèle est gardée.') : tr('Ce champ n\'est attaché à aucune image du modèle.')} value={value} onChange={onChange} />;
  if (field.type === 'textarea') return <TextArea label={label} value={value} onChange={onChange} />;
  if (field.type === 'select') return <SelectField label={label} value={value} options={[{ value: '', label: tr('Aucun') }, ...field.options.filter(Boolean).map((o) => ({ value: o, label: o }))]} onChange={onChange} />;
  return <TextField label={label} type={field.type} value={value} onChange={onChange} />;
}

/** Les champs d'un bloc modèle, à remplir. */
export function TemplateForm({ fields, values, onChange }: { fields: TemplateField[]; values: Record<string, string>; onChange: (key: string, value: string) => void }) {
  if (!fields.length) return <p className="hint">{tr('Ce bloc modèle n\'a aucun champ à remplir.')}</p>;
  return fields.map((f) => <TemplateInput key={f.key} field={f} value={values[f.key] ?? f.default} onChange={(v) => onChange(f.key, v)} />);
}

/** Contenu d'un bloc modèle déjà inséré, dans une page ou un article. `key` regroupe les étapes d'annulation. */
export function TemplateBlockFields({ props, onChange }: { props: Record<string, unknown>; onChange: (props: Record<string, unknown>, key: string) => void }) {
  const templates = useApi<BlockTemplate[]>('blockTemplates');
  if (templates.isPending) return <p className="loading">{tr('Chargement…')}</p>;
  const template = templates.data?.find((t) => t._id === props.templateId);
  const source = templateOf(props, templates.data);
  const values = (props.values ?? {}) as Record<string, string>;
  return (
    <>
      {source ? <TemplateForm fields={source.fields} values={values} onChange={(key, v) => onChange({ ...props, values: { ...values, [key]: v } }, `values.${key}`)} />
        : <p className="hint">{tr('Le bloc modèle utilisé n\'existe plus.')}</p>}
      {Boolean(props.frozen) && (
        <>
          <p className="hint">{tr('Ce bloc garde le format qu\'avait le modèle à son insertion.')}</p>
          {template && <Button icon={<RefreshCw size={14} />} onClick={() => onChange(templateProps(template, values), 'frozen')}>{tr('Reprendre le format actuel')}</Button>}
        </>
      )}
      {template && <p className="hint"><a href={`/admin/blocs-modeles/${template._id}`} target="_blank" rel="noreferrer">{tr('Modifier le modèle «')} {template.name} »</a></p>}
    </>
  );
}
