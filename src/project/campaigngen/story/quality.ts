/**
 * Quality: a score per craft category (0..10), bounded review passes that fix the weakest category first, the
 * anti-cliché filter, and the repetition measure for written campaigns.
 *
 * The average never hides a weak spot: every pass works on the lowest category, and the report names it.
 */
import { forbiddenInText } from '../names';
import { checkShape, checkText } from '../../originality/check';
import { shapeOf } from '../../originality/structure';
import type { Bible, MissionStory } from '../types';
import { longSentences, sharesRun, tidy } from './text';
import { BEATS, REASONS } from './beats';
import { ARC_SHOWN, ARCS } from './cast';
import { DYING, FATE_HEARD, FATE_SEEN, LINES } from './lines';
import type { QualityCategory, QualityReport, StoryPlanX } from './types';

/** Stock phrases and machine-sounding words: none may appear in the library or the writing. */
// prettier-ignore
export const CLICHES: string[] = [
  'little did', 'a chill ran down', 'blood ran cold', 'all a dream', 'the chosen one', 'only you can', 'in a world where', 'dark and stormy',
  'nothing will ever be the same', 'calm before the storm', 'against all odds', 'deafening silence', 'time stood still', 'unspeakable horror',
  'ancient evil', 'our only hope', 'we\'re not so different', 'quiet. too quiet', 'quiet... too quiet', 'bad feeling about this', 'it\'s just the wind', 'testament to',
  'tapestry', 'delve', 'embark on', 'unleash', 'a sense of', 'palpable', 'beacon of hope', 'navigate the', 'multifaceted', 'symphony of',
  'unwavering', 'intricate', 'resilience', 'in the realm of', 'shrouded in mystery', 'echoes of the past', 'a force to be reckoned with',
  'the stakes have never been higher', 'race against time', 'last line of defense', 'fate of the world', 'evil lurks', 'no turning back',
];

export function clichesIn(text: string): string[] {
  const t = text.toLowerCase();
  return CLICHES.filter((c) => t.includes(c));
}

const clamp10 = (v: number) => Math.max(0, Math.min(10, Math.round(v * 10) / 10));

/** Every piece of text in a plan, for the filters. */
export function planText(plan: StoryPlanX): string {
  const c = plan.craft;
  return [
    plan.title,
    plan.premise,
    plan.ending.text,
    ...c.missions.map((m) => `${m.title} ${m.hook} ${m.purpose}`),
    ...c.mysteries.flatMap((m) => [
      m.question,
      m.truth,
      m.revealText,
      m.consequence,
      ...m.clues.map((x) => x.text),
      m.herring?.text ?? '',
      m.herring?.clearText ?? '',
    ]),
    ...c.cast.flatMap((x) => [x.want, x.fear, x.contradiction, ...x.arc.stages.map((s) => s.line)]),
    ...c.choices.flatMap((x) => [x.prompt, ...x.options.flatMap((o) => [o.text, o.reply, o.consequence]), ...x.echoes]),
    ...plan.characters.map((x) => `${x.name} ${x.background}`),
  ].join('\n');
}

/** A mission's payload: what it changes in the story (an empty list means filler). */
export function payloadOf(m: StoryPlanX['craft']['missions'][number]): string[] {
  const p: string[] = [];
  if (m.introduces.length) p.push('introduces');
  if (m.clues.length) p.push('clue');
  if (m.herrings.length) p.push('herring');
  if (m.clears.length) p.push('clears');
  if (m.reveals.length) p.push('reveal');
  if (m.deaths.length) p.push('death');
  if (m.departs.length) p.push('departure');
  if (m.arcStages.length) p.push('arc');
  if (m.setups.length) p.push('setup');
  if (m.payoffs.length) p.push('payoff');
  if (m.choice) p.push('choice');
  if (m.acknowledges.length) p.push('consequence');
  if (m.antagonist) p.push('antagonist');
  return p;
}

/** The Originality Director's check on the plan: names and quotations in its text, and the shape of the whole story. */
export function originalityOf(plan: StoryPlanX) {
  const c = plan.craft;
  const central = c.mysteries.find((m) => m.layer === 'central');
  const shape = shapeOf({ premise: plan.premise, twist: [central?.truth ?? '', central?.revealText ?? ''].join(' '), ending: plan.ending.text });
  return [...checkText(planText(plan), 'the story plan'), ...checkShape(shape)].filter((f) => f.severity !== 'low');
}

/** Missions where the antagonist is really seen or heard (a person only while they are still around). */
function onStage(p: StoryPlanX): number[] {
  const a = p.craft.antagonist;
  const c = p.craft.cast.find((x) => x.id === a.character);
  const first = c ? (p.characters.find((x) => x.id === c.id)?.first ?? 0) : 0;
  return a.appearances.filter((m) => !c || (m >= first && (c.fate.kind === 'lives' || m < c.fate.mission || (m === c.fate.mission && c.fate.kind === 'dies'))));
}

type Scorer = (plan: StoryPlanX) => { score: number; notes: string[] };

