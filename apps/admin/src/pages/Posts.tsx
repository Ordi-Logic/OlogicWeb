import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { categoryTree, dayIn, postPeriod, slugify, type Block, type Category, type Post, type Settings } from '@ologic/shared';
import { api, useAction, useApi, useCan } from '../api';
import { ImageInput } from '../components/MediaPicker';
import { BlockList, postBlocks, postLayout } from '../components/BlockList';
import { Button, confirmAction, Empty, fmtDate, Loader, PageHead, showError, TextArea, TextField, toast } from '../ui';

/** `AAAA-MM-JJ` en date lisible; midi évite de changer de jour avec le fuseau. */
const day = (v: string) => new Date(`${v}T12:00:00`).toLocaleDateString('fr', { dateStyle: 'medium' });
const period = ({ startDate, endDate }: Post) =>
  startDate && endDate ? `Du ${day(startDate)} au ${day(endDate)}` : startDate ? `À partir du ${day(startDate)}` : endDate ? `Jusqu'au ${day(endDate)}` : '';

/** Le jour courant dans le fuseau du site. */
const useToday = () => dayIn(useApi<Settings>('settings').data?.timeZone ?? '');

function PostState({ post, today }: { post: Post; today: string }) {
  if (post.status !== 'published') return <span className="tag">Brouillon</span>;
  const when = postPeriod(post, today);
  return when === 'avant' ? <span className="tag tag-warn">Programmé</span> : when === 'apres' ? <span className="tag">Expiré</span> : <span className="tag tag-ok">Publié</span>;
}

export function Posts() {
  const today = useToday();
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
                  <td><PostState post={p} today={today} />{period(p) && <div><small>{period(p)}</small></div>}</td>
                  <td>{fmtDate(p.publishedAt)}</td>
                  <td className="row-actions">{canEdit && <Button variant="ghost" icon={<Trash2 size={16} />} aria-label={`Supprimer ${p.title}`} title="Supprimer" onClick={async () => { if (await confirmAction({ title: `Supprimer « ${p.title} »?`, text: "L'article ira dans la corbeille, d'où vous pourrez le restaurer pendant 30 jours.", action: 'Supprimer', danger: true })) remove.mutate(p._id, { onError: showError }); }} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Loader>
    </>
  );
}

type Draft = Pick<Post, 'title' | 'slug' | 'excerpt' | 'cover' | 'categories' | 'html' | 'layout' | 'author' | 'status' | 'publishedAt' | 'startDate' | 'endDate'>;
const BLANK: Draft = { title: '', slug: '', excerpt: '', cover: '', categories: [], html: '', layout: { sections: [] }, author: '', status: 'draft', publishedAt: null, startDate: '', endDate: '' };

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
  const today = useToday();
  const navigate = useNavigate();
  const [d, setD] = useState<Draft | null>(isNew ? BLANK : null);
  const [blocks, setBlocks] = useState<Block[]>(() => postBlocks(BLANK));
  useEffect(() => { if (post.data && !d) { setD(post.data); setBlocks(postBlocks(post.data)); } }, [post.data, d]);
  const save = useAction((next: Draft) => (isNew ? api.post<Post>('/api/posts', next) : api.put<Post>(`/api/posts/${id}`, next)), 'posts');
  if (!d) return <Loader query={post}>{() => null}</Loader>;
  const set = (patch: Partial<Draft>) => setD({ ...d, ...patch });
  const submit = (status: Post['status'], done?: (p: Post) => void, failed?: () => void) =>
    save.mutate({ ...d, status, html: '', layout: postLayout(blocks, d.layout), slug: d.slug || slugify(d.title) || 'article' }, { onSuccess: (p) => { setD(p); setBlocks(postBlocks(p)); toast(status === 'published' ? 'Article publié' : 'Brouillon enregistré'); done?.(p); if (isNew) navigate(`/articles/${p._id}`, { replace: true }); }, onError: (e) => { failed?.(); showError(e); } });
  // L'onglet s'ouvre tout de suite : après l'enregistrement, le navigateur le bloquerait.
  const preview = () => {
    const tab = window.open('', '_blank');
    submit('draft', (p) => { if (tab) tab.location.href = `/api/posts/${p._id}/preview`; }, () => tab?.close());
  };
  return (
    <>
      <PageHead title={isNew ? 'Nouvel article' : d.title || 'Article'}>
        {d.status === 'published' && !isNew && (post.data && postPeriod(post.data, today) !== 'en-ligne'
          // Hors période, la page publique répond 404 : on montre la version enregistrée.
          ? <a className="btn" href={`/api/posts/${id}/preview`} target="_blank" rel="noreferrer">Aperçu</a>
          : <a className="btn" href={`/articles/${d.slug}`} target="_blank" rel="noreferrer">Voir</a>)}
        {d.status === 'draft' && canEdit && <Button disabled={!d.title.trim() || save.isPending} onClick={preview}>Aperçu</Button>}
        {canEdit && <Button busy={save.isPending} disabled={!d.title.trim()} onClick={() => submit('draft')}>{d.status === 'published' ? 'Repasser en brouillon' : 'Enregistrer le brouillon'}</Button>}
        {canEdit && <Button variant="primary" busy={save.isPending} disabled={!d.title.trim()} onClick={() => submit('published')}>{d.status === 'published' ? 'Mettre à jour' : 'Publier'}</Button>}
      </PageHead>
      <fieldset className="plain split" disabled={!canEdit}>
        <div>
          <TextField label="Titre" value={d.title} help="Le titre, le résumé et le texte acceptent les variables, comme {{site}}." onChange={(title) => set({ title })} />
          <BlockList blocks={blocks} canEdit={canEdit} onChange={(fn) => setBlocks(fn)} />
        </div>
        <div>
          <TextField label="Adresse" value={d.slug} placeholder={slugify(d.title)} help="Sous /articles/" onChange={(slug) => set({ slug })} />
          <TextArea label="Résumé" value={d.excerpt} onChange={(excerpt) => set({ excerpt })} />
          <CategoryPicker value={d.categories} canEdit={canEdit} onChange={(categories) => setD((x) => ({ ...x!, categories }))} />
          <ImageInput label="Image principale" value={d.cover} onChange={(cover) => set({ cover })} />
          <TextField label="Auteur" value={d.author} onChange={(author) => set({ author })} />
          <TextField label="Date de publication" type="date" value={d.publishedAt?.slice(0, 10) ?? ''} onChange={(v) => set({ publishedAt: v ? new Date(`${v}T12:00:00Z`).toISOString() : null })} />
          <TextField label="Mise en ligne à partir du" type="date" value={d.startDate ?? ''} help="Facultatif. Une fois publié, l'article n'apparaît sur le site qu'à partir de ce jour." onChange={(startDate) => set({ startDate })} />
          <TextField label="Jusqu'au (inclus)" type="date" value={d.endDate ?? ''} min={d.startDate || undefined} help="Facultatif. Le lendemain, l'article est retiré du site." onChange={(endDate) => set({ endDate })} />
        </div>
      </fieldset>
    </>
  );
}
