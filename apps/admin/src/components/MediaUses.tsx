import { Link } from 'react-router';
import type { MediaUse } from '@ologic/shared';
import { tr } from '../i18n';

const TYPES: Record<MediaUse['type'], [label: string, path: (id: string) => string]> = {
  page: [tr('Page'), (id) => `/pages/${id}`],
  post: [tr('Article'), (id) => `/articles/${id}`],
  menu: [tr('Menu'), (id) => `/menus/${id}`],
  blockTemplate: [tr('Bloc modèle'), (id) => `/blocs-modeles/${id}`],
  template: [tr('Modèle de page'), () => '/modeles'],
  theme: [tr('Thème'), (id) => `/themes/${id}`],
  settings: [tr('Réglages'), () => '/reglages'],
  form: [tr('Formulaire'), (id) => `/formulaires/${id}`],
  activity: [tr('Activité'), (id) => `/activites/${id}`],
  category: [tr('Catégorie'), () => '/categories'],
  entry: [tr('Collection'), (id) => `/collections/${id}`],
  redirect: [tr('Redirection'), () => '/redirections'],
  trash: [tr('Corbeille'), () => '/corbeille'],
  product: [tr('Produit'), (id) => `/boutique/produits/${id}`],
};

export const describeUse = (u: MediaUse) => `${TYPES[u.type][0]}${u.lang ? ` (${u.lang.toUpperCase()})` : ''} : ${u.title}`;

export function MediaUses({ uses }: { uses: MediaUse[] }) {
  return (
    <ul className="list">
      {uses.map((u) => <li key={`${u.type}-${u.id}`}><span><Link to={TYPES[u.type][1](u.id)}>{u.title}</Link> <small>{TYPES[u.type][0]}{u.lang && ` (${u.lang.toUpperCase()})`}</small></span></li>)}
    </ul>
  );
}
