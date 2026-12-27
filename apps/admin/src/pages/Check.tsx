import { RefreshCw } from 'lucide-react';
import { Link } from 'react-router';
import { getBlock } from '@ologic/blocks';
import type { CheckIssue, CheckReport } from '@ologic/shared';
import { useApi } from '../api';
import { Button, Empty, Loader, PageHead } from '../ui';
import { tr } from '../i18n';

const GROUPS: { kind: CheckIssue['kind']; title: string; help: string }[] = [
  { kind: 'block', title: tr('Blocs en erreur'), help: tr('Le site les laisse vides. Corrigez leurs réglages ou remplacez-les.') },
  { kind: 'link', title: tr('Liens brisés'), help: tr('Ces adresses du site ne répondent plus.') },
  { kind: 'menu', title: tr('Éléments de menu masqués'), help: tr('Leur page n’est pas publiée ou leur catégorie n’existe plus : le site ne les affiche pas.') },
  { kind: 'button', title: tr('Boutons sans lien'), help: tr('Un libellé est saisi, mais aucune adresse.') },
  { kind: 'image', title: tr('Images manquantes'), help: tr('Elles ne sont plus dans la médiathèque.') },
  { kind: 'alt', title: tr('Images sans texte alternatif'), help: tr('Les lecteurs d’écran ne peuvent pas les décrire.') },
  { kind: 'description', title: tr('Pages sans description'), help: tr('Les moteurs de recherche n’ont pas de résumé à afficher.') },
];
const TYPES: Record<CheckIssue['type'], string> = { page: tr('Page'), post: tr('Article'), menu: tr('Menu'), settings: tr('Réglages') };
const PATHS: Record<CheckIssue['type'], (id: string) => string> = { page: (id) => `/pages/${id}`, post: (id) => `/articles/${id}`, menu: (id) => `/menus/${id}`, settings: () => '/reglages' };
const fileName = (src: string) => src.split('/').pop()!.split('?')[0];

function Detail({ issue }: { issue: CheckIssue }) {
  if (issue.kind === 'image' || issue.kind === 'alt') return <code title={issue.detail}>{fileName(issue.detail)}</code>;
  return issue.kind === 'link' ? <code>{issue.detail}</code> : <>{issue.detail}</>;
}

export function Check() {
  const report = useApi<CheckReport>('check');
  const block = (type?: string) => {
    const label = type && getBlock(type)?.label;
    return label ? tr(label as Parameters<typeof tr>[0]) : '';
  };
  return (
    <>
      <PageHead title={tr('Vérification du site')} intro={tr('Contenu publié seulement : après une correction dans une page, publiez-la. Les liens vers d’autres sites ne sont pas testés.')}>
        <Button icon={<RefreshCw size={15} />} busy={report.isFetching} onClick={() => void report.refetch()}>{tr('Relancer')}</Button>
      </PageHead>
      <Loader query={report}>
        {() => {
          const { issues } = report.data!;
          if (!issues.length) return <Empty>{tr('Aucun problème trouvé.')}</Empty>;
          return GROUPS.map(({ kind, title, help }) => {
            const list = issues.filter((i) => i.kind === kind);
            if (!list.length) return null;
            return (
              <section key={kind} aria-label={title}>
                <h2>{title} <span className="tag tag-warn">{list.length}</span></h2>
                <p className="hint">{help}</p>
                <table>
                  <thead><tr><th>{tr('Où')}</th><th>{tr('Bloc')}</th><th>{tr('Détail')}</th></tr></thead>
                  <tbody>
                    {list.map((i, n) => (
                      <tr key={n}>
                        <td><Link to={PATHS[i.type](i.id)}>{i.title}</Link> <small>{TYPES[i.type]}{i.lang && ` (${i.lang.toUpperCase()})`}</small></td>
                        <td>{block(i.block)}</td>
                        <td><Detail issue={i} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            );
          });
        }}
      </Loader>
    </>
  );
}
