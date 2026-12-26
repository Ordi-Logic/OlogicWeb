import { useContext } from 'react';
import { isSafeHref } from '@ologic/shared';
import { useApi, type PageSummary } from '../api';
import { Field } from '../ui';
import { DocLang } from './Translations';
import { tr } from '../i18n';

export function LinkInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const pages = useApi<PageSummary[]>('pages');
  const lang = useContext(DocLang);
  const list = pages.data?.filter((p) => p.kind === 'page') ?? [];
  // Dans une traduction, les liens proposés visent la même langue; une page non traduite garde son adresse.
  const choices = list.filter((p) => !p.translationOf).map((p) => {
    const t = lang ? list.find((x) => x.translationOf === p._id && x.lang === lang) : undefined;
    return { id: p._id, title: (t ?? p).title, href: t ? `/${lang}/${t.slug}` : `/${p.slug}` };
  });
  return (
    <Field label={label} error={isSafeHref(value) ? undefined : tr('Commencez par /, #, https:// ou mailto:')}>
      {(id) => (
        <>
          <input id={id} list={`${id}-pages`} value={value} placeholder="/contact ou https://…" onChange={(e) => onChange(e.target.value)} />
          <datalist id={`${id}-pages`}>{choices.map((p) => <option key={p.id} value={p.href}>{p.title}</option>)}</datalist>
        </>
      )}
    </Field>
  );
}
