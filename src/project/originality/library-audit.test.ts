/**
 * Static originality audit of the authored libraries: every string literal in the generators' source (names,
 * phrases, document and dialogue fragments, premises) is run through the originality check. Hits are reported with
 * the file, the line and the owning builder; ORIG never edits their files. Known hits waiting for their owner are
 * listed in KNOWN (by file and a hash of the literal) with their bug id, so a new hit fails the test.
 *
 * Run it again as the libraries grow: npx vitest run src/project/originality/library-audit.test.ts
 */
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkName, checkText, type OriginalityFinding } from './check';
import { h53 } from './hash';
import { literals } from './literals';

const ROOT = join(__dirname, '..', '..', '..');

/** The libraries and their owners. */
const LIBRARIES: { path: string; owner: string }[] = [
  { path: 'src/project/campaigngen/story', owner: 'STORY' },
  { path: 'src/project/campaigngen', owner: 'CAMP' },
  { path: 'src/project/generator', owner: 'LVL' },
  { path: 'src/project/boomer', owner: 'PBS' },
  { path: 'src/runtime/hordeDirector.ts', owner: 'MPH' },
  { path: 'src/project/multiplayer.ts', owner: 'MPH' },
  { path: 'src/project/endless.ts', owner: 'MPH' },
];

/**
 * Hits already reported to their owner (tests/BUGS.md), waiting for a fix: "<file>#<hash of the literal>" → bug id.
 * When the owner fixes one, its entry here stops matching and can be removed.
 */
const KNOWN: Record<string, string> = {
  // STORY: a brand name in a document fragment.
  'src/project/campaigngen/story/genres.ts#9dpnot39': 'ORG-2',
  // CAMP: a well-known faction's name in a rite's name, and a respelled game title in the stand-in story.
  'src/project/campaigngen/horror.ts#ckxsexv7': 'ORG-3',
  'src/project/campaigngen/stubStory.ts#vu8pw2lb': 'ORG-3',
  // LVL: a well-known game title as a place-kind name players see.
  'src/project/generator/places.ts#55bpkx61': 'ORG-4',
  'src/project/generator/places.ts#mh4ehc93': 'ORG-4',
};
/**
 * Whole blocks already reported, by file and first/last line marker. ORG-1: the campaign generator's own blocklist
 * writes franchise names in plain text in the code (it should call this check instead).
 */
const KNOWN_BLOCKS: { file: string; from: RegExp; to: RegExp; bug: string }[] = [
  { file: 'src/project/campaigngen/names.ts', from: /^export const FORBIDDEN_TEXT/, to: /^const esc = /, bug: 'ORG-1' },
];

const isSource = (f: string) => /\.(ts|tsx)$/.test(f) && !/\.(test|spec)\.tsx?$/.test(f) && !/critic-|review-/.test(f);

function files(path: string): string[] {
  const abs = join(ROOT, path);
  if (!existsSync(abs)) return [];
  if (statSync(abs).isFile()) return isSource(abs) ? [abs] : [];
  return readdirSync(abs).flatMap((f) => files(join(path, f)));
}

interface Hit {
  file: string;
  line: number;
  owner: string;
  text: string;
  finding: OriginalityFinding;
}

function audit(): { hits: Hit[]; scanned: number; known: { bug: string; file: string; line: number }[] } {
  const hits: Hit[] = [];
  const known: { bug: string; file: string; line: number }[] = [];
  let scanned = 0;
  const seen = new Set<string>();
  for (const lib of LIBRARIES)
    for (const abs of files(lib.path)) {
      const file = relative(ROOT, abs).replace(/\\/g, '/');
      if (seen.has(file)) continue; // a file is owned by the first (most specific) library that lists it
      seen.add(file);
      const src = readFileSync(abs, 'utf8');
      const lines = src.split(/\r?\n/);
      const blocks = KNOWN_BLOCKS.filter((b) => b.file === file).map((b) => {
        const from = lines.findIndex((l) => b.from.test(l)) + 1;
        const to = lines.findIndex((l, k) => k >= from && b.to.test(l)) + 1;
        return { from, to, bug: b.bug };
      });
      for (const lit of literals(src)) {
        const t = lit.text.trim();
        // Ids, keys, file paths and code-like strings: not content.
        if (t.length < 3 || /^[a-z0-9_:./#-]+$/.test(t) || /^[A-Z0-9_]+$/.test(t)) continue;
        scanned++;
        const n = t.split(/\s+/).length;
        const asName = n <= 4;
        const f = [...(asName ? checkName(t) : []), ...checkText(t, undefined, { names: !asName })];
        if (!f.length) continue;
        const block = blocks.find((b) => lit.line >= b.from && lit.line <= b.to);
        const bug = block?.bug ?? KNOWN[`${file}#${h53(t)}`];
        if (bug) known.push({ bug, file, line: lit.line });
        else hits.push({ file, line: lit.line, owner: lib.owner, text: t, finding: f[0] });
      }
    }
  return { hits, scanned, known };
}

describe('static originality audit of the generators’ libraries', () => {
  it('finds no new well-known names, quotations or slogans in any library', () => {
    const { hits, scanned, known } = audit();
    const report = hits.map((h) => `${h.owner} ${h.file}:${h.line} "${h.text.slice(0, 80)}" — ${h.finding.why}`).join('\n');
    if (hits.length) console.log(`Originality audit, ${hits.length} new hit(s):\n${report}`);
    if (known.length)
      console.log(`Originality audit: ${known.length} known hit(s) waiting for their owner (${[...new Set(known.map((k) => k.bug))].join(', ')}).`);
    expect(scanned).toBeGreaterThan(100);
    expect(report).toBe('');
  });

  it('reads string literals the way the audit needs', () => {
    const src = "const a = 'one'; // 'not this'\n/* 'nor this' */ const b = `two ${'x'} three`;\nconst c = \"it's\";";
    expect(literals(src)).toEqual([
      { text: 'one', line: 1 },
      { text: 'two   three', line: 2 },
      { text: "it's", line: 3 },
    ]);
  });
});
