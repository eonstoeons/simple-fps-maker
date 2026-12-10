/**
 * DESC: a description's brief turned into the campaign it asked for (bible.ts calls these; nothing here runs without
 * a brief, so a campaign planned from the choices alone is exactly as before).
 *
 * 1. storySteer: what the story planner chooses differently (who is behind it, when the villain is revealed, the
 *    people's names and roles, chapters, what the player is);
 * 2. steerPlan: on the plan, before the outline: the title, mission titles, boss fights where and how many;
 * 3. steerOutline: on the outline: what each mission gets added (the premise, events, the twist, quoted lines,
 *    deaths, a question left open for a sequel), kept on the mission so regenerating it keeps them;
 * 4. withExtras: those additions put into a written mission (after the continuity audit, which checks the writer's
 *    own text; the additions are the owner's words and are kept as they are).
 */
import type { Bible, MissionExtra, MissionStory, StoryPlan } from '../campaigngen/types';
import type { CastRole, StorySteer } from '../campaigngen/story/types';
import { KIN_WORDS } from './words';
import { resolveAt, resolveSpan, type BriefEvent, type CampaignBrief } from './types';

const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const end = (s: string) => (/[.!?…]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);
const kinOf = (what: string) => KIN_WORDS.find((k) => new RegExp(`\\b${k}\\b`, 'i').test(what)) ?? '';

/** What the story planner should choose differently (undefined: nothing). */
export function storySteer(brief: CampaignBrief | undefined, n: number): StorySteer | undefined {
  if (!brief) return undefined;
  const st: StorySteer = {};
  const villain = brief.people?.find((p) => p.villain);
  const culprit: CastRole | undefined = brief.twist?.culprit ?? (villain ? villain.role : undefined);
  if (culprit) st.culprit = culprit === 'antagonist' ? 'authority' : culprit;
  if (brief.revealFrom && n >= 3) st.revealFrom = resolveAt(brief.revealFrom, n);
  if (brief.chapters) st.chapters = Math.max(1, Math.min(n, brief.chapters));
  if (brief.people?.length)
    st.people = brief.people.map((p) => {
      const kin = kinOf(p.what);
      const role: CastRole = p.villain && st.culprit ? st.culprit : kin ? 'witness' : p.role === 'antagonist' ? 'authority' : p.role;
      return { role, name: p.name, ...(p.title ? { title: p.title } : {}), ...(kin ? { kin } : {}) };
    });
  if (brief.protagonist?.what) st.player = brief.protagonist.what.replace(/[.]+$/, '');
  return Object.keys(st).length ? st : undefined;
}

/** The missions that are boss fights, as the description asks (undefined: as planned). */
export function bossMissions(brief: CampaignBrief, n: number, planned: readonly boolean[], chapterEnds: readonly number[]): Set<number> | undefined {
  const b = brief.bosses;
  if (!b) return undefined;
  if (b.count === 0) return new Set();
  const out = new Set<number>();
  if (b.span) for (const i of resolveSpan(b.span, n)) out.add(i);
  for (const a of b.at ?? []) out.add(resolveAt(a, n));
  if (b.count === -1) {
    for (const i of chapterEnds) out.add(i);
    out.add(n - 1);
    return out;
  }
  const want = b.count === undefined ? Math.max(out.size, 1) : Math.min(n, b.count);
  // A span or places said outright are kept even beyond the count (the conflict is reported when read).
  if (out.size >= want) return out;
  // Then the last mission, the planner's own boss beats from the end, then spread evenly.
  out.add(n - 1);
  for (let i = n - 1; i >= 0 && out.size < want; i--) if (planned[i]) out.add(i);
  for (let k = 1; out.size < want && k <= n; k++) {
    const i = Math.round((k * (n - 1)) / (want + 1 - (out.size - 1)));
    for (let d = 0; d < n && out.size < want; d++) {
      for (const j of [i + d, i - d])
        if (j >= 0 && j < n && !out.has(j)) {
          out.add(j);
          break;
        }
      break;
    }
  }
  for (let i = n - 1; i >= 0 && out.size < want; i--) out.add(i);
  return out;
}

