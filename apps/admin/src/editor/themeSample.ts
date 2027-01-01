import type { RenderContext } from '@ologic/blocks';
import { zContent, zForm, type Content } from '@ologic/shared';
import { tr } from '../i18n';

const at = (col: number, span: number, row: number) => ({ desktop: { col, span, row, rowSpan: 1 } });
const block = (id: string, type: string, layout: ReturnType<typeof at>, props: Record<string, unknown>) => ({ id: `ex-${id}`, type, layout, props });
/** La source n'existe pas : les lignes d'exemple sont fournies directement dans le contexte. */
const bound = { kind: 'collection', sourceId: 'exemple' };

const FORM = zForm.parse({
  _id: 'ex-formulaire',
  name: tr('Exemple'),
  submitLabel: tr('Envoyer'),
  fields: [
    { id: 'f1', name: 'nom', type: 'text', label: tr('Nom'), required: true, half: true, placeholder: 'Ada Lovelace' },
    { id: 'f2', name: 'courriel', type: 'email', label: tr('Courriel'), required: true, half: true },
    { id: 'f3', name: 'telephone', type: 'tel', label: tr('Téléphone'), half: true },
    { id: 'f4', name: 'jour', type: 'date', label: tr('Date souhaitée'), half: true },
    { id: 'f5', name: 'nombre', type: 'number', label: tr('Nombre de personnes'), half: true },
    { id: 'f6', name: 'sujet', type: 'select', label: tr('Sujet'), options: [tr('Question'), tr('Devis')], half: true },
    { id: 'f7', name: 'message', type: 'textarea', label: tr('Message'), help: tr('Texte d’aide sous le champ.') },
    { id: 'f8', name: 'contact', type: 'radio', label: tr('Me répondre par'), options: [tr('Courriel'), tr('Téléphone')] },
    { id: 'f9', name: 'interets', type: 'checkboxes', label: tr('Intérêts'), options: [tr('Nouvelles'), tr('Ateliers')] },
    { id: 'f10', name: 'accord', type: 'checkbox', label: tr('J’accepte d’être contacté') },
  ],
});

const CONTENT: Content = zContent.parse({
  title: tr('Composants'),
  layout: {
    sections: [
      {
        id: 'ex-textes',
        blocks: [
          block('t1', 'title', at(1, 12, 1), { text: tr('Titre 1'), level: '1' }),
          block('t2', 'title', at(1, 4, 2), { text: tr('Titre 2'), level: '2' }),
          block('t3', 'title', at(5, 4, 2), { text: tr('Titre 3'), level: '3' }),
          block('t4', 'title', at(9, 4, 2), { text: tr('Titre 4'), level: '4' }),
          block('p1', 'paragraph', at(1, 6, 3), { html: tr('<p>Un paragraphe avec <a href="#">un lien dans le texte</a>.</p>'), buttonLabel: tr('Bouton plein'), buttonStyle: 'solid' }),
          block('p2', 'paragraph', at(7, 6, 3), { html: tr('<p>Le second style de bouton.</p>'), buttonLabel: tr('Bouton contour'), buttonStyle: 'outline' }),
        ],
      },
      {
        id: 'ex-champs',
        blocks: [
          block('formulaire', 'form', at(1, 7, 1), { formId: FORM._id }),
          block('connexion', 'login', at(9, 4, 1), {}),
        ],
      },
      {
        id: 'ex-blocs',
        blocks: [
          block('cartes', 'cards', at(1, 12, 1), {}),
          block('accordeon', 'accordion', at(1, 12, 2), { openFirst: true, items: [{ question: tr('Une première question ?'), answer: tr('<p>Sa réponse.</p>') }, { question: tr('Une autre question ?'), answer: tr('<p>Sa réponse.</p>') }] }),
          { ...block('tableau', 'table', at(1, 12, 3), { columns: [{ label: tr('Nom') }, { label: tr('Ville'), filter: true }] }), binding: bound },
        ],
      },
    ],
  },
});

const ROWS = [{ c1: tr('Atelier Nord'), c2: tr('Québec') }, { c1: tr('Studio Rive'), c2: tr('Montréal') }, { c1: tr('Maison Lac'), c2: tr('Sherbrooke') }];

/** Page fictive, jamais enregistrée, qui montre les composants réglables dans l'éditeur de thème. */
export function themeSample(ctx: RenderContext): { content: Content; ctx: RenderContext } {
  return {
    content: CONTENT,
    ctx: { ...ctx, viewer: null, canRegister: true, canSubscribe: true, headings: [], formSent: '', formError: '', forms: [FORM], data: { ...ctx.data, 'ex-tableau': ROWS } },
  };
}
