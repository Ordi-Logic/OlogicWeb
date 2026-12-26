import { Monitor, Smartphone, Tablet } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { collectHeadings, expandLayout, type RenderContext } from '@ologic/blocks';
import { allBlocks, type Content, type Theme } from '@ologic/shared';
import { api } from '../api';
import { showError } from '../ui';
import { useEditor } from './store';

export interface EditorContext { ctx: RenderContext; theme: Theme | null; header: Content | null; footer: Content | null }

/** Données liées et sommaire, recalculés seulement quand ce qui les détermine change. */
export function useRenderContext(base: EditorContext | undefined, content: Content) {
  const [resolved, setResolved] = useState<{ data: RenderContext['data']; errors: Record<string, string> }>({ data: {}, errors: {} });
  const expand = (c: Content) => expandLayout(c.layout, base?.ctx.blockTemplates, base?.ctx.language);
  const main = expand(content);
  const bound = useMemo(() => {
    const blocks = [content, base?.header, base?.footer].flatMap((c) => (c ? allBlocks(expandLayout(c.layout, base?.ctx.blockTemplates, base?.ctx.language)) : [])).filter((b) => b.binding);
    return JSON.stringify(blocks.map(({ id, type, binding }) => ({ id, type, binding })));
  }, [content, base]);
  useEffect(() => {
    if (bound === '[]') return setResolved({ data: {}, errors: {} });
    let current = true;
    const timer = setTimeout(() => {
      api.post<typeof resolved>('/api/editor/data', { blocks: JSON.parse(bound) }).then((r) => current && setResolved(r)).catch(showError);
    }, 300);
    return () => { current = false; clearTimeout(timer); };
  }, [bound]);
  const headings = JSON.stringify(collectHeadings(main, resolved.data, { ...base?.ctx.vars, page: content.title }));
  const ctx = useMemo(() => base && { ...base.ctx, title: content.title, data: resolved.data, headings: JSON.parse(headings) as RenderContext['headings'] }, [base, content.title, resolved.data, headings]);
  return { ctx, errors: resolved.errors };
}

export function DeviceSwitch() {
  const device = useEditor((s) => s.device);
  return (
    <div className="segmented" role="group" aria-label="Taille d'écran">
      {([['desktop', 'Ordinateur', Monitor], ['tablet', 'Tablette', Tablet], ['mobile', 'Mobile', Smartphone]] as const).map(([d, l, Icon]) => <button key={d} type="button" title={l} aria-label={l} aria-pressed={device === d} onClick={() => useEditor.setState({ device: d })}><Icon size={17} /></button>)}
    </div>
  );
}
