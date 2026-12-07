/**
 * The representative project of spec 1, §11.6, as a backup file (.sfm), for the export and import tests:
 * Campaign 1 (Episode 1: Gate, Yard; Episode 2: Tower), the Horde map The Pit, the Arena maps Arena One and Arena Two.
 * It has campaign progression (exits, an episode ending), co-op types, Horde entries, Deathmatch starts, team starts,
 * its own pictures (walls, a story slide, a map card picture), a sound, and story (an intro with a picture, a diary, a
 * guard who talks). Pictures are real PNG files, so an exported game really loads them.
 *
 * Written as a project file by hand (the app reads it as any saved project, filling in the defaults), so Playwright can
 * build it without loading the app's own modules; src/project/release.test.ts checks it reads with nothing to repair.
 */
import { deflateSync } from 'node:zlib';
import { crc32, createZip } from '../../src/project/zip';

/** A solid-colour PNG, w × h. */
export function solidPng(w: number, h: number, rgb: [number, number, number]): Uint8Array {
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length);
    const v = new DataView(out.buffer);
    v.setUint32(0, data.length);
    out.set(new TextEncoder().encode(type), 4);
    out.set(data, 8);
    v.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
  };
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w);
  dv.setUint32(4, h);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const raw = new Uint8Array(h * (1 + w * 3));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(rgb, y * (1 + w * 3) + 1 + x * 3);
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** A short silent WAV. */
function silentWav(): Uint8Array {
  const n = 800;
  const b = new Uint8Array(44 + n);
  const v = new DataView(b.buffer);
  const s = (o: number, t: string) => b.set(new TextEncoder().encode(t), o);
  s(0, 'RIFF');
  v.setUint32(4, 36 + n, true);
  s(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true);
  v.setUint32(28, 8000, true);
  v.setUint16(32, 1, true);
  v.setUint16(34, 8, true);
  s(36, 'data');
  v.setUint32(40, n, true);
  b.fill(128, 44);
  return b;
}

type Raw = Record<string, unknown>;
type Types = { campaign: boolean; coop: boolean; deathmatch: boolean; team: boolean; horde: boolean };
const TYPES: Record<'campaign' | 'horde' | 'arena', Types> = {
  campaign: { campaign: true, coop: true, deathmatch: false, team: false, horde: false },
  horde: { campaign: false, coop: false, deathmatch: false, team: false, horde: true },
  arena: { campaign: false, coop: false, deathmatch: true, team: true, horde: false },
};

export const SIZE = 40;
/** The room every map has: walls round x 17–30, y 18–28; the player starts at (19, 23), the exit is at (29, 23). */
function roomCells(wall: string | null): Raw[] {
  const cells: Raw[] = [];
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const inRect = x >= 17 && x <= 30 && y >= 18 && y <= 28;
      const edge = x === 17 || x === 30 || y === 18 || y === 28;
      if (!inRect) cells.push({ kind: 'empty' });
      else if (edge) cells.push({ kind: 'wall', floorHeight: 0, ceilingHeight: 8, ...(wall ? { wall } : {}) });
      else cells.push({ kind: 'floor', floorHeight: 0, ceilingHeight: 8 });
    }
  return cells;
}

export interface Game {
  /** The project file as written (project.json). */
  raw: Raw;
  /** Its pictures and sounds, by file key. */
  files: Map<string, Uint8Array>;
  /** Ids, by what they are. */
  ids: { maps: string[]; episodes: string[]; campaign: string };
}

