import { PencilLine, RefreshCw, Trash2 } from 'lucide-react';
import { Guard, templateOf, templateProps } from '@ologic/blocks';
import { allBlocks, displayOrder, type Block, type BlockTemplate, type TemplateContent, type TemplateField } from '@ologic/shared';
import { useApi } from '../api';
import { getBlock } from '../catalog';
import { PropFields } from '../editor/PropFields';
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

/** Les blocs de la copie propre à une instance, modifiables sans toucher au modèle. */
function LocalBlocks({ content, readOnly, onChange }: { content: TemplateContent; readOnly?: boolean; onChange: (content: TemplateContent, key: string) => void }) {
  const update = (id: string, fn: (blocks: Block[]) => Block[], key: string) => onChange({ ...content, layout: { sections: content.layout.sections.map((s) => (s.blocks.some((b) => b.id === id) ? { ...s, blocks: fn(s.blocks) } : s)) } }, key);
  const several = allBlocks(content.layout).length > 1;
  return content.layout.sections.flatMap((s) => displayOrder(s.blocks)).map((b) => {
    const def = getBlock(b.type);
    if (!def) return null;
    return (
      <fieldset key={b.id} className="item">
        <legend>{def.label}</legend>
        <Guard watch={[b]} fallback={<p className="hint">{tr('Les réglages de ce bloc ne peuvent pas être affichés.')}</p>}>
          <PropFields def={def} props={b.props} blockId={b.id} readOnly={readOnly} onChange={(k, v) => update(b.id, (blocks) => blocks.map((x) => (x.id === b.id ? { ...x, props: { ...x.props, [k]: v } } : x)), `${b.id}.${k}`)} />
        </Guard>
        {several && <Button icon={<Trash2 size={14} />} onClick={() => update(b.id, (blocks) => blocks.filter((x) => x.id !== b.id), 'frozen')}>{tr('Retirer ici')}</Button>}
      </fieldset>
    );
  });
}

/** Contenu d'un bloc modèle déjà inséré, dans une page ou un article. `key` regroupe les étapes d'annulation. */
export function TemplateBlockFields({ props, readOnly, onChange }: { props: Record<string, unknown>; readOnly?: boolean; onChange: (props: Record<string, unknown>, key: string) => void }) {
  const templates = useApi<BlockTemplate[]>('blockTemplates');
  if (templates.isPending) return <p className="loading">{tr('Chargement…')}</p>;
  const template = templates.data?.find((t) => t._id === props.templateId);
  const source = templateOf(props, templates.data);
  const values = (props.values ?? {}) as Record<string, string>;
  const frozen = props.frozen as TemplateContent | null | undefined;
  const customize = () => {
    const { fields, layout, css } = template!;
    onChange({ ...props, frozen: structuredClone({ fields, layout, css }) }, 'frozen');
  };
  return (
    <>
      {source ? <TemplateForm fields={source.fields} values={values} onChange={(key, v) => onChange({ ...props, values: { ...values, [key]: v } }, `values.${key}`)} />
        : <p className="hint">{tr('Le bloc modèle utilisé n\'existe plus.')}</p>}
      {frozen ? (
        <>
          <p className="hint">{tr('Ce bloc a sa propre copie du modèle : vos changements ne touchent que celui-ci, et ceux du modèle ne s\'y appliquent plus.')}</p>
          <LocalBlocks content={frozen} readOnly={readOnly} onChange={(next, key) => onChange({ ...props, frozen: next }, key)} />
          {template && <Button icon={<RefreshCw size={14} />} title={tr('Remplace les changements faits ici par le contenu actuel du modèle. Les champs remplis sont gardés.')} onClick={() => onChange(templateProps(template, values), 'frozen')}>{tr('Reprendre le modèle actuel')}</Button>}
        </>
      ) : template && <Button icon={<PencilLine size={14} />} onClick={customize}>{tr('Personnaliser ce bloc seulement')}</Button>}
      {template && <p className="hint"><a href={`/admin/blocs-modeles/${template._id}`} target="_blank" rel="noreferrer">{tr('Modifier le modèle «')} {template.name} »</a></p>}
    </>
  );
}
