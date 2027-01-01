import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { categoryTree, LANG_NAMES, type Category, type Post } from '@ologic/shared';
import { api, useAction, useApi, useCan } from '../api';
import { Button, confirmAction, Empty, Loader, PageHead, SelectField, showError, TextField, toast } from '../ui';
import { useSecondLang } from '../components/Translations';
import { tr } from '../i18n';
import { saveFailed, useDraft, useUnsaved } from '../components/Unsaved';

function CategoryForm({ category, all, count, canEdit }: { category: Category; all: Category[]; count: number; canEdit: boolean }) {
  const { d, setD, dirty, rev, saved, reload } = useDraft(category);
  // Le message part de la mutation : changer de catégorie parente remonte le formulaire.
  const save = useAction((c: Category) => api.put<Category>(`/api/categories/${c._id}`, c).then((r) => { toast(tr('Catégorie enregistrée')); return r; }), 'categories', 'editor');
  const remove = useAction((id: string) => api.del(`/api/categories/${id}`), 'categories', 'posts', 'editor');
  const submit = (updatedAt = d.updatedAt) => {
    if (!canEdit || save.isPending || !d.name.trim()) return;
    save.mutate({ ...d, updatedAt }, { onSuccess: (c) => saved(c, d), onError: (e) => void saveFailed(e, submit, async () => reload(await api.get<Category>(`/api/categories/${category._id}`))) });
  };
  useUnsaved(dirty, () => submit());
  const hasChildren = all.some((c) => c.parentId === category._id);
  const second = useSecondLang();
  const own = (second && d.translations?.[second]) || { name: '', description: '' };
  const translate = (patch: Partial<typeof own>) => setD({ ...d, translations: { ...d.translations, [second!]: { ...own, ...patch } } });
  const parents = all.filter((c) => !c.parentId && c._id !== category._id);
  return (
    <section className={category.parentId ? 'card category sub' : 'card category'} aria-label={category.name}>
      <fieldset key={rev} className="plain" disabled={!canEdit}>
        <div className="category-row">
          <TextField label={tr('Nom')} value={d.name} onChange={(name) => setD({ ...d, name })} />
          <TextField label={tr('Adresse')} value={d.slug} help={tr('Sous /categories/')} onChange={(slug) => setD({ ...d, slug })} />
          <SelectField label={tr('Catégorie parente')} value={d.parentId} options={[{ value: '', label: tr('Aucune') }, ...(hasChildren ? [] : parents.map((c) => ({ value: c._id, label: c.name })))]} help={hasChildren ? tr('Elle a des sous-catégories.') : undefined} onChange={(parentId) => setD({ ...d, parentId })} />
        </div>
        <TextField label={tr('Description')} value={d.description} help={tr('Affichée en tête de la page de la catégorie.')} onChange={(description) => setD({ ...d, description })} />
        {second && (
          <div className="category-row">
            <TextField label={tr('Nom ({lang})', { lang: LANG_NAMES[second] })} value={own.name} placeholder={d.name} onChange={(name) => translate({ name })} />
            <TextField label={tr('Description ({lang})', { lang: LANG_NAMES[second] })} value={own.description} onChange={(description) => translate({ description })} />
          </div>
        )}
        <div className="row spread">
          <small>{count === 1 ? tr('1 article') : tr('{count} articles', { count })} · <a href={`/categories/${category.slug}`} target="_blank" rel="noreferrer">{tr('Voir la page')}</a></small>
          {canEdit && (
            <div className="row">
              <Button variant="ghost" icon={<Trash2 size={15} />} aria-label={tr('Supprimer {name}', { name: category.name })} onClick={async () => { if (await confirmAction({ title: tr('Supprimer « {name} »?', { name: category.name }), text: tr('Les articles sont conservés, sans cette catégorie. Les sous-catégories deviennent des catégories principales.'), action: tr('Supprimer'), danger: true })) remove.mutate(category._id, { onError: showError }); }}>{tr('Supprimer')}</Button>
              <Button variant="primary" busy={save.isPending} disabled={!d.name.trim() || !dirty} onClick={() => submit()}>{tr('Enregistrer')}</Button>
            </div>
          )}
        </div>
      </fieldset>
    </section>
  );
}

export function Categories() {
  const categories = useApi<Category[]>('categories');
  const posts = useApi<Post[]>('posts').data ?? [];
  const canEdit = useCan('web');
  const [name, setName] = useState('');
  const create = useAction((n: string) => api.post('/api/categories', { name: n }), 'categories', 'editor');
  const add = () => create.mutate(name.trim(), { onSuccess: () => setName(''), onError: showError });
  return (
    <>
      <PageHead title={tr('Catégories')} intro={tr('Elles classent les articles et peuvent servir d\'éléments de menu.')} />
      {canEdit && (
        <form className="row add-row" onSubmit={(e) => { e.preventDefault(); if (name.trim()) add(); }}>
          <input aria-label={tr('Nom de la nouvelle catégorie')} placeholder={tr('Nom de la nouvelle catégorie')} value={name} onChange={(e) => setName(e.target.value)} />
          <button type="submit" className="btn btn-primary" disabled={!name.trim() || create.isPending}><Plus size={16} />{tr('Ajouter')}</button>
        </form>
      )}
      <Loader query={categories}>
        {() => !categories.data!.length ? <Empty>{tr('Aucune catégorie.')}</Empty> : categoryTree(categories.data!).map(({ category }) => (
          <CategoryForm key={category._id + category.parentId} category={category} all={categories.data!} count={posts.filter((p) => p.categories.includes(category._id)).length} canEdit={canEdit} />
        ))}
      </Loader>
    </>
  );
}