/** The representative project; `prefix` keeps two apart (ids), `names` lets two share map names. */
export function representativeGame(
  prefix = 'rep',
  names = { title: 'Release Test', maps: ['Gate', 'Yard', 'Tower', 'The Pit', 'Arena One', 'Arena Two'] },
  /** Added to the wall pictures' colours: two projects with the same file names and different pictures (slide.png and bell.wav stay the same). */
  shift = 0,
): Game {
  const id = (k: string) => `${k}_${prefix}`;
  const thing = (k: string, type: string, x: number, y: number, props: Raw = {}): Raw => ({
    id: `thg_${prefix}_${k}`,
    type,
    x: x + 0.5,
    y: y + 0.5,
    angle: 0,
    props,
  });
  const files = new Map<string, Uint8Array>();
  const assets: Raw[] = [];
  const picture = (key: string, name: string, kind: 'texture' | 'sprite', bytes: Uint8Array, w: number) => {
    const aid = `${kind === 'texture' ? 'tex' : 'spr'}_${prefix}_${key}`;
    files.set(`${aid}.f`, bytes);
    assets.push({
      id: aid,
      name,
      kind,
      mime: 'image/png',
      size: bytes.length,
      width: w,
      height: w,
      file: `${aid}.f`,
      pixelArt: true,
      ...(kind === 'texture' ? { category: 'wall' } : {}),
    });
    return aid;
  };
  const gate = picture('gate', 'gate.png', 'texture', solidPng(16, 16, [200 - shift, 40 + shift, 40]), 16);
  const yard = picture('yard', 'yard.png', 'texture', solidPng(16, 16, [40, 200 - shift, 40 + shift]), 16);
  const pit = picture('pit', 'pit.png', 'texture', solidPng(16, 16, [120, 40 + shift, 200 - shift]), 16);
  const arena = picture('arena', 'arena.png', 'texture', solidPng(16, 16, [40 + shift, 40, 200 - shift]), 16);
  const slide = picture('slide', 'slide.png', 'sprite', solidPng(32, 32, [220, 200, 60]), 32);
  const card = picture('card', 'card.png', 'sprite', solidPng(32, 32, [60, 200, 220 - shift]), 32);
  const wav = silentWav();
  const bell = `snd_${prefix}_bell`;
  files.set(`${bell}.f`, wav);
  assets.push({ id: bell, name: 'bell.wav', kind: 'sound', mime: 'audio/wav', size: wav.length, file: `${bell}.f`, duration: 0.1 });

  const mapIds = ['m1', 'm2', 'm3', 'h1', 'a1', 'a2'].map((k) => `lvl_${prefix}_${k}`);
  const level = (i: number, kind: keyof typeof TYPES, wall: string | null, things: Raw[], more: Raw = {}): Raw => ({
    id: mapIds[i],
    name: names.maps[i],
    width: SIZE,
    height: SIZE,
    floors: [
      { id: `flr_${prefix}_${i}`, name: 'Ground', elevation: 0, cells: roomCells(wall), things: [thing(`${i}_start`, 'player_start', 19, 23), ...things] },
    ],
    environment: {},
    story: { events: [], cutscenes: [] },
    modes: TYPES[kind],
    ...more,
  });
  const exit = (i: number) => thing(`${i}_exit`, 'exit', 29, 23);
  const seqIntro = id('seq_intro');
  const seqEnd = id('seq_end');
  const diary = id('doc_diary');
  const guard = id('spk_guard');
  const talk = id('dlg_greeting');
  const levels = [
    level(0, 'campaign', gate, [exit(0)], {
      picture: card,
      description: 'Where it starts.',
      story: {
        intro: seqIntro,
        events: [
          { id: id('evt_talk'), name: 'Talk', trigger: { kind: 'start' }, actions: [{ do: 'dialogue', id: talk }], once: true },
          {
            id: id('evt_short'),
            name: 'Shortcut',
            trigger: { kind: 'use' },
            actions: [{ do: 'goto', episode: null, level: mapIds[2], transition: null }],
            once: true,
          },
        ],
        cutscenes: [],
      },
    }),
    level(1, 'campaign', yard, [exit(1), thing('diary', 'document', 24, 23, { doc: diary })]),
    level(2, 'campaign', null, [exit(2)]),
    level(3, 'horde', pit, [thing('he1', 'horde_spawn', 28, 20), thing('he2', 'horde_spawn', 28, 26)]),
    ...[4, 5].map((i) =>
      level(i, 'arena', arena, [
        thing(`${i}_dm1`, 'start_dm', 20, 20),
        thing(`${i}_dm2`, 'start_dm', 28, 20),
        thing(`${i}_dm3`, 'start_dm', 20, 26),
        thing(`${i}_dm4`, 'start_dm', 28, 26),
        thing(`${i}_r1`, 'start_red', 21, 22),
        thing(`${i}_r2`, 'start_red', 21, 24),
        thing(`${i}_b1`, 'start_blue', 27, 22),
        thing(`${i}_b2`, 'start_blue', 27, 24),
      ]),
    ),
  ];
  const episodes = [
    { id: `eps_${prefix}_1`, name: 'Episode 1', description: '', levels: [mapIds[0], mapIds[1]], cover: gate },
    { id: `eps_${prefix}_2`, name: 'Episode 2', description: '', levels: [mapIds[2]], ending: seqEnd },
  ];
  const campaign = `cmp_${prefix}_1`;
  const raw: Raw = {
    format: 'simple-fps-maker/project',
    version: 2,
    id: `prj_${prefix}`,
    name: names.title,
    createdAt: 1,
    updatedAt: 1,
    settings: {
      title: names.title,
      startLevelId: mapIds[0],
      multiplayer: { enabled: true },
      export: { play: `campaign:${campaign}` },
    },
    levels,
    assets,
    story: {
      sequences: [
        { id: seqIntro, name: 'Intro', slides: [{ id: id('sld_1'), title: 'Welcome', text: 'It begins.', image: slide, sound: bell, seconds: 5 }] },
        { id: seqEnd, name: 'Ending', slides: [{ id: id('sld_2'), title: 'The end', text: 'You made it out.', seconds: 5 }] },
      ],
      documents: [{ id: diary, name: 'Diary', kind: 'journal', title: 'Diary', pages: [{ text: 'Day one.' }] }],
      speakers: [{ id: guard, name: 'Guard', color: '#ffcc66' }],
      dialogues: [{ id: talk, name: 'Greeting', lines: [{ id: id('lin_1'), speaker: guard, text: 'Halt!' }] }],
    },
    episodes,
    campaigns: [{ id: campaign, name: 'Campaign 1', description: '', episodes: episodes.map((e) => e.id) }],
  };
  return { raw, files, ids: { maps: mapIds, episodes: episodes.map((e) => e.id), campaign } };
}

/** The project as a backup file (.sfm). */
export async function backupBytes(g: Game): Promise<Uint8Array> {
  const enc = new TextEncoder();
  return createZip([
    { name: 'manifest.json', data: enc.encode(JSON.stringify({ kind: 'simple-fps-maker/package', projectName: g.raw.name })) },
    { name: 'project.json', data: enc.encode(JSON.stringify(g.raw)) },
    ...[...g.files].map(([k, data]) => ({ name: `assets/${k}`, data })),
  ]);
}

export async function backupBase64(g: Game): Promise<string> {
  return Buffer.from(await backupBytes(g)).toString('base64');
}
