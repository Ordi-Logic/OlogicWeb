import { useRef, useState, type ChangeEvent, type ReactNode, type SyntheticEvent } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { formatDate, type BlockDefinition, type BlockField, type ItemField } from '@ologic/blocks';
import { categoryTree, type Activity, type Category, type Form, type Menu, type Poll, newId } from '@ologic/shared';
import { useApi } from '../api';
import { ColorInput } from '../components/ColorInput';
import { LinkInput } from '../components/LinkInput';
import { FileInput, ImageInput } from '../components/MediaPicker';
import { RichText } from '../components/RichText';
import { Button, Field, moveItem, NumberField, SelectField, TextField, Toggle } from '../ui';
import { tr } from '../i18n';
import { VariableSelect } from '../components/VariableSelect';
import { locale } from '../i18n';

interface ImageItem { src: string; alt: string; caption: string; href: string }

/** Une seule entrée dépliée à la fois : le panneau reste court. Son en-tête suffit à la reconnaître. */
function FoldList<T>({ value, onChange, create, label, add, moveLabels, summary, children }: {
  value: T[]; onChange: (v: T[]) => void; create: () => T; label: string; add: string;
  moveLabels: (n: number) => [up: string, down: string];
  summary: (item: T) => { image?: string; text?: string };
  children: (item: T, set: (patch: Partial<T>) => void) => ReactNode;
}) {
  const [open, setOpen] = useState(value.length === 1 ? 0 : -1);
  const set = (i: number) => (patch: Partial<T>) => onChange(value.map((x, n) => (n === i ? { ...x, ...patch } : x)));
  // L'entrée dépliée le reste quand elle change de place.
  const move = (i: number, by: number) => {
    const next = moveItem(value, i, by);
    if (next === value) return;
    setOpen(i + by);
    onChange(next);
  };
  return (
    <>
      {value.map((item, i) => {
        const { image, text } = summary(item);
        const [up, down] = moveLabels(i + 1);
        return (
          // <summary> plutôt qu'un bouton : on peut déplier même en lecture seule.
          <details key={i} className="item fold" open={i === open} onToggle={(e) => { if (e.currentTarget.open && i === open) e.currentTarget.scrollIntoView({ block: 'nearest' }); }}>
            <summary onClick={(e) => { e.preventDefault(); setOpen(i === open ? -1 : i); }}>
              {image && <img src={image} alt="" />}
              <strong>{label} {i + 1}</strong>
              <span>{text}</span>
            </summary>
            {i === open && (
              <>
                {children(item, set(i))}
                <div className="row">
                  <Button icon={<ArrowUp size={14} />} aria-label={up} onClick={() => move(i, -1)} />
                  <Button icon={<ArrowDown size={14} />} aria-label={down} onClick={() => move(i, 1)} />
                  <Button icon={<Trash2 size={14} />} onClick={() => { setOpen(-1); onChange(value.filter((_, n) => n !== i)); }}>{tr('Retirer')}</Button>
                </div>
              </>
            )}
          </details>
        );
      })}
      <Button icon={<Plus size={14} />} onClick={() => { setOpen(value.length); onChange([...value, create()]); }}>{add}</Button>
    </>
  );
}

function ImagesField({ value, onChange }: { value: ImageItem[]; onChange: (v: ImageItem[]) => void }) {
  return (
    <div className="stack">
      <FoldList value={value} onChange={onChange} create={() => ({ src: '', alt: '', caption: '', href: '' })} label={tr('Image')} add={tr('Ajouter une image')}
        moveLabels={() => [tr('Monter l\'image'), tr('Descendre l\'image')]}
        summary={(img) => ({ image: img.src, text: img.alt || img.caption || img.src.split('/').pop() })}>
        {(img, set) => (
          <>
            <ImageInput label={tr('Fichier')} value={img.src} onChange={(src) => set({ src })} />
            <TextField label={tr('Description de l’image')} value={img.alt} help={tr('Décrit l\'image aux personnes qui ne la voient pas.')} onChange={(alt) => set({ alt })} />
            <TextField label={tr('Légende')} value={img.caption} onChange={(caption) => set({ caption })} />
            <LinkInput label={tr('Lien')} value={img.href} onChange={(href) => set({ href })} />
          </>
        )}
      </FoldList>
    </div>
  );
}

