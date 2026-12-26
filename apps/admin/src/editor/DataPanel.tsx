import { Plus, Trash2 } from 'lucide-react';
import { getBlock } from '../catalog';
import { FIELD_PATH_RE, FILTER_OPS, type Binding, type Block, type ContentType, type DataSource } from '@ologic/shared';
import { useApi } from '../api';
import { Button, Empty, NumberField, SelectField, TextField, Toggle } from '../ui';
import { tr } from '../i18n';

const OPS: Record<(typeof FILTER_OPS)[number], string> = { eq: tr('égal à'), ne: tr('différent de'), contains: 'contient', gt: tr('plus grand que'), lt: tr('plus petit que') };

interface Column { label: string; filter: boolean }

export function DataPanel({ block, error, onChange, onProp }: { block: Block; error?: string; onChange: (b: Binding | null) => void; onProp: (key: string, value: unknown) => void }) {
  const def = getBlock(block.type);
  const types = useApi<ContentType[]>('contentTypes');
  const sources = useApi<DataSource[]>('dataSources');
  const b = block.binding;
  const apiFields = useApi<string[]>(`data/fields/${b?.sourceId}`, b?.kind === 'api' && !!b.sourceId);
  if (!def?.bindable) return <Empty>{tr('Ce bloc ne peut pas être relié à des données.')}</Empty>;

  const options = [
    { value: '', label: tr('Aucune') },
    ...(types.data ?? []).map((t) => ({ value: `collection:${t._id}`, label: tr('Collection : {name}', { name: t.name }) })),
    ...(sources.data ?? []).map((s) => ({ value: `api:${s._id}`, label: tr('API : {name}', { name: s.name }) })),
  ];
  const fields = b?.kind === 'api' ? (apiFields.data ?? []).map((f) => ({ value: f, label: f })) : (types.data?.find((t) => t._id === b?.sourceId)?.fields ?? []).map((f) => ({ value: f.key, label: f.label }));
  const usable = fields.filter((f) => FIELD_PATH_RE.test(f.value));
  const set = (patch: Partial<Binding>) => b && onChange({ ...b, ...patch });

  // Une colonne de plus que la dernière utilisée, pour en ajouter.
  const slots = def.tableColumns ?? 0;
  const columns = (block.props.columns ?? []) as Column[];
  const used = Math.max(0, ...Array.from({ length: slots }, (_, i) => (b?.map[`c${i + 1}`] ? i + 1 : 0)));
  const shown = Math.min(slots, used + 1);
  const column = (i: number): Column => columns[i] ?? { label: '', filter: false };
  const setColumn = (i: number, patch: Partial<Column>) => onProp('columns', Array.from({ length: Math.max(columns.length, i + 1) }, (_, n) => (n === i ? { ...column(n), ...patch } : column(n))));
  const pickColumn = (i: number, field: string) => {
    const nameOf = (value?: string) => fields.find((f) => f.value === value)?.label ?? '';
    const key = `c${i + 1}`;
    // Un en-tête saisi à la main est conservé; celui repris du champ suit le champ.
    if (!column(i).label || column(i).label === nameOf(b?.map[key])) setColumn(i, { label: nameOf(field) });
    set({ map: { ...b!.map, [key]: field } });
  };

  return (
    <>
      <SelectField label={tr('Source')} value={b ? `${b.kind}:${b.sourceId}` : ''} options={options} help={options.length === 1 ? tr('Créez une collection ou une source d’API dans la section Données.') : undefined}
        onChange={(v) => {
          const [kind, sourceId] = v.split(':');
          if (slots) onProp('columns', []);
          onChange(v ? { kind: kind as Binding['kind'], sourceId, filters: [], sort: null, limit: def.bindsList ? (def.defaultLimit ?? 12) : 1, map: {} } : null);
        }} />
      {(error || apiFields.error) && <p className="error" role="alert">{error ?? apiFields.error?.message}</p>}
      {b && (
        <>
          {slots > 0 && (
            <>
              <h3>{tr('Colonnes')}</h3>
              {Array.from({ length: shown }, (_, i) => (
                <fieldset key={i} className="item">
                  <legend>{tr('Colonne')} {i + 1}</legend>
                  <SelectField label={tr('Champ')} value={b.map[`c${i + 1}`] ?? ''} options={[{ value: '', label: tr('Ne pas afficher') }, ...usable]} onChange={(v) => pickColumn(i, v)} />
                  {b.map[`c${i + 1}`] && <TextField label={tr('En-tête')} value={column(i).label} onChange={(label) => setColumn(i, { label })} />}
                  {b.map[`c${i + 1}`] && <Toggle label={tr('Filtre pour les visiteurs')} checked={column(i).filter} onChange={(filter) => setColumn(i, { filter })} />}
                </fieldset>
              ))}
            </>
          )}
          <h3>{tr('Correspondance des champs')}</h3>
          {def.bindable.filter((p) => !slots || !/^c\d+$/.test(p.key)).map((p) => <SelectField key={p.key} label={p.label} value={b.map[p.key] ?? ''} options={[{ value: '', label: def.bindsList ? tr('Ne pas afficher') : tr('Garder la valeur du bloc') }, ...usable]} onChange={(v) => set({ map: { ...b.map, [p.key]: v } })} />)}
          <h3>{tr('Tri et filtres')}</h3>
          <div className="two">
            <SelectField label={tr('Trier par')} value={b.sort?.field ?? ''} options={[{ value: '', label: tr('Ordre de la source') }, ...usable]} onChange={(field) => set({ sort: field ? { field, dir: b.sort?.dir ?? 'asc' } : null })} />
            <SelectField label={tr('Ordre')} disabled={!b.sort} value={b.sort?.dir ?? 'asc'} options={[{ value: 'asc', label: tr('Croissant') }, { value: 'desc', label: tr('Décroissant') }]} onChange={(dir) => b.sort && set({ sort: { ...b.sort, dir: dir as 'asc' } })} />
          </div>
          {b.filters.map((f, i) => {
            const patch = (x: Partial<typeof f>) => set({ filters: b.filters.map((y, n) => (n === i ? { ...y, ...x } : y)) });
            return (
              <fieldset key={i} className="item">
                <legend>{tr('Filtre')} {i + 1}</legend>
                <SelectField label={tr('Champ')} value={f.field} options={usable} onChange={(field) => patch({ field })} />
                <SelectField label={tr('Condition')} value={f.op} options={FILTER_OPS.map((o) => ({ value: o, label: OPS[o] }))} onChange={(op) => patch({ op: op as typeof f.op })} />
                <TextField label={tr('Valeur')} value={f.value} onChange={(value) => patch({ value })} />
                <Button icon={<Trash2 size={14} />} onClick={() => set({ filters: b.filters.filter((_, n) => n !== i) })}>{tr('Retirer')}</Button>
              </fieldset>
            );
          })}
          <Button icon={<Plus size={14} />} disabled={!usable.length} onClick={() => set({ filters: [...b.filters, { field: usable[0].value, op: 'eq', value: '' }] })}>{tr('Ajouter un filtre')}</Button>
          {def.bindsList ? <NumberField label={tr('Nombre maximal d\'éléments')} min={1} max={def.maxLimit ?? 100} value={b.limit} onChange={(limit) => set({ limit })} /> : <p className="hint">{tr('Ce bloc affiche le premier élément trouvé.')}</p>}
        </>
      )}
    </>
  );
}
