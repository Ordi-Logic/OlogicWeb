// Lien entre un document et sa traduction, sur un site bilingue.
import { Languages, Trash2 } from 'lucide-react';
import { createContext } from 'react';
import { Link, useNavigate } from 'react-router';
import { LANG_NAMES, secondLang, type Lang, type Settings } from '@ologic/shared';
import { api, useAction, useApi, useCan } from '../api';
import { Button, confirmAction, showError } from '../ui';
import { tr } from '../i18n';

/** Langue du document en cours d'édition, quand c'est une traduction. */
export const DocLang = createContext<Lang | undefined>(undefined);

/** Seconde langue du site, ou `null` s'il n'en a qu'une. */
export function useSecondLang(): Lang | null {
  const settings = useApi<Settings>('settings').data;
  return settings ? secondLang(settings) : null;
}

const PATHS = { pages: '/pages', posts: '/articles', menus: '/menus', blockTemplates: '/blocs-modeles' };
type Linked = keyof typeof PATHS;

/** Va à l'autre version ou la crée; dans une liste, `removable` permet aussi de la supprimer. */
export function OtherVersion({ collection, doc, removable }: { collection: Linked; doc: { _id?: string; translationOf?: string }; removable?: boolean }) {
  const second = useSecondLang();
  const canEdit = useCan('ecriture');
  const navigate = useNavigate();
  const list = useApi<{ _id: string; translationOf?: string }[]>(collection, Boolean(second));
  const create = useAction(() => api.post<{ _id: string }>(`/api/translate/${collection}/${doc._id}`, {}), collection, 'editor');
  const remove = useAction((id: string) => api.del(`/api/${collection}/${id}`), collection, 'editor');
  if (doc.translationOf) return <Link className="btn" to={`${PATHS[collection]}/${doc.translationOf}`}>{tr('Voir l’original')}</Link>;
  if (!second || !doc._id || !list.data) return null;
  const found = list.data.find((d) => d.translationOf === doc._id);
  if (!found)
    return canEdit ? <Button icon={<Languages size={15} />} busy={create.isPending} onClick={() => create.mutate(undefined, { onSuccess: (d) => navigate(`${PATHS[collection]}/${d._id}`), onError: showError })}>{tr('Créer la traduction')}</Button> : null;
  return (
    <span className="row">
      <Link className="btn" to={`${PATHS[collection]}/${found._id}`}>{tr('Version : {lang}', { lang: LANG_NAMES[second] })}</Link>
      {removable && canEdit && <Button variant="ghost" icon={<Trash2 size={15} />} title={tr('Supprimer la traduction')} aria-label={tr('Supprimer la traduction')} onClick={async () => { if (await confirmAction({ title: tr('Supprimer la traduction'), text: tr('Le document d’origine ne change pas.'), action: tr('Supprimer'), danger: true })) remove.mutate(found._id, { onError: showError }); }} />}
    </span>
  );
}
