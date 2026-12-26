import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { imageSlots, type ImageSlot } from '@ologic/blocks';
import { slugify, TEMPLATE_FIELD_TYPES, type TemplateField } from '@ologic/shared';
import { CodeEditor } from '../components/CodeEditor';
import { TemplateInput } from '../components/TemplateForm';
import { Button, moveItem, SelectField, TextArea, TextField, Toggle } from '../ui';
import { edit, useEditor, type TemplateMeta } from './store';

const TYPES: Record<(typeof TEMPLATE_FIELD_TYPES)[number], string> = { text: 'Texte', textarea: 'Texte long', date: 'Date', time: 'Heure', select: 'Liste de choix', image: 'Image' };

const set = (patch: Partial<TemplateMeta>) => useEditor.setState((s) => ({ template: { ...s.template!, ...patch } }));

/** Nom technique tiré d'un libellé : « Heure de début » donne `heure_de_debut`. */
const keyOf = (label: string) => slugify(label).replace(/-/g, '_').replace(/^[^a-z]+/, '').slice(0, 40);

/** Choix de l'image du modèle que remplace un champ image. */
function ImageTarget({ slots, value, onChange }: { slots: ImageSlot[]; value: string; onChange: (v: string) => void }) {
  const current = slots.find((s) => s.target === value);
  return (
    <>
      <SelectField label="Image du modèle à remplacer" value={current ? value : ''} options={[{ value: '', label: 'Aucune' }, ...slots.map((s) => ({ value: s.target, label: s.label }))]} onChange={onChange} />
      {!slots.length && <p className="hint">Ajoutez au modèle un bloc qui affiche une image pour y attacher ce champ.</p>}
      {current?.src && <img className="slot-preview" src={current.src} alt="" />}
    </>
  );
}

function Fields({ fields }: { fields: TemplateField[] }) {
  const layout = useEditor((s) => s.content.layout);
  const slots = imageSlots(layout);
  // Un nouveau champ image s'attache à la première image qu'aucun autre champ ne remplace.
  const free = () => slots.find((s) => !fields.some((f) => f.target === s.target))?.target ?? '';
  const update = (i: number, patch: Partial<TemplateField>) => set({ fields: fields.map((f, n) => (n === i ? { ...f, ...patch } : f)) });
  const add = () => {
    let n = 1;
    while (fields.some((f) => f.key === `champ${n}`)) n++;
    set({ fields: [...fields, { key: `champ${n}`, label: `Champ ${n}`, type: 'text', default: '', options: [], target: '' }] });
  };
  return (
    <div className="stack">
      {fields.map((f, i) => (
        <fieldset key={i} className="item">
          <legend>{f.label || `Champ ${i + 1}`}</legend>
          {/* Le nom suit le libellé tant qu'il n'a pas été choisi à la main. */}
          <TextField label="Libellé" value={f.label} onChange={(label) => update(i, { label, ...((f.key === keyOf(f.label) || /^champ\d+$/.test(f.key)) && keyOf(label) ? { key: keyOf(label) } : {}) })} />
          <TextField label="Nom" value={f.key} help={<>À écrire dans les textes : <code>{`{{${f.key}}}`}</code></>} onChange={(key) => update(i, { key })} />
          <SelectField label="Type" value={f.type} options={TEMPLATE_FIELD_TYPES.map((t) => ({ value: t, label: TYPES[t] }))} onChange={(type) => update(i, { type: type as TemplateField['type'], default: '', target: type === 'image' ? free() : '' })} />
          {f.type === 'image' && <ImageTarget slots={slots} value={f.target} onChange={(target) => update(i, { target })} />}
          {f.type === 'select' && <TextArea label="Choix, un par ligne" value={f.options.join('\n')} onChange={(v) => update(i, { options: v.split('\n') })} />}
          <TemplateInput field={f} label={f.type === 'image' ? 'Image proposée' : 'Valeur proposée'} value={f.default} onChange={(v) => update(i, { default: v })} />
          <div className="row">
            <Button icon={<ArrowUp size={14} />} aria-label={`Monter le champ ${i + 1}`} onClick={() => set({ fields: moveItem(fields, i, -1) })} />
            <Button icon={<ArrowDown size={14} />} aria-label={`Descendre le champ ${i + 1}`} onClick={() => set({ fields: moveItem(fields, i, 1) })} />
            <Button icon={<Trash2 size={14} />} onClick={() => set({ fields: fields.filter((_, n) => n !== i) })}>Retirer</Button>
          </div>
        </fieldset>
      ))}
      <Button icon={<Plus size={14} />} onClick={add}>Ajouter un champ</Button>
    </div>
  );
}

export function TemplateInspector() {
  const template = useEditor((s) => s.template)!;
  const css = useEditor((s) => s.content.css);
  const [tab, setTab] = useState<'modele' | 'css'>('modele');
  return (
    <>
      <h2 className="panel-title">Bloc modèle</h2>
      <div className="tabs" role="tablist">
        {([['modele', 'Réglages'], ['css', 'CSS']] as const).map(([t, l]) => <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{l}</button>)}
      </div>
      <div className="panel-body">
        {tab === 'css' ? (
          <>
            <p className="hint">Ce CSS ne touche que ce bloc modèle.</p>
            <CodeEditor label="CSS du bloc modèle" height="420px" value={css} onChange={(v) => edit((c) => void (c.css = v), 'css')} />
          </>
        ) : (
          <>
            <TextField label="Nom du modèle" value={template.name} onChange={(name) => set({ name })} />
            <TextArea label="Description" value={template.description} onChange={(description) => set({ description })} />
            <Toggle label="Mettre à jour les blocs déjà insérés" checked={template.sync} onChange={(sync) => set({ sync })} />
            <p className="hint">{template.sync ? 'Les blocs insérés suivent ce modèle : un changement enregistré s’applique partout.' : 'Chaque bloc inséré garde le format du moment de son insertion.'} Ce choix vaut pour les prochaines insertions.</p>
            <h3>Champs à remplir</h3>
            <Fields fields={template.fields} />
          </>
        )}
      </div>
    </>
  );
}
