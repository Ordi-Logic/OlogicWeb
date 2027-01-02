import { QueryClientProvider } from '@tanstack/react-query';
import { Boxes, CalendarCheck, Component, Database, ExternalLink, FileText, Image, KeyRound, Send, LayoutTemplate, ListTree, LogOut, Newspaper, Palette, Plug, Server, Settings as Cog, Tags, ArrowLeftRight, ClipboardList, Users as UsersIcon, Trash2, ChartColumn, ChartLine, ClipboardCheck, CornerDownRight, UserCheck, ListChecks, MessageSquare, type LucideIcon, Vote, BadgeCheck, Package, PackageCheck, ReceiptText, TicketPercent, Store, PanelLeftClose, PanelLeftOpen, Menu, X, House, SlidersHorizontal } from 'lucide-react';
import { lazy, StrictMode, Suspense, useEffect, useState, type CSSProperties } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Navigate, NavLink, Outlet, RouterProvider, useLocation, useRouteError } from 'react-router';
import { ANY_MODULE, hasRole, type LicenseStatus, type PublicUser, type Role, type Settings } from '@ologic/shared';
import { api, LastUser, queryClient, useApi, useMe, useUser } from './api';
import { Button, Empty, Feedback, showError } from './ui';
import { Login, Relogin, ResetPassword, Setup } from './pages/Access';
import { Brand } from './components/Brand';
import { NavGroup } from './components/NavGroup';
import { useMiniSidebar } from './components/sidebar';
import { local } from './storage';
import { Resizer, usePanelWidth } from './editor/Resizer';
import { BackupAlert } from './components/BackupAlert';
import { Assistant } from './components/Assistant';
import { anyUnsaved, confirmLeave, UnsavedGuard } from './components/Unsaved';
import { Pages, Templates } from './pages/Pages';
import './styles.css';
import './theme';
import { setLang, tr } from './i18n';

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
const Dashboard = load(() => import('./pages/Dashboard'), 'Dashboard');
const Trash = load(() => import('./pages/Trash'), 'Trash');
const BlockTemplates = load(() => import('./pages/BlockTemplates'), 'BlockTemplates');
const polls = () => import('./pages/Polls');
const activities = () => import('./pages/Activities');
const Activities = load(activities, 'Activities'), ActivityEditor = load(activities, 'ActivityEditor'), ActivityRegistrations = load(activities, 'ActivityRegistrations');
const Attendance = load(() => import('./pages/Attendance'), 'Attendance'), AttendanceDetail = load(() => import('./pages/Attendance'), 'AttendanceDetail');
const AttendanceReport = load(() => import('./pages/AttendanceReport'), 'AttendanceReport');
const Mailings = load(() => import('./pages/Mailings'), 'Mailings');
const Comments = load(() => import('./pages/Comments'), 'Comments');
const License = load(() => import('./pages/License'), 'License');
const Check = load(() => import('./pages/Check'), 'Check');
const Stats = load(() => import('./pages/Stats'), 'Stats');
const Redirects = load(() => import('./pages/Redirects'), 'Redirects');
const Categories = load(() => import('./pages/Categories'), 'Categories');
const Forms = load(forms, 'Forms'), FormEditor = load(forms, 'FormEditor'), FormResponses = load(forms, 'FormResponses');
const Products = load(() => import('./pages/shop/Products'), 'Products'), ProductEditor = load(() => import('./pages/shop/Products'), 'ProductEditor');
const Orders = load(() => import('./pages/shop/Orders'), 'Orders'), OrderDetail = load(() => import('./pages/shop/Orders'), 'OrderDetail');
const Handout = load(() => import('./pages/shop/Handout'), 'Handout'), HandoutDetail = load(() => import('./pages/shop/Handout'), 'HandoutDetail');
const Reports = load(() => import('./pages/shop/Reports'), 'Reports');
const Promos = load(() => import('./pages/shop/Promos'), 'Promos');
const ShopSettingsPage = load(() => import('./pages/shop/Settings'), 'ShopSettingsPage');
const Polls = load(polls, 'Polls'), PollEditor = load(polls, 'PollEditor'), PollResults = load(polls, 'PollResults');
const Themes = load(themes, 'Themes'), ThemeEditor = load(themes, 'ThemeEditor');
const Collections = load(data, 'Collections'), Entries = load(data, 'Entries'), Sources = load(data, 'Sources'), Browser = load(data, 'Browser');
const Users = load(system, 'Users'), Account = load(system, 'Account'), SettingsPage = load(system, 'SettingsPage'), Transfer = load(system, 'Transfer');

