import { CheckCircle2, Circle, ExternalLink, House, Image, ListTree, Newspaper, Palette, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import type { MediaItem, Post, Settings } from '@ologic/shared';
import { useApi, useCan, useUser, type PageSummary } from '../api';
import { Button, PageHead } from '../ui';
import { tr } from '../i18n';
import { local } from '../storage';
import { ShopSetup } from './shop/Setup';

const HIDDEN = 'ol-admin-start-hidden';

function Task({ to, icon: Icon, title, text }: { to: string; icon: LucideIcon; title: string; text: string }) {
  return <Link className="task" to={to}><Icon size={24} aria-hidden="true" /><strong>{title}</strong><span>{text}</span></Link>;
}

/** Les premiers pas, cochés d'après le contenu réel du site. */
function GettingStarted({ settings }: { settings: Settings }) {
  const admin = useCan('admin');
  const pages = useApi<PageSummary[]>('pages');
  const posts = useApi<Post[]>('posts');
  const media = useApi<MediaItem[]>('media');
  const [hidden, setHidden] = useState(() => local.get(HIDDEN) === '1');
  if (hidden || !pages.data || !posts.data || !media.data) return null;
  // Le contenu créé à l'installation n'a pas d'auteur, et son article d'exemple s'appelle « bienvenue ».
  const steps: { to: string; label: string; done: boolean }[] = [
    { to: `/pages/${settings.homePageId}`, label: tr('Personnaliser la page d’accueil'), done: Boolean(pages.data.find((p) => p._id === settings.homePageId)?.updatedBy) },
    { to: '/medias', label: tr('Ajouter vos photos'), done: media.data.length > 0 },
    { to: '/articles/nouveau', label: tr('Écrire votre premier article'), done: posts.data.some((p) => p.slug !== 'bienvenue') },
    ...(admin ? [
      { to: '/reglages', label: tr('Décrire votre site pour les moteurs de recherche'), done: Boolean(settings.description) },
      { to: '/reglages', label: tr('Choisir l’icône du site'), done: Boolean(settings.favicon) },
    ] : []),
  ];
  const done = steps.filter((s) => s.done).length;
  if (done === steps.length) return null;
  return (
    <section className="card">
      <div className="row spread">
        <h2>{tr('Pour bien démarrer')}</h2>
        <Button variant="ghost" onClick={() => { local.set(HIDDEN, '1'); setHidden(true); }}>{tr('Masquer cette liste')}</Button>
      </div>
      <p>{tr('{done} étape(s) sur {total} terminée(s).', { done, total: steps.length })}</p>
      <ul className="list">
        {steps.map((s) => (
          <li key={s.label}>
            <Link className="step" to={s.to} data-done={s.done || undefined}>
              {s.done ? <CheckCircle2 size={18} aria-label={tr('Terminé')} /> : <Circle size={18} aria-label={tr('À faire')} />}
              {s.label}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Dashboard() {
  const user = useUser();
  const admin = useCan('admin');
  const settings = useApi<Settings>('settings');
  const s = settings.data;
  return (
    <>
      <PageHead title={tr('Que voulez-vous faire?')} intro={user && tr('Bonjour {name}.', { name: user.name })}>
        <a className="btn" href="/" target="_blank" rel="noreferrer"><ExternalLink size={15} />{tr('Voir le site')}</a>
      </PageHead>
      <div className="tasks">
        {s?.homePageId && <Task to={`/pages/${s.homePageId}`} icon={House} title={tr('Modifier la page d’accueil')} text={tr('La première page que voient vos visiteurs.')} />}
        <Task to="/articles/nouveau" icon={Newspaper} title={tr('Écrire un article')} text={tr('Une nouvelle ou une annonce.')} />
        <Task to="/medias" icon={Image} title={tr('Ajouter des photos')} text={tr('Vos images et documents.')} />
        <Task to="/menus" icon={ListTree} title={tr('Organiser le menu du site')} text={tr('Les liens que suivent les visiteurs.')} />
        {admin && s?.activeThemeId && <Task to={`/themes/${s.activeThemeId}`} icon={Palette} title={tr('Changer les couleurs')} text={tr('Couleurs et polices de tout le site.')} />}
      </div>
      <ShopSetup />
      {s && <GettingStarted settings={s} />}
    </>
  );
}