const SCORERS: { id: string; name: string; score: Scorer; fix?: (plan: StoryPlanX) => string }[] = [
  {
    id: 'premise',
    name: 'Premise and central question',
    score: (p) => {
      const notes: string[] = [];
      let s = 10;
      if (!p.craft.player.stake) ((s -= 3), notes.push('the player has no personal stake'));
      if (!p.craft.question.endsWith('?')) ((s -= 3), notes.push('the central question is not a question'));
      if (p.premise.length < 120) ((s -= 2), notes.push('the premise is thin'));
      return { score: s, notes };
    },
  },
  {
    id: 'structure',
    name: 'Structure and turning points',
    score: (p) => {
      const b = p.craft.missions.map((m) => m.beat);
      const n = b.length;
      const notes: string[] = [];
      let s = 10;
      if (b[n - 1] !== 'climax') ((s -= 4), notes.push('the last mission is not the climax'));
      if (n >= 3 && !b.includes('reveal')) ((s -= 3), notes.push('no revelation beat'));
      if (n >= 5 && !b.includes('midpoint')) ((s -= 2), notes.push('no midpoint'));
      if (n >= 8 && !b.some((x) => x === 'dark' || x === 'loss')) ((s -= 2), notes.push('no low point before the end'));
      return { score: s, notes };
    },
  },
  {
    id: 'purpose',
    name: 'Every mission has a purpose',
    score: (p) => {
      const empty = p.craft.missions.filter((m) => !payloadOf(m).length);
      return {
        score: 10 - ((10 * empty.length) / Math.max(1, p.craft.missions.length)) * 3,
        notes: empty.map((m) => `mission ${m.index + 1} changes nothing`),
      };
    },
    fix: (p) => {
      const empty = p.craft.missions.filter((m) => !payloadOf(m).length);
      for (const m of empty) {
        m.antagonist = true;
        if (!p.craft.antagonist.appearances.includes(m.index)) p.craft.antagonist.appearances.push(m.index);
      }
      p.craft.antagonist.appearances.sort((a, b) => a - b);
      return `the antagonist shows itself in ${empty.length} mission(s) that had no payload`;
    },
  },
  {
    id: 'hooks',
    name: 'Hooks between missions',
    score: (p) => {
      const missing = p.craft.missions.slice(0, -1).filter((m) => !m.hook);
      return { score: 10 - missing.length * 2, notes: missing.map((m) => `mission ${m.index + 1} has no hook`) };
    },
    fix: (p) => {
      for (const m of p.craft.missions.slice(0, -1)) if (!m.hook) m.hook = `Next: ${p.craft.missions[m.index + 1].placeName}.`;
      return 'added plain hooks';
    },
  },
  {
    id: 'pacing',
    name: 'Pacing and suspense',
    score: (p) => {
      const ms = p.craft.missions;
      const n = ms.length;
      const notes: string[] = [];
      let s = 10;
      for (let i = 2; i < n - 1; i++)
        if ([ms[i - 2], ms[i - 1], ms[i]].every((m) => m.intensity >= 0.75)) {
          s -= 1;
          notes.push(`missions ${i - 1}-${i + 1} are all high intensity`);
        }
      if (n >= 10) {
        let since = 0;
        for (const m of ms) {
          since = ['quiet', 'gather', 'aftermath'].includes(m.beat) ? 0 : since + 1;
          if (since > 7) {
            s -= 1;
            notes.push(`no breathing room before mission ${m.index + 1}`);
            since = 0;
          }
        }
      }
      if (n >= 6) {
        const q = Math.max(1, Math.floor(n / 4));
        const avg = (a: typeof ms) => a.reduce((x, m) => x + m.intensity, 0) / a.length;
        if (avg(ms.slice(-q)) <= avg(ms.slice(0, q))) ((s -= 2), notes.push('the end is not more intense than the start'));
      }
      return { score: s, notes };
    },
    fix: (p) => {
      const ms = p.craft.missions;
      let changed = 0;
      for (let i = 2; i < ms.length - 1; i++) {
        const m = ms[i];
        if (![ms[i - 2], ms[i - 1], m].every((x) => x.intensity >= 0.75)) continue;
        if (
          payloadOf(m).some((x) => x !== 'antagonist' && x !== 'arc') ||
          ['climax', 'reveal', 'midpoint', 'dark', 'loss', 'turn', 'confront'].includes(m.beat)
        )
          continue;
        m.beat = 'quiet';
        m.intensity = BEATS.quiet.intensity;
        p.beats[i].atmosphere = BEATS.quiet.atmosphere;
        changed++;
      }
      return changed ? `turned ${changed} filler mission(s) into quiet ones` : 'no filler mission could be calmed';
    },
  },
  {
    id: 'cast',
    name: 'Characters: wants, fears, voices',
    score: (p) => {
      const c = p.craft.cast;
      const notes: string[] = [];
      let s = 10;
      const voices = new Set(c.map((x) => x.voice)).size;
      if (c.length >= 3 && voices < Math.min(4, c.length)) ((s -= 2), notes.push(`only ${voices} distinct voices`));
      for (const x of c) if (!x.want || !x.fear) ((s -= 1), notes.push(`${x.short} has no want or fear`));
      if (new Set(c.map((x) => x.temperament)).size < c.length) ((s -= 2), notes.push('two characters share a temperament'));
      return { score: s, notes };
    },
  },
  {
    id: 'arcs',
    name: 'Character arcs',
    score: (p) => {
      const majors = p.craft.cast.filter((x) => !x.id.startsWith('guest') && x.arc.stages.length);
      const notes: string[] = [];
      let s = p.craft.length >= 3 && !majors.length ? 4 : 10;
      for (const x of majors)
        if (!(x.arc.stages[0].mission <= x.arc.stages[1].mission && x.arc.stages[1].mission <= x.arc.stages[2].mission))
          ((s -= 2), notes.push(`${x.short}'s arc is out of order`));
      return { score: s, notes };
    },
  },
  {
    id: 'antagonist',
    name: 'Antagonist: motive and method',
    score: (p) => {
      const a = p.craft.antagonist;
      const notes: string[] = [];
      let s = 10;
      if (!a.motive) ((s -= 3), notes.push('no motive'));
      if (!a.method) ((s -= 2), notes.push('no method'));
      if (!a.limit) ((s -= 2), notes.push('no limit'));
      const seen = onStage(p);
      const want = Math.min(4, Math.max(1, Math.ceil(p.craft.length / 4)));
      if (seen.length < want) ((s -= Math.min(5, 2 * (want - seen.length))), notes.push(`on stage only ${seen.length} time(s), wanted ${want}`));
      return { score: s, notes };
    },
    fix: (p) => {
      const a = p.craft.antagonist;
      const c = p.craft.cast.find((x) => x.id === a.character);
      const first = c ? (p.characters.find((x) => x.id === c.id)?.first ?? 0) : 0;
      const last = c && c.fate.kind !== 'lives' ? c.fate.mission : p.craft.length - 1;
      const want = Math.min(4, Math.max(1, Math.ceil(p.craft.length / 4)));
      let added = 0;
      for (let k = 0; k < want && onStage(p).length < want; k++) {
        const at = Math.round(first + ((k + 0.5) * (last - first)) / want);
        if (at < first || at > last || p.craft.missions[at].antagonist) continue;
        p.craft.missions[at].antagonist = true;
        a.appearances.push(at);
        added++;
      }
      a.appearances.sort((x, y) => x - y);
      return `the antagonist shows itself in ${added} more mission(s) while it can still be seen`;
    },
  },
  {
    id: 'mystery',
    name: 'Mysteries: fair clues before answers',
    score: (p) => {
      const notes: string[] = [];
      let s = 10;
      for (const m of p.craft.mysteries) {
        if (m.revealAt >= 0 && m.clues.some((c) => c.mission > m.revealAt || (c.mission === m.revealAt && p.craft.length > 1)))
          ((s -= 4), notes.push(`${m.id}: a clue comes after its answer`));
        if (m.layer === 'central' && p.craft.length >= 3 && m.clues.length < 2) ((s -= 2), notes.push('the central mystery has fewer than two clues'));
        if (m.herring && (m.herring.cleared > m.revealAt || m.herring.cleared <= m.herring.mission))
          ((s -= 2), notes.push(`${m.id}: the red herring is not cleared in time`));
      }
      return { score: s, notes };
    },
  },
  {
    id: 'setups',
    name: 'Setups and payoffs',
    score: (p) => {
      const notes: string[] = [];
      let s = 10;
      for (const x of p.craft.setups) if (x.payoffMission < x.mission) ((s -= 3), notes.push(`${x.id} pays off before it is planted`));
      const main = p.craft.setups.find((x) => x.id === 'motif_main');
      if (!main) ((s -= 4), notes.push('the ending has nothing planted early to call back'));
      else if (p.craft.length >= 6 && main.mission > Math.floor(p.craft.length / 3)) ((s -= 2), notes.push('the main motif is planted late'));
      return { score: s, notes };
    },
  },
  {
    id: 'emotion',
    name: 'Earned emotional beats',
    score: (p) => {
      const notes: string[] = [];
      let s = 10;
      const n = p.craft.length;
      for (const c of p.craft.cast)
        if (c.fate.kind === 'dies' && c.role !== 'antagonist') {
          const first = p.characters.find((x) => x.id === c.id)?.first ?? 0;
          if (c.fate.mission - first < 2) ((s -= 3), notes.push(`${c.short} dies before the player knows them`));
        }
      if (n >= 6 && !p.craft.cast.some((c) => c.fate.kind === 'dies' || c.fate.kind === 'leaves')) ((s -= 1), notes.push('nobody is lost'));
      return { score: s, notes };
    },
  },
  {
    id: 'choices',
    name: 'Choices with consequences',
    score: (p) => {
      const notes: string[] = [];
      let s = 10;
      for (const c of p.craft.choices) if (!c.acknowledged.length) ((s -= 3), notes.push(`${c.id} is never acknowledged`));
      const flags = p.craft.choices.flatMap((c) => c.options.map((o) => o.flag));
      if (new Set(flags).size < flags.length) ((s -= 3), notes.push('two choices share a flag'));
      return { score: s, notes };
    },
    fix: (p) => {
      const n = p.craft.length;
      for (const c of p.craft.choices)
        if (!c.acknowledged.length && c.mission < n - 1) {
          c.acknowledged.push(n - 1);
          p.craft.missions[n - 1].acknowledges.push(c.id);
        }
      return 'made the ending acknowledge every choice';
    },
  },
  {
    id: 'variety',
    name: 'Variety of missions and titles',
    score: (p) => {
      const ms = p.craft.missions;
      const n = ms.length;
      const notes: string[] = [];
      let s = 10;
      if (new Set(ms.map((m) => m.title)).size < n) ((s -= 3), notes.push('repeated mission titles'));
      const kinds = new Set(p.beats.map((b) => b.type)).size;
      if (n >= 6 && kinds < Math.min(6, n / 2)) ((s -= 2), notes.push(`only ${kinds} kinds of mission`));
      for (let i = 2; i < n; i++)
        if (p.beats[i].type === p.beats[i - 1].type && p.beats[i].type === p.beats[i - 2].type)
          ((s -= 1), notes.push(`missions ${i - 1}-${i + 1} are the same kind`));
      return { score: s, notes };
    },
    fix: (p) => {
      let changed = 0;
      for (let i = 2; i < p.beats.length; i++)
        if (p.beats[i].type === p.beats[i - 1].type && p.beats[i].type === p.beats[i - 2].type) {
          const alt = BEATS[p.craft.missions[i].beat].modes.find((t) => t !== p.beats[i].type) ?? (p.beats[i].type === 'recon' ? 'exploration' : 'recon');
          p.beats[i].type = alt;
          changed++;
        }
      return `varied ${changed} mission kind(s)`;
    },
  },
  {
    id: 'originality',
    name: 'Originality and anti-cliché',
    score: (p) => {
      const text = planText(p);
      const found = clichesIn(text);
      const bad = forbiddenInText(text);
      const orig = originalityOf(p);
      return {
        score: 10 - found.length * 2 - (bad ? 6 : 0) - orig.length * 4,
        notes: [...found.map((c) => `cliché: "${c}"`), ...(bad ? [`name from another work: "${bad}"`] : []), ...orig.map((f) => `originality: ${f.why}`)],
      };
    },
  },
  {
    id: 'slots',
    name: 'Finished text (no empty slots)',
    score: (p) => {
      const left = [...new Set(planText(p).match(/\{[A-Za-z]+\}/g) ?? [])];
      return { score: 10 - left.length * 2, notes: left.map((x) => `unfilled ${x}`) };
    },
  },
];