type NavItem = [string, string, LucideIcon, Role | readonly Role[]];
const SHOP_READ = ['lecture', 'boutique'] as const;
const NAV: { title: string; items: NavItem[] }[] = [
  { title: tr('Contenu'), items: [['/pages', tr('Pages'), FileText, 'lecture'], ['/articles', tr('Articles'), Newspaper, 'lecture'], ['/categories', tr('Catégories'), Tags, 'lecture'], ['/medias', tr('Médias'), Image, ANY_MODULE], ['/menus', tr('Menus'), ListTree, 'lecture'], ['/formulaires', tr('Formulaires'), ClipboardList, 'lecture'], ['/sondages', tr('Sondages'), Vote, 'lecture'], ['/commentaires', tr('Commentaires'), MessageSquare, 'web'], ['/courriels', tr('Courriels'), Send, 'admin'], ['/corbeille', tr('Corbeille'), Trash2, 'lecture']] },
  { title: tr('Activités'), items: [['/activites', tr('Activités'), CalendarCheck, ['lecture', 'activites']], ['/presences', tr('Présences'), UserCheck, 'presences'], ['/rapports-presence', tr('Rapports de présence'), ClipboardCheck, 'activites']] },
  { title: tr('Boutique'), items: [['/boutique/produits', tr('Produits'), Package, SHOP_READ], ['/boutique/commandes', tr('Commandes'), ReceiptText, 'boutique'], ['/porte', tr('Remise'), PackageCheck, 'remise'], ['/boutique/rapports', tr('Rapports de vente'), ChartLine, 'boutique'], ['/boutique/promos', tr('Codes promo'), TicketPercent, SHOP_READ], ['/boutique/reglages', tr('Réglages de la boutique'), Store, SHOP_READ]] },
  { title: tr('Apparence'), items: [['/themes', tr('Thèmes et CSS'), Palette, 'lecture'], ['/modeles', tr('Modèles de page'), LayoutTemplate, 'lecture'], ['/blocs-modeles', tr('Blocs modèles'), Component, 'lecture']] },
  { title: tr('Données'), items: [['/collections', tr('Collections'), Boxes, 'lecture'], ['/api', tr('API externes'), Plug, 'lecture'], ['/base', tr('Base de données'), Database, 'admin']] },
  { title: tr('Système'), items: [['/verification', tr('Vérification'), ListChecks, 'lecture'], ['/statistiques', tr('Statistiques'), ChartColumn, 'lecture'], ['/redirections', tr('Redirections'), CornerDownRight, 'lecture'], ['/reglages', tr('Réglages'), Cog, 'lecture'], ['/utilisateurs', tr('Utilisateurs'), UsersIcon, 'admin'], ['/transfert', tr('Import et export'), ArrowLeftRight, 'admin'], ['/licence', tr('Licence'), BadgeCheck, 'admin']] },
];

/** Les catégories et les écrans que les rôles permettent. */
const navFor = (roles: Role[]) => NAV.map((g) => ({ ...g, items: g.items.filter(([, , , role]) => hasRole(roles, role)) })).filter((g) => g.items.length);
/** Sans accès à aucun module : seulement les écrans de la porte. */
const doorOnly = (roles: Role[]) => !hasRole(roles, ANY_MODULE);

