import { memo, type HTMLAttributes, type ReactNode } from 'react';
import { childrenOf, displayOrder, layoutCss, readingOrder, TABS_TYPE, safeCss, msg, slugify, themeCss, translate, zTokens, type Block, type Content, type Layout, type Parent, type Section, type Theme } from '@ologic/shared';
import { BASE_CSS } from './baseCss';
import { Guard } from './guard';
import { getBlock } from './registry';
import type { Heading, RenderContext } from './types';
import { Placeholder } from './util';
import { fillProps, fillVars, type Vars } from './vars';

type DivProps = HTMLAttributes<HTMLElement> & { [data: `data-${string}`]: string | undefined };

/** Points d'extension utilisés par l'éditeur; absents du site public. */
export interface EditorHooks {
  sectionProps: (s: Section) => DivProps;
  sectionExtra: (s: Section) => ReactNode;
  /** `parent` : grille d'un onglet plutôt que celle de la section. */
  gridProps: (s: Section, parent?: Parent) => DivProps;
  gridExtra: (s: Section, parent?: Parent) => ReactNode;
  blockProps: (b: Block, s: Section) => DivProps;
  blockExtra: (b: Block, s: Section) => ReactNode;
}

export const BlockContent = memo(function BlockContent({ block, ctx, slot }: { block: Block; ctx: RenderContext; slot?: (tab: string) => ReactNode }) {
  const def = getBlock(block.type);
  if (!def) return <Placeholder ctx={ctx} text={msg('Type de bloc inconnu : {type}')} params={{ type: block.type }} />;
  if (block.type === 'modele') return block.inner ? <LayoutView layout={block.inner} ctx={ctx} /> : <Placeholder ctx={ctx} text={msg('Bloc modèle introuvable')} />;
  // Les variables portent sur les textes saisis, avant que les données liées les remplacent.
  const own = fillProps(def, { ...def.defaults, ...block.props }, { ...ctx.vars, page: ctx.title });
  const row = block.binding && !def.bindsList ? ctx.data[block.id]?.[0] : undefined;
  const props = !row ? own : def.applyRow ? def.applyRow(own, row) : { ...own, ...row };
  return <>{def.render({ props, ctx, blockId: block.id, rows: block.binding ? (ctx.data[block.id] ?? []) : undefined, slot })}</>;
});

export function LayoutView({ layout, ctx, editor }: { layout: Layout; ctx: RenderContext; editor?: EditorHooks }) {
  const grid = (s: Section, parent?: Parent): ReactNode => (
    <div {...editor?.gridProps(s, parent)} className={`ol-grid ${parent ? 'ol-grid-tab' : `ol-grid-${s.width}`}`}>
      {readingOrder(childrenOf(s.blocks, parent)).map((b) => {
        const slot = b.type === TABS_TYPE ? (tab: string) => grid(s, { id: b.id, tab }) : undefined;
        return (
          <div key={b.id} {...editor?.blockProps(b, s)} className={`ol-b ol-b-${b.type} b-${b.id}`}>
            {ctx.mode === 'edit' ? (
              // Le contenu des onglets vient de la section : il justifie aussi un nouvel essai.
              <Guard watch={slot ? [b, ctx, s] : [b, ctx]} fallback={<Placeholder ctx={ctx} text={msg('Ce bloc ne peut pas être affiché')} />}><BlockContent block={b} ctx={ctx} slot={slot} /></Guard>
            ) : !ctx.omit?.has(b) && <BlockContent block={b} ctx={ctx} slot={slot} />}
            {editor?.blockExtra(b, s)}
          </div>
        );
      })}
      {editor?.gridExtra(s, parent)}
    </div>
  );
  const body = (s: Section): ReactNode => {
    if (!s.collapse) return grid(s);
    const title = <h2>{fillVars(s.collapse.title, { ...ctx.vars, page: ctx.title }).trim() || translate(ctx.lang, msg('Afficher la suite'))}</h2>;
    const head = `ol-collapse-head ol-collapse-${s.width}`;
    // L'éditeur garde la section dépliée : ses blocs restent accessibles.
    if (ctx.mode === 'edit') return <div className="ol-collapse"><div className={head}>{title}</div>{grid(s)}</div>;
    return <details className="ol-collapse" open={s.collapse.open}><summary className={head}>{title}</summary>{grid(s)}</details>;
  };
  return layout.sections.map((s) => (
    <section key={s.id} {...editor?.sectionProps(s)} className={`ol-section s-${s.id}`}>
      {body(s)}
      {editor?.sectionExtra(s)}
    </section>
  ));
}

/** Titres de la page, avec des ancres uniques, pour le bloc Index. */
export function collectHeadings(layout: Layout, data: RenderContext['data'] = {}, vars: Vars = {}): Heading[] {
  const used = new Set<string>();
  const out: Heading[] = [];
  const walk = (inside: Layout) => {
    for (const s of inside.sections)
      for (const b of displayOrder(s.blocks)) {
        if (b.inner) walk(b.inner);
        if (b.type !== 'title' && b.type !== 'hero') continue;
        const text = String((b.binding && data[b.id]?.[0]?.text) || fillVars(String(b.props.text || ''), vars)).trim();
        if (!text) continue;
        const base = slugify(text) || 'section';
        let anchor = base;
        for (let n = 2; used.has(anchor); n++) anchor = `${base}-${n}`;
        used.add(anchor);
        out.push({ blockId: b.id, anchor, level: Number(b.props.level ?? (b.type === 'hero' ? 1 : 2)), text });
      }
  };
  walk(layout);
  return out;
}

/** CSS complet d'une page : thème, blocs, puis CSS libres. Identique dans l'éditeur et sur le site. */
export function pageCss(theme: Pick<Theme, 'tokens' | 'css'> | null, contents: Pick<Content, 'layout' | 'css'>[], keepRows = false): string {
  return [themeCss(theme?.tokens ?? zTokens.parse({}), BASE_CSS, theme?.css ?? ''), ...contents.map((c) => layoutCss(c.layout, keepRows)), ...contents.map((c) => safeCss(c.css))].join('\n');
}
