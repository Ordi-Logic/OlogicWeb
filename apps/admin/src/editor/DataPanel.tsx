import { Plus, Trash2 } from 'lucide-react';
import { getBlock } from '@ologic/blocks';
import { FIELD_PATH_RE, FILTER_OPS, type Binding, type Block, type ContentType, type DataSource } from '@ologic/shared';
import { useApi } from '../api';
import { Button, Empty, NumberField, SelectField, TextField } from '../ui';

const OPS: Record<(typeof FILTER_OPS)[number], string> = { eq: 'égal à', ne: 'différent de', contains: 'contient', gt: 'plus grand que', lt: 'plus petit que' };

export function DataPanel({ block, error, onChange }: { block: Block; error?: string; onChange: (b: Binding | null) => void }) {
  const def = getBlock(block.type);
  const types = useApi<ContentType[]>('contentTypes');
  const sources = useApi<DataSource[]>('dataSources');
  const b = block.binding;
  const apiFields = useApi<string[]>(`data/fields/${b?.sourceId}`, b?.kind === 'api' && !!b.sourceId);
  if (!def?.bindable) return <Empty>Ce bloc ne peut pas être relié à des données.</Empty>;

  const options = [
    { value: '', label: 'Aucune' },
    ...(types.data ?? []).map((t) => ({ value: `collection:${t._id}`, label: `Collection : ${t.name}` })),
    ...(sources.data ?? []).map((s) => ({ value: `api:${s._id}`, label: `API : ${s.name}` })),
  ];
  const fields = b?.kind === 'api' ? (apiFields.data ?? []).map((f) => ({ value: f, label: f })) : (types.data?.find((t) => t._id === b?.sourceId)?.fields ?? []).map((f) => ({ value: f.key, label: f.label }));
  const usable = fields.filter((f) => FIELD_PATH_RE.test(f.value));
  const set = (patch: Partial<Binding>) => b && onChange({ ...b, ...patch });

  return (
    <>
      <SelectField label="Source" value={b ? `${b.kind}:${b.sourceId}` : ''} options={options} help={options.length === 1 ? 'Créez une collection ou une source d’API dans la section Données.' : undefined}
        onChange={(v) => {
          const [kind, sourceId] = v.split(':');
          onChange(v ? { kind: kind as Binding['kind'], sourceId, filters: [], sort: null, limit: def.bindsList ? 12 : 1, map: {} } : null);
        }} />
      {(error || apiFields.error) && <p className="error" role="alert">{error ?? apiFields.error?.message}</p>}
      {b && (
        <>
          <h3>Correspondance des champs</h3>
          {def.bindable.map((p) => <SelectField key={p.key} label={p.label} value={b.map[p.key] ?? ''} options={[{ value: '', label: def.bindsList ? 'Ne pas afficher' : 'Garder la valeur du bloc' }, ...usable]} onChange={(v) => set({ map: { ...b.map, [p.key]: v } })} />)}
          <h3>Tri et filtres</h3>
          <div className="two">
            <SelectField label="Trier par" value={b.sort?.field ?? ''} options={[{ value: '', label: 'Ordre de la source' }, ...usable]} onChange={(field) => set({ sort: field ? { field, dir: b.sort?.dir ?? 'asc' } : null })} />
            <SelectField label="Ordre" disabled={!b.sort} value={b.sort?.dir ?? 'asc'} options={[{ value: 'asc', label: 'Croissant' }, { value: 'desc', label: 'Décroissant' }]} onChange={(dir) => b.sort && set({ sort: { ...b.sort, dir: dir as 'asc' } })} />
          </div>
          {b.filters.map((f, i) => {
            const patch = (x: Partial<typeof f>) => set({ filters: b.filters.map((y, n) => (n === i ? { ...y, ...x } : y)) });
            return (
              <fieldset key={i} className="item">
                <legend>Filtre {i + 1}</legend>
                <SelectField label="Champ" value={f.field} options={usable} onChange={(field) => patch({ field })} />
                <SelectField label="Condition" value={f.op} options={FILTER_OPS.map((o) => ({ value: o, label: OPS[o] }))} onChange={(op) => patch({ op: op as typeof f.op })} />
                <TextField label="Valeur" value={f.value} onChange={(value) => patch({ value })} />
                <Button icon={<Trash2 size={14} />} onClick={() => set({ filters: b.filters.filter((_, n) => n !== i) })}>Retirer</Button>
              </fieldset>
            );
          })}
          <Button icon={<Plus size={14} />} disabled={!usable.length} onClick={() => set({ filters: [...b.filters, { field: usable[0].value, op: 'eq', value: '' }] })}>Ajouter un filtre</Button>
          {def.bindsList ? <NumberField label="Nombre maximal d'éléments" min={1} max={100} value={b.limit} onChange={(limit) => set({ limit })} /> : <p className="hint">Ce bloc affiche le premier élément trouvé.</p>}
        </>
      )}
    </>
  );
}