function measure(plan: StoryPlanX): QualityCategory[] {
  return SCORERS.map((s) => {
    const r = s.score(plan);
    return { id: s.id, name: s.name, score: clamp10(r.score), notes: r.notes.slice(0, 6) };
  });
}

const avg = (c: QualityCategory[]) => Math.round((c.reduce((a, x) => a + x.score, 0) / Math.max(1, c.length)) * 10) / 10;
const weakestOf = (c: QualityCategory[]) => c.reduce((a, x) => (x.score < a.score ? x : a), c[0]);

/**
 * Bounded review: score, take the weakest category, fix it if a fix exists, score again; at most `passes` times.
 * Stops early when every category is at least 9, or when the weakest one has no fix (it stays named in the report).
 */
export function reviewPlan(plan: StoryPlanX, passes = 4): QualityReport {
  const log: QualityReport['passes'] = [];
  let cats = measure(plan);
  for (let pass = 1; pass <= passes; pass++) {
    const weak = weakestOf(cats);
    if (weak.score >= 9) break;
    const fixer = SCORERS.find((s) => s.id === weak.id)?.fix;
    if (!fixer) {
      log.push({ pass, weakest: weak.id, before: weak.score, after: weak.score, fix: 'no automatic fix: flagged for the owner' });
      break;
    }
    const what = fixer(plan);
    cats = measure(plan);
    const after = cats.find((c) => c.id === weak.id)!.score;
    log.push({ pass, weakest: weak.id, before: weak.score, after, fix: what });
    if (after <= weak.score) break;
  }
  const weakest = weakestOf(cats);
  return { categories: cats, average: avg(cats), weakest: weakest.id, passes: log, cliches: clichesIn(planText(plan)) };
}