/** Écrans qu'une personne débutante n'a pas à voir : cachés tant qu'elle n'a pas choisi « Tout afficher ». */
const ADVANCED = new Set(['/modeles', '/blocs-modeles', '/collections', '/api', '/base', '/redirections', '/transfert', '/licence']);
const SHOW_ALL = 'ol-admin-nav-advanced';

/** Le tableau de bord pour qui modifie le site; les autres arrivent sur leur premier écran. */
function Home() {
  const me = useMe();
  if (hasRole(me.data?.roles ?? [], 'web')) return <Dashboard />;
  return <Navigate to={navFor(me.data?.roles ?? [])[0]?.items[0]![0] ?? '/compte'} replace />;
}

function Shell() {
  const me = useMe();
  const user = useUser();
  const { pathname, key } = useLocation();
  const settings = useApi<Settings>('settings', Boolean(me.data));
  const [width, setWidth] = usePanelWidth('sidebar');
  const [mini, toggleMini, narrow] = useMiniSidebar();
  const license = useApi<LicenseStatus>('license', Boolean(me.data));
  const [all, setAll] = useState(() => local.get(SHOW_ALL) === '1');
  const isCurrent = (to: string) => pathname === to || pathname.startsWith(`${to}/`);
  const groups = navFor(user?.roles ?? []);
  const advanced = groups.some((g) => g.items.some(([to]) => ADVANCED.has(to)));
  // L'écran affiché reste dans le menu, même avancé.
  const shown = groups.map((g) => ({ ...g, items: g.items.filter(([to]) => all || !ADVANCED.has(to) || isCurrent(to)) })).filter((g) => g.items.length);
  const toggleAll = () => {
    local.set(SHOW_ALL, all ? '0' : '1');
    setAll(!all);
  };
  const allLabel = all ? tr('Affichage simple') : tr('Tout afficher');
  // Sur un écran étroit, le menu est replié sous une barre ; il retient l'écran où il a été ouvert, donc toute navigation le referme.
  const [openedAt, setOpenedAt] = useState<string | null>(null);
  const open = narrow && openedAt === key;
  // En barre d'icônes, le libellé reste lu par les lecteurs d'écran et s'affiche au survol.
  const tip = (label?: string) => (mini ? label : undefined);
  const text = (label?: string) => <span className={mini ? 'sr' : undefined}>{label}</span>;
  const siteName = settings.data?.siteName ?? tr('Mon site');
  const toggleLabel = mini ? tr('Agrandir le menu') : tr('Réduire le menu');
  const logout = async () => {
    if (anyUnsaved() && !(await confirmLeave())) return;
    await api.post('/api/auth/logout').finally(() => queryClient.resetQueries()).catch(showError);
  };
  return (
    <div className={mini ? 'shell shell-mini' : 'shell'} style={{ '--sidebar-width': width ? `${width}px` : undefined } as CSSProperties}>
      <nav className={open ? 'sidebar sidebar-open' : 'sidebar'} aria-label={tr('Administration')} onKeyDown={(e) => { if (e.key === 'Escape') setOpenedAt(null); }}>
        <div className="sidebar-head">
          <Brand />
          <button type="button" className="btn btn-ghost btn-icon sidebar-toggle" aria-label={toggleLabel} title={toggleLabel} onClick={toggleMini}>{mini ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}</button>
          <button type="button" className="btn sidebar-burger" aria-expanded={open} aria-controls="admin-menu" onClick={() => setOpenedAt(open ? null : key)}>{open ? <X size={18} aria-hidden="true" /> : <Menu size={18} aria-hidden="true" />}{tr('Menu')}</button>
        </div>
        {/* Cliquer l'écran déjà affiché change aussi `key` : le menu se referme. */}
        <div id="admin-menu" className="sidebar-menu">
          <a className="site-link" href="/" target="_blank" rel="noreferrer" title={tip(`${siteName} – ${tr('Voir le site')}`)}>
            {mini ? <><ExternalLink size={17} /><span className="sr">{siteName} {tr('Voir le site')}</span></> : <><strong>{siteName}</strong><span>{tr('Voir le site')} <ExternalLink size={12} /></span></>}
          </a>
          {hasRole(user?.roles ?? [], 'web') && <div className="nav-group"><NavLink to="/" end title={tip(tr('Tableau de bord'))}><House size={17} />{text(tr('Tableau de bord'))}</NavLink></div>}
          {shown.map((g, i) => (
            // La première catégorie (Contenu) est ouverte d'office, comme celle de l'écran affiché.
            <NavGroup key={g.title} id={NAV.find((n) => n.title === g.title)!.items[0]![0]} title={g.title} mini={mini} defaultOpen={i === 0 || g.items.some(([to]) => isCurrent(to))}>
              {g.items.map(([to, label, Icon]) => <NavLink key={to} to={to} title={tip(label)}><Icon size={17} />{text(label)}</NavLink>)}
            </NavGroup>
          ))}
          <div className="nav-group nav-foot">
            {advanced && <button type="button" title={tip(allLabel)} onClick={toggleAll}><SlidersHorizontal size={17} />{text(allLabel)}</button>}
            {license.data?.edition === 'community' && <a className="bmc-link" href="https://www.buymeacoffee.com/ordilogicW" target="_blank" rel="noopener noreferrer" title={tip('Buy me a coffee')}><span aria-hidden="true">☕</span>{text('Buy me a coffee')}</a>}
            <NavLink to="/compte" title={tip(user?.name)}><KeyRound size={17} />{text(user?.name)}</NavLink>
            <button type="button" title={tip(tr('Se déconnecter'))} onClick={logout}><LogOut size={17} />{text(tr('Se déconnecter'))}</button>
          </div>
        </div>
      </nav>
      {!mini && <Resizer panel="sidebar" width={width} onChange={setWidth} />}
      <main className="content"><BackupAlert /><Suspense fallback={<p className="loading">{tr('Chargement…')}</p>}><Outlet /></Suspense></main>
    </div>
  );
}