type Item = Record<string, string>;

/** Champ texte avec insertion de variable, au curseur ou à la fin si le champ n'a pas été visité. */
function VarInput({ label, help, value, rows, readOnly, onChange }: { label: string; help?: string; value: string; rows?: number; readOnly?: boolean; onChange: (v: string) => void }) {
  const cursor = useRef<[number, number] | null>(null);
  const props = {
    value,
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(e.target.value),
    onSelect: (e: SyntheticEvent<HTMLInputElement | HTMLTextAreaElement>) => { cursor.current = [e.currentTarget.selectionStart ?? 0, e.currentTarget.selectionEnd ?? 0]; },
  };
  const insert = (text: string) => {
    const [start, end] = cursor.current ?? [value.length, value.length];
    cursor.current = [start + text.length, start + text.length];
    onChange(value.slice(0, start) + text + value.slice(end));
  };
  return (
    <Field label={label} help={help}>
      {(id) => (
        <div className="var-input">
          {rows ? <textarea id={id} rows={rows} {...props} /> : <input id={id} {...props} />}
          {!readOnly && <VariableSelect onInsert={insert} />}
        </div>
      )}
    </Field>
  );
}

function ItemInput({ f, value, onChange }: { f: ItemField; value: string; onChange: (v: string) => void }) {
  switch (f.kind) {
    case 'text': return <VarInput label={f.label} value={value} onChange={onChange} />;
    case 'textarea': return <VarInput label={f.label} rows={3} value={value} onChange={onChange} />;
    case 'richtext': return <Field label={f.label}>{() => <RichText variables label={f.label} value={value} onChange={onChange} />}</Field>;
    case 'image': return <ImageInput label={f.label} value={value} onChange={onChange} />;
    case 'link': return <LinkInput label={f.label} value={value} onChange={onChange} />;
    case 'select': return <SelectField label={f.label} value={value} options={f.options} onChange={onChange} />;
    case 'file': return <FileInput label={f.label} value={value} onChange={onChange} />;
    case 'date':
    case 'time': return <TextField type={f.kind} label={f.label} value={value} onChange={onChange} />;
  }
}

/** Le titre de l'entrée : son premier champ texte rempli, sinon le nom de son fichier. */
function itemSummary(fields: ItemField[], item: Item) {
  const first = (...kinds: ItemField['kind'][]) => fields.filter((f) => kinds.includes(f.kind)).map((f) => item[f.key]).find(Boolean);
  return { image: first('image'), text: first('text', 'textarea') ?? first('file', 'image')?.split('/').pop() };
}

function ItemsField({ f, value, onChange }: { f: Extract<BlockField, { kind: 'items' }>; value: Item[]; onChange: (v: Item[]) => void }) {
  const name = f.itemLabel.toLowerCase();
  return (
    <div className="stack">
      {f.help && <p className="hint">{f.help}</p>}
      <FoldList value={value} onChange={onChange} create={(): Item => ({ ...f.empty, ...(f.idKey && { [f.idKey]: newId() }) })} label={f.itemLabel} add={`${tr('Ajouter :')} ${name}`}
        moveLabels={(n) => [tr('Monter : {name} {n}', { name, n }), tr('Descendre : {name} {n}', { name, n })]}
        summary={(item) => itemSummary(f.fields, item)}>
        {(item, set) => f.fields.map((sub) => <ItemInput key={sub.key} f={sub} value={item[sub.key] ?? ''} onChange={(v) => set({ [sub.key]: v })} />)}
      </FoldList>
    </div>
  );
}