/** Every written word of a mission. */
export function storyText(s: MissionStory): string {
  return [
    ...s.intro.map((x) => `${x.title}. ${x.text}`),
    s.objective,
    ...s.documents.map((d) => `${d.title}. ${d.author}. ${d.text}`),
    ...s.scenes.flatMap((sc) => [...sc.lines.map((l) => l.text), ...(sc.choice?.options.flatMap((o) => [o.text, o.reply]) ?? [])]),
    s.ending.text,
    ...(s.endingVariants ?? []).map((v) => v.text),
  ].join('\n');
}

/**
 * Repetition across a written campaign: the share of 6-word runs (inside sentences) that are repeats of a run already
 * used in an earlier mission. Names and numbers count as words; a run repeated inside one mission counts once.
 */
export function repetition(stories: readonly MissionStory[]): { share: number; top: [string, number][] } {
  const seen = new Map<string, number>();
  let total = 0;
  let repeats = 0;
  for (const s of stories) {
    const runs = new Set<string>();
    for (const sentence of storyText(s).split(/(?<=[.!?\n])\s+/)) {
      const w = sentence
        .toLowerCase()
        .replace(/[^a-z0-9' ]/g, ' ')
        .split(/\s+/)
        .filter(Boolean);
      for (let i = 0; i + 6 <= w.length; i++) runs.add(w.slice(i, i + 6).join(' '));
    }
    for (const r of runs) {
      total++;
      const k = seen.get(r) ?? 0;
      if (k > 0) repeats++;
      seen.set(r, k + 1);
    }
  }
  const top = [...seen.entries()]
    .filter((e) => e[1] > 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 40);
  return { share: total ? repeats / total : 0, top };
}

/** Slot-filling grammar slips: doubled articles or words ("the the", "the a few"). */
export function grammarSlips(text: string): string[] {
  return [
    ...new Set(
      text.match(
        /\b(the|a|an) (the|a|an|my|your|our|his|her|their)\b|\b(?<!(?:call|calls|called|make|makes|made|name|named|keep|kept|consider|considered|leave|left|find|found) )it the\b|\b(\w+) \3\b|\b(?:at|since|before|after|until) (?:before|after|since|until)\b/gi,
      ) ?? [],
    ),
    // A sentence spliced into the middle of another: "at its root lay It centres on".
    ...(text.match(/\b(?:lay|at|of|in|to|from|with) (?:It|They|We) [a-z]+\b/g) ?? []),
    // A choice of wordings that was never made: "[a|b]" left in the text.
    ...(text.match(/\[[^\]\n]*\|[^\]\n]*\]/g) ?? []),
    // A plural filling with a singular verb: "the supply wagons was".
    ...(text.match(
      /\b(?<!\bof (?:[a-z-]+ ){0,2})(?:wagons|crates|trucks|lorries|supplies|rations|reinforcements|buses|boats|carts|convoys|troops|medicines|barges|trains) (?:was|is|has)\b/gi,
    ) ?? []),
    // A letter that greets a crowd or a stranger as if they were one close person.
    ...(text.match(/^(?:My dear the [a-z]+|(?:The [a-z]+s|Whoever [^,\n]+), it's me\.)/gm) ?? []),
    // An elliptical reply cut loose from what it answers ("... expected. It will.").
    ...(text.match(/\b(?:expected|afterwards|noted)\. It will\./g) ?? []),
  ].filter((m) => !/^(had had|that that)$/i.test(m));
}

/** People named in dialogue, intros or endings before the player has met them (documents may name strangers). */
export function earlyMentions(plan: StoryPlanX, stories: readonly MissionStory[]): string[] {
  const out: string[] = [];
  // Kin are known to the player from before the campaign (the premise names them).
  const people = plan.characters.filter((c) => c.weight === 'major' && !c.relationships.some((r) => r.to === 'player'));
  stories.forEach((s, i) => {
    const said = [...s.intro.map((x) => x.text), s.ending.text, ...s.scenes.flatMap((sc) => sc.lines.map((l) => l.text))].join('\n');
    for (const c of people) {
      if (c.first <= i) continue;
      const short = c.name.split(' ')[0];
      if (said.includes(c.name) || new RegExp(`\\b${short}\\b`).test(said)) out.push(`mission ${i + 1} names ${c.name} (met in ${c.first + 1})`);
    }
  });
  return out;
}

/**
 * What a cold reader catches that the structure checks do not: people speaking for groups they are not in or inside someone
 * else's scene, choices about people never met, endings that differ by a line, time words the calendar contradicts, the same
 * words twice in a row between missions, the same kind of writer over and over.
 */
const escapeRe = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Every wording of a template: "[a|b]" gives one each. */
export function variants(t: string): string[] {
  const m = /\[([^[\]]*\|[^[\]]*)\]/.exec(t);
  if (!m) return [t];
  return m[1].split('|').flatMap((o) => variants(t.slice(0, m.index) + o + t.slice(m.index + m[0].length)));
}
/** A template as a pattern ({slot} matches anything, {name} is captured). */
const patternOf = (t: string, whole: boolean) =>
  new RegExp(
    (whole ? '^' : '') +
      escapeRe(tidy(t))
        .replace(/\\\{name\\\}/g, "([A-Z][\\w'-]+)")
        .replace(/\\\{[A-Za-z]+\\\}/g, '.+?') +
      (whole ? '$' : ''),
    'i',
  );
/** Does this said line come from this template? */
const matches = (t: string, said: string) => variants(t).some((v) => patternOf(v, true).test(said));
/** The names a deed is told about in this text. */
const findDeed = (d: string, text: string) =>
  variants(d).flatMap((v) => [...text.matchAll(new RegExp(patternOf(v, false).source, 'gi'))].map((m) => m[1]).filter(Boolean));

export function coherence(plan: StoryPlanX, stories: readonly MissionStory[], bible?: Bible): string[] {
  const out: string[] = [];
  const craft = plan.craft;
  const chars = new Map(plan.characters.map((c) => [c.id, c]));
  const castRole = (id: string) => craft.cast.find((c) => c.id === id)?.role;
  const factions = bible?.world?.factions ?? [];
  stories.forEach((st, i) => {
    for (const sc of st.scenes)
      for (const l of sc.lines) {
        // Voices: only the scene's own person, someone travelling with you, or the handler speaks in it.
        if (l.speaker && l.speaker !== sc.character && !['handler', 'companion'].includes(castRole(l.speaker) ?? ''))
          out.push(`mission ${i + 1}: ${chars.get(l.speaker)?.name ?? l.speaker} speaks inside ${chars.get(sc.character)?.name ?? sc.character}'s scene`);
        for (const f of factions)
          // "Waiting for" someone is not speaking for them.
          if (
            new RegExp(`(?<!\\bwait(?:ing|ed)? )for ${escapeRe(f.name)}`).test(l.text) &&
            castRole(l.speaker) !== 'authority' &&
            chars.get(l.speaker)?.faction !== f.id
          )
            out.push(`mission ${i + 1}: ${chars.get(l.speaker)?.name ?? l.speaker} speaks for ${f.name}, which they are not part of`);
      }
    // Time: "for weeks" or "for months" when the calendar says otherwise.
    const start = craft.missions[i]?.start ?? 0;
    const since = (start - (craft.began ?? 0)) / 1440;
    const said = [...st.intro.map((x) => x.text), st.ending.text, ...st.scenes.flatMap((sc) => sc.lines.map((l) => l.text))].join(' ');
    if (since < 10 && /\bfor weeks\b/i.test(said)) out.push(`mission ${i + 1}: "for weeks" only ${Math.max(0, Math.round(since))} day(s) in`);
    if (since < 45 && /\bfor months\b/i.test(said)) out.push(`mission ${i + 1}: "for months" only ${Math.max(0, Math.round(since))} day(s) in`);
    // Echo: the next intro repeats words of the last ending (names aside).
    const plain = (t: string) => t.replace(/\b[A-Z][a-z']+\b/g, ' ');
    if (i > 0 && sharesRun(plain(st.intro.map((x) => x.text).join(' ')), plain(stories[i - 1].ending.text), 5))
      out.push(`mission ${i + 1}: the intro repeats the end of mission ${i}`);
    // Endings that depend on a choice must differ in more than a line.
    const v = st.endingVariants ?? [];
    if (v.length >= 2) {
      const sents = (t: string) =>
        new Set(
          t
            .split(/(?<=[.!?])\s+/)
            .map((x) => x.trim())
            .filter(Boolean),
        );
      const a = sents(v[0].text);
      const b = sents(v[1].text);
      const differ = [...a].filter((x) => !b.has(x)).length + [...b].filter((x) => !a.has(x)).length;
      if (differ < 6) out.push(`mission ${i + 1}: the two endings differ by only ${differ} sentence(s)`);
    }
    // One fate each: nobody is both handed over and last seen on the road in the same ending.
    for (const t of [st.ending.text, ...v.map((x) => x.text)]) {
      const was = [...t.matchAll(/(?:^|[.!?]\s+)([A-Z][a-z']+) was (?!not\b)/g)].map((m) => m[1]);
      for (const name of new Set(was)) if (was.filter((x) => x === name).length > 1) out.push(`mission ${i + 1}: two fates for ${name} in one ending`);
    }
  });
  // Time of day: a diary's first line against the hour it was written; spoken "this afternoon" against the hour it is said.
  stories.forEach((st, i) => {
    for (const d of st.documents) {
      const h = Math.floor((((d.date % 1440) + 1440) % 1440) / 60);
      const first = d.text.split('\n').find((x) => x.trim()) ?? '';
      if (/, early\.$|Up before anyone|First light\.$|Before breakfast/.test(first) && (h >= 11 || h < 3)) out.push(`${d.title}: "${first}" at ${h}:00`);
      if (/\bLate\.$|Couldn't sleep|Small hours|asleep\.$|before I sleep/.test(first) && h >= 6 && h < 20) out.push(`${d.title}: "${first}" at ${h}:00`);
      if (/Not much light left|After supper|Evening\.$/.test(first) && h >= 4 && h < 15) out.push(`${d.title}: "${first}" at ${h}:00`);
      // Durations in documents: what the calendar allows on the day it was written.
      const since = (d.date - (craft.began ?? 0)) / 1440;
      if (since < 10 && /\b(for|after) weeks\b|\bweeks ago\b/i.test(d.text)) out.push(`${d.title}: "weeks" only ${Math.max(0, Math.round(since))} day(s) in`);
      if (since < 45 && /\b(for|after) months\b|\bmonths ago\b/i.test(d.text))
        out.push(`${d.title}: "months" only ${Math.max(0, Math.round(since))} day(s) in`);
    }
    const hour = Math.floor(((((craft.missions[i]?.start ?? 0) % 1440) + 1440) % 1440) / 60);
    for (const sc of st.scenes.filter((x) => x.when === 'start'))
      for (const l of sc.lines) if (/\bthis afternoon\b/.test(l.text) && hour < 12) out.push(`mission ${i + 1}: "this afternoon" said at ${hour}:00`);
    // Lines that answer something nobody said, or point at something never found.
    for (const sc of st.scenes) {
      const t = sc.lines[0]?.text ?? '';
      if (/^(Told you|Don't say that|Like I said|As I said|See\?|I said so)\b/.test(t))
        out.push(`mission ${i + 1}: "${t.slice(0, 40)}" opens a scene, answering nobody`);
      for (const l of sc.lines)
        if (/Where did you find (it|that)\?/.test(l.text)) out.push(`mission ${i + 1}: "${l.text.slice(0, 40)}" asks about something never found`);
    }
    // Spoken lines end like sentences: a full stop, a question, a dash.
    for (const sc of st.scenes)
      for (const l of sc.lines)
        if (l.text && !/[.!?…—)"']$/.test(l.text.trim())) out.push(`mission ${i + 1}: a line ends without punctuation ("${l.text.slice(-40)}")`);
    // Narration and papers start their sentences with a capital.
    for (const t of [...st.intro.map((x) => x.text), st.ending.text, ...st.documents.map((d) => d.text)]) {
      const m = /(?:^|\n|[.!?] )([a-z][a-z']*)/.exec(t);
      if (m && !/^(e\.g|i\.e)$/.test(m[1])) out.push(`mission ${i + 1}: a sentence starts in lower case ("${m[1]}")`);
    }
  });
  // Shown, not told: the truth is played in its mission (a scene or a paper), the antagonist's end is in the ending, no arc
  // is summed up in its own words, and the last mission has a middle and an end, not only opening lines.
  for (const m of craft.mysteries) {
    const st = m.revealAt >= 0 && m.layer !== 'character' ? stories[m.revealAt] : undefined;
    if (st && !st.scenes.some((sc) => sc.lines.some((l) => l.text.includes(m.revealText))) && !st.documents.some((d) => d.text.includes(m.revealText.slice(1))))
      out.push(`mission ${m.revealAt + 1}: the answer to "${m.question}" is only narrated, never shown`);
  }
  const last = stories[stories.length - 1];
  const ant = craft.antagonist.character ? craft.cast.find((c) => c.id === craft.antagonist.character) : undefined;
  if (last && ant && ![last.ending.text, ...(last.endingVariants ?? []).map((v) => v.text)].every((t) => t.includes(ant.short)))
    out.push(`the ending never says what became of ${ant.short}`);
  for (const st of stories)
    for (const t of [st.ending.text, ...(st.endingVariants ?? []).map((v) => v.text)])
      for (const path of Object.keys(ARCS) as (keyof typeof ARCS)[])
        if (t.includes(ARCS[path].outcome.split(',')[0].split(' ').slice(1).join(' ')))
          out.push(`an ending recites an arc ("${ARCS[path].outcome.split(',')[0]}")`);
  if (last && stories.length > 1 && (!last.scenes.some((sc) => sc.when === 'midway') || !last.scenes.some((sc) => sc.when === 'end')))
    out.push('the last mission has no middle or no end scene');
  // After the climax nobody talks about tomorrow: the last mission's closing lines do not look ahead to another day.
  for (const sc of last?.scenes ?? [])
    for (const l of sc.when === 'end' ? sc.lines : [])
      if (/\btomorrow\b|\bget some sleep\b|\blie down\b|\bfor the morning\b|\bbig day\b/i.test(l.text))
        out.push(`the last mission ends looking ahead to another day: "${l.text}"`);
  // Deaths: nobody's last words before dying are a goodbye for later, and no deed in that ending has them walk away.
  const order = (sc: { when?: string }) => ['start', 'midway', 'end'].indexOf(sc.when ?? 'start');
  for (const c of craft.cast) {
    const st = c.fate.kind === 'dies' && c.id !== craft.antagonist.character ? stories[c.fate.mission] : undefined;
    if (!st) continue;
    const said = [...st.scenes].sort((a, b) => order(a) - order(b)).flatMap((sc) => sc.lines.filter((l) => l.speaker === c.id));
    const lastSaid = said[said.length - 1]?.text ?? '';
    if (lastSaid && (LINES.farewell[c.voice] ?? []).some((t) => matches(t, lastSaid)))
      out.push(`mission ${c.fate.mission + 1}: ${c.short} dies right after a goodbye for later ("${lastSaid}")`);
    if (lastSaid && !(DYING[c.voice] ?? []).some((t) => matches(t, lastSaid)) && /(see you|next time|never do it again|later)/i.test(lastSaid))
      out.push(`mission ${c.fate.mission + 1}: ${c.short}'s last words ("${lastSaid}") do not sound like a death`);
    if (c.arc.path !== 'sacrifice')
      for (const t of [st.ending.text, ...(st.endingVariants ?? []).map((v) => v.text)])
        for (const d of [...ARC_SHOWN[c.arc.path].deed, ...ARC_SHOWN[c.arc.path].calm])
          if (findDeed(d, t).includes(c.short)) out.push(`mission ${c.fate.mission + 1}: ${c.short} dies, and the ending shows them walking away from a deed`);
  }
  // No deed (the shown end of an arc) twice in one campaign, for anyone.
  for (const path of Object.keys(ARC_SHOWN) as (keyof typeof ARC_SHOWN)[])
    for (const d of [...ARC_SHOWN[path].deed, ...ARC_SHOWN[path].calm]) {
      const who = new Set(stories.flatMap((st) => [st.ending.text, ...(st.endingVariants ?? []).map((v) => v.text)]).flatMap((t) => findDeed(d, t)));
      if (who.size > 1) out.push(`one deed told twice, for ${[...who].join(' and ')}: "${d.slice(0, 50)}"`);
    }
  // The antagonist's end is played in the last mission: someone there sees it, or the voice on the radio hears it.
  const antFate = ant?.fate;
  if (last && ant && antFate && antFate.kind !== 'lives' && antFate.mission === stories.length - 1) {
    const pool = [...FATE_SEEN[antFate.kind === 'dies' ? 'dies' : 'gone'], ...FATE_HEARD[antFate.kind === 'dies' ? 'dies' : 'gone']];
    const heard = last.scenes.some((sc) => sc.lines.some((l) => l.speaker !== ant.id && pool.some((t) => matches(t.split('{name}').join(ant.short), l.text))));
    if (!heard) out.push(`nobody in the last mission says what became of ${ant.short}`);
  }
  // A keepsake is one person's: no paper by anyone else says they have it.
  const motif = craft.setups.find((x) => x.id === 'motif_main');
  const motifOwner = craft.cast.find((c) => motif?.plant.startsWith(`${c.short}'s`));
  const motifText = motif?.motif ?? '';
  if (motifText)
    stories.forEach((st, i) => {
      for (const d of st.documents)
        if (d.authorId && d.authorId !== motifOwner?.id && new RegExp(`\\b(I left|I keep|I still have|Keeping|my) ${escapeRe(motifText)}`, 'i').test(d.text))
          out.push(`mission ${i + 1}: ${d.author} writes as if ${motifText} were theirs`);
    });
  // Nobody repeats their own line word for word in one campaign (choice-dependent lines aside).
  const spoken = new Map<string, number>();
  stories.forEach((st, i) => {
    for (const sc of st.scenes)
      for (const l of sc.lines) {
        if (!l.speaker || l.when || l.text.split(/\s+/).length < 3) continue;
        const key = `${l.speaker}|${l.text}`;
        if (spoken.has(key) && spoken.get(key) !== i)
          out.push(`${chars.get(l.speaker)?.name ?? l.speaker} says "${l.text.slice(0, 40)}" in missions ${spoken.get(key)! + 1} and ${i + 1}`);
        else spoken.set(key, i);
      }
  });
  // A lie that came out is not forgotten by the next mission: someone there says the liar's name.
  for (const m of craft.mysteries) {
    const liar = m.layer === 'central' ? plan.characters.find((c) => c.id === m.revealer && !c.reliable) : undefined;
    const next = liar && m.revealAt >= 0 ? stories[m.revealAt + 1] : undefined;
    const short = liar?.name.split(' ')[0] ?? '';
    const others = (id: string) => !!id && id !== liar?.id && id !== craft.antagonist.character;
    if (
      next &&
      next.scenes.some((sc) => sc.lines.some((l) => others(l.speaker))) &&
      !next.scenes.some((sc) => sc.lines.some((l) => l.speaker !== liar!.id && l.text.includes(short)))
    )
      out.push(`mission ${m.revealAt + 2}: nobody mentions ${short} after the lie came out`);
  }
  // "Tomorrow" in an ending only when the next mission is on another day.
  stories.forEach((st, i) => {
    const now = bible?.outline?.[i]?.start ?? craft.missions[i]?.start;
    const next = bible?.outline?.[i + 1]?.start ?? craft.missions[i + 1]?.start;
    if (now !== undefined && next !== undefined && Math.floor(now / 1440) === Math.floor(next / 1440) && /\btomorrow\b/i.test(st.ending.text))
      out.push(`mission ${i + 1}: the ending says "tomorrow", but the next mission is the same day`);
  });
  // An ending does not quote, in anyone's mouth, a sentence somebody already said aloud in an earlier mission.
  {
    const spoken = new Map<string, number>();
    stories.forEach((st, i) => {
      for (const e of [st.ending.text, ...(st.endingVariants ?? []).map((x) => x.text)])
        for (const q of e.matchAll(/"([^"]+)"/g))
          for (const x of longSentences(q[1])) {
            const at = spoken.get(x);
            if (at !== undefined) out.push(`mission ${i + 1}: the ending quotes "${x}", already said aloud in mission ${at + 1}`);
          }
      for (const sc of st.scenes) for (const l of sc.lines) if (l.speaker) for (const x of longSentences(l.text)) if (!spoken.has(x)) spoken.set(x, i);
    });
  }
  // Nobody says the same sentence twice in a campaign (choice-dependent lines and clue lines aside).
  {
    const said = new Map<string, number>();
    stories.forEach((st, i) => {
      for (const sc of st.scenes)
        for (const l of sc.lines) {
          if (!l.speaker || l.when) continue;
          const clue = !!l.refs?.facts?.length;
          for (const x of new Set(longSentences(l.text))) {
            const key = `${l.speaker}|${x}`;
            const at = said.get(key);
            if (at === undefined) said.set(key, i);
            else if (!clue) out.push(`mission ${i + 1}: ${chars.get(l.speaker)?.name ?? l.speaker} says "${x}" again (first in mission ${at + 1})`);
          }
        }
    });
  }
  // A choice about a place's fate is not talked about while you are still in that place, or within a day of it.
  {
    const placeOf = (i: number) => bible?.world?.places?.find((p) => p.id === bible?.outline?.[i]?.place)?.name ?? craft.missions[i]?.placeName ?? '';
    const startOf = (i: number) => bible?.outline?.[i]?.start ?? craft.missions[i]?.start ?? 0;
    for (const c of craft.choices) {
      const where = placeOf(c.mission);
      const said = [...c.echoes, ...c.options.map((o) => o.consequence)].filter((e) => !!where && !!e && e.includes(where));
      if (!said.length) continue;
      stories.forEach((st, i) => {
        if (i <= c.mission || (placeOf(i) !== where && startOf(i) - startOf(c.mission) >= 1440)) return;
        if (st.scenes.some((sc) => sc.lines.some((l) => said.some((e) => l.text.includes(e)))))
          out.push(`mission ${i + 1}: what became of ${where} is talked about while you are still there, or within a day`);
      });
    }
  }
  // A quiet day ends quietly: no wreckage, no fighting in its ending.
  stories.forEach((st, i) => {
    if (
      ['quiet', 'gather'].includes(craft.missions[i]?.beat ?? '') &&
      /\b(wreckage|rubble|burned hands|the noise stops|holds it shut|keeps walking)\b/i.test(st.ending.text)
    )
      out.push(`mission ${i + 1}: a quiet day ends in wreckage`);
  });
  // Every mission says why it matters: its reason is in the intro.
  stories.forEach((st, i) => {
    const t = craft.missions[i] ? plan.beats[i]?.type : undefined;
    const pool = t ? (REASONS[t] ?? []) : [];
    const heads = pool.map((r) => r.split(/[{.]/)[0].trim()).filter((h) => h.length >= 6);
    const intro = st.intro.map((x) => x.text).join(' ');
    if (heads.length && !heads.some((h) => intro.includes(h)) && !pool.some((r) => sharesRun(intro, r.replace(/\{[A-Za-z]+\}/g, ' '), 4)))
      out.push(`mission ${i + 1}: no reason given for going`);
  });
  // Choices: about someone met before, never a stranger.
  for (const ch of craft.choices) {
    if (/\bthe stranger\b/.test(ch.prompt)) out.push(`choice ${ch.id} is about a stranger`);
    const t = ch.target ? chars.get(ch.target) : undefined;
    if (ch.target && (!t || t.first >= ch.mission)) out.push(`choice ${ch.id} is about ${t?.name ?? ch.target}, not met before mission ${ch.mission + 1}`);
  }
  // Writers: ordinary people each do a different job; letters go to different people.
  const jobs = plan.characters.filter((c) => c.id.startsWith('minor_')).map((c) => c.role);
  for (const j of new Set(jobs)) if (jobs.filter((x) => x === j).length > 1) out.push(`${jobs.filter((x) => x === j).length} document writers are a ${j}`);
  const opens = stories.flatMap((st, i) => st.documents.map((d) => ({ i, to: /^(Dear [^,\n]+|To [^,\n]+),/.exec(d.text)?.[1] ?? '' })).filter((x) => x.to));
  opens.forEach((o, k) => {
    const again = opens.slice(k + 1).find((x) => x.to === o.to && x.i - o.i <= 3);
    if (again) out.push(`"${o.to}" letters in missions ${o.i + 1} and ${again.i + 1}`);
  });
  return [...new Set(out)];
}

/** A spoken line with its names masked (any capitalised run becomes X), so the same words in another campaign compare equal. */
export function maskedLine(t: string): string {
  return t
    .replace(/(?:the )?[A-Z][a-z]+(?:[ -][A-Z][a-z]+)*/g, 'X')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The cast's job titles as said in lines (without "the", "former" and the like): masked too, like names. */
export function rolesOf(plan: StoryPlanX): string[] {
  return plan.craft.cast.map((c) => c.title.replace(/^(the|former|retired|old) /, '')).filter(Boolean);
}

/**
 * Every spoken sentence of six words or more, names and the cast's job titles masked: what another campaign must not
 * say word for word. Sentences, not whole lines, so a shared line with something new glued on still counts as shared.
 */
export function spokenLines(stories: readonly MissionStory[], roles: readonly string[] = []): Set<string> {
  const rs = [...roles].filter(Boolean).sort((a, b) => b.length - a.length);
  const out = new Set<string>();
  for (const st of stories)
    for (const sc of st.scenes)
      for (const l of sc.lines) {
        let t = l.text;
        for (const r of rs) t = t.split(r).join('ROLE');
        t = maskedLine(t).replace(/(an?|the) ROLE/g, 'ROLE');
        for (const s of t.split(/(?<=[.?!])\s+/)) if (s.trim().split(' ').length >= 6) out.add(s.trim());
      }
  return out;
}

/** The share of this campaign's spoken sentences that another campaign also says, word for word (names and jobs aside). */
export function sharedShare(stories: readonly MissionStory[], others: ReadonlySet<string>, roles: readonly string[] = []): { share: number; shared: string[] } {
  const mine = [...spokenLines(stories, roles)];
  const shared = mine.filter((l) => others.has(l));
  return { share: mine.length ? shared.length / mine.length : 0, shared };
}

/** The report for a written campaign: the plan's categories plus the writing's own. */
export function reviewCampaign(plan: StoryPlanX, stories: readonly MissionStory[], bible?: Bible, others?: ReadonlySet<string>): QualityReport {
  const base = plan.craft.quality ?? reviewPlan(plan, 0);
  const rep = repetition(stories);
  const all = stories.map(storyText).join('\n');
  const left = [...new Set(all.match(/\{[A-Za-z]+\}/g) ?? [])];
  const cl = clichesIn(all);
  const orig = checkText(all, 'the written missions').filter((f) => f.severity !== 'low');
  const slips = grammarSlips(all);
  const early = earlyMentions(plan, stories);
  const coh = coherence(plan, stories, bible);
  const same = others ? sharedShare(stories, others, rolesOf(plan)) : undefined;
  const silent = stories.filter((s) => !s.scenes.length).length;
  const noDocs = stories.filter((s) => !s.documents.length).length;
  const extra: QualityCategory[] = [
    {
      id: 'repetition',
      name: 'Phrase repetition across missions',
      score: clamp10(10 - rep.share * 40),
      notes: rep.top.slice(0, 5).map(([r, k]) => `"${r}" x${k}`),
    },
    {
      id: 'writing',
      name: 'Finished, original writing (slots, clichés, names from other works)',
      score: clamp10(10 - left.length * 2 - cl.length * 2 - orig.length * 4 - slips.length),
      notes: [
        ...left.map((x) => `unfilled ${x}`),
        ...cl.map((c) => `cliché: "${c}"`),
        ...orig.map((f) => `originality: ${f.why}`),
        ...slips.map((x) => `grammar: "${x}"`),
      ],
    },
    { id: 'met', name: 'Nobody is named before they are met', score: clamp10(10 - early.length * 2), notes: early.slice(0, 6) },
    {
      id: 'coherence',
      name: 'Coherence: voices, choices, endings, time, echoes, writers',
      score: clamp10(10 - coh.length * 1.5),
      notes: coh.slice(0, 8),
    },
    ...(same
      ? [
          {
            id: 'own-words',
            name: 'Spoken lines no other campaign says word for word',
            // Under 5% shared is a 10; every point above it costs half a point.
            score: clamp10(10 - Math.max(0, same.share * 100 - 5) / 2),
            notes: [`${Math.round(same.share * 1000) / 10}% of spoken lines also said elsewhere`, ...same.shared.slice(0, 4).map((l) => `"${l}"`)],
          },
        ]
      : []),
    {
      id: 'presence',
      name: 'Every mission has voices and papers',
      score: clamp10(10 - ((silent + noDocs) / Math.max(1, stories.length)) * 10),
      notes: [silent ? `${silent} mission(s) without dialogue` : '', noDocs ? `${noDocs} mission(s) without documents` : ''].filter(Boolean),
    },
  ];
  const categories = [...base.categories, ...extra];
  const weakest = weakestOf(categories);
  return {
    categories,
    average: avg(categories),
    weakest: weakest.id,
    passes: base.passes,
    cliches: [...new Set([...base.cliches, ...cl])],
    repetition: rep.share,
  };
}
