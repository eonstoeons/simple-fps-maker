/**
 * The continuity engine: the seven audit passes of the campaign bible (spec §39), as code that returns findings.
 *
 * - timeline: dates in order, travel possible, events and documents dated plausibly, the outbreak never going back;
 * - character: nobody appears before they are introduced, nobody dead speaks or writes, statuses change sensibly;
 * - world: places never look better on a later visit without a reason, places exist, objects are not used after they
 *   are destroyed;
 * - narrative: every mission has a purpose, mysteries have clues before their answers, facts are not learned before
 *   they happen, the ending's facts are all revealed;
 * - genre: places, documents and enemies belong to the world;
 * - contradiction: what the writing says against canon: knowledge gating (no one writes or says what they cannot know
 *   yet), no document mentions a future event, dead people stay silent, no known franchise names;
 * - campaign: the whole campaign at once, with repetition.
 *
 * Findings are classified as in §39 pass 6: confirmed contradictions are fixed or regenerated before building;
 * intentional mysteries and unreliable claims are kept.
 */
import { callbacksOf, findRepeats, saidOf } from './repeats';
import { allProvides, docKindFits } from './compat';
import { forbiddenInText } from './names';
import { CONDITION_RANK } from './outline';
import { PRESENT_OK, RADIO_OK, phrasesOf, statusAt } from './state';
import { distanceKm, travelMinutes } from './world';
import type { Bible, CampaignState, Character, Fact, Finding, MissionStory } from './types';

const find = (pass: Finding['pass'], cls: Finding['class'], mission: number, subject: string, message: string): Finding => ({
  pass,
  class: cls,
  mission,
  subject,
  message,
});

const lower = (s: string) => s.toLowerCase();

