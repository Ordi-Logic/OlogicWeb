import { memo, type HTMLAttributes, type ReactNode } from 'react';
import { layoutCss, readingOrder, safeCss, slugify, tokensCss, zTokens, type Block, type Content, type Layout, type Section, type Theme } from '@ologic/shared';
import { BASE_CSS } from './baseCss';
import { getBlock } from './registry';
import type { Heading, RenderContext } from './types';
import { Placeholder } from './util';

type DivProps = HTMLAttributes<HTMLElement> & { [data: `data-${string}`]: string | undefined };

/** Points d'extension utilisés par l'éditeur; absents du site public. */
export interface EditorHooks {
  sectionProps: (s: Section) => DivProps;
  sectionExtra: (s: Section) => ReactNode;
  gridProps: (s: Section) => DivProps;
  gridExtra: (s: Section) => ReactNode;
  blockProps: (b: Block, s: Section) => DivProps;
  blockExtra: (b: Block, s: Section) => ReactNode;
}

const boundProps = (block: Block, ctx: RenderContext): Record<string, unknown> => {
  const def = getBlock(block.type);
  const row = block.binding && !def?.bindsList ? ctx.data[block.id]?.[0] : undefined;
  if (!def || !row) return block.props;
  return def.applyRow ? def.applyRow(block.props, row) : { ...block.props, ...row };
};

const BlockContent = memo(function BlockContent({ block, ctx }: { block: Block; ctx: RenderContext }) {
  const def = getBlock(block.type);
  if (!def) return <Placeholder ctx={ctx}>Type de bloc inconnu : {block.type}</Placeholder>;
  return <>{def.render({ props: { ...def.defaults, ...boundProps(block, ctx) }, ctx, blockId: block.id, rows: block.binding ? (ctx.data[block.id] ?? []) : undefined })}</>;
});

export function LayoutView({ layout, ctx, editor }: { layout: Layout; ctx: RenderContext; editor?: EditorHooks }) {
  return layout.sections.map((s) => (
    <section key={s.id} {...editor?.sectionProps(s)} className={`ol-section s-${s.id}`}>
      <div {...editor?.gridProps(s)} className={`ol-grid ol-grid-${s.width}`}>
        {readingOrder(s.blocks).map((b) => (
          <div key={b.id} {...editor?.blockProps(b, s)} className={`ol-b ol-b-${b.type} b-${b.id}`}>
            <BlockContent block={b} ctx={ctx} />
            {editor?.blockExtra(b, s)}
          </div>
        ))}
        {editor?.gridExtra(s)}
      </div>
      {editor?.sectionExtra(s)}
    </section>
  ));
}

/** Titres de la page, avec des ancres uniques, pour le bloc Index. */
export function collectHeadings(layout: Layout, data: RenderContext['data'] = {}): Heading[] {
  const used = new Set<string>();
  const out: Heading[] = [];
  for (const s of layout.sections)
    for (const b of readingOrder(s.blocks)) {
      if (b.type !== 'title' && b.type !== 'hero') continue;
      const text = String((b.binding && data[b.id]?.[0]?.text) || b.props.text || '').trim();
      if (!text) continue;
      const base = slugify(text) || 'section';
      let anchor = base;
      for (let n = 2; used.has(anchor); n++) anchor = `${base}-${n}`;
      used.add(anchor);
      out.push({ blockId: b.id, anchor, level: Number(b.props.level ?? (b.type === 'hero' ? 1 : 2)), text });
    }
  return out;
}

/** CSS complet d'une page : thème, blocs, puis CSS libres. Identique dans l'éditeur et sur le site. */
export function pageCss(theme: Pick<Theme, 'tokens' | 'css'> | null, contents: Pick<Content, 'layout' | 'css'>[], keepRows = false): string {
  return [tokensCss(theme?.tokens ?? zTokens.parse({})), BASE_CSS, safeCss(theme?.css ?? ''), ...contents.map((c) => layoutCss(c.layout, keepRows)), ...contents.map((c) => safeCss(c.css))].join('\n');
}