/** Bénévole à la porte : la remise, les présences et son compte, rien d'autre. */
function DoorShell() {
  const roles = useUser()?.roles ?? [];
  const logout = async () => { await api.post('/api/auth/logout').finally(() => queryClient.resetQueries()).catch(showError); };
  return (
    <div className="door-shell">
      <nav aria-label={tr('Administration')}>
        {hasRole(roles, 'remise') && <NavLink className="btn" to="/porte"><PackageCheck size={17} />{tr('Remise')}</NavLink>}
        {hasRole(roles, 'presences') && <NavLink className="btn" to="/presences"><UserCheck size={17} />{tr('Présences')}</NavLink>}
        <NavLink className="btn" to="/compte"><KeyRound size={17} />{tr('Mon compte')}</NavLink>
        <Button icon={<LogOut size={17} />} onClick={() => void logout()}>{tr('Se déconnecter')}</Button>
      </nav>
      <main><Suspense fallback={<p className="loading">{tr('Chargement…')}</p>}><Outlet /></Suspense></main>
    </div>
  );
}
function Layout() {
  const user = useUser();
  return user && doorOnly(user.roles) ? <DoorShell /> : <Shell />;
}

function Root() {
  return <><Outlet /><UnsavedGuard /><Feedback /></>;
}
function Guard() {
  const me = useMe();
  // La langue du compte suit la personne d'un navigateur à l'autre.
  const preferred = me.data?.language;
  const { pathname } = useLocation();
  useEffect(() => { if (preferred) setLang(preferred); }, [preferred]);
  // La dernière personne connectée : si sa session expire, l'écran reste en place derrière la connexion.
  const [last, setLast] = useState<PublicUser | null>(null);
  if (me.data && me.data !== last) setLast(me.data);
  // Une déconnexion volontaire vide le cache : rien à garder.
  if (me.isPending && last) setLast(null);
  if (me.isPending) return <p className="loading">{tr('Chargement…')}</p>;
  if (me.error && !last) return <Empty><Server size={28} />{me.error.message}</Empty>;
  if (me.data?.roles.includes('membre'))
    return <Empty>{tr('Votre compte n\'a pas accès à l\'administration.')}<a className="btn" href="/espace-membre">{tr('Aller à mon espace membre')}</a></Empty>;
  if (!me.data && !last) return <Login />;
  const user = (me.data ?? last)!;
  const roles = user.roles;
  const door = doorOnly(roles);
  if (door) {
    const allowed = [hasRole(roles, 'remise') && 'porte', hasRole(roles, 'presences') && 'presences', 'compte'].filter(Boolean) as string[];
    if (!allowed.includes(pathname.split('/')[1]!)) return <Navigate to={`/${allowed[0]}`} replace />;
  }
  return (
    <LastUser value={last}>
      <Suspense fallback={<p className="loading">{tr('Chargement…')}</p>}><Outlet /></Suspense>
      {!door && <Assistant key={user._id} />}
      {!me.data && last && <Relogin user={last} />}
    </LastUser>
  );
}
function Crash() {
  const error = useRouteError();
  return <Empty>{tr('Une erreur est survenue :')} {error instanceof Error ? error.message : tr('page introuvable')}<a className="btn" href="/admin/">{tr('Recharger l\'administration')}</a></Empty>;
}