/** Audit the bible's outline (before any map is built): passes 1 to 5 on the plan. */
export function auditOutline(b: Bible): Finding[] {
  const out: Finding[] = [];
  const { world, plan, outline } = b;
  const chars = new Map(plan.characters.map((c) => [c.id, c]));
  // Pass 1: timeline.
  for (const h of world.history) if (h.at >= 0) out.push(find('timeline', 'contradiction', -1, h.id, `History event "${h.title}" is dated after day 1.`));
  outline.forEach((m, i) => {
    if (m.index !== i) out.push(find('timeline', 'contradiction', i, m.id, `Mission ${i + 1} is out of order.`));
    const prev = outline[i - 1];
    if (!prev) return;
    const gap = m.start - (prev.start + prev.duration);
    if (gap < 0) out.push(find('timeline', 'contradiction', i, m.id, `Mission ${i + 1} starts before mission ${i} ends.`));
    const travel = travelMinutes(world, distanceKm(world, prev.place, m.place));
    if (gap >= 0 && gap < travel)
      out.push(
        find(
          'timeline',
          'contradiction',
          i,
          m.id,
          `Nobody can get from ${placeName(b, prev.place)} to ${placeName(b, m.place)} in ${gap} minutes (it takes ${travel}).`,
        ),
      );
    if (world.outbreak && m.stage < prev.stage) out.push(find('timeline', 'contradiction', i, m.id, `The outbreak goes back a stage at mission ${i + 1}.`));
  });
  for (const f of plan.facts)
    if (typeof f.mission === 'number' && f.mission >= 0 && f.at !== undefined) {
      const m = outline[f.mission];
      if (m && (f.at < m.start || f.at > m.start + m.duration))
        out.push(find('timeline', 'minor', f.mission, f.id, `Fact "${f.text}" is not timed inside its mission.`));
    }
  // Pass 2: characters.
  for (const c of plan.characters) {
    for (let k = 1; k < c.timeline.length; k++) {
      const a = c.timeline[k - 1];
      const t = c.timeline[k];
      if (t.at < a.at) out.push(find('character', 'contradiction', t.mission, c.id, `${c.name}'s status changes are out of order.`));
      if (a.status === 'dead') out.push(find('character', 'contradiction', t.mission, c.id, `${c.name} is dead, then ${t.status} again.`));
      if (a.status === 'transformed' && (t.status === 'alive' || t.status === 'rescued'))
        out.push(
          find(
            'character',
            world.outbreak?.cure === 'possible' ? 'missing-explanation' : 'contradiction',
            t.mission,
            c.id,
            `${c.name} is changed back without a cure.`,
          ),
        );
    }
  }
  plan.beats.forEach((beat, i) => {
    const m = outline[i];
    if (!m) return;
    for (const id of [...beat.present, ...beat.radio]) {
      const c = chars.get(id);
      if (!c) {
        out.push(find('character', 'contradiction', i, id, `Mission ${i + 1} has someone who is not in the bible.`));
        continue;
      }
      if (c.first > i)
        out.push(find('character', 'contradiction', i, id, `${c.name} appears in mission ${i + 1} before being introduced (mission ${c.first + 1}).`));
      const st = statusAt(c, m.start);
      const ok = beat.present.includes(id) ? PRESENT_OK : RADIO_OK;
      if (!ok.includes(st)) out.push(find('character', 'contradiction', i, id, `${c.name} is ${st} but appears in mission ${i + 1}.`));
    }
  });
  // Pass 3: world.
  const seenCond = new Map<string, number>();
  outline.forEach((m, i) => {
    const p = world.places.find((x) => x.id === m.place);
    if (!p) {
      out.push(find('world', 'contradiction', i, m.place, `Mission ${i + 1} is at a place that does not exist.`));
      return;
    }
    const before = seenCond.get(p.id);
    if (before !== undefined && CONDITION_RANK[m.condition] < before)
      out.push(find('world', p.role === 'haven' ? 'variation' : 'contradiction', i, p.id, `${p.name} looks better than on the last visit.`));
    seenCond.set(p.id, CONDITION_RANK[m.condition]);
    if (p.under && !outline.slice(0, i).some((o) => o.place === p.under) && outline[i - 1]?.place !== p.under)
      out.push(find('world', 'minor', i, p.id, `${p.name} is below ${placeName(b, p.under)}, which the player has not been to.`));
  });
  // Pass 4: narrative.
  outline.forEach((m, i) => {
    if (!m.purposes.length) out.push(find('narrative', 'contradiction', i, m.id, `Mission ${i + 1} has no purpose.`));
    if (i < outline.length - 1 && !m.transition) out.push(find('narrative', 'minor', i, m.id, `Mission ${i + 1} has no transition.`));
  });
  for (const f of plan.facts) {
    if (typeof f.mission === 'number' && f.mission >= 0 && f.reveal >= 0 && f.reveal < f.mission)
      out.push(
        find('narrative', 'contradiction', f.reveal, f.id, `"${f.text}" is learned in mission ${f.reveal + 1} but happens in mission ${f.mission + 1}.`),
      );
    if (f.reveal >= outline.length) out.push(find('narrative', 'contradiction', -1, f.id, `"${f.text}" is revealed after the last mission.`));
  }
  for (const my of plan.mysteries) {
    if (my.reveal < 0) {
      out.push(find('narrative', 'intentional-mystery', -1, my.id, `Left open on purpose: ${my.question}`));
      continue;
    }
    if (my.reveal >= outline.length) out.push(find('narrative', 'contradiction', -1, my.id, `"${my.question}" is answered after the last mission.`));
    const early = my.clues.filter((c) => c.mission < my.reveal || (outline.length === 1 && c.mission <= my.reveal));
    if (!early.length) out.push(find('narrative', 'missing-explanation', my.reveal, my.id, `"${my.question}" is answered with no clue before it.`));
    if (!plan.facts.some((f) => f.id === my.answer)) out.push(find('narrative', 'contradiction', -1, my.id, `"${my.question}" has no answer in the bible.`));
  }
  // What the ending needs: facts revealed by the end, mysteries answered by the end, objects that exist.
  for (const id of plan.ending.requires) {
    const f = plan.facts.find((x) => x.id === id);
    const my = plan.mysteries.find((x) => x.id === id);
    if (f) {
      if (f.reveal < 0 || f.reveal > outline.length - 1)
        out.push(find('narrative', 'contradiction', -1, id, `The ending needs "${f.text}", which is never revealed.`));
    } else if (my) {
      if (my.reveal > outline.length - 1)
        out.push(find('narrative', 'contradiction', -1, id, `The ending needs the answer to "${my.question}", which comes too late.`));
    } else if (!plan.objects.some((o) => o.id === id) && !plan.characters.some((c) => c.id === id))
      // Another id of STORY's own (a set-up and its pay-off in plan.craft): not checked here.
      out.push(find('narrative', 'minor', -1, id, `The ending refers to "${id}", which the bible does not list.`));
  }
  // Pass 5: genre.
  const radio = allProvides(world).has('radio');
  for (const m of outline) {
    if (m.transition === 'radio' && !radio)
      out.push(find('genre', 'contradiction', m.index, m.id, `Mission ${m.index + 1} leads on by radio in a world without radio.`));
    const p = world.places.find((x) => x.id === m.place);
    if (p && p.theme !== world.primary && p.theme !== world.secondary)
      out.push(find('genre', 'contradiction', m.index, p.id, `${p.name} belongs to another genre than this world's.`));
    const allowed = new Set(world.threat.enemies.map((e) => e.tier));
    for (const t of m.tiers)
      if (!allowed.has(t) && t !== 'boss') out.push(find('genre', 'contradiction', m.index, m.id, `Enemies of tier ${t} do not exist in this world.`));
  }
  // Repetition in the outline.
  for (let i = 2; i < outline.length; i++)
    if (outline[i].type === outline[i - 1].type && outline[i].type === outline[i - 2].type)
      out.push(find('campaign', 'minor', i, outline[i].id, `Three ${outline[i].type} missions in a row.`));
  if (outline.length >= 10) {
    const counts = new Map<string, number>();
    for (const m of outline) counts.set(m.type, (counts.get(m.type) ?? 0) + 1);
    for (const [t, n] of counts)
      if (n > outline.length * 0.35) out.push(find('campaign', 'minor', -1, t, `${n} of ${outline.length} missions are ${t} missions.`));
  }
  const titles = new Map<string, number>();
  for (const m of outline) titles.set(m.title, (titles.get(m.title) ?? 0) + 1);
  for (const [t, n] of titles) if (n > 1) out.push(find('campaign', 'minor', -1, t, `The title "${t}" is used ${n} times.`));
  return out;
}

