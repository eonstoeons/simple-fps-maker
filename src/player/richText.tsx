/**
 * The simple formatting used in documents and slides: "# " starts a heading,
 * **bold**, *italic*, and a blank line starts a new paragraph. Anything else
 * is shown exactly as written (no HTML is ever read from the text).
 */
import type { ReactNode } from 'react';

function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /\*\*([^*]+)\*\*|\*([^*]+)\*/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let n = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1] !== undefined) out.push(<strong key={`${key}b${n++}`}>{m[1]}</strong>);
    else out.push(<em key={`${key}i${n++}`}>{m[2]}</em>);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function RichText({ text, className }: { text: string; className?: string }) {
  const blocks = text.replace(/\r\n?/g, '\n').split(/\n{2,}/);
  return (
    <div className={className}>
      {blocks.map((b, i) => {
        const lines = b.split('\n');
        if (lines.length === 1 && /^#{1,3} /.test(b)) {
          const level = /^#+/.exec(b)![0].length;
          const content = inline(b.replace(/^#+ /, ''), `h${i}`);
          return level === 1 ? <h3 key={i}>{content}</h3> : <h4 key={i}>{content}</h4>;
        }
        return (
          <p key={i}>
            {lines.map((l, j) => {
              const heading = /^#{1,3} /.test(l);
              const content = inline(l.replace(/^#{1,3} /, ''), `${i}-${j}`);
              return (
                <span key={j} className={heading ? 'rt-heading' : undefined}>
                  {j > 0 && <br />}
                  {content}
                </span>
              );
            })}
          </p>
        );
      })}
    </div>
  );
}
