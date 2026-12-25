import { isSafeHref } from '@ologic/shared';
import { useApi, type PageSummary } from '../api';
import { Field } from '../ui';

export function LinkInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const pages = useApi<PageSummary[]>('pages');
  return (
    <Field label={label} error={isSafeHref(value) ? undefined : 'Commencez par /, #, https:// ou mailto:'}>
      {(id) => (
        <>
          <input id={id} list={`${id}-pages`} value={value} placeholder="/contact ou https://…" onChange={(e) => onChange(e.target.value)} />
          <datalist id={`${id}-pages`}>{pages.data?.filter((p) => p.kind === 'page').map((p) => <option key={p._id} value={`/${p.slug}`}>{p.title}</option>)}</datalist>
        </>
      )}
    </Field>
  );
}