const placeName = (b: Bible, id: string) => b.world.places.find((p) => p.id === id)?.name ?? id;

/** Does someone know a fact at a moment? */
export function knows(f: Fact, who: string, at: number): boolean {
  return f.knownBy.some((k) => k.who === who && k.from <= at) || (f.public !== undefined && f.public <= at);
}

/** Facts that have not happened yet at a moment, with keywords to look for. */
function futureFacts(b: Bible, at: number): Fact[] {
  return b.plan.facts.filter((f) => f.at !== undefined && f.at > at && f.keywords.length);
}

/** Audit one written mission against the bible and the state before it (passes 2, 4, 5 and 6 on the writing). */
export function auditMission(b: Bible, s: CampaignState, index: number, story: MissionStory): Finding[] {
  const out: Finding[] = [];
  const m = b.outline[index];
  const end = m.start + m.duration;
  const chars = new Map(b.plan.characters.map((c) => [c.id, c]));
  const facts = new Map(b.plan.facts.map((f) => [f.id, f]));
  const dead = (c: Character, at: number) => !RADIO_OK.includes(statusAt(c, at)) && statusAt(c, at) !== 'captured';
  // Documents.
  for (const d of story.documents) {
    const subj = d.id;
    if (d.date > end) out.push(find('timeline', 'contradiction', index, subj, `"${d.title}" is dated after the mission it is found in.`));
    if (!b.world.places.some((p) => p.id === d.place))
      out.push(find('world', 'contradiction', index, subj, `"${d.title}" was written at a place that does not exist.`));
    if (!docKindFits(b.world, d.kind))
      out.push(find('genre', 'contradiction', index, subj, `"${d.title}" is a kind of document (${d.kind}) this world cannot have.`));
    const author = d.authorId ? chars.get(d.authorId) : undefined;
    if (d.authorId && !author) out.push(find('character', 'contradiction', index, subj, `"${d.title}" has an author who is not in the bible.`));
    if (author && dead(author, d.date))
      out.push(find('character', 'contradiction', index, subj, `"${d.title}" was written by ${author.name}, who was ${statusAt(author, d.date)} by then.`));
    const unreliable = d.truth === 'deception' || d.truth === 'mistaken' || d.truth === 'rumor' || d.truth === 'speculation';
    for (const id of d.refs.facts ?? []) {
      const f = facts.get(id);
      if (!f) continue;
      if (f.at !== undefined && f.at > d.date)
        out.push(
          find(
            'contradiction',
            unreliable ? 'unreliable' : 'contradiction',
            index,
            subj,
            `"${d.title}" (${d.date}) tells of "${f.text}", which happens later.`,
          ),
        );
      else if (author && !knows(f, author.id, d.date))
        out.push(
          find(
            'contradiction',
            unreliable ? 'unreliable' : 'contradiction',
            index,
            subj,
            `${author.name} could not know "${f.text}" when writing "${d.title}".`,
          ),
        );
    }
    const text = lower(`${d.title} ${d.text}`);
    for (const f of futureFacts(b, d.date))
      for (const k of f.keywords)
        if (text.includes(lower(k)))
          out.push(find('contradiction', unreliable ? 'unreliable' : 'contradiction', index, subj, `"${d.title}" mentions "${k}" before it happens.`));
    for (const o of b.plan.objects)
      if (o.destroyed !== undefined && o.destroyed < index && (d.refs.objects ?? []).includes(o.id) && d.date > b.outline[o.destroyed].start)
        out.push(find('world', 'contradiction', index, subj, `"${d.title}" uses ${o.name} after it was destroyed.`));
    const bad = forbiddenInText(`${d.title} ${d.author} ${d.text}`);
    if (bad) out.push(find('genre', 'contradiction', index, subj, `"${d.title}" uses a name from another work ("${bad}").`));
  }
  // Scenes: who speaks, what they know, and who they talk about.
  for (const sc of story.scenes) {
    const c = chars.get(sc.character);
    if (!c) {
      out.push(find('character', 'contradiction', index, sc.character, 'A scene has someone who is not in the bible.'));
      continue;
    }
    const st = statusAt(c, m.start);
    const ok = sc.mode === 'person' ? PRESENT_OK : RADIO_OK;
    if (!ok.includes(st)) out.push(find('character', 'contradiction', index, c.id, `${c.name} speaks in mission ${index + 1} but is ${st}.`));
    if (c.first > index) out.push(find('character', 'contradiction', index, c.id, `${c.name} speaks before being introduced.`));
    for (const l of sc.lines) {
      const sp = l.speaker ? chars.get(l.speaker) : undefined;
      if (l.speaker && !sp) out.push(find('character', 'contradiction', index, l.speaker, 'A line is said by someone who is not in the bible.'));
      if (sp && sp.id !== c.id && !PRESENT_OK.includes(statusAt(sp, m.start)))
        out.push(find('character', 'contradiction', index, sp.id, `${sp.name} speaks in mission ${index + 1} but is ${statusAt(sp, m.start)}.`));
      for (const id of l.refs?.facts ?? []) {
        const f = facts.get(id);
        if (!f) continue;
        if (f.at !== undefined && f.at > end)
          out.push(find('contradiction', 'contradiction', index, c.id, `${c.name} talks about "${f.text}" before it happens.`));
        else if (sp && !knows(f, sp.id, end) && f.reveal !== index && !s.known.includes(f.id))
          out.push(find('contradiction', sp.reliable ? 'contradiction' : 'unreliable', index, sp.id, `${sp.name} talks about "${f.text}" without knowing it.`));
      }
      const text = lower(l.text);
      for (const f of futureFacts(b, end))
        for (const k of f.keywords)
          if (text.includes(lower(k))) out.push(find('contradiction', 'contradiction', index, c.id, `${c.name} says "${k}" before it happens.`));
      for (const o of b.plan.characters)
        if (o.first > index && o.id !== c.id && text.includes(lower(o.name)))
          out.push(find('character', 'missing-explanation', index, o.id, `${c.name} talks about ${o.name} as if the player knew them.`));
      const bad = forbiddenInText(l.text);
      if (bad) out.push(find('genre', 'contradiction', index, c.id, `A line uses a name from another work ("${bad}").`));
    }
  }
  if (!story.objective.trim() && !(story.objectives ?? []).length)
    out.push(find('narrative', 'contradiction', index, m.id, `Mission ${index + 1} has no objective.`));
  // Repetition against earlier missions.
  const repeats = [...story.documents.map((d) => d.text), ...story.scenes.flatMap((sc) => sc.lines.map((l) => l.text))]
    .flatMap(phrasesOf)
    .filter((p) => (s.used.phrases[p] ?? 0) >= 3);
  if (repeats.length > 2) out.push(find('campaign', 'minor', index, m.id, `Mission ${index + 1} repeats phrasing used often before ("${repeats[0]}").`));
  return out;
}

