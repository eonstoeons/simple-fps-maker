/**
 * Writes readable sample campaigns to .agents/story/samples/ (only with STORY_SAMPLES=1; skipped otherwise).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, it } from 'vitest';
import { planCampaign, writeAll } from '../bible';
import { isConfirmed } from '../continuity';
import type { CampaignSettings, MissionStory } from '../types';
import { STORY_DIRECTOR } from './index';
import { reviewCampaign, rolesOf, spokenLines } from './quality';
import { formatMoment } from './text';
import type { StoryPlanX } from './types';

const base: CampaignSettings = {
  length: 10,
  genre: 'zombie',
  genre2: null,
  horrorKind: 'auto',
  outbreakStart: 'auto',
  preset: null,
  seed: 'SAMPLE',
  story: 0.6,
  combat: 0.6,
  exploration: 0.5,
  documents: 0.6,
  horror: 0.5,
  mapSize: 'small',
  difficulty: 'medium',
};

const SAMPLES: [string, Partial<CampaignSettings>][] = [
  ['zombie-5', { genre: 'zombie', length: 5, seed: 'ASHFALL' }],
  ['cosmic-horror-12', { genre: 'horror', horrorKind: 'cosmic', length: 12, seed: 'LANTERN' }],
  ['military-20', { genre: 'military', length: 20, seed: 'SALTMARSH' }],
  ['western-10', { genre: 'western', length: 10, seed: 'DRYCREEK' }],
  ['random-30', { genre: 'random', genre2: 'random', length: 30, seed: 'EVERYTHING' }],
];

type Written = { bible: ReturnType<typeof planCampaign>['bible']; stories: MissionStory[]; findings: ReturnType<typeof writeAll>['findings'] };
function write(over: Partial<CampaignSettings>): Written {
  const { bible } = planCampaign({ ...base, ...over }, STORY_DIRECTOR);
  return { bible, ...writeAll(bible, STORY_DIRECTOR) };
}

/** One sample as markdown; `others` is every line the other samples speak, for the own-words score. */
function render(name: string, over: Partial<CampaignSettings>, w: Written, others: Set<string>): string {
  const { bible, stories, findings } = w;
  const plan = bible.plan as StoryPlanX;
  const c = plan.craft;
  const who = (id: string) => plan.characters.find((x) => x.id === id)?.name ?? (id || 'Narrator');
  const q = reviewCampaign(plan, stories, bible, others);
  const out: string[] = [];
  out.push(`# ${plan.title}`, '', `*Sample ${name}: ${c.genre}${c.blend ? ` + ${c.blend.themes[1]}` : ''}, ${c.length} missions, seed ${over.seed}.*`, '');
  out.push(
    `**Premise.** ${plan.premise}`,
    '',
    `**Idea.** ${c.idea}. **Structure:** ${c.structure.name}. **Ending (planned first):** ${c.ending.kind}: ${c.ending.summary}`,
    '',
  );
  out.push('## Cast', '');
  for (const x of c.cast) {
    const ch = plan.characters.find((y) => y.id === x.id)!;
    out.push(
      `- **${ch.name}** (${x.role}, ${x.title}; ${x.voice}). Wants: ${x.want}. Fears: ${x.fear}. Contradiction: ${x.contradiction}. Arc: ${ch.arc}. Fate: ${x.fate.kind}${x.fate.mission >= 0 ? ` in mission ${x.fate.mission + 1}` : ''}.`,
    );
  }
  out.push('', '## Mysteries', '');
  for (const m of c.mysteries)
    out.push(
      `- **${m.layer}**: ${m.question} Clues in missions ${m.clues.map((x) => x.mission + 1).join(', ')}${m.herring ? `; herring ${m.herring.mission + 1}, cleared ${m.herring.cleared + 1}` : ''}; answered in ${m.revealAt + 1}. Truth: ${m.truth}`,
    );
  out.push(
    '',
    '## Quality',
    '',
    `Average ${q.average}; weakest: **${q.weakest}**; repetition ${((q.repetition ?? 0) * 100).toFixed(1)}%; confirmed audit findings: ${findings.filter(isConfirmed).length}.`,
    '',
  );
  for (const k of q.categories) out.push(`- ${k.name}: ${k.score}${k.notes.length ? ` (${k.notes.join('; ')})` : ''}`);
  for (const p of q.passes) out.push(`- Pass ${p.pass}: ${p.weakest} ${p.before} -> ${p.after}: ${p.fix}`);
  stories.forEach((s: MissionStory, i) => {
    const o = bible.outline[i];
    const place = bible.world.places.find((p) => p.id === o.place)?.name ?? o.place;
    out.push('', `---`, '', `## Mission ${i + 1}: ${o.title} (${c.missions[i].beat}, ${o.type}, ${place}, ${formatMoment(bible.world.calendar, o.start)})`, '');
    for (const sl of s.intro) out.push(`> **${sl.title}**  `, `> ${sl.text.replace(/\n/g, '\n> ')}`, '>');
    out.push('', `**Objectives:** ${(s.objectives ?? []).map((x) => `${x.text}${x.optional ? ' (optional)' : ''}`).join(' / ') || s.objective}`, '');
    for (const sc of s.scenes) {
      // 'radio' is the engine's word for any voice from far off; the sample names the world's own way (a wire, a letter).
      const how = sc.mode === 'radio' ? `by ${c.words.comms ?? 'radio'}` : sc.mode;
      out.push(`**${who(sc.character)}** (${how}, ${sc.when}${sc.doc ? `, after reading ${sc.doc}` : ''}):`);
      for (const l of sc.lines) out.push(`- ${who(l.speaker)}: "${l.text}"${l.when ? ` *(only if ${l.when.flag})*` : ''}`);
      if (sc.choice) for (const op of sc.choice.options) out.push(`  - CHOICE "${op.text}" -> "${op.reply}" (sets ${op.flag})`);
      out.push('');
    }
    for (const d of s.documents) {
      out.push(`**[${d.kind}] ${d.title}**, ${d.author}, ${formatMoment(bible.world.calendar, d.date)} (${d.purpose}${d.truth ? `, ${d.truth}` : ''})`, '');
      out.push(
        d.text
          .split('\n')
          .map((x) => `    ${x}`)
          .join('\n'),
        '',
      );
    }
    out.push(`**Ending: ${s.ending.title}.** ${s.ending.text}`);
    for (const v of s.endingVariants ?? []) out.push('', `*If ${v.when.flag}:* ${v.text}`);
  });
  return out.join('\n');
}

describe.skipIf(!process.env.STORY_SAMPLES)('story samples', () => {
  it('writes the sample campaigns', () => {
    const dir = `${process.cwd()}/.agents/story/samples`;
    mkdirSync(dir, { recursive: true });
    const all = SAMPLES.map(([, over]) => write(over));
    SAMPLES.forEach(([name, over], i) => {
      const others = new Set(all.filter((_w, j) => j !== i).flatMap((w) => [...spokenLines(w.stories, rolesOf(w.bible.plan as StoryPlanX))]));
      writeFileSync(`${dir}/${name}.md`, render(name, over, all[i], others));
    });
  }, 300000);
});
