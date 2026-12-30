import type { ReactNode } from 'react';

/*
 * Mise en forme des réponses de l'assistant : titres, listes, tableaux, gras et code. Aucun HTML, image ni lien : un
 * texte piégé ne doit rien pouvoir charger ni envoyer.
 */
const inline = (text: string): ReactNode[] =>
  text.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') && part.length > 4 ? <strong key={i}>{part.slice(2, -2)}</strong> : part.startsWith('`') && part.endsWith('`') && part.length > 2 ? <code key={i}>{part.slice(1, -1)}</code> : part);

const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
const ITEM = /^\s*([-*]|\d+\.)\s+/;

export function Markdown({ text }: { text: string }) {
  const lines = text.split('\n');
  const out: ReactNode[] = [];
  let i = 0;
  const take = (test: (l: string) => boolean) => {
    const block: string[] = [];
    while (i < lines.length && test(lines[i]!)) block.push(lines[i++]!);
    return block;
  };
  while (i < lines.length) {
    const line = lines[i]!;
    const key = out.length;
    if (line.startsWith('```')) {
      i++;
      out.push(<pre key={key}>{take((l) => !l.startsWith('```')).join('\n')}</pre>);
      i++;
    } else if (/^#{1,6}\s/.test(line)) {
      out.push(<h4 key={key}>{inline(line.replace(/^#+\s/, ''))}</h4>);
      i++;
    } else if (line.trim().startsWith('|')) {
      const [head, ...rows] = take((l) => l.trim().startsWith('|')).filter((l) => !/^[\s|:-]+$/.test(l)).map(cells);
      out.push(
        <div key={key} className="ai-table"><table>
          <thead><tr>{head?.map((c, n) => <th key={n}>{inline(c)}</th>)}</tr></thead>
          <tbody>{rows.map((r, n) => <tr key={n}>{r.map((c, m) => <td key={m}>{inline(c)}</td>)}</tr>)}</tbody>
        </table></div>,
      );
    } else if (ITEM.test(line)) {
      const Tag = /^\s*\d/.test(line) ? 'ol' : 'ul';
      out.push(<Tag key={key}>{take((l) => ITEM.test(l)).map((l, n) => <li key={n}>{inline(l.replace(ITEM, ''))}</li>)}</Tag>);
    } else if (!line.trim()) {
      i++;
    } else {
      i++;
      out.push(<p key={key}>{inline([line, ...take((l) => l.trim() !== '' && !/^(```|#{1,6}\s|\s*\|)/.test(l) && !ITEM.test(l))].join(' '))}</p>);
    }
  }
  return <>{out}</>;
}