/** The plan as the description asks (before the outline): title, mission titles, boss fights. */
export function steerPlan(plan: StoryPlan, brief: CampaignBrief | undefined): void {
  if (!brief) return;
  const n = plan.beats.length;
  if (brief.title) plan.title = brief.title.slice(0, 80);
  if (brief.premise?.length) plan.premise = brief.premise.join(' ').slice(0, 600);
  for (const t of brief.titles ?? []) {
    const i = resolveAt(t.at, n);
    if (plan.beats[i]) plan.beats[i].title = t.title.slice(0, 60);
  }
  const bosses = bossMissions(
    brief,
    n,
    plan.beats.map((b) => b.boss),
    plan.chapters.map((c) => c.to),
  );
  if (bosses) for (const b of plan.beats) b.boss = bosses.has(b.index);
  // An introduction asked for: no boss there (unless the description put one there); a finale: boss fights.
  for (const sp of brief.spans ?? []) {
    for (const i of resolveSpan(sp.span, n)) {
      const beat = plan.beats[i];
      if (!beat) continue;
      if (sp.role === 'intro' && !(bosses && brief.bosses?.span && resolveSpan(brief.bosses.span, n).includes(i))) beat.boss = false;
      if (sp.role === 'finale' && i === n - 1) beat.boss = true;
    }
  }
}

/** Where each event goes: its own place when said, else spread in order over the missions between the ones said. */
function placeEvents(events: readonly BriefEvent[], n: number): number[] {
  const at = events.map((e) => (e.at ? resolveAt(e.at, n) : -1));
  let last = 0;
  for (let k = 0; k < at.length; k++) {
    if (at[k] >= 0) {
      last = at[k];
      continue;
    }
    // The next said place after it (or the end).
    let next = n - 1;
    let gap = 1;
    for (let j = k + 1; j < at.length; j++, gap++)
      if (at[j] >= 0) {
        next = at[j];
        break;
      }
    const first = k === 0 && last === 0;
    const step = Math.max(0, (next - last) / (gap + 1));
    at[k] = Math.min(n - 1, Math.max(last, Math.round(first ? 0 : last + step)));
    last = at[k];
  }
  return at;
}

/** The mission the reveal happens in (the plan's reveal beat; the twist's place when said). */
export function revealMission(b: Bible): number {
  const n = b.outline.length;
  const brief = b.settings.brief;
  if (brief?.twist?.at) return resolveAt(brief.twist.at, n);
  const craft = b.plan.craft as { missions?: { beat: string }[] } | undefined;
  const r = craft?.missions?.findIndex((m) => m.beat === 'reveal') ?? -1;
  const from = brief?.revealFrom ? resolveAt(brief.revealFrom, n) : 0;
  return Math.max(r >= 0 ? r : n - 1, from);
}

