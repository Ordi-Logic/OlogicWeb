import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { categoryTree, slugify, type Category, type Post } from '@ologic/shared';
import { api, useAction, useApi, useCan } from '../api';
import { ImageInput } from '../components/MediaPicker';
import { RichText } from '../components/RichText';
import { Button, confirmAction, Empty, fmtDate, Loader, PageHead, showError, TextArea, TextField, toast } from '../ui';

export function Posts() {
  const posts = useApi<Post[]>('posts');
  const categories = useApi<Category[]>('categories').data ?? [];
  const canEdit = useCan('ecriture');
  const remove = useAction((id: string) => api.del(`/api/posts/${id}`), 'posts');
  return (
    <>
      <PageHead title="Articles">{canEdit && <Link className="btn btn-primary" to="/articles/nouveau"><Plus size={16} />Nouvel article</Link>}</PageHead>
      <Loader query={posts}>
        {() => !posts.data!.length ? <Empty>Aucun article. Écrivez le premier, puis affichez-le avec un bloc Articles.</Empty> : (
          <table>
            <thead><tr><th>Titre</th><th>Catégories</th><th>État</th><th>Publication</th><th><span className="sr">Actions</span></th></tr></thead>
            <tbody>
              {posts.data!.map((p) => (
                <tr key={p._id}>
                  <td><Link to={`/articles/${p._id}`}>{p.title}</Link></td>
                  <td>{categories.filter((c) => p.categories.includes(c._id)).map((c) => c.name).join(', ')}</td>
                  <td>{p.status === 'published' ? <span className="tag tag-ok">Publié</span> : <span className="tag">Brouillon</span>}</td>
                  <td>{fmtDate(p.publishedAt)}</td>
                  <td className="row-actions">{canEdit && <Button variant="ghost" icon={<Trash2 size={16} />} aria-label={`Supprimer ${p.title}`} title="Supprimer" onClick={async () => { if (await confirmAction({ title: `Supprimer « ${p.title} »?`, text: "L'article sera supprimé définitivement.", action: 'Supprimer', danger: true })) remove.mutate(p._id, { onError: showError }); }} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Loader>
    </>
  );
}

type Draft = Pick<Post, 'title' | 'slug' | 'excerpt' | 'cover' | 'categories' | 'html' | 'author' | 'status' | 'publishedAt'>;
const BLANK: Draft = { title: '', slug: '', excerpt: '', cover: '', categories: [], html: '', author: '', status: 'draft', publishedAt: null };

function CategoryPicker({ value, canEdit, onChange }: { value: string[]; canEdit: boolean; onChange: (v: string[]) => void }) {
  const categories = useApi<Category[]>('categories');
  const [name, setName] = useState('');
  const create = useAction((n: string) => api.post<Category>('/api/categories', { name: n }), 'categories', 'editor');
  const add = () => name.trim() && create.mutate(name.trim(), { onSuccess: (c) => { onChange([...value, c._id]); setName(''); }, onError: showError });
  return (
    <fieldset className="field checklist">
      <legend>Catégories</legend>
      {categoryTree(categories.data ?? []).map(({ category: c, depth }) => (
        <label key={c._id} className={depth ? 'toggle sub' : 'toggle'}>
          <input type="checkbox" checked={value.includes(c._id)} onChange={(e) => onChange(e.target.checked ? [...value, c._id] : value.filter((id) => id !== c._id))} />
          {c.name}
        </label>
      ))}
      {canEdit && (
        <div className="row">
          <input aria-label="Nouvelle catégorie" placeholder="Nouvelle catégorie" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} />
          <Button busy={create.isPending} disabled={!name.trim()} onClick={add}>Ajouter</Button>
        </div>
      )}
    </fieldset>
  );
}

export function PostEditor() {
  const id = useParams().id!;
  const isNew = id === 'nouveau';
  const post = useApi<Post>(`posts/${id}`, !isNew);
  const canEdit = useCan('ecriture');
  const navigate = useNavigate();
  const [d, setD] = useState<Draft | null>(isNew ? BLANK : null);
  useEffect(() => { if (post.data && !d) setD(post.data); }, [post.data, d]);
  const save = useAction((next: Draft) => (isNew ? api.post<Post>('/api/posts', next) : api.put<Post>(`/api/posts/${id}`, next)), 'posts');
  if (!d) return <Loader query={post}>{() => null}</Loader>;
  const set = (patch: Partial<Draft>) => setD({ ...d, ...patch });
  const submit = (status: Post['status']) =>
    save.mutate({ ...d, status, slug: d.slug || slugify(d.title) || 'article' }, { onSuccess: (p) => { setD(p); toast(status === 'published' ? 'Article publié' : 'Brouillon enregistré'); if (isNew) navigate(`/articles/${p._id}`, { replace: true }); }, onError: showError });
  return (
    <>
      <PageHead title={isNew ? 'Nouvel article' : d.title || 'Article'}>
        {d.status === 'published' && !isNew && <a className="btn" href={`/articles/${d.slug}`} target="_blank" rel="noreferrer">Voir</a>}
        {canEdit && <Button busy={save.isPending} disabled={!d.title.trim()} onClick={() => submit('draft')}>{d.status === 'published' ? 'Repasser en brouillon' : 'Enregistrer le brouillon'}</Button>}
        {canEdit && <Button variant="primary" busy={save.isPending} disabled={!d.title.trim()} onClick={() => submit('published')}>{d.status === 'published' ? 'Mettre à jour' : 'Publier'}</Button>}
      </PageHead>
      <fieldset className="plain split" disabled={!canEdit}>
        <div>
          <TextField label="Titre" value={d.title} help="Le titre, le résumé et le texte acceptent les variables, comme {{site}}." onChange={(title) => set({ title })} />
          <div className="field"><label>Texte</label><RichText label="Texte de l'article" images variables readOnly={!canEdit} value={d.html} onChange={(html) => setD((x) => ({ ...x!, html }))} /></div>
        </div>
        <div>
          <TextField label="Adresse" value={d.slug} placeholder={slugify(d.title)} help="Sous /articles/" onChange={(slug) => set({ slug })} />
          <TextArea label="Résumé" value={d.excerpt} onChange={(excerpt) => set({ excerpt })} />
          <CategoryPicker value={d.categories} canEdit={canEdit} onChange={(categories) => setD((x) => ({ ...x!, categories }))} />
          <ImageInput label="Image principale" value={d.cover} onChange={(cover) => set({ cover })} />
          <TextField label="Auteur" value={d.author} onChange={(author) => set({ author })} />
          <TextField label="Date de publication" type="date" value={d.publishedAt?.slice(0, 10) ?? ''} onChange={(v) => set({ publishedAt: v ? new Date(`${v}T12:00:00Z`).toISOString() : null })} />
        </div>
      </fieldset>
    </>
  );
}