function PropField({ f, value, onChange, blockId, readOnly }: { f: BlockField; value: unknown; onChange: (v: unknown) => void; blockId: string; readOnly?: boolean }) {
  const menus = useApi<Menu[]>('menus', f.kind === 'menu');
  const forms = useApi<Form[]>('forms', f.kind === 'form');
  const polls = useApi<Poll[]>('polls', f.kind === 'poll');
  const categories = useApi<Category[]>('categories', f.kind === 'category');
  const activities = useApi<Activity[]>('activities', f.kind === 'activity' || f.kind === 'activityCategory');
  const text = String(value ?? '');
  const named = (list?: { _id: string; name: string }[]) => [{ value: '', label: tr('Aucun') }, ...(list ?? []).map((m) => ({ value: m._id, label: m.name }))];
  switch (f.kind) {
    case 'text': return <VarInput key={blockId} label={f.label} help={f.help} readOnly={readOnly} value={text} onChange={onChange} />;
    case 'textarea': return <VarInput key={blockId} label={f.label} help={f.help} rows={2} readOnly={readOnly} value={text} onChange={onChange} />;
    case 'richtext': return <Field label={f.label} help={f.help}>{() => <RichText key={blockId} variables images readOnly={readOnly} label={f.label} value={text} onChange={onChange} />}</Field>;
    case 'number': return <NumberField label={f.label} help={f.help} min={f.min} max={f.max} value={Number(value)} onChange={onChange} />;
    case 'toggle': return <Toggle label={f.label} checked={Boolean(value)} onChange={onChange} />;
    case 'select': return <SelectField label={f.label} help={f.help} value={text} options={f.options} onChange={onChange} />;
    case 'image': return <ImageInput label={f.label} value={text} onChange={onChange} />;
    case 'images': return <ImagesField value={(value as ImageItem[]) ?? []} onChange={onChange} />;
    case 'items': return <ItemsField f={f} value={(value as Item[]) ?? []} onChange={onChange} />;
    case 'link': return <LinkInput label={f.label} value={text} onChange={onChange} />;
    case 'date': return <TextField type="date" label={f.label} help={f.help} value={text} onChange={onChange} />;
    case 'color': return <ColorInput label={f.label} value={text} onChange={onChange} />;
    case 'menu': return <SelectField label={f.label} value={text} options={named(menus.data?.filter((m) => !m.translationOf))} onChange={onChange} />;
    case 'form': return <SelectField label={f.label} value={text} options={named(forms.data)} onChange={onChange} />;
    case 'poll': return <SelectField label={f.label} value={text} options={named(polls.data)} onChange={onChange} />;
    case 'activity': {
      const options = (activities.data ?? []).filter((a) => !a.google?.removed).map((a) => ({ value: a._id, label: `${a.title} · ${formatDate(a.date, locale)}` }));
      return <SelectField label={f.label} help={f.help} value={text} options={[{ value: '', label: tr('Aucun') }, ...options]} onChange={onChange} />;
    }
    case 'activityCategory': {
      const names = [...new Set([text, ...(activities.data ?? []).map((a) => a.category ?? '')])].filter(Boolean).sort((a, b) => a.localeCompare(b));
      return <SelectField label={f.label} help={f.help} value={text} options={[{ value: '', label: tr('Toutes') }, ...names.map((n) => ({ value: n, label: n }))]} onChange={onChange} />;
    }
    case 'category': {
      const options = categoryTree(categories.data ?? []).map(({ category, depth }) => ({ value: category._id, label: `${depth ? '— ' : ''}${category.name}` }));
      // Les blocs enregistrés avant les identifiants désignent la catégorie par son nom.
      const value = categories.data?.find((c) => c.name === text)?._id ?? text;
      return <SelectField label={f.label} value={value} options={[{ value: '', label: tr('Toutes') }, ...options]} onChange={onChange} />;
    }
  }
}

export function PropFields({ def, props, blockId, readOnly, onChange }: { def: BlockDefinition; props: Record<string, unknown>; blockId: string; readOnly?: boolean; onChange: (key: string, value: unknown) => void }) {
  const all = { ...def.defaults, ...props };
  return def.fields.filter((f) => !f.when || all[f.when.key] === f.when.is).map((f) => <PropField key={`${blockId}-${f.key}`} blockId={blockId} readOnly={readOnly} f={f} value={all[f.key]} onChange={(v) => onChange(f.key, v)} />);
}