/** Every mission's additions from the description (on the outline, so a regenerated mission keeps them). */
export function steerOutline(b: Bible): void {
  const brief = b.settings.brief;
  if (!brief) return;
  const n = b.outline.length;
  const extras: MissionExtra[] = b.outline.map(() => ({}));
  const told = new Set(brief.mediums ?? []);
  const asRecording = told.has('recordings') || told.has('radio');
  const asDocument = told.has('documents') || told.has('environment');
  const player = brief.protagonist?.name || 'you';

  // An introduction: fewer and weaker enemies (no heavy ones, no boss).
  for (const sp of brief.spans ?? [])
    if (sp.role === 'intro')
      for (const i of resolveSpan(sp.span, n)) {
        const m = b.outline[i];
        m.combat = Math.min(m.combat, 0.35);
        const light = m.tiers.filter((t) => t !== 'heavy' && t !== 'boss');
        if (light.length) m.tiers = light;
      }


  // Events in order, each where the description puts it (or spread between the ones it places).
  const events = brief.events ?? [];
  const placed = placeEvents(events, n);
  events.forEach((e, k) => {
    const i = placed[k];
    const x = extras[i];
    const text = end(e.text).slice(0, 500);
    if (e.kind === 'discovery' && (asRecording || asDocument)) {
      (x.docs ??= []).push(
        asRecording
          ? { title: `Recording ${k + 1}`, text, kind: 'audio', author: 'A recording left behind' }
          : { title: `Found note ${k + 1}`, text, kind: 'note', author: 'Found on the way' },
      );
    } else if (e.kind === 'death' || e.kind === 'betrayal' || e.kind === 'escape') (x.ending ??= []).push(text);
    else (x.intro ??= []).push({ title: e.kind === 'arrival' ? 'Arrival' : e.kind === 'battle' ? 'The fight' : 'What happens', text });
  });

  // The twist, where the villain is revealed.
  if (brief.twist?.text) {
    const i = revealMission(b);
    const text = end(cap(brief.twist.text));
    const x = extras[i];
    (x.docs ??= []).push(
      asRecording
        ? { title: 'The last recording', text: `${text} You hear it in their own voices.`, kind: 'audio', author: 'A recording nobody was meant to find' }
        : { title: 'The truth', text, kind: 'research', author: 'Found at last' },
    );
    (x.ending ??= []).push(`Now you know: ${text.charAt(0).toLowerCase()}${text.slice(1)}`);
  }

  // Lines of dialogue as written, at their mission (else spread over the campaign).
  const lines = brief.lines ?? [];
  lines.forEach((l, k) => {
    const i = l.at ? resolveAt(l.at, n) : Math.min(n - 1, Math.round(((k + 1) * (n - 1)) / (lines.length + 1)));
    (extras[i].lines ??= []).push({ speaker: speakerId(b, l.speaker), text: l.text.slice(0, 300) });
  });

  // People who die, where the description says.
  for (const p of brief.people ?? []) {
    if (!p.dies) continue;
    const i = p.dies === true ? Math.max(0, revealMission(b) - 1) : resolveAt(p.dies, n);
    const name = p.title ? `${p.title} ${p.name.split(' ').pop()}` : p.name.split(' ')[0];
    const already = (extras[i].ending ?? []).some((t) => t.includes(p.name.split(' ').pop()!));
    if (!already) (extras[i].ending ??= []).push(`${name} does not make it out.`);
    // Not met again after (the story's own scenes with them end there).
    const c = b.plan.characters.find((x) => x.name.includes(p.name));
    if (c) for (const beat of b.plan.beats.slice(i + 1)) (beat.present = beat.present.filter((id) => id !== c.id)), (beat.radio = beat.radio.filter((id) => id !== c.id));
  }

  // The player's own fate, and a question left open for a sequel, at the very end.
  const last = extras[n - 1];
  if (brief.playerFate === 'dies') (last.ending ??= []).push(`${player === 'you' ? 'You' : player} do not leave this place. Whatever was learned here, someone else will have to carry it out.`);
  if (brief.sequel !== undefined) {
    const q = brief.sequel.trim();
    (last.ending ??= []).push(
      q
        ? `One thing is still unexplained: ${q.replace(/[.]+$/, '')}. Somebody out there knows the rest of it.`
        : 'One thing is still unexplained, and somebody out there knows what it is. This is not over.',
    );
  }

  b.outline.forEach((m, i) => {
    const x = extras[i];
    if (x.intro?.length || x.docs?.length || x.lines?.length || x.ending?.length) m.extra = x;
  });
}

/** A speaker's character id (by name or first name), or '' for a narrator. */
function speakerId(b: Bible, name: string): string {
  if (!name) return '';
  const low = name.toLowerCase();
  const c = b.plan.characters.find((x) => x.name.toLowerCase() === low || x.name.toLowerCase().split(' ').includes(low.split(' ').pop()!));
  return c ? c.id : '';
}

/** A written mission with the description's additions in it. */
export function withExtras(b: Bible, index: number, st: MissionStory): MissionStory {
  const x = b.outline[index]?.extra;
  if (!x) return st;
  const m = b.outline[index];
  const place = b.world.places.find((p) => p.id === m.place)?.id ?? m.place;
  const out: MissionStory = { ...st };
  if (x.intro?.length) out.intro = [...st.intro.slice(0, 1), ...x.intro.map((s) => ({ title: s.title.slice(0, 60), text: s.text })), ...st.intro.slice(1)];
  if (x.docs?.length)
    out.documents = [
      ...st.documents,
      ...x.docs.map((d, k) => ({
        id: `brief_${m.id}_${k}`,
        kind: d.kind,
        title: d.title,
        author: d.author,
        authorId: '',
        date: m.start + Math.round(m.duration / 2),
        place,
        purpose: 'truth',
        essential: true,
        text: d.text,
        refs: {},
      })),
    ];
  if (x.lines?.length)
    out.scenes = [
      ...st.scenes,
      {
        character: x.lines.find((l) => l.speaker)?.speaker ?? '',
        mode: 'radio',
        when: 'midway',
        lines: x.lines.map((l) => ({ speaker: l.speaker, text: l.text })),
      },
    ];
  if (x.ending?.length) out.ending = { ...st.ending, text: [st.ending.text, ...x.ending].filter(Boolean).join(' ') };
  return out;
}
