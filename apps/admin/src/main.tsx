import { QueryClientProvider } from '@tanstack/react-query';
import { Boxes, Component, Database, ExternalLink, FileText, Image, KeyRound, LayoutTemplate, ListTree, LogOut, Newspaper, Palette, Plug, Server, Settings as Cog, Tags, ArrowLeftRight, ClipboardList, Users as UsersIcon, Trash2, type LucideIcon } from 'lucide-react';
import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Navigate, NavLink, Outlet, RouterProvider, useRouteError } from 'react-router';
import { hasRole, type Role, type Settings } from '@ologic/shared';
import { api, queryClient, useApi, useMe } from './api';
import { Empty, Feedback } from './ui';
import { Login, Setup } from './pages/Access';
import { Pages, Templates } from './pages/Pages';
import './styles.css';

const load = <K extends string>(fn: () => Promise<Record<K, React.ComponentType>>, name: K) => lazy(() => fn().then((m) => ({ default: m[name] })));
const Editor = lazy(() => import('./editor/Editor'));
const TemplateEditor = lazy(() => import('./editor/TemplateEditor'));
const posts = () => import('./pages/Posts');
const forms = () => import('./pages/Forms');
const themes = () => import('./pages/Themes');
const data = () => import('./pages/Data');
const system = () => import('./pages/System');
const Posts = load(posts, 'Posts'), PostEditor = load(posts, 'PostEditor');
const Media = load(() => import('./pages/Media'), 'Media');
const menus = () => import('./pages/Menus');
const Menus = load(menus, 'Menus'), MenuEditor = load(menus, 'MenuEditor');
const Trash = load(() => import('./pages/Trash'), 'Trash');
const BlockTemplates = load(() => import('./pages/BlockTemplates'), 'BlockTemplates');
const Categories = load(() => import('./pages/Categories'), 'Categories');
const Forms = load(forms, 'Forms'), FormEditor = load(forms, 'FormEditor'), FormResponses = load(forms, 'FormResponses');
const Themes = load(themes, 'Themes'), ThemeEditor = load(themes, 'ThemeEditor');
const Collections = load(data, 'Collections'), Entries = load(data, 'Entries'), Sources = load(data, 'Sources'), Browser = load(data, 'Browser');
const Users = load(system, 'Users'), Account = load(system, 'Account'), SettingsPage = load(system, 'SettingsPage'), Transfer = load(system, 'Transfer');

const NAV: { title: string; items: [string, string, LucideIcon, Role?][] }[] = [
  { title: 'Contenu', items: [['/pages', 'Pages', FileText], ['/articles', 'Articles', Newspaper], ['/categories', 'Catégories', Tags], ['/medias', 'Médias', Image], ['/menus', 'Menus', ListTree], ['/formulaires', 'Formulaires', ClipboardList], ['/corbeille', 'Corbeille', Trash2]] },
  { title: 'Apparence', items: [['/themes', 'Thèmes et CSS', Palette], ['/modeles', 'Modèles de page', LayoutTemplate], ['/blocs-modeles', 'Blocs modèles', Component]] },
  { title: 'Données', items: [['/collections', 'Collections', Boxes], ['/api', 'API externes', Plug], ['/base', 'Base de données', Database, 'admin']] },
  { title: 'Système', items: [['/reglages', 'Réglages', Cog], ['/utilisateurs', 'Utilisateurs', UsersIcon, 'admin'], ['/transfert', 'Import et export', ArrowLeftRight, 'admin']] },
];

function Shell() {
  const me = useMe();
  const settings = useApi<Settings>('settings', Boolean(me.data));
  const logout = () => api.post('/api/auth/logout').finally(() => queryClient.resetQueries());
  return (
    <div className="shell">
      <nav className="sidebar" aria-label="Administration">
        <a className="site-link" href="/" target="_blank" rel="noreferrer"><strong>{settings.data?.siteName ?? 'Mon site'}</strong><span>Voir le site <ExternalLink size={12} /></span></a>
        {NAV.map((g) => (
          <div key={g.title} className="nav-group">
            <h2>{g.title}</h2>
            {g.items.filter(([, , , role]) => !role || (me.data && hasRole(me.data.role, role))).map(([to, label, Icon]) => <NavLink key={to} to={to}><Icon size={17} />{label}</NavLink>)}
          </div>
        ))}
        <div className="nav-group nav-foot"><NavLink to="/compte"><KeyRound size={17} />{me.data?.name}</NavLink><button type="button" onClick={logout}><LogOut size={17} />Se déconnecter</button></div>
      </nav>
      <main className="content"><Suspense fallback={<p className="loading">Chargement…</p>}><Outlet /></Suspense></main>
    </div>
  );
}

function Root() {
  return <><Outlet /><Feedback /></>;
}
function Guard() {
  const me = useMe();
  if (me.isPending) return <p className="loading">Chargement…</p>;
  if (me.error) return <Empty><Server size={28} />{me.error.message}</Empty>;
  if (me.data?.role === 'membre')
    return <Empty>Votre compte n'a pas accès à l'administration.<a className="btn" href="/espace-membre">Aller à mon espace membre</a></Empty>;
  return me.data ? <Suspense fallback={<p className="loading">Chargement…</p>}><Outlet /></Suspense> : <Login />;
}
function Crash() {
  const error = useRouteError();
  return <Empty>Une erreur est survenue : {error instanceof Error ? error.message : 'page introuvable'}<a className="btn" href="/admin/">Recharger l'administration</a></Empty>;
}

const router = createBrowserRouter([
  { element: <Root />, errorElement: <Crash />, children: [
    { path: '/setup', element: <Setup /> },
    { element: <Guard />, children: [
      { path: '/pages/:id', element: <Editor /> },
      { path: '/blocs-modeles/:id', element: <TemplateEditor /> },
      { element: <Shell />, children: [
        { index: true, element: <Navigate to="/pages" replace /> },
        { path: '/pages', element: <Pages /> },
        { path: '/modeles', element: <Templates /> },
        { path: '/blocs-modeles', element: <BlockTemplates /> },
        { path: '/articles', element: <Posts /> },
        { path: '/articles/:id', element: <PostEditor /> },
        { path: '/medias', element: <Media /> },
        { path: '/menus', element: <Menus /> },
        { path: '/menus/:id', element: <MenuEditor /> },
        { path: '/categories', element: <Categories /> },
        { path: '/corbeille', element: <Trash /> },
        { path: '/formulaires', element: <Forms /> },
        { path: '/formulaires/:id', element: <FormEditor /> },
        { path: '/formulaires/:id/reponses', element: <FormResponses /> },
        { path: '/themes', element: <Themes /> },
        { path: '/themes/:id', element: <ThemeEditor /> },
        { path: '/collections', element: <Collections /> },
        { path: '/collections/:id', element: <Entries /> },
        { path: '/api', element: <Sources /> },
        { path: '/base/:name?', element: <Browser /> },
        { path: '/utilisateurs', element: <Users /> },
        { path: '/reglages', element: <SettingsPage /> },
        { path: '/transfert', element: <Transfer /> },
        { path: '/compte', element: <Account /> },
        { path: '*', element: <Empty>Cette page n'existe pas.</Empty> },
      ] },
    ] },
  ] },
], { basename: '/admin' });

createRoot(document.getElementById('root')!).render(<StrictMode><QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider></StrictMode>);
