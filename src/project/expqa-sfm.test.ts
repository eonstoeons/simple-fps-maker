/**
 * EXPQA (independent export tester): the .sfm project file, held out from the owner's export spec Phase 3 B/C and 8:
 * a backup reads back exactly; versioned; damaged, cut-short, foreign and too-new files are refused in plain words;
 * a missing picture or sound is reported, never silently dropped; information the app does not know is not
 * silently thrown away.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ProjectError, serializeProject } from './normalize';
import { buildPackage, readPackage } from './package';
import { createZip, readZip } from './zip';

const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`../../tests/fixtures/legacy/${name}`, import.meta.url)));
const enc = new TextEncoder();
const dec = new TextDecoder();

/** Words a non-coder should never see in an error about their file. */
const JARGON = /undefined|null|NaN|TypeError|RangeError|SyntaxError|Unexpected token|JSON|offset|EOCD|central directory|inflate|deflate|CRC|stack|\bat\s+\w+\s*\(/i;

async function refusal(bytes: Uint8Array): Promise<string> {
  try {
    await readPackage(bytes);
  } catch (e) {
    expect(e, String(e)).toBeInstanceOf(ProjectError);
    return (e as Error).message;
  }
  throw new Error('the file was accepted');
}

async function withProject(edit: (raw: Record<string, unknown>) => void, src = 'rich.sfm'): Promise<Uint8Array> {
  const zip = await readZip(fixture(src));
  const raw = JSON.parse(dec.decode(zip.get('project.json')!)) as Record<string, unknown>;
  edit(raw);
  zip.set('project.json', enc.encode(JSON.stringify(raw)));
  return createZip([...zip.entries()].map(([name, data]) => ({ name, data })));
}

describe('EXPQA .sfm: a backup reads back exactly', () => {
  for (const name of ['rich.sfm', 'campaign-3-episodes.sfm', 'two.sfm']) {
    it(`${name}: write → read gives the same project and the same file bytes, with no repairs`, async () => {
      const first = await readPackage(fixture(name));
      const bytes = await buildPackage(first.project, first.files);
      const second = await readPackage(bytes);
      expect(second.repairs).toEqual([]);
      expect(serializeProject(second.project)).toBe(serializeProject(first.project));
      expect([...second.files.keys()].sort()).toEqual([...first.files.keys()].sort());
      for (const [k, v] of first.files) expect(Buffer.from(second.files.get(k)!).equals(Buffer.from(v)), k).toBe(true);
      // And a third time: stable (no drift between saves).
      const third = await readPackage(await buildPackage(second.project, second.files));
      expect(serializeProject(third.project)).toBe(serializeProject(second.project));
    });
  }

  it('the file says what it is and which project format version it holds', async () => {
    const first = await readPackage(fixture('rich.sfm'));
    const zip = await readZip(await buildPackage(first.project, first.files));
    const manifest = JSON.parse(dec.decode(zip.get('manifest.json')!));
    const project = JSON.parse(dec.decode(zip.get('project.json')!));
    expect(manifest.kind).toBe('simple-fps-maker/package');
    expect(typeof project.version).toBe('number');
    expect(project.format).toBe('simple-fps-maker/project');
  });

  it('every own picture and sound is in the file, byte for byte', async () => {
    const first = await readPackage(fixture('rich.sfm'));
    expect(first.files.size).toBeGreaterThan(0);
    const zip = await readZip(await buildPackage(first.project, first.files));
    for (const a of first.project.assets) {
      const key = a.file ?? a.id;
      if (!first.files.has(key)) continue;
      expect(Buffer.from(zip.get(`assets/${key}`)!).equals(Buffer.from(first.files.get(key)!)), a.name).toBe(true);
    }
  });
});

describe('EXPQA .sfm: bad files are refused in plain words', () => {
  it('an empty file', async () => {
    const msg = await refusal(new Uint8Array(0));
    expect(msg).not.toMatch(JARGON);
  });

  it('a file cut short (half a download)', async () => {
    const b = fixture('campaign-3-episodes.sfm');
    const msg = await refusal(b.slice(0, Math.floor(b.length / 2)));
    expect(msg).not.toMatch(JARGON);
  });

  it('a damaged file (bytes changed inside the project)', async () => {
    const b = fixture('campaign-3-episodes.sfm').slice();
    // Flip bytes in the middle of project.json's packed data.
    for (let i = 200; i < 240; i++) b[i] ^= 0x5a;
    const msg = await refusal(b);
    expect(msg).not.toMatch(JARGON);
  });

  it('a file that is not a project at all (a picture)', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
    const msg = await refusal(png);
    expect(msg).not.toMatch(JARGON);
  });

  it('a zip with no project in it', async () => {
    const msg = await refusal(await createZip([{ name: 'readme.txt', data: enc.encode('hello') }]));
    expect(msg).not.toMatch(JARGON);
  });

  it('a project from a newer version of the app says to update', async () => {
    const msg = await refusal(await withProject((raw) => (raw.version = 999)));
    expect(msg).toMatch(/newer/i);
    expect(msg).not.toMatch(JARGON);
  });
});

describe('EXPQA .sfm: nothing is lost without a word', () => {
  it('a picture whose file is missing from the package is reported by name', async () => {
    const zip = await readZip(fixture('rich.sfm'));
    const raw = JSON.parse(dec.decode(zip.get('project.json')!)) as { assets: { name: string }[] };
    const name = raw.assets[0].name;
    const bytes = await createZip([...zip.entries()].filter(([k]) => !k.startsWith('assets/')).map(([n, data]) => ({ name: n, data })));
    const r = await readPackage(bytes);
    expect(r.repairs.join(' ')).toContain(name);
  });

  it('an object type this version does not know is reported, not silently removed', async () => {
    const bytes = await withProject((raw) => {
      const levels = raw.levels as { floors: { things: unknown[] }[] }[];
      const t = levels[0].floors[0].things[0] as Record<string, unknown>;
      levels[0].floors[0].things.push({ ...t, id: 'thg_future1', type: 'future_gadget' });
    });
    const r = await readPackage(bytes);
    expect(r.repairs.length, 'repairs should say an object was left out').toBeGreaterThan(0);
  });

  it('project information this version does not know is not silently thrown away (spec 3B: "Do not silently discard")', async () => {
    const bytes = await withProject((raw) => {
      raw.futureFeature = { kept: 'by a newer version' };
    });
    const r = await readPackage(bytes);
    const kept = JSON.stringify(r.project).includes('by a newer version');
    const said = r.repairs.some((x) => /not (supported|known)|newer|left out|kept/i.test(x));
    expect(kept || said, `neither kept nor reported; repairs: ${JSON.stringify(r.repairs)}`).toBe(true);
  });
});
