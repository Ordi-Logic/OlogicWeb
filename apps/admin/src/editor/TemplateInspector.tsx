import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { formatDateValue, imageSlots, type ImageSlot } from '@ologic/blocks';
import { DATE_FORMATS, mainLang, slugify, TEMPLATE_FIELD_TYPES, type DateFormat, type Settings, type TemplateField } from '@ologic/shared';
import { CodeEditor } from '../components/CodeEditor';
import { TemplateInput } from '../components/TemplateForm';
import { Button, moveItem, SelectField, TextArea, TextField, Toggle } from '../ui';
import { edit, useEditor, type TemplateMeta } from './store';
import { tr } from '../i18n';
import { useApi } from '../api';

const TYPES: Record<(typeof TEMPLATE_FIELD_TYPES)[number], string> = { text: tr('Texte'), textarea: tr('Texte long'), date: tr('Date'), time: tr('Heure'), select: tr('Liste de choix'), image: tr('Image') };

const set = (patch: Partial<TemplateMeta>) => useEditor.setState((s) => ({ template: { ...s.template!, ...patch } }));

/** Nom technique tiré d'un libellé : « Heure de début » donne `heure_de_debut`. */
const keyOf = (label: string) => slugify(label).replace(/-/g, '_').replace(/^[^a-z]+/, '').slice(0, 40);

/** Choix de l'image du modèle que remplace un champ image. */
function ImageTarget({ slots, value, onChange }: { slots: ImageSlot[]; value: string; onChange: (v: string) => void }) {
  const current = slots.find((s) => s.target === value);
  return (
    <>
      <SelectField label={tr('Image du modèle à remplacer')} value={current ? value : ''} options={[{ value: '', label: tr('Aucune') }, ...slots.map((s) => ({ value: s.target, label: s.label }))]} onChange={onChange} />
      {!slots.length && <p className="hint">{tr('Ajoutez au modèle un bloc qui affiche une image pour y attacher ce champ.')}</p>}
      {current?.src && <img className="slot-preview" src={current.src} alt="" />}
    </>
  );
}

function Fields({ fields }: { fields: TemplateField[] }) {
  // Les exemples de format sont dans la langue du site, comme le bloc.
  const settings = useApi<Settings>('settings').data;
  const language = settings ? mainLang(settings) : 'fr';
  const today = new Date().toLocaleDateString('sv');
  const layout = useEditor((s) => s.content.layout);
  const slots = imageSlots(layout);
  // Un nouveau champ image s'attache à la première image qu'aucun autre champ ne remplace.
  const free = () => slots.find((s) => !fields.some((f) => f.target === s.target))?.target ?? '';
  const update = (i: number, patch: Partial<TemplateField>) => set({ fields: fields.map((f, n) => (n === i ? { ...f, ...patch } : f)) });
  const add = () => {
    let n = 1;
    while (fields.some((f) => f.key === `champ${n}`)) n++;
    set({ fields: [...fields, { key: `champ${n}`, label: tr('Champ {n}', { n }), type: 'text', default: '', options: [], target: '', format: 'full' }] });
  };
  return (
    <div className="stack">
      {fields.map((f, i) => (
        <fieldset key={i} className="item">
          <legend>{f.label || tr('Champ {n}', { n: i + 1 })}</legend>
          {/* Le nom suit le libellé tant qu'il n'a pas été choisi à la main. */}
          <TextField label={tr('Libellé')} value={f.label} onChange={(label) => update(i, { label, ...((f.key === keyOf(f.label) || /^champ\d+$/.test(f.key)) && keyOf(label) ? { key: keyOf(label) } : {}) })} />
          <TextField label={tr('Nom')} value={f.key} help={<>{tr('À écrire dans les textes :')} <code>{`{{${f.key}}}`}</code></>} onChange={(key) => update(i, { key })} />
          <SelectField label={tr('Type')} value={f.type} options={TEMPLATE_FIELD_TYPES.map((t) => ({ value: t, label: TYPES[t] }))} onChange={(type) => update(i, { type: type as TemplateField['type'], default: '', target: type === 'image' ? free() : '' })} />
          {f.type === 'image' && <ImageTarget slots={slots} value={f.target} onChange={(target) => update(i, { target })} />}
          {f.type === 'date' && <SelectField label={tr('Format d’affichage')} value={f.format} options={DATE_FORMATS.map((d) => ({ value: d, label: formatDateValue(today, d, language) }))} onChange={(format) => update(i, { format: format as DateFormat })} />}
          {f.type === 'select' && <TextArea label={tr('Choix, un par ligne')} value={f.options.join('\n')} onChange={(v) => update(i, { options: v.split('\n') })} />}
          <TemplateInput field={f} label={f.type === 'image' ? tr('Image proposée') : tr('Valeur proposée')} value={f.default} onChange={(v) => update(i, { default: v })} />
          <div className="row">
            <Button icon={<ArrowUp size={14} />} aria-label={tr('Monter le champ {n}', { n: i + 1 })} onClick={() => set({ fields: moveItem(fields, i, -1) })} />
            <Button icon={<ArrowDown size={14} />} aria-label={tr('Descendre le champ {n}', { n: i + 1 })} onClick={() => set({ fields: moveItem(fields, i, 1) })} />
            <Button icon={<Trash2 size={14} />} onClick={() => set({ fields: fields.filter((_, n) => n !== i) })}>{tr('Retirer')}</Button>
          </div>
        </fieldset>
      ))}
      <Button icon={<Plus size={14} />} onClick={add}>{tr('Ajouter un champ')}</Button>
    </div>
  );
}

export function TemplateInspector() {
  const template = useEditor((s) => s.template)!;
  const css = useEditor((s) => s.content.css);
  const [tab, setTab] = useState<'modele' | 'css'>('modele');
  return (
    <>
      <h2 className="panel-title">{tr('Bloc modèle')}</h2>
      <div className="tabs" role="tablist">
        {([['modele', tr('Réglages')], ['css', 'CSS']] as const).map(([t, l]) => <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{l}</button>)}
      </div>
      <div className="panel-body">
        {tab === 'css' ? (
          <>
            <p className="hint">{tr('Ce CSS ne touche que ce bloc modèle.')}</p>
            <CodeEditor label={tr('CSS du bloc modèle')} height="420px" value={css} onChange={(v) => edit((c) => void (c.css = v), 'css')} />
          </>
        ) : (
          <>
            <TextField label={tr('Nom du modèle')} value={template.name} onChange={(name) => set({ name })} />
            <TextArea label={tr('Description')} value={template.description} onChange={(description) => set({ description })} />
            <Toggle label={tr('Mettre à jour les blocs déjà insérés')} checked={template.sync} onChange={(sync) => set({ sync })} />
            <p className="hint">{template.sync ? tr('Les blocs insérés suivent ce modèle : un changement enregistré s’applique partout.') : tr('Chaque bloc inséré garde le format du moment de son insertion.')} {tr('Ce choix vaut pour les prochaines insertions.')}</p>
            <h3>{tr('Champs à remplir')}</h3>
            <Fields fields={template.fields} />
          </>
        )}
      </div>
    </>
  );
}
