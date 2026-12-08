/**
 * RECQA (recovery tester): project fixtures for the recovery stress tests (spec Phase 12 "Stress tests").
 * small: 1-2 hand-made maps; medium: 4-6 generated maps, an episode, a few files, story; large: 16-24 maps
 * (campaign maps with checkpoints, a horde and a deathmatch map), 4 episodes, a campaign, ~1.5-2.5 MB of imported
 * files, long story documents and dialogue, and Persistent World Respawn on half of them.
 * Maps come from a small pool of generated maps (cached on disk), each added with fresh ids, so a fixture costs
 * milliseconds. Test-only: nothing in the app imports this file.
 */
import { createProjectFromTemplate } from './templates';
import { addGenerated } from './generator/project';
import { generateMap, type GenResult } from './generator';
import { newEpisode, newCampaign } from './campaign';
import { normalizeProject } from './normalize';
import type { AssetMeta, Project } from './types';

export type Tier = 'small' | 'medium' | 'large';

export interface Pool {
  small: GenResult[];
  medium: GenResult[];
  large: GenResult[];
  horde: GenResult;
  dm: GenResult;
}

/** Generate the pool (about 10-40 s); callers cache it with JSON. */
export function makePool(): Pool {
  const gen = (code: string, size: 'small' | 'medium' | 'large', mode: 'campaign' | 'horde' | 'deathmatch' = 'campaign') =>
    generateMap({ code, size, mode, checkpoints: mode === 'campaign' ? 'normal' : undefined });
  return {
    small: ['RQSA-0001', 'RQSA-0002', 'RQSA-0003'].map((c) => gen(c, 'small')),
    medium: ['RQMA-0001', 'RQMA-0002', 'RQMA-0003'].map((c) => gen(c, 'medium')),
    large: ['RQLA-0001', 'RQLA-0002'].map((c) => gen(c, 'large')),
    horde: gen('RQHA-0001', 'medium', 'horde'),
    dm: gen('RQDA-0001', 'medium', 'deathmatch'),
  };
}

/** A small deterministic random number generator (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function noiseFile(bytes: number, r: () => number): Uint8Array {
  const out = new Uint8Array(bytes);
  for (let i = 0; i < bytes; i++) out[i] = (r() * 256) | 0;
  return out;
}

function longText(n: number, r: () => number): string {
  const words = ['the', 'door', 'was', 'sealed', 'after', 'night', 'shift', 'we', 'heard', 'them', 'below', 'radio', 'static', 'keep', 'moving', 'north'];
  const out: string[] = [];
  for (let i = 0; i < n; i++) out.push(words[(r() * words.length) | 0]);
  return out.join(' ');
}

export interface Fixture {
  project: Project;
  files: Map<string, Uint8Array>;
}

/** Fixture `i` of a tier: always the same project for the same (tier, i). */
export function makeFixture(tier: Tier, i: number, pool: Pool): Fixture {
  const r = rng((tier === 'small' ? 1000 : tier === 'medium' ? 2000 : 3000) + i);
  const name = `RQA ${tier} ${String(i).padStart(3, '0')}`;
  let p: Project = createProjectFromTemplate(name, i % 2 ? 'two-rooms' : 'starter-room');
  p = { ...p, id: `prj_rqa_${tier}_${i}` };
  const files = new Map<string, Uint8Array>();
  const assets: AssetMeta[] = [];
  const addFile = (bytes: number) => {
    const id = `ast_rqa_${tier}_${i}_${assets.length}`;
    assets.push({ id, name: `Sound ${assets.length + 1}`, kind: 'sound', mime: 'audio/wav', size: bytes, duration: 1 });
    files.set(id, noiseFile(bytes, r));
  };
  const add = (g: GenResult, nm: string) => {
    const a = addGenerated(p, g, { name: nm });
    p = a.project;
    return a.levelId;
  };
  if (tier === 'small') {
    if (i % 3 === 0) add(pool.small[i % pool.small.length], `${name} extra`);
  } else if (tier === 'medium') {
    const n = 4 + (i % 3);
    const ids: string[] = [];
    for (let k = 0; k < n; k++)
      ids.push(add(k % 2 ? pool.small[(i + k) % pool.small.length] : pool.medium[(i + k) % pool.medium.length], `${name} map ${k + 1}`));
    p = { ...p, episodes: [...p.episodes, newEpisode(`${name} episode`, ids)] };
    for (let k = 0; k < 3; k++) addFile(8_000 + ((r() * 16_000) | 0));
  } else {
    const n = 16 + (i % 9);
    const eps: string[][] = [[], [], [], []];
    for (let k = 0; k < n; k++) {
      const src =
        k % 5 === 0 ? pool.large[(i + k) % pool.large.length] : k % 2 ? pool.medium[(i + k) % pool.medium.length] : pool.small[(i + k) % pool.small.length];
      eps[k % 4].push(add(src, `${name} map ${k + 1}`));
    }
    add(pool.horde, `${name} horde`);
    add(pool.dm, `${name} arena`);
    const episodes = eps.map((ids, k) => newEpisode(`${name} episode ${k + 1}`, ids));
    p = { ...p, episodes: [...p.episodes, ...episodes] };
    p = { ...p, campaigns: [...p.campaigns, { ...newCampaign(`${name} campaign`), episodes: episodes.map((e) => e.id) }] };
    const total = 1_500_000 + ((r() * 1_000_000) | 0);
    for (let k = 0; k < 30; k++) addFile((total / 30) | 0);
    if (i % 2) p = { ...p, settings: { ...p.settings, checkpointRespawn: 'persistent' } };
  }
  if (tier !== 'small') {
    const docs = Array.from({ length: tier === 'large' ? 12 : 3 }, (_, k) => ({
      id: `doc_rqa_${tier}_${i}_${k}`,
      name: `Log ${k + 1}`,
      kind: 'journal',
      title: `Log ${k + 1}`,
      author: 'Night guard',
      date: 'Day 3',
      pages: Array.from({ length: tier === 'large' ? 4 : 1 }, () => ({ text: longText(tier === 'large' ? 400 : 80, r), image: null })),
      style: 'paper',
      background: null,
      audio: null,
    }));
    p = { ...p, story: { ...p.story, documents: [...p.story.documents, ...(docs as unknown as Project['story']['documents'])] } };
  }
  p = { ...p, assets: [...p.assets, ...assets] };
  // As the app holds it: normalized (defaults filled in), so a backup and a restore can be compared to it exactly.
  const { project } = normalizeProject(JSON.parse(JSON.stringify(p)));
  project.id = p.id;
  return { project, files };
}

/** Everything a restore must bring back, as one string (order-stable JSON of the project minus save times). */
export function fingerprint(p: Project): string {
  const { updatedAt: _u, ...rest } = p as Project & { updatedAt: number };
  void _u;
  return JSON.stringify(rest);
}
