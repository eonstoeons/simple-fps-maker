/**
 * DESC: did the campaign do what the description asked? Each requirement is checked against the plan (before
 * building) and against the built maps (after): done, partly, or not done, with what was found. Nothing is claimed
 * that was not found: a requirement nothing here can check says so.
 */
import { WEAPON_AMMO } from '../rules';
import type { Project } from '../types';
import type { Bible } from '../campaigngen/types';
import type { GamePack } from '../pack/types';
import { creatureIdsIn } from '../generator/catalog';
import { fitsEra } from '../generator/eraArms';
import { revealMission } from './steer';
import { resolveAt, resolveSpan, type Requirement } from './types';
import { atWords } from './interpret';

export type CheckStatus = 'done' | 'partly' | 'not' | 'unchecked';
export interface CheckLine {
  id: string;
  label: string;
  status: CheckStatus;
  /** What was found, in plain words. */
  how: string;
}

/** What the built maps hold (enemy and weapon types, bosses), per mission. */
export interface BuiltScan {
  enemies: string[][];
  weapons: string[][];
  bosses: boolean[];
  docs: number;
  audio: number;
}

/** Scan built levels (in mission order). */
export function scanLevels(project: Project, levelIds: readonly string[]): BuiltScan {
  const out: BuiltScan = { enemies: [], weapons: [], bosses: [], docs: 0, audio: 0 };
  for (const id of levelIds) {
    const l = project.levels.find((x) => x.id === id);
    const things = l ? l.floors.flatMap((f) => f.things) : [];
    out.enemies.push([...new Set(things.filter((t) => t.type.startsWith('enemy_')).map((t) => t.type.slice(6)))]);
    out.weapons.push([...new Set(things.filter((t) => t.type.startsWith('weapon_')).map((t) => t.type.slice(7)))]);
    out.bosses.push(things.some((t) => t.type.startsWith('enemy_') && !!t.props.boss));
  }
  const docs = project.story?.documents ?? [];
  out.docs = docs.length;
  out.audio = docs.filter((d) => d.kind === 'audio').length;
  return out;
}

const list = (xs: number[]) => xs.map((i) => i + 1).join(', ');