const router = createBrowserRouter([
  { element: <Root />, errorElement: <Crash />, children: [
    { path: '/setup', element: <Setup /> },
    { path: '/reinitialiser', element: <ResetPassword /> },
    { element: <Guard />, children: [
      { path: '/pages/:id', element: <Editor /> },
      { path: '/blocs-modeles/:id', element: <TemplateEditor /> },
      { element: <Layout />, children: [
        { index: true, element: <Home /> },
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
        { path: '/sondages', element: <Polls /> },
        { path: '/sondages/:id', element: <PollEditor /> },
        { path: '/sondages/:id/resultats', element: <PollResults /> },
        { path: '/activites', element: <Activities /> },
        { path: '/activites/:id', element: <ActivityEditor /> },
        { path: '/activites/:id/inscriptions', element: <ActivityRegistrations /> },
        { path: '/presences', element: <Attendance /> },
        { path: '/presences/:id', element: <AttendanceDetail /> },
        { path: '/rapports-presence', element: <AttendanceReport /> },
        { path: '/commentaires', element: <Comments /> },
        { path: '/courriels', element: <Mailings /> },
        { path: '/boutique', element: <Navigate to="/boutique/produits" replace /> },
        { path: '/boutique/produits', element: <Products /> },
        { path: '/boutique/produits/:id', element: <ProductEditor /> },
        { path: '/boutique/commandes', element: <Orders /> },
        { path: '/boutique/commandes/:id', element: <OrderDetail /> },
        { path: '/boutique/rapports', element: <Reports /> },
        { path: '/boutique/promos', element: <Promos /> },
        { path: '/porte', element: <Handout /> },
        { path: '/porte/:id', element: <HandoutDetail /> },
        { path: '/boutique/reglages', element: <ShopSettingsPage /> },
        { path: '/themes', element: <Themes /> },
        { path: '/themes/:id', element: <ThemeEditor /> },
        { path: '/collections', element: <Collections /> },
        { path: '/collections/:id', element: <Entries /> },
        { path: '/api', element: <Sources /> },
        { path: '/base/:name?', element: <Browser /> },
        { path: '/utilisateurs', element: <Users /> },
        { path: '/verification', element: <Check /> },
        { path: '/statistiques', element: <Stats /> },
        { path: '/redirections', element: <Redirects /> },
        { path: '/reglages', element: <SettingsPage /> },
        { path: '/transfert', element: <Transfer /> },
        { path: '/licence', element: <License /> },
        { path: '/compte', element: <Account /> },
        { path: '*', element: <Empty>{tr('Cette page n\'existe pas.')}</Empty> },
      ] },
    ] },
  ] },
], { basename: '/admin' });

createRoot(document.getElementById('root')!).render(<StrictMode><QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider></StrictMode>);
