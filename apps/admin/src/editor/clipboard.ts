/* Presse-papiers des blocs et des sections. Il est gardé dans le navigateur : d'une page à l'autre, et d'un onglet à l'autre. */
import { create } from 'zustand';
import { newId, zBlock, zSection, type Block, type Section } from '@ologic/shared';
import { tr } from '../i18n';
import { toast } from '../ui';

export type Clip = { kind: 'block'; block: Block } | { kind: 'section'; section: Section };

const KEY = 'ologic-presse-papiers';

/** Ce qui est lu dans le navigateur est revérifié : une version antérieure a pu y laisser autre chose. */
function read(): Clip | null {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { kind?: string; block?: unknown; section?: unknown } | null;
    if (raw?.kind === 'block') return { kind: 'block', block: zBlock.parse(raw.block) };
    if (raw?.kind === 'section') return { kind: 'section', section: zSection.parse(raw.section) };
  } catch {
    // Illisible : comme vide.
  }
  return null;
}

export const useClipboard = create<{ clip: Clip | null }>(() => ({ clip: read() }));
window.addEventListener('storage', (e) => { if (e.key === KEY) useClipboard.setState({ clip: read() }); });

export function copyClip(clip: Clip) {
  const text = JSON.stringify(clip);
  // La copie passe par le texte : elle ne reste pas liée au contenu d'origine.
  useClipboard.setState({ clip: JSON.parse(text) as Clip });
  try {
    localStorage.setItem(KEY, text);
  } catch {
    // Stockage plein ou refusé : la copie vaut pour cet onglet.
  }
  toast(clip.kind === 'block' ? tr('Bloc copié') : tr('Section copiée'));
}

/** Copie neuve, avec ses propres identifiants. */
export const freshBlock = (block: Block): Block => ({ ...structuredClone(block), id: newId() });
export const freshSection = (section: Section): Section => ({ ...structuredClone(section), id: newId(), blocks: section.blocks.map(freshBlock) });
