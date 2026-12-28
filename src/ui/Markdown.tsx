import React from 'react';

/**
 * A small renderer for the explanations the AI writes: headings, lists, tables, bold, italic, code.
 * Enough for a grammar note, without pulling in a Markdown library.
 */

function inline(text: string, keyPrefix: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let n = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const token = m[0];
    const key = `${keyPrefix}_${n++}`;
    if (token.startsWith('**')) out.push(<strong key={key}>{token.slice(2, -2)}</strong>);
    else if (token.startsWith('`')) out.push(<span key={key} className="font-word font-semibold text-primary">{token.slice(1, -1)}</span>);
    else out.push(<em key={key} className="font-word">{token.slice(1, -1)}</em>);
    last = m.index + token.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const isTableRow = (line: string) => /^\s*\|.*\|\s*$/.test(line);
const isTableDivider = (line: string) => /^\s*\|?[\s:|-]+\|?\s*$/.test(line) && line.includes('-');
const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

export const Markdown: React.FC<{ text: string; className?: string }> = ({ text, className = '' }) => {
  const lines = (text || '').replace(/\r/g, '').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }

    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      const big = heading[1].length <= 2;
      blocks.push(
        <h3 key={key++} className={`${big ? 'text-lg' : 'text-base'} font-bold mt-5 first:mt-0`}>
          {inline(heading[2], `h${key}`)}
        </h3>
      );
      i++;
      continue;
    }

    if (isTableRow(line)) {
      const rows: string[][] = [];
      while (i < lines.length && isTableRow(lines[i])) {
        if (!isTableDivider(lines[i])) rows.push(cells(lines[i]));
        i++;
      }
      const [head, ...body] = rows;
      blocks.push(
        <div key={key++} className="overflow-x-auto -mx-1 px-1">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr>
                {head.map((c, ci) => (
                  <th key={ci} className="text-left font-bold text-muted py-2 pr-3 border-b border-edge align-bottom">
                    {inline(c, `th${key}_${ci}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {body.map((row, ri) => (
                <tr key={ri}>
                  {row.map((c, ci) => (
                    <td key={ci} className="py-2 pr-3 border-b border-edge align-top">
                      {inline(c, `td${key}_${ri}_${ci}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    const bullet = /^\s*([-*•]|\d+[.)])\s+(.*)$/;
    if (bullet.test(line)) {
      const ordered = /^\s*\d+[.)]\s+/.test(line);
      const items: string[] = [];
      while (i < lines.length && bullet.test(lines[i])) {
        items.push(bullet.exec(lines[i])![2]);
        i++;
      }
      const List = ordered ? 'ol' : 'ul';
      blocks.push(
        <List key={key++} className={`${ordered ? 'list-decimal' : 'list-disc'} pl-5 space-y-1.5 marker:text-muted`}>
          {items.map((item, ii) => (
            <li key={ii}>{inline(item, `li${key}_${ii}`)}</li>
          ))}
        </List>
      );
      continue;
    }

    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4})\s+/.test(lines[i]) && !isTableRow(lines[i]) && !bullet.test(lines[i])) {
      para.push(lines[i].trim());
      i++;
    }
    blocks.push(<p key={key++}>{inline(para.join(' '), `p${key}`)}</p>);
  }

  return <div className={`space-y-3 leading-relaxed ${className}`}>{blocks}</div>;
};
