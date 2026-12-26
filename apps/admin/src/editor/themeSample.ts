import type { RenderContext } from '@ologic/blocks';
import { zContent, zForm, type Content } from '@ologic/shared';

const at = (col: number, span: number, row: number) => ({ desktop: { col, span, row, rowSpan: 1 } });
const block = (id: string, type: string, layout: ReturnType<typeof at>, props: Record<string, unknown>) => ({ id: `ex-${id}`, type, layout, props });
/** La source n'existe pas : les lignes d'exemple sont fournies directement dans le contexte. */
const bound = { kind: 'collection', sourceId: 'exemple' };

const FORM = zForm.parse({
  _id: 'ex-formulaire',
  name: 'Exemple',
  submitLabel: 'Envoyer',
  fields: [
    { id: 'f1', name: 'nom', type: 'text', label: 'Nom', required: true, half: true, placeholder: 'Ada Lovelace' },
    { id: 'f2', name: 'courriel', type: 'email', label: 'Courriel', required: true, half: true },
    { id: 'f3', name: 'telephone', type: 'tel', label: 'Téléphone', half: true },
    { id: 'f4', name: 'jour', type: 'date', label: 'Date souhaitée', half: true },
    { id: 'f5', name: 'nombre', type: 'number', label: 'Nombre de personnes', half: true },
    { id: 'f6', name: 'sujet', type: 'select', label: 'Sujet', options: ['Question', 'Devis'], half: true },
    { id: 'f7', name: 'message', type: 'textarea', label: 'Message', help: 'Texte d’aide sous le champ.' },
    { id: 'f8', name: 'contact', type: 'radio', label: 'Me répondre par', options: ['Courriel', 'Téléphone'] },
    { id: 'f9', name: 'interets', type: 'checkboxes', label: 'Intérêts', options: ['Nouvelles', 'Ateliers'] },
    { id: 'f10', name: 'accord', type: 'checkbox', label: 'J’accepte d’être contacté' },
  ],
});

const CONTENT: Content = zContent.parse({
  title: 'Composants',
  layout: {
    sections: [
      {
        id: 'ex-textes',
        blocks: [
          block('t1', 'title', at(1, 12, 1), { text: 'Titre 1', level: '1' }),
          block('t2', 'title', at(1, 4, 2), { text: 'Titre 2', level: '2' }),
          block('t3', 'title', at(5, 4, 2), { text: 'Titre 3', level: '3' }),
          block('t4', 'title', at(9, 4, 2), { text: 'Titre 4', level: '4' }),
          block('p1', 'paragraph', at(1, 6, 3), { html: '<p>Un paragraphe avec <a href="#">un lien dans le texte</a>.</p>', buttonLabel: 'Bouton plein', buttonStyle: 'solid' }),
          block('p2', 'paragraph', at(7, 6, 3), { html: '<p>Le second style de bouton.</p>', buttonLabel: 'Bouton contour', buttonStyle: 'outline' }),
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
          block('accordeon', 'accordion', at(1, 12, 2), { openFirst: true, items: [{ question: 'Une première question ?', answer: '<p>Sa réponse.</p>' }, { question: 'Une autre question ?', answer: '<p>Sa réponse.</p>' }] }),
          { ...block('tableau', 'table', at(1, 12, 3), { columns: [{ label: 'Nom' }, { label: 'Ville', filter: true }] }), binding: bound },
        ],
      },
    ],
  },
});

const ROWS = [{ c1: 'Atelier Nord', c2: 'Québec' }, { c1: 'Studio Rive', c2: 'Montréal' }, { c1: 'Maison Lac', c2: 'Sherbrooke' }];

/** Page fictive, jamais enregistrée, qui montre les composants réglables dans l'éditeur de thème. */
export function themeSample(ctx: RenderContext): { content: Content; ctx: RenderContext } {
  return {
    content: CONTENT,
    ctx: { ...ctx, viewer: null, canRegister: true, headings: [], formSent: '', formError: '', forms: [FORM], data: { ...ctx.data, 'ex-tableau': ROWS } },
  };
}
