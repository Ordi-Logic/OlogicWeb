import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { categoryTree, type Category, type Post } from '@ologic/shared';
import { api, useAction, useApi, useCan } from '../api';
import { Button, confirmAction, Empty, Loader, PageHead, SelectField, showError, TextField, toast } from '../ui';

function CategoryForm({ category, all, count, canEdit }: { category: Category; all: Category[]; count: number; canEdit: boolean }) {
  const [d, setD] = useState(category);
  const save = useAction((c: Category) => api.put<Category>(`/api/categories/${c._id}`, c), 'categories', 'editor');
  const remove = useAction((id: string) => api.del(`/api/categories/${id}`), 'categories', 'posts', 'editor');
  const hasChildren = all.some((c) => c.parentId === category._id);
  const parents = all.filter((c) => !c.parentId && c._id !== category._id);
  return (
    <section className={category.parentId ? 'card category sub' : 'card category'} aria-label={category.name}>
      <fieldset className="plain" disabled={!canEdit}>
        <div className="category-row">
          <TextField label="Nom" value={d.name} onChange={(name) => setD({ ...d, name })} />
          <TextField label="Adresse" value={d.slug} help="Sous /categories/" onChange={(slug) => setD({ ...d, slug })} />
          <SelectField label="Catégorie parente" value={d.parentId} options={[{ value: '', label: 'Aucune' }, ...(hasChildren ? [] : parents.map((c) => ({ value: c._id, label: c.name })))]} help={hasChildren ? 'Elle a des sous-catégories.' : undefined} onChange={(parentId) => setD({ ...d, parentId })} />
        </div>
        <TextField label="Description" value={d.description} help="Affichée en tête de la page de la catégorie." onChange={(description) => setD({ ...d, description })} />
        <div className="row spread">
          <small>{count === 1 ? '1 article' : `${count} articles`} · <a href={`/categories/${category.slug}`} target="_blank" rel="noreferrer">Voir la page</a></small>
          {canEdit && (
            <div className="row">
              <Button variant="ghost" icon={<Trash2 size={15} />} aria-label={`Supprimer ${category.name}`} onClick={async () => { if (await confirmAction({ title: `Supprimer « ${category.name} »?`, text: 'Les articles sont conservés, sans cette catégorie. Les sous-catégories deviennent des catégories principales.', action: 'Supprimer', danger: true })) remove.mutate(category._id, { onError: showError }); }}>Supprimer</Button>
              <Button variant="primary" busy={save.isPending} disabled={!d.name.trim() || JSON.stringify(d) === JSON.stringify(category)} onClick={() => save.mutate(d, { onSuccess: () => toast('Catégorie enregistrée'), onError: showError })}>Enregistrer</Button>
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
  const canEdit = useCan('ecriture');
  const [name, setName] = useState('');
  const create = useAction((n: string) => api.post('/api/categories', { name: n }), 'categories', 'editor');
  const add = () => create.mutate(name.trim(), { onSuccess: () => setName(''), onError: showError });
  return (
    <>
      <PageHead title="Catégories" intro="Elles classent les articles et peuvent servir d'éléments de menu." />
      {canEdit && (
        <form className="row add-row" onSubmit={(e) => { e.preventDefault(); if (name.trim()) add(); }}>
          <input aria-label="Nom de la nouvelle catégorie" placeholder="Nom de la nouvelle catégorie" value={name} onChange={(e) => setName(e.target.value)} />
          <button type="submit" className="btn btn-primary" disabled={!name.trim() || create.isPending}><Plus size={16} />Ajouter</button>
        </form>
      )}
      <Loader query={categories}>
        {() => !categories.data!.length ? <Empty>Aucune catégorie.</Empty> : categoryTree(categories.data!).map(({ category }) => (
          <CategoryForm key={category._id + category.updatedAt + category.parentId} category={category} all={categories.data!} count={posts.filter((p) => p.categories.includes(category._id)).length} canEdit={canEdit} />
        ))}
      </Loader>
    </>
  );
}
