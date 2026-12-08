/**
 * The string literals of a TypeScript source file, for the static originality audit of the generators' libraries
 * (library-audit.test.ts). Comments are skipped; the `${…}` parts of a template become a space. Regular expressions
 * that contain quotes may confuse it (none of the libraries' word lists do).
 */
export function literals(src: string): { text: string; line: number }[] {
  const out: { text: string; line: number }[] = [];
  let i = 0;
  let line = 1;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === '\n') {
      line++;
      i++;
    } else if (c === '/' && src[i + 1] === '/') {
      while (i < n && src[i] !== '\n') i++;
    } else if (c === '/' && src[i + 1] === '*') {
      i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n') line++;
        i++;
      }
      i += 2;
    } else if (c === "'" || c === '"' || c === '`') {
      const start = line;
      let s = '';
      i++;
      while (i < n && src[i] !== c) {
        if (src[i] === '\\') {
          s += src[i + 1] === 'n' ? ' ' : src[i + 1];
          i += 2;
          continue;
        }
        if (c === '`' && src[i] === '$' && src[i + 1] === '{') {
          let depth = 1;
          i += 2;
          while (i < n && depth) {
            if (src[i] === '{') depth++;
            else if (src[i] === '}') depth--;
            else if (src[i] === '\n') line++;
            i++;
          }
          s += ' ';
          continue;
        }
        if (src[i] === '\n') line++;
        s += src[i];
        i++;
      }
      i++;
      out.push({ text: s, line: start });
    } else i++;
  }
  return out;
}
