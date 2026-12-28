// Champs d'un formulaire ou d'une inscription à une activité : édition, traduction et affichage des réponses.
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { FORM_FIELD_TYPES, newId, slugify, type FieldTexts, type FormField } from '@ologic/shared';
import { Button, Empty, moveItem, SelectField, TextArea, TextField, Toggle } from '../ui';
import { tr } from '../i18n';

const TYPES: Record<(typeof FORM_FIELD_TYPES)[number], string> = { text: tr('Texte court'), email: tr('Courriel'), tel: tr('Téléphone'), textarea: tr('Texte long'), select: tr('Liste déroulante'), radio: tr('Choix unique'), checkbox: tr('Case à cocher'), checkboxes: tr('Choix multiples'), date: tr('Date'), number: tr('Nombre') };
const HAS_OPTIONS = ['select', 'radio', 'checkboxes'];
/** Nom technique dérivé du libellé, unique dans la liste. */
export const fieldKey = (label: string, taken: string[]) => {
  const base = slugify(label).replace(/-/g, '_').replace(/^[^a-z]+/, '').slice(0, 36) || 'champ';
  let key = base;
  for (let n = 2; taken.includes(key); n++) key = `${base}_${n}`;
  return key;
};

/** Donne leur nom technique aux nouveaux champs. Il est fixé au premier enregistrement : les réponses déjà reçues y restent liées. */
export function nameFields(fields: FormField[]): FormField[] {
  const taken = fields.map((f) => f.name).filter(Boolean);
  return fields.map((f) => { if (f.name) return f; const name = fieldKey(f.label, taken); taken.push(name); return { ...f, name }; });
}

export const showValue = (v: unknown) => (Array.isArray(v) ? v.join(', ') : v === true ? tr('Oui') : v === false ? tr('Non') : String(v ?? ''));

function FieldEditor({ f, types, onChange, onMove, onRemove }: { f: FormField; types: readonly FormField['type'][]; onChange: (f: FormField) => void; onMove: (by: number) => void; onRemove: () => void }) {
  // Texte brut pendant la saisie : une ligne vide en cours de frappe ne doit pas disparaître.
  const [options, setOptions] = useState(f.options.join('\n'));
  return (
    <fieldset className="item">
      <legend>{f.label || tr('Nouveau champ')}</legend>
      <div className="two">
        <TextField label={tr('Libellé')} value={f.label} onChange={(label) => onChange({ ...f, label })} />
        <SelectField label={tr('Type')} value={f.type} options={types.map((t) => ({ value: t, label: TYPES[t] }))} onChange={(type) => onChange({ ...f, type: type as FormField['type'] })} />
        {!['radio', 'checkbox', 'checkboxes', 'date'].includes(f.type) && <TextField label={tr('Texte indicatif')} value={f.placeholder} onChange={(placeholder) => onChange({ ...f, placeholder })} />}
        <TextField label={tr('Aide sous le champ')} value={f.help} onChange={(help) => onChange({ ...f, help })} />
      </div>
      {HAS_OPTIONS.includes(f.type) && <TextArea label={tr('Options, une par ligne')} value={options} onChange={(v) => { setOptions(v); onChange({ ...f, options: v.split('\n').map((x) => x.trim()).filter(Boolean) }); }} />}
      <div className="row spread">
        <div className="row"><Toggle label={tr('Obligatoire')} checked={f.required} onChange={(required) => onChange({ ...f, required })} /><Toggle label={tr('Demi-largeur')} checked={f.half} onChange={(half) => onChange({ ...f, half })} /></div>
        <div className="row"><Button variant="ghost" icon={<ArrowUp size={15} />} aria-label={tr('Monter {label}', { label: f.label })} onClick={() => onMove(-1)} /><Button variant="ghost" icon={<ArrowDown size={15} />} aria-label={tr('Descendre {label}', { label: f.label })} onClick={() => onMove(1)} /><Button variant="ghost" icon={<Trash2 size={15} />} aria-label={tr('Retirer {label}', { label: f.label })} onClick={onRemove} /></div>
      </div>
    </fieldset>
  );
}

export function FieldList({ fields, types = FORM_FIELD_TYPES, onChange }: { fields: FormField[]; types?: readonly FormField['type'][]; onChange: (fields: FormField[]) => void }) {
  const add = (type: FormField['type']) => onChange([...fields, { id: newId(), name: '', type, label: TYPES[type], required: false, placeholder: '', help: '', options: HAS_OPTIONS.includes(type) ? [tr('Option 1'), tr('Option 2')] : [], half: false }]);
  return (
    <>
      {fields.map((f, i) => <FieldEditor key={f.id} f={f} types={types} onChange={(x) => onChange(fields.map((y) => (y.id === x.id ? x : y)))} onMove={(by) => onChange(moveItem(fields, i, by))} onRemove={() => onChange(fields.filter((y) => y.id !== f.id))} />)}
      {!fields.length && <Empty>{tr('Ajoutez un premier champ.')}</Empty>}
      <h3>{tr('Ajouter un champ')}</h3>
      <div className="chips">{types.map((t) => <Button key={t} icon={<Plus size={14} />} onClick={() => add(t)}>{TYPES[t]}</Button>)}</div>
    </>
  );
}

/** Textes des champs dans la seconde langue; un champ vide reprend l'original. */
export function FieldTranslations({ fields, texts, onChange }: { fields: FormField[]; texts: FieldTexts; onChange: (texts: FieldTexts) => void }) {
  return fields.map((f) => {
    const t = texts[f.id] ?? { label: '', placeholder: '', help: '', options: [] };
    const field = (patch: Partial<typeof t>) => onChange({ ...texts, [f.id]: { ...t, ...patch } });
    return (
      <fieldset key={f.id} className="item">
        <legend>{f.label}</legend>
        <TextField label={tr('Libellé')} value={t.label} placeholder={f.label} onChange={(label) => field({ label })} />
        {f.placeholder && <TextField label={tr('Texte indicatif')} value={t.placeholder} placeholder={f.placeholder} onChange={(placeholder) => field({ placeholder })} />}
        {f.help && <TextField label={tr('Aide')} value={t.help} placeholder={f.help} onChange={(help) => field({ help })} />}
        {/* Les lignes vides restent : chaque choix se traduit à la même position. */}
        {HAS_OPTIONS.includes(f.type) && <TextArea label={tr('Options traduites, dans le même ordre')} value={t.options.join('\n')} help={f.options.join(' · ')} onChange={(v) => field({ options: v.split('\n') })} />}
      </fieldset>
    );
  });
}