/** Pass 7: the whole campaign, its writing included (at the end of each chapter and before the final mission). */
export function auditCampaign(b: Bible, stories: readonly (MissionStory | undefined)[]): Finding[] {
  const out = auditOutline(b);
  const seen = new Map<string, number>();
  stories.forEach((st, i) => {
    if (!st) return;
    for (const d of st.documents) {
      const key = d.text.trim();
      if (seen.has(key)) out.push(find('campaign', 'minor', i, d.id, `A document repeats one from mission ${(seen.get(key) ?? 0) + 1} word for word.`));
      else seen.set(key, i);
    }
  });
  // REP: what a mission says again from an earlier one, word for word or nearly (callbacks to the central questions aside).
  const said = stories.flatMap((st, i) => (st ? saidOf(st, i) : []));
  for (const r of findRepeats(said, callbacksOf(b)))
    out.push(
      find(
        'campaign',
        'minor',
        r.again.mission,
        `repeat:${r.again.kind}`,
        `Mission ${r.again.mission + 1} ${r.how === 'exact' ? 'repeats' : 'nearly repeats'} what mission ${r.first.mission + 1} said: "${r.again.text.slice(0, 80)}".`,
      ),
    );
  for (const ch of b.plan.chapters) {
    const beats = b.plan.beats.slice(ch.from, ch.to + 1);
    if (beats.length >= 3 && !beats.some((x) => x.reveals.length || x.purposes.includes('develop-character') || x.purposes.includes('introduce-character')))
      out.push(find('campaign', 'minor', ch.from, ch.id, `Chapter "${ch.name}" reveals nothing and develops nobody.`));
  }
  return out;
}

export const isConfirmed = (f: Finding) => f.class === 'contradiction' && !f.fixed;
