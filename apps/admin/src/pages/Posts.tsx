import { History, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router';
import { categoryTree, dayIn, postPeriod, slugify, type Block, type Category, type Post, type Settings } from '@ologic/shared';
import { api, useAction, useApi, useCan } from '../api';
import { ImageInput } from '../components/MediaPicker';
import { BlockList, postBlocks, postLayout } from '../components/BlockList';
import { Button, confirmAction, Empty, fmtDate, Loader, matches, PageHead, showError, TextArea, TextField, toast, Toggle } from '../ui';
import { DocLang, OtherVersion, useSecondLang } from '../components/Translations';
import { tr, locale } from '../i18n';
import { saveFailed, useDraft, useUnsaved } from '../components/Unsaved';
import { Revisions } from '../components/Revisions';
import { AiAssist } from '../components/AiAssist';

/** `AAAA-MM-JJ` en date lisible; midi évite de changer de jour avec le fuseau. */
const day = (v: string) => new Date(`${v}T12:00:00`).toLocaleDateString(locale, { dateStyle: 'medium' });
const period = ({ startDate, endDate }: Post) =>
  startDate && endDate ? tr('Du {n} au {n2}', { n: day(startDate), n2: day(endDate) }) : startDate ? tr('À partir du {n}', { n: day(startDate) }) : endDate ? tr('Jusqu\'au {n}', { n: day(endDate) }) : '';

/** Le jour courant dans le fuseau du site. */
const useToday = () => dayIn(useApi<Settings>('settings').data?.timeZone ?? '');

function PostState({ post, today }: { post: Post; today: string }) {
  if (post.status !== 'published') return <span className="tag">{tr('Brouillon')}</span>;
  const when = postPeriod(post, today);
  return when === 'avant' ? <span className="tag tag-warn">{tr('Programmé')}</span> : when === 'apres' ? <span className="tag">{tr('Expiré')}</span> : <span className="tag tag-ok">{tr('Publié')}</span>;
}

export function Posts() {
  const today = useToday();
  const posts = useApi<Post[]>('posts');
  const categories = useApi<Category[]>('categories').data ?? [];
  const canEdit = useCan('web');
  const remove = useAction((id: string) => api.del(`/api/posts/${id}`), 'posts');
  const second = useSecondLang();
  const [query, setQuery] = useState('');
  const names = (p: Post) => categories.filter((c) => p.categories.includes(c._id)).map((c) => c.name).join(', ');
  const found = posts.data?.filter((p) => !p.translationOf && matches(query, p.title, names(p))) ?? [];
  return (
    <>
      <PageHead title={tr('Articles')} intro={tr('Vos nouvelles et annonces, datées et classées par catégorie.')}>{canEdit && <Link className="btn btn-primary" to="/articles/nouveau"><Plus size={16} />{tr('Nouvel article')}</Link>}</PageHead>
      <Loader query={posts}>
        {() => !posts.data!.length ? <Empty>{tr('Aucun article. Écrivez le premier, puis affichez-le avec un bloc Articles.')}</Empty> : (
          <>
          <TextField type="search" label={tr('Rechercher un article')} value={query} onChange={setQuery} />
          {!found.length && query && <p className="hint" role="status">{tr('Aucun résultat.')}</p>}
          <table>
            <thead><tr><th>{tr('Titre')}</th><th>{tr('Catégories')}</th><th>{tr('État')}</th><th>{tr('Publication')}</th>{second && <th>{tr('Traduction')}</th>}<th><span className="sr">{tr('Actions')}</span></th></tr></thead>
            <tbody>
              {found.map((p) => (
                <tr key={p._id}>
                  <td><Link to={`/articles/${p._id}`}>{p.title}</Link></td>
                  <td>{names(p)}</td>
                  <td><PostState post={p} today={today} />{period(p) && <div><small>{period(p)}</small></div>}</td>
                  <td>{fmtDate(p.publishedAt)}</td>
                  {second && <td><OtherVersion collection="posts" doc={p} removable /></td>}
                  <td className="row-actions"><Link className="btn" to={`/articles/${p._id}`}><Pencil size={15} />{canEdit ? tr('Modifier') : tr('Ouvrir')}</Link>{canEdit && <Button variant="ghost" icon={<Trash2 size={16} />} aria-label={tr('Supprimer {title}', { title: p.title })} title={tr('Supprimer')} onClick={async () => { if (await confirmAction({ title: tr('Supprimer « {title} »?', { title: p.title }), text: tr('L\'article ira dans la corbeille, d\'où vous pourrez le restaurer pendant 30 jours.'), action: tr('Supprimer'), danger: true })) remove.mutate(p._id, { onError: showError }); }} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </>
        )}
      </Loader>
    </>
  );
}

type Draft = Partial<Pick<Post, '_id' | 'lang' | 'translationOf' | 'updatedAt' | 'commentsClosed'>> & Pick<Post, 'title' | 'slug' | 'excerpt' | 'cover' | 'categories' | 'html' | 'layout' | 'author' | 'status' | 'publishedAt' | 'startDate' | 'endDate'>;
const BLANK: Draft = { title: '', slug: '', excerpt: '', cover: '', categories: [], html: '', layout: { sections: [] }, author: '', status: 'draft', publishedAt: null, startDate: '', endDate: '' };

function CategoryPicker({ value, canEdit, onChange }: { value: string[]; canEdit: boolean; onChange: (v: string[]) => void }) {
  const categories = useApi<Category[]>('categories');
  const [name, setName] = useState('');
  const create = useAction((n: string) => api.post<Category>('/api/categories', { name: n }), 'categories', 'editor');
  const add = () => name.trim() && create.mutate(name.trim(), { onSuccess: (c) => { onChange([...value, c._id]); setName(''); }, onError: showError });
  return (
    <fieldset className="field checklist">
      <legend>{tr('Catégories')}</legend>
      {categoryTree(categories.data ?? []).map(({ category: c, depth }) => (
        <label key={c._id} className={depth ? 'toggle sub' : 'toggle'}>
          <input type="checkbox" checked={value.includes(c._id)} onChange={(e) => onChange(e.target.checked ? [...value, c._id] : value.filter((id) => id !== c._id))} />
          {c.name}
        </label>
      ))}
      {canEdit && (
        <div className="row">
          <input aria-label={tr('Nouvelle catégorie')} placeholder={tr('Nouvelle catégorie')} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} />
          <Button busy={create.isPending} disabled={!name.trim()} onClick={add}>{tr('Ajouter')}</Button>
        </div>
      )}
    </fieldset>
  );
}

type Edited = Draft & { blocks: Block[] };
const toEdited = (p: Draft): Edited => ({ ...p, blocks: postBlocks(p) });

export function PostEditor() {
  const id = useParams().id!;
  const isNew = id === 'nouveau';
  const post = useApi<Post>(`posts/${id}`, !isNew);
  if (isNew) return <PostForm key={id} id={id} source={BLANK} />;
  return <Loader query={post}>{() => <PostForm key={id} id={id} source={post.data!} />}</Loader>;
}

function PostForm({ id, source }: { id: string; source: Draft }) {
  const isNew = id === 'nouveau';
  const canEdit = useCan('web');
  const today = useToday();
  const navigate = useNavigate();
  const client = useQueryClient();
  const settings = useApi<Settings>('settings');
  const { d, setD, dirty, rev, saved, reload, apply } = useDraft<Draft, Edited>(source, toEdited);
  const [versions, setVersions] = useState(false);
  const save = useAction((next: Draft) => (isNew ? api.post<Post>('/api/posts', next) : api.put<Post>(`/api/posts/${id}`, next)), 'posts');
  const set = (patch: Partial<Edited>) => setD((x) => ({ ...x, ...patch }));
  const submit = (status: Post['status'], done?: (p: Post) => void, failed?: () => void, updatedAt = d.updatedAt) => {
    const { blocks, ...post } = d;
    save.mutate({ ...post, updatedAt, status, html: '', layout: postLayout(blocks, d.layout), slug: d.slug || slugify(d.title) || 'article' }, {
      onSuccess: (p) => {
        saved(p, d);
        toast(status === 'published' ? tr('Article publié') : tr('Brouillon enregistré'));
        done?.(p);
        if (!isNew) return;
        release();
        client.setQueryData(['posts', p._id], p);
        navigate(`/articles/${p._id}`, { replace: true });
      },
      onError: (e) => {
        failed?.();
        void saveFailed(e, (stamp) => submit(status, undefined, undefined, stamp), async () => reload(await api.get<Post>(`/api/posts/${id}`)));
      },
    });
  };
  const release = useUnsaved(dirty, () => { if (canEdit && !save.isPending && d.title.trim()) submit(d.status); });
  /** Retirer un article en ligne se confirme : le bouton voisine « Mettre à jour ». */
  const toDraft = async () => {
    if (d.status === 'published' && !(await confirmAction({ title: tr('Retirer l’article du site?'), text: tr('Il repassera en brouillon et les visiteurs ne le verront plus. Vous pourrez le publier de nouveau.'), action: tr('Retirer du site'), danger: true }))) return;
    submit('draft');
  };
  /** La version reprise reste à enregistrer : un article en ligne ne change pas avant « Mettre à jour ». */
  const restore = async (revision: string) => {
    setVersions(false);
    if (dirty && !(await confirmAction({ title: tr('Remplacer la saisie en cours?'), text: tr('Les modifications non enregistrées du titre, du résumé, de l\'image et du texte seront perdues.'), action: tr('Remplacer'), danger: true }))) return;
    try {
      const content = await api.get<Pick<Post, 'title' | 'excerpt' | 'cover' | 'html' | 'layout'>>(`/api/posts/${id}/revisions/${revision}`);
      apply((x) => ({ ...x, ...content, blocks: postBlocks(content) }));
      toast(tr('Version reprise : enregistrez pour la garder'));
    } catch (e) {
      showError(e);
    }
  };
  // L'onglet s'ouvre tout de suite : après l'enregistrement, le navigateur le bloquerait.
  const preview = () => {
    const tab = window.open('', '_blank');
    submit('draft', (p) => { if (tab) tab.location.href = `/api/posts/${p._id}/preview`; }, () => tab?.close());
  };
  return (
    <DocLang value={d.lang}>
      <PageHead title={isNew ? tr('Nouvel article') : d.title || tr('Article')}>
        {d.status === 'published' && !isNew && (postPeriod(source as Post, today) !== 'en-ligne'
          // Hors période, la page publique répond 404 : on montre la version enregistrée.
          ? <a className="btn" href={`/api/posts/${id}/preview`} target="_blank" rel="noreferrer">{tr('Aperçu')}</a>
          : <a className="btn" href={`${d.lang ? `/${d.lang}` : ''}/articles/${d.slug}`} target="_blank" rel="noreferrer">{tr('Voir')}</a>)}
        {d.status === 'draft' && canEdit && <Button disabled={!d.title.trim() || save.isPending} onClick={preview}>{tr('Aperçu')}</Button>}
        {canEdit && <Button busy={save.isPending} disabled={!d.title.trim()} onClick={() => void toDraft()}>{d.status === 'published' ? tr('Repasser en brouillon') : tr('Enregistrer le brouillon')}</Button>}
        {canEdit && <Button variant="primary" busy={save.isPending} disabled={!d.title.trim()} onClick={() => submit('published')}>{d.status === 'published' ? tr('Mettre à jour') : tr('Publier')}</Button>}
        {!isNew && <Button icon={<History size={16} />} onClick={() => setVersions(true)}>{tr('Versions')}</Button>}
        {!isNew && <OtherVersion collection="posts" doc={d} />}
      </PageHead>
      <fieldset key={rev} className="plain split" disabled={!canEdit}>
        <div>
          <TextField label={tr('Titre')} value={d.title} help={tr('Le titre, le résumé et le texte acceptent les variables, comme {{site}}.')} onChange={(title) => set({ title })} />
          <BlockList blocks={d.blocks} canEdit={canEdit} onChange={(fn) => setD((x) => ({ ...x, blocks: fn(x.blocks) }))} />
        </div>
        <div>
          <TextField label={tr('Adresse')} value={d.slug} placeholder={slugify(d.title)} help={d.lang ? tr('Sous /{lang}/articles/', { lang: d.lang }) : tr('Sous /articles/')} onChange={(slug) => set({ slug })} />
          <TextArea label={tr('Résumé')} value={d.excerpt} onChange={(excerpt) => set({ excerpt })} />
          {canEdit && <AiAssist actions={['excerpt']} text={() => `${d.title}\n${JSON.stringify(d.blocks.map((b) => b.props))}`} onResult={({ text }) => set({ excerpt: text ?? '' })} />}
          <CategoryPicker value={d.categories} canEdit={canEdit} onChange={(categories) => set({ categories })} />
          <ImageInput label={tr('Image principale')} value={d.cover} onChange={(cover) => set({ cover })} />
          <TextField label={tr('Auteur')} value={d.author} onChange={(author) => set({ author })} />
          <TextField label={tr('Date de publication')} type="date" value={d.publishedAt?.slice(0, 10) ?? ''} onChange={(v) => set({ publishedAt: v ? new Date(`${v}T12:00:00Z`).toISOString() : null })} />
          <TextField label={tr('Mise en ligne à partir du')} type="date" value={d.startDate ?? ''} help={tr('Facultatif. Une fois publié, l\'article n\'apparaît sur le site qu\'à partir de ce jour.')} onChange={(startDate) => set({ startDate })} />
          <TextField label={tr('Jusqu\'au (inclus)')} type="date" value={d.endDate ?? ''} min={d.startDate || undefined} help={tr('Facultatif. Le lendemain, l\'article est retiré du site.')} onChange={(endDate) => set({ endDate })} />
          {(settings.data?.comments ?? 'off') !== 'off' && <Toggle label={tr('Fermer les commentaires')} checked={Boolean(d.commentsClosed)} onChange={(commentsClosed) => set({ commentsClosed })} />}
        </div>
      </fieldset>
      {versions && <Revisions url={`posts/${id}/revisions`} action={tr('Reprendre')} onClose={() => setVersions(false)} onRestore={restore} />}
    </DocLang>
  );
}