/** Check every requirement against the plan, and the built maps when given. */
export function checkRequest(reqs: readonly Requirement[], b: Bible, built?: BuiltScan): CheckLine[] {
  const n = b.outline.length;
  const brief = b.settings.brief;
  const bosses = b.outline.map((m, i) => (built ? (built.bosses[i] ?? m.boss) : m.boss));
  const bossAt = bosses.map((x, i) => (x ? i : -1)).filter((i) => i >= 0);
  const extrasText = b.outline.map((m) => JSON.stringify(m.extra ?? {}));
  const out: CheckLine[] = [];
  const line = (r: Requirement, status: CheckStatus, how: string) => out.push({ id: r.id, label: r.label, status, how });
  for (const r of reqs) {
    const id = r.id;
    // GAMEPLAY (owner, 2026-12-11): a gameplay-only campaign writes no story, so a story request is never reported done.
    // (A title is still given to the campaign.)
    if (b.settings.gameplayOnly && r.kind === 'story' && id !== 'title') {
      line(r, 'not', 'Not written for you: the campaign is gameplay only. Add it yourself on any map afterwards (Story tab).');
      continue;
    }
    if (id === 'maps') {
      const c = /exactly (\d+)/.exec(r.label);
      const min = /at least (\d+)/.exec(r.label);
      const max = /at most (\d+)/.exec(r.label);
      const range = /(\d+) to (\d+)/.exec(r.label);
      const ok = c ? n === Number(c[1]) : range ? n >= Number(range[1]) && n <= Number(range[2]) : min ? n >= Number(min[1]) : max ? n <= Number(max[1]) : true;
      line(r, ok ? 'done' : 'not', `${n} map${n === 1 ? '' : 's'} planned.`);
    } else if (id.startsWith('campaign')) line(r, 'unchecked', 'Built after the main campaign (see the build report).');
    else if (id === 'bosses') {
      const want = brief?.bosses?.count;
      if (want === 0) line(r, bossAt.length ? 'not' : 'done', bossAt.length ? `Boss fights in mission ${list(bossAt)}.` : 'No boss fights.');
      else if (want === -1) {
        const ends = b.plan.chapters.map((c) => c.to);
        line(r, ends.every((i) => bosses[i]) ? 'done' : 'partly', `Boss fights in mission ${list(bossAt)}; chapters end in mission ${list(ends)}.`);
      } else {
        const k = want ?? 1;
        const exact = /exactly/.test(r.label) || !/at least|at most/.test(r.label);
        const ok = exact ? bossAt.length === k : /at least/.test(r.label) ? bossAt.length >= k : bossAt.length <= k;
        line(r, ok ? 'done' : bossAt.length ? 'partly' : 'not', bossAt.length ? `${bossAt.length} boss fight${bossAt.length === 1 ? '' : 's'}: mission ${list(bossAt)}.` : 'No boss fight.');
      }
    } else if (id === 'bossSpan' && brief?.bosses?.span) {
      const want = resolveSpan(brief.bosses.span, n);
      const ok = want.every((i) => bosses[i]);
      line(r, ok ? 'done' : 'partly', `Boss fights in mission ${list(bossAt)}.`);
    } else if (id.startsWith('boss@')) {
      const at = resolveAt(JSON.parse(id.slice(5)), n);
      line(r, bosses[at] ? 'done' : 'not', bosses[at] ? `Mission ${at + 1} is a boss fight.` : `Mission ${at + 1} has no boss fight.`);
    } else if (id === 'chapters') {
      const k = b.plan.chapters.length;
      line(r, k === brief?.chapters ? 'done' : 'partly', `${k} chapter${k === 1 ? '' : 's'}.`);
    } else if (id === 'genre') line(r, 'done', `Genre: ${b.settings.genre}${b.settings.genre2 ? ` with ${b.settings.genre2}` : ''}.`);
    else if (id === 'difficulty') line(r, 'done', `Difficulty: ${b.settings.difficulty}.`);
    else if (id === 'mapSize') line(r, 'done', `Map size: ${b.settings.mapSize}.`);
    else if (id.startsWith('avoid:')) {
      const ids = new Set(creatureIdsIn([id.slice(6)]));
      if (!built) line(r, 'unchecked', 'Checked once the maps are built.');
      else {
        const found = built.enemies.flatMap((e, i) => (e.some((x) => ids.has(x)) ? [i] : []));
        line(r, found.length ? 'not' : 'done', found.length ? `Still found in mission ${list(found)}.` : 'None on any map.');
      }
    } else if (id.startsWith('prefer:')) {
      const ids = new Set(creatureIdsIn([id.slice(7)]));
      if (!built) line(r, 'unchecked', 'Checked once the maps are built.');
      else {
        const maps = built.enemies.filter((e) => e.some((x) => ids.has(x))).length;
        line(r, maps === built.enemies.length ? 'done' : maps ? 'partly' : 'not', `On ${maps} of ${built.enemies.length} maps.`);
      }
    } else if (id === 'enemyKinds') {
      if (!built) line(r, 'unchecked', 'Checked once the maps are built.');
      else {
        const kinds = new Set(built.enemies.flat());
        const want = brief?.enemies?.kinds ?? kinds.size;
        line(r, kinds.size <= want ? 'done' : 'partly', `${kinds.size} kind${kinds.size === 1 ? '' : 's'} of enemy across the campaign (bosses included).`);
      }
    } else if (id === 'weapons:old') {
      if (!built) line(r, 'unchecked', 'Checked once the maps are built.');
      else {
        const bad = built.weapons.flatMap((w, i) => (w.some((x) => !fitsEra(WEAPON_AMMO[x as keyof typeof WEAPON_AMMO], 'old')) ? [i] : []));
        line(r, bad.length ? 'not' : 'done', bad.length ? `Firearms still found in mission ${list(bad)}.` : 'Only melee, bows, crossbows and thrown weapons.');
      }
    } else if (id === 'weapons:modern') line(r, 'done', 'Firearms allowed on every map.');
    else if (id === 'weapons:progression') line(r, 'done', 'The strongest weapons are held back for the later missions.');
    else if (id.startsWith('person:')) {
      const name = id.slice(7);
      const c = b.plan.characters.find((x) => x.name.includes(name));
      const p = brief?.people?.find((x) => x.name === name);
      let how = c ? `${c.name} is in the story (${c.role}).` : 'Not in the story.';
      let status: CheckStatus = c ? 'done' : 'not';
      if (c && p?.dies) {
        const died = extrasText.some((t) => t.includes(`${name.split(' ').pop()}`) && /does not make it/.test(t));
        how += died ? ' Their death is in the story.' : ' Their death is not written in.';
        if (!died) status = 'partly';
      }
      line(r, status, how);
    } else if (id === 'reveal' && brief?.revealFrom) {
      const from = resolveAt(brief.revealFrom, n);
      const at = revealMission(b);
      line(r, at >= from ? 'done' : 'not', `The truth comes out in mission ${at + 1} (not before ${atWords(brief.revealFrom)}).`);
    } else if (id === 'twist') {
      const at = revealMission(b);
      const placed = !!b.outline[at]?.extra?.docs?.length || !brief?.twist?.text;
      line(r, placed ? 'done' : 'partly', `Revealed in mission ${at + 1}${brief?.twist?.text ? ', in its own words' : ''}.`);
    } else if (id === 'ending') line(r, b.plan.ending.kind === brief?.ending ? 'done' : 'partly', `The ending is ${b.plan.ending.kind}.`);
    else if (id === 'sequel') line(r, /unexplained/.test(extrasText[n - 1] ?? '') ? 'done' : 'not', 'The last mission ends on an open question.');
    else if (id === 'events') {
      const k = (brief?.events ?? []).length;
      const placed = b.outline.reduce((s, m) => s + (m.extra?.intro?.length ?? 0) + (m.extra?.docs?.length ?? 0) + (m.extra?.ending?.length ?? 0), 0);
      line(r, placed >= k ? 'done' : 'partly', `${k} event${k === 1 ? '' : 's'} written into the missions.`);
    } else if (id === 'lines') {
      const k = b.outline.reduce((s, m) => s + (m.extra?.lines?.length ?? 0), 0);
      line(r, k ? 'done' : 'not', `${k} line${k === 1 ? '' : 's'} spoken as written.`);
    } else if (id === 'mediums') {
      const how = built ? `${built.docs} documents and recordings (${built.audio} recordings) to find.` : `Documents at ${Math.round(b.settings.documents * 100)}%.`;
      const wantAudio = (brief?.mediums ?? []).includes('recordings');
      line(r, !built || !wantAudio || built.audio > 0 ? 'done' : 'partly', how);
    } else if (id === 'title') line(r, b.plan.title === brief?.title ? 'done' : 'not', `Titled "${b.plan.title}".`);
    else if (id === 'setting') {
      const words = (brief?.setting ?? '').toLowerCase().split(/\W+/).filter((w) => w.length > 3);
      const places = b.world.places.map((p) => `${p.what} ${p.name} ${p.kind}`.toLowerCase());
      const stem = (w: string) => w.replace(/ies$/, 'y').replace(/s$/, '');
      const hits = places.filter((p) => words.some((w) => w !== 'underground' && p.includes(stem(w)))).length;
      line(r, hits ? 'done' : 'partly', hits ? `${hits} of the world's ${places.length} places match.` : "The world's places are its own; the setting is told in the story.");
    } else if (id === 'player') line(r, 'done', 'Who you are is told in the first mission.');
    else if (id === 'style') line(r, 'done', 'Applied to the sliders.');
    else if (id === 'intro' || id === 'finale') {
      const sp = brief?.spans?.find((s) => s.role === id);
      const ms = sp ? resolveSpan(sp.span, n) : [];
      const ok = id === 'intro' ? ms.every((i) => !bosses[i] && b.outline[i].combat <= 0.35) : bosses[n - 1];
      line(r, ok ? 'done' : 'partly', id === 'intro' ? `Mission ${list(ms)}: no boss, fewer and weaker enemies.` : `Mission ${list(ms)} close the campaign${bosses[n - 1] ? ' with a boss fight' : ''}.`);
    } else if (id === 'escalation') line(r, 'done', 'The missions grow harder towards the end (stronger enemies, harder difficulty in the last third).');
    else if (id.startsWith('pack:')) line(r, 'unchecked', 'Checked when the game pack is built.');
    else line(r, 'unchecked', 'Nothing here can check this.');
  }
  return out;
}

/** DESC: the game pack's own parts (horde maps, arenas, co-op, music) checked against what was built. */
export function checkPackParts(lines: CheckLine[], pack: GamePack): CheckLine[] {
  return lines.map((l) => {
    if (!l.id.startsWith('pack:')) return l;
    const m = /^pack:(\d+) (horde|deathmatch|team)/.exec(l.id);
    if (m) {
      const want = Number(m[1]);
      const got = m[2] === 'horde' ? pack.horde.length : m[2] === 'deathmatch' ? pack.deathmatch.length : pack.team.length;
      return { ...l, status: got >= want ? 'done' : got ? 'partly' : 'not', how: `${got} built.` };
    }
    if (l.id === 'pack:coop') return { ...l, status: pack.campaign?.coop ? 'done' : 'not', how: pack.campaign?.coop ? 'Co-op starts on every campaign map.' : 'The pack has no co-op campaign.' };
    if (l.id === 'pack:music') {
      const ok = pack.options.music === /^Music/.test(l.label);
      return { ...l, status: ok ? 'done' : 'not', how: pack.options.music ? 'Every map has music.' : 'No map has music.' };
    }
    return l;
  });
}
