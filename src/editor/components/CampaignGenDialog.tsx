/**
 * The Generate campaign window (Maps panel → Generate campaign): a whole campaign of 1 to 100 maps from a few choices.
 * First the plan (the world, the story, the outline of every mission) to read and change: rename missions, lock the
 * ones you like, make a new version of one mission or one chapter while the rest stay as they are. Then Build, which
 * makes the maps with their story, an episode per chapter and one campaign (one undo). The plan is saved in the
 * project, so it can be opened again later to change and build again.
 */
import { Dices, Lock, LockOpen, RefreshCw, Sparkles } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { codeFrom } from '../../project/generator';
import { contextOf } from '../../project/generator/project';
import { planWithCheck, rememberCampaign, summaryOf, type OriginalityResult } from '../../project/originality';
import { planCampaign, regenerateChapter, regenerateMission } from '../../project/campaigngen/bible';
import { buildCampaignAsync, planIdFor } from '../../project/campaigngen/build';
import { formatMoment } from '../../project/campaigngen/calendar';
import { HORROR_KINDS } from '../../project/campaigngen/horror';
import { CAMPAIGN_PRESETS, applyPreset } from '../../project/campaigngen/presets';
import { DEFAULT_SETTINGS, normalizeSettings } from '../../project/campaigngen/settings';
import { STATUS_WORDS, fateOf } from '../../project/campaigngen/words';
import { genreName } from '../../project/campaigngen/world';
import { GENRE_IDS, type Bible, type CampaignSettings, type Finding, type GenreChoice } from '../../project/campaigngen/types';
import type { Project } from '../../project/types';
import { store, useEditor } from '../store';
import { Modal } from './Dialogs';
import { OriginalitySummary } from './OriginalityParts';
import { Field, Segmented, Slider, Stepper } from './controls';
import { PlainSelect } from './storyControls';
import { CHECKPOINT_DENSITIES, DENSITY_INFO } from '../../project/checkpointgen/density';
import { ENEMY_DENSITIES, ENEMY_DENSITY } from '../../project/generator/rules';
import { respawnOf, withRespawn, type RespawnChoice } from '../../project/checkpointgen/respawn';
import { CheckpointRespawnChoice } from './CheckpointPanel';
import { interpret } from '../../project/request/interpret';
import { applyToSettings, lengthFor, type Applied } from '../../project/request/apply';
import { checkRequest, scanLevels, type CheckLine } from '../../project/request/check';
import type { CampaignPart, Interpretation } from '../../project/request/types';
import { DescribeBox, RequestReport, Understood } from './DescribeParts';
import { extraCampaign } from '../../project/request/extra';
import { PowerGenField } from './PowerDuration';

const LS = 'sfm.campaigngen.last';
/** DESC: the description last written (remembered like the choices). */
const LS_DESC = 'sfm.campaigngen.desc';
const DESC_EXAMPLE =
  'Example: A psychological horror campaign about a scientist trapped in an underground research facility. The people helping him are secretly responsible for the outbreak. Tell it through recordings and conversations. 8 missions with two boss fights, a tragic ending, and a mystery left for a sequel.';
/** The settings without a description's brief. */
const withoutBrief = (x: CampaignSettings): CampaignSettings => {
  const { brief: _b, ...rest } = x;
  return rest;
};
function loadSettings(): CampaignSettings {
  try {
    return normalizeSettings(JSON.parse(localStorage.getItem(LS) ?? '{}'));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

const GENRES: { id: GenreChoice; name: string }[] = [
  ...GENRE_IDS.map((g) => ({ id: g as GenreChoice, name: genreName(g) })),
  { id: 'random', name: 'Random Everything' },
];
const SECOND: { id: string; name: string }[] = [
  { id: 'none', name: 'None' },
  { id: 'random', name: 'Any that fits' },
  ...GENRE_IDS.map((g) => ({ id: g, name: genreName(g) })),
];
const CONDITION_WORDS: Record<string, string> = { intact: 'untouched', early: 'first signs', damaged: 'damaged', ruined: 'ruined', reclaimed: 'overgrown' };

const pct = (v: number) => Math.round(v * 100);

export function CampaignGenDialog({ record }: { record?: string }) {
  const project = useEditor((s) => s.project);
  const saved = record ? project?.campaignPlans?.find((r) => r.id === record) : undefined;
  const [s, setS] = useState<CampaignSettings>(() => (saved ? saved.bible.settings : loadSettings()));
  // CKGEN (Blocks 5-6): the checkpoint behavior; Normal for every new campaign (never remembered from the last one).
  const [respawn, setRespawn] = useState<RespawnChoice>(() => (saved ? respawnOf(project) : 'normal'));
  const [bible, setBible] = useState<Bible | null>(() => (saved ? saved.bible : null));
  const [findings, setFindings] = useState<Finding[]>(() => saved?.findings ?? []);
  const [orig, setOrig] = useState<OriginalityResult | null>(null);
  // The plan's id: a saved plan's own, else made from the choices (see planIdFor).
  const [planId, setPlanId] = useState<string | undefined>(saved?.id);
  const [tab, setTab] = useState<'outline' | 'bible' | 'checks' | 'request'>('outline');
  // DESC: the description, what was understood from it, and what of it the owner unticked.
  const [desc, setDescState] = useState(() => saved?.bible.settings.brief?.text ?? (() => {
    try {
      return localStorage.getItem(LS_DESC) ?? '';
    } catch {
      return '';
    }
  })());
  const setDesc = (t: string) => {
    setDescState(t);
    try {
      if (!saved) localStorage.setItem(LS_DESC, t);
    } catch {
      /* private mode: not remembered */
    }
  };
  const [reading, setReading] = useState<{ it: Interpretation; applied: Applied; base: CampaignSettings } | null>(null);
  const [dropped, setDropped] = useState<Set<string>>(() => new Set());
  const [report, setReport] = useState<CheckLine[]>([]);
  // Choices the owner made in this window: they win over the description.
  const touched = useRef(new Set<string>());
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState('');
  // A build in progress stops when the window is closed (nothing is added then).
  const closed = useRef(false);
  useEffect(
    () => () => {
      closed.current = true;
    },
    [],
  );
  const set = (patch: Partial<CampaignSettings>) =>
    setS((x) => {
      const n = { ...x, ...patch, preset: 'preset' in patch ? (patch.preset ?? null) : x.preset };
      try {
        localStorage.setItem(LS, JSON.stringify(n));
      } catch {
        /* private mode: not remembered */
      }
      return n;
    });

  /** A choice made in the window by the owner (it then wins over the description). */
  const userSet = (patch: Partial<CampaignSettings>) => {
    for (const k of Object.keys(patch)) if (k !== 'preset') touched.current.add(k);
    set(patch);
  };
  const remember = (n: CampaignSettings) => {
    setS(n);
    try {
      localStorage.setItem(LS, JSON.stringify(n));
    } catch {
      /* private mode: not remembered */
    }
  };
  /** DESC: read the description and apply it to the choices (the owner's own choices win). Returns the settings to plan. */
  const readDesc = (dr: ReadonlySet<string> = dropped): { settings: CampaignSettings; extra: CampaignPart[] } => {
    if (!desc.trim()) {
      setReading(null);
      const plain = withoutBrief(s);
      if (s.brief) remember(plain);
      return { settings: plain, extra: [] };
    }
    const same = reading && reading.it.text === desc;
    const it = same ? reading.it : interpret(desc, { mode: 'campaign' });
    const base: CampaignSettings = same ? { ...reading.base } : withoutBrief(s);
    // Choices made since the last reading stay as they are.
    if (same) for (const k of touched.current) (base as unknown as Record<string, unknown>)[k] = (s as unknown as Record<string, unknown>)[k];
    const applied = applyToSettings(base, it, { touched: touched.current, dropped: dr });
    setReading({ it, applied, base });
    remember(applied.settings);
    return { settings: applied.settings, extra: applied.extra };
  };
  const toggleReq = (id: string) => {
    const next = new Set(dropped);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setDropped(next);
    readDesc(next);
  };
  /** The requirements to check (the unticked ones left out). */
  const requirements = () => {
    const it = reading?.it ?? (bible?.settings.brief ? interpret(bible.settings.brief.text, { mode: 'campaign' }) : null);
    return it ? it.requirements.filter((r) => !dropped.has(r.id)) : [];
  };

  const run = (label: string, fn: () => void) => {
    setBusy(label);
    setTimeout(() => {
      try {
        fn();
      } catch (e) {
        store.log('error', `Could not make the campaign: ${(e as Error).message}`, true);
      } finally {
        setBusy(null);
      }
    }, 30);
  };

  // FRESH (owner, 2026-12-09): every Plan makes a new campaign with a new seed. Only a seed typed into Seed is kept (to
  // make that campaign again) until the box is cleared or the dice pick a new one.
  // (A campaign opened again from the project keeps its own seed: planning it again with other choices stays that campaign.)
  // A seed typed last time (still in the box when the window opens again) is still kept.
  const [seedPinned, setPinnedState] = useState(() => !!saved || localStorage.getItem(LS_PINNED) === '1');
  const setSeedPinned = (v: boolean) => {
    setPinnedState(v);
    try {
      if (!saved) localStorage.setItem(LS_PINNED, v ? '1' : '0');
    } catch {
      /* private mode: not remembered */
    }
  };
  const plan = (seed = seedPinned && s.seed.trim() ? s.seed : newSeed()) =>
    run('Planning the campaign…', () => {
      // Through the originality check: a campaign too close to another work or an earlier one is planned again.
      const p = store.getState().project;
      // DESC: the description is read (again, if it changed) before planning; the owner's own choices win.
      const cur = desc.trim() ? (reading && reading.it.text === desc ? s : readDesc().settings) : s.brief ? readDesc().settings : s;
      if (seed !== s.seed) set({ seed });
      // Compared with the other campaigns this project remembers, never with this plan's own earlier build.
      const id = saved?.id ?? planIdFor({ ...cur, seed });
      const checked = planWithCheck(
        (sd) => planCampaign({ ...cur, seed: sd }),
        (m) => m.bible,
        seed,
        { memory: p?.originality ?? null, id },
      );
      setPlanId(id);
      const r = checked.value;
      setBible(r.bible);
      setFindings(r.findings);
      setOrig(checked.result);
      setTab('outline');
      setNote('');
      // DESC: the plan checked against the description.
      const it = desc.trim() ? (reading && reading.it.text === desc ? reading.it : interpret(desc, { mode: 'campaign' })) : null;
      setReport(it ? checkRequest(it.requirements.filter((x) => !dropped.has(x.id)), r.bible) : []);
    });

  // A map at a time, the window saying how far it is ("Building map 12 of 100…"); one undo step at the end.
  const build = async (chapters?: number[]) => {
    const p = store.getState().project;
    if (!p || !bible || busy) return;
    setBusy('Building the maps…');
    try {
      const t0 = performance.now();
      const r = await buildCampaignAsync(p, bible, {
        ctx: contextOf(p),
        chapters,
        recordId: planId,
        createdAt: Date.now(),
        now: () => performance.now(),
        onProgress: (done, total) => setBusy(`Building map ${Math.min(done + 1, total)} of ${total}…`),
        pause: () => new Promise<void>((ok) => requestAnimationFrame(() => setTimeout(ok, 0))),
        cancelled: () => closed.current,
      });
      if (!r) return;
      // Something else changed the project meanwhile (a script; saving only stamps the time): nothing is added.
      const cur = store.getState().project;
      const same = (a: Project, b: Project) => Object.keys({ ...a, ...b }).every((k) => k === 'updatedAt' || a[k as keyof Project] === b[k as keyof Project]);
      if (!cur || !same(cur, p)) {
        store.log('warning', 'The project changed while the maps were being built, so none were added. Build again.', true);
        return;
      }
      const first = r.record.built[0]?.levelId;
      let proj = rememberCampaign(r.project, bible, r.record.id, r.record.campaignId, Date.now());
      // DESC: further campaigns the description asked for (a bonus or survival campaign after the main one).
      const extra = reading && reading.it.text === desc ? reading.applied.extra : [];
      const extraTitles: string[] = [];
      for (const [k, part] of extra.entries()) {
        const eb = extraCampaign(bible, part, k);
        const er = await buildCampaignAsync(proj, eb, {
          ctx: contextOf(proj),
          recordId: planIdFor(eb.settings),
          createdAt: Date.now(),
          now: () => performance.now(),
          onProgress: (done, total) => setBusy(`Building ${eb.plan.title}: map ${Math.min(done + 1, total)} of ${total}…`),
          pause: () => new Promise<void>((ok) => requestAnimationFrame(() => setTimeout(ok, 0))),
          cancelled: () => closed.current,
        });
        if (!er) return;
        proj = rememberCampaign(er.project, eb, er.record.id, er.record.campaignId, Date.now());
        extraTitles.push(`"${eb.plan.title}" (${eb.outline.length} maps)`);
      }
      const kept = withRespawn(proj, respawn);
      // DESC: the built maps checked against the description (what was done, and what was not).
      const reqs = requirements();
      const lines = reqs.length ? checkRequest(reqs, bible, scanLevels(r.project, r.record.built.map((x) => x.levelId))) : [];
      if (!store.edit('Generate campaign', (now) => ({ ...kept, updatedAt: now.updatedAt }), first)) return;
      if (first) store.switchLevel(first);
      store.closeDialog();
      const secs = ((performance.now() - t0) / 1000).toFixed(1);
      store.log('info', `Built "${bible.plan.title}": ${r.built} maps in ${secs} s, ${bible.plan.chapters.length} episode(s) in one campaign.${extraTitles.length ? ` Also built ${extraTitles.join(' and ')} as separate campaigns.` : ''}`, true);
      if (lines.length) {
        const done = lines.filter((l) => l.status === 'done').length;
        store.log('info', `Your description: ${done} of ${lines.length} done.`, true);
        for (const l of lines.filter((x) => x.status === 'partly' || x.status === 'not')) store.log('warning', `Your description: ${l.label}: ${l.status === 'not' ? 'not done' : 'only partly'}. ${l.how}`, true);
      }
    } catch (e) {
      store.log('error', `Could not make the campaign: ${(e as Error).message}`, true);
    } finally {
      if (!closed.current) setBusy(null);
    }
  };

  const edit = (fn: (b: Bible) => void) =>
    setBible((b) => {
      if (!b) return b;
      const c = JSON.parse(JSON.stringify(b)) as Bible;
      fn(c);
      return c;
    });

  const newMission = (i: number) => {
    if (!bible) return;
    const r = regenerateMission(bible, i, { newPlace: true });
    setBible(r.bible);
    setNote(
      r.review.length ? `Mission ${i + 1} changed. Read again: ${r.review.map((k) => k + 1).join(', ')}.` : `Mission ${i + 1} changed; nothing else had to.`,
    );
  };
  const newChapter = (c: number) => {
    if (!bible) return;
    const r = regenerateChapter(bible, c, { newPlace: true });
    setBible(r.bible);
    setNote(`Chapter ${c + 1} changed (locked missions kept).${r.review.length ? ` Read again: ${r.review.map((k) => k + 1).join(', ')}.` : ''}`);
  };

  const built = new Set(saved?.built.map((x) => x.missionId) ?? []);
  const unbuiltChapter = bible?.plan.chapters.find((c) => !bible.outline.slice(c.from, c.to + 1).every((m) => built.has(m.id)));
  const heavy = (bible?.outline.length ?? s.length) > 20;
  const open = findings.filter((f) => !f.fixed && (f.class === 'contradiction' || f.class === 'missing-explanation'));

  const footer = bible ? (
    <>
      <button className="btn" onClick={() => setBible(null)} disabled={!!busy} data-testid="cg-back">
        Change the choices
      </button>
      {heavy && unbuiltChapter && (
        <button className="btn" onClick={() => build([unbuiltChapter.index])} disabled={!!busy} data-testid="cg-build-chapter">
          Build chapter {unbuiltChapter.index + 1} only
        </button>
      )}
      <button className="btn btn-primary" onClick={() => build()} disabled={!!busy} data-testid="cg-build">
        <Sparkles size={14} /> {busy ?? `Build ${bible.outline.length} map${bible.outline.length === 1 ? '' : 's'}`}
      </button>
    </>
  ) : (
    <button className="btn btn-primary" onClick={() => plan()} disabled={!!busy} data-testid="cg-plan">
      <Sparkles size={14} /> {busy ?? 'Plan the campaign'}
    </button>
  );

  return (
    <Modal
      title={saved ? `Campaign plan: ${saved.bible.plan.title}` : 'Generate a campaign'}
      onClose={() => store.closeDialog()}
      wide
      testId="campaign-gen-dialog"
      footer={footer}
    >
      {!bible ? (
        <>
          {/* DESC: describe it in your own words (optional); the choices below work as before. */}
          <DescribeBox
            text={desc}
            setText={setDesc}
            onRead={() => readDesc()}
            stale={!reading || reading.it.text !== desc}
            testPrefix="cg"
            placeholder={DESC_EXAMPLE}
          />
          {reading && reading.it.text === desc && <Understood it={reading.it} applied={reading.applied} dropped={dropped} toggle={toggleReq} testPrefix="cg" />}
          <Choices s={s} set={userSet} respawn={respawn} setRespawn={setRespawn} seedPinned={seedPinned} setSeedPinned={setSeedPinned} />
        </>
      ) : (
        <div className="cg-plan" data-testid="cg-outline">
          <PlanHead b={bible} />
          <Segmented
            value={tab}
            onChange={setTab}
            testId="cg-tabs"
            options={[
              { value: 'outline', label: 'Missions' },
              { value: 'bible', label: 'World and people' },
              { value: 'checks', label: `Checks${open.length ? ` (${open.length})` : ''}` },
              ...(report.length || bible.settings.brief ? [{ value: 'request' as const, label: 'Your description' }] : []),
            ]}
          />
          {note && (
            <p className="panel-note" data-testid="cg-note">
              {note}
            </p>
          )}
          {busy?.startsWith('Building map') && (
            <p className="panel-note" role="status" data-testid="cg-progress">
              {busy} Closing the window stops it (nothing is added).
            </p>
          )}
          {tab === 'outline' && orig && <OriginalitySummary result={orig} busy={!!busy} onRedo={() => plan(codeFrom((Math.random() * 2 ** 32) >>> 0))} />}
          {tab === 'outline' && <Outline b={bible} edit={edit} newMission={newMission} newChapter={newChapter} built={built} />}
          {tab === 'bible' && <BibleView b={bible} />}
          {tab === 'checks' && <Checks findings={findings} orig={orig} />}
          {tab === 'request' && (
            <>
              {bible.settings.brief && (
                <p className="panel-note" style={{ whiteSpace: 'pre-wrap' }}>
                  “{bible.settings.brief.text}”
                </p>
              )}
              <RequestReport lines={report.length ? report : checkRequest(requirements(), bible)} testId="cg-request-report" />
              {reading && reading.applied.extra.length > 0 && (
                <p className="panel-note">
                  Build also makes {reading.applied.extra.length === 1 ? 'a separate campaign' : `${reading.applied.extra.length} separate campaigns`} after this one:{' '}
                  {reading.applied.extra.map((c) => `${lengthFor(c.maps, bible.settings.length)} maps (${c.role})`).join(', ')}.
                </p>
              )}
            </>
          )}
        </div>
      )}
    </Modal>
  );
}

/** FRESH: whether the seed in the box was typed (kept by Plan), remembered with the choices. */
const LS_PINNED = 'sfm.campaignGen.seedTyped';
/** FRESH: a new campaign seed. */
const newSeed = () => codeFrom(crypto.getRandomValues(new Uint32Array(1))[0]);

/** LEN: the campaign lengths (missions): Short 3–5, Medium 6–10, Long 11–20 suit them; Custom is any from 1 to 100. */
const LENGTHS = { short: 4, medium: 8, long: 15 } as const;
type LengthKind = keyof typeof LENGTHS | 'custom';
const LENGTH_HINT: Record<LengthKind, string> = {
  short: 'Short: 4 missions. One complete story: the problem, what is behind it, and the end of it.',
  medium: 'Medium: 8 missions in chapters, with a midpoint and a low point before the end.',
  long: 'Long: 15 missions over several chapters: more places, people, turns and discoveries.',
  custom: 'Custom: set the number of maps below. The story is planned for that many from the start.',
};

function Choices({
  s,
  set,
  respawn,
  setRespawn,
  seedPinned,
  setSeedPinned,
}: {
  s: CampaignSettings;
  set: (p: Partial<CampaignSettings>) => void;
  respawn: RespawnChoice;
  setRespawn: (r: RespawnChoice) => void;
  /** FRESH: a seed typed into Seed is kept by Plan; otherwise Plan picks a new one. */
  seedPinned: boolean;
  setSeedPinned: (v: boolean) => void;
}) {
  const showHorror = s.genre === 'horror' || s.genre2 === 'horror';
  const showOutbreak = s.genre === 'zombie' || s.genre2 === 'zombie';
  const preset = CAMPAIGN_PRESETS.find((p) => p.id === s.preset);
  // LEN: which length is shown as chosen: the preset whose number this is, else Custom (also when Custom was clicked).
  const [customLength, setCustomLength] = useState(false);
  const lengthKind: LengthKind = customLength
    ? 'custom'
    : ((Object.keys(LENGTHS) as (keyof typeof LENGTHS)[]).find((k) => LENGTHS[k] === s.length) ?? 'custom');
  return (
    <div className="cg-choices" data-testid="cg-choices">
      <Field label="Start from" hint="A preset sets the genre and the sliders together; change anything after.">
        <PlainSelect
          value={s.preset ?? 'none'}
          options={[{ id: 'none', name: 'My own choices' }, ...CAMPAIGN_PRESETS.map((p) => ({ id: p.id, name: p.name }))]}
          onChange={(id) => (id === 'none' ? set({ preset: null }) : set(applyPreset(s, id)))}
          testId="cg-preset"
        />
      </Field>
      {preset && <p className="panel-note">{preset.note}</p>}
      <Field label="Genre">
        <PlainSelect value={s.genre} options={GENRES} onChange={(g) => set({ genre: g, preset: null })} testId="cg-genre" />
      </Field>
      <Field label="Mixed with" hint="A second genre, explained by the world (an expedition, a rift, a plague…). Mixes that cannot be explained are left out.">
        <PlainSelect
          value={s.genre2 ?? 'none'}
          options={SECOND}
          onChange={(g) => set({ genre2: g === 'none' ? null : (g as GenreChoice), preset: null })}
          testId="cg-genre2"
        />
      </Field>
      {showHorror && (
        <Field label="Kind of horror">
          <PlainSelect
            value={s.horrorKind}
            options={[{ id: 'auto', name: 'Any' }, ...HORROR_KINDS]}
            onChange={(k) => set({ horrorKind: k })}
            testId="cg-horror-kind"
          />
        </Field>
      )}
      {showOutbreak && (
        <Field label="The outbreak starts">
          <PlainSelect
            value={s.outbreakStart}
            options={[
              { id: 'auto', name: 'Any time' },
              { id: 'first-hours', name: 'In its first hours' },
              { id: 'spreading', name: 'While it spreads' },
              { id: 'collapse', name: 'As everything collapses' },
              { id: 'years-after', name: 'Years after' },
            ]}
            onChange={(v) => set({ outbreakStart: v })}
            testId="cg-outbreak"
          />
        </Field>
      )}
      {/* LEN (owner brief 2026-12-09, campaign length): Short, Medium, Long or any number; the story is planned for the
          length from the start (one clear arc when short, chapters, a midpoint and a low point when longer). */}
      <Field label="Length" hint={LENGTH_HINT[lengthKind]}>
        <Segmented
          value={lengthKind}
          onChange={(k) => {
            setCustomLength(k === 'custom');
            if (k !== 'custom') set({ length: LENGTHS[k] });
          }}
          options={[
            {
              value: 'short',
              label: 'Short',
              tip: `${LENGTHS.short} missions: one complete story, start to finish.`,
            },
            {
              value: 'medium',
              label: 'Medium',
              tip: `${LENGTHS.medium} missions: chapters, a midpoint and a low point before the end.`,
            },
            {
              value: 'long',
              label: 'Long',
              tip: `${LENGTHS.long} missions: several chapters, more places, people and turns.`,
            },
            {
              value: 'custom',
              label: 'Custom',
              tip: 'Any number of missions from 1 to 100.',
            },
          ]}
          testId="cg-length-kind"
        />
      </Field>
      <Field label="Maps" hint="1 to 100. Long campaigns can be built a chapter at a time.">
        <Stepper
          value={s.length}
          min={1}
          max={100}
          onChange={(v) => {
            set({ length: v });
            setCustomLength(!(Object.values(LENGTHS) as number[]).includes(v));
          }}
          testId="cg-length"
        />
      </Field>
      <Field label="Map size">
        <Segmented
          value={s.mapSize}
          onChange={(v) => set({ mapSize: v })}
          options={[
            { value: 'small', label: 'Small' },
            { value: 'medium', label: 'Medium' },
            { value: 'large', label: 'Large' },
          ]}
          testId="cg-size"
        />
      </Field>
      <Field label="Difficulty">
        <Segmented
          value={s.difficulty}
          onChange={(v) => set({ difficulty: v })}
          options={[
            { value: 'easy', label: 'Easy' },
            { value: 'medium', label: 'Medium' },
            { value: 'hard', label: 'Hard' },
            { value: 'insane', label: 'Insane' },
          ]}
          testId="cg-difficulty"
        />
      </Field>
      {/* DENS (owner spec 2.C): how many enemies on every mission's map, apart from how tough they are. */}
      <Field label="Enemy density" hint={`${ENEMY_DENSITY[s.enemyDensity ?? 'normal'].hint} How tough they are is the difficulty's.`}>
        <Segmented
          value={s.enemyDensity ?? 'normal'}
          onChange={(v) => set({ enemyDensity: v === 'normal' ? undefined : v })}
          options={ENEMY_DENSITIES.map((d) => ({ value: d, label: ENEMY_DENSITY[d].name, tip: ENEMY_DENSITY[d].hint }))}
          testId="cg-enemy-density"
        />
      </Field>
      {/* PWR (owner spec, 2026-12-11): power-ups on every mission's map (off by default), and how long each lasts. */}
      <PowerGenField value={s.powerups} onChange={(v) => set({ powerups: v })} testId="cg-powerups" />
      <Field label="Checkpoints" hint={DENSITY_INFO[s.checkpoints ?? 'normal'].hint}>
        <Segmented
          value={s.checkpoints ?? 'normal'}
          onChange={(v) => set({ checkpoints: v === 'normal' ? undefined : v })}
          options={CHECKPOINT_DENSITIES.map((d) => ({ value: d, label: DENSITY_INFO[d].name, tip: DENSITY_INFO[d].hint }))}
          testId="cg-checkpoints"
        />
      </Field>
      <Field
        label="Narrator"
        hint={
          s.narrator === 'auto'
            ? 'A narrator reads the intro, chapter cards and ending aloud when the campaign has plenty of story (Story at least half); female or male, picked by the seed.'
            : s.narrator
              ? `A ${s.narrator} voice reads the intro, chapter cards and ending aloud (the player's own device voice of that kind; which one, by the seed). People in the story always speak in their own voices. Players can turn narration off in Options.`
              : 'No narration: the intro, chapter cards and ending are read, not spoken. People in the story still speak in their own voices.'
        }
      >
        <Segmented
          value={s.narrator ?? 'off'}
          onChange={(v) => set({ narrator: v === 'off' ? undefined : v })}
          options={[
            { value: 'off', label: 'Off' },
            { value: 'female', label: 'Female' },
            { value: 'male', label: 'Male' },
            { value: 'auto', label: 'Auto' },
          ]}
          testId="cg-narrator"
        />
      </Field>
      <CheckpointRespawnChoice value={respawn} onChange={setRespawn} testId="cg-checkpoint-respawn" />
      <Field label="Story" hint="How much story: people, secrets, scenes.">
        <Slider value={pct(s.story)} min={0} max={100} onChange={(v) => set({ story: v / 100, preset: null })} testId="cg-story" />
      </Field>
      <Field label="Fighting">
        <Slider value={pct(s.combat)} min={0} max={100} onChange={(v) => set({ combat: v / 100, preset: null })} testId="cg-combat" />
      </Field>
      <Field label="Exploring">
        <Slider value={pct(s.exploration)} min={0} max={100} onChange={(v) => set({ exploration: v / 100, preset: null })} testId="cg-explore" />
      </Field>
      <Field label="Documents" hint="Notes, logs and letters to find.">
        <Slider value={pct(s.documents)} min={0} max={100} onChange={(v) => set({ documents: v / 100, preset: null })} testId="cg-docs" />
      </Field>
      <Field label="Horror">
        <Slider value={pct(s.horror)} min={0} max={100} onChange={(v) => set({ horror: v / 100, preset: null })} testId="cg-horror" />
      </Field>
      <Field
        label="Seed"
        hint={
          seedPinned
            ? 'Kept: Plan makes the campaign of this seed again (the same seed and choices make the same campaign). Clear it, or roll the dice, for new campaigns.'
            : 'Every Plan makes a new campaign with a new seed. Type a seed here to make that campaign again.'
        }
      >
        <div className="btn-row">
          <input
            className="input"
            value={s.seed}
            maxLength={40}
            onChange={(e) => {
              set({ seed: e.target.value });
              setSeedPinned(!!e.target.value.trim());
            }}
            data-testid="cg-seed"
          />
          <button
            className="btn btn-small"
            title="A new seed"
            onClick={() => {
              set({ seed: newSeed() });
              setSeedPinned(false);
            }}
            data-testid="cg-seed-new"
          >
            <Dices size={14} />
          </button>
        </div>
      </Field>
    </div>
  );
}

function PlanHead({ b }: { b: Bible }) {
  const w = b.world;
  return (
    <div className="cg-head">
      <h4 className="gen-head" data-testid="cg-title">
        {b.plan.title}
      </h4>
      <p className="panel-note">
        {genreName(w.primary)}
        {w.secondary ? ` with ${genreName(w.secondary).toLowerCase()}` : ''} · {w.era.name} · {b.outline.length} mission{b.outline.length === 1 ? '' : 's'} in{' '}
        {b.plan.chapters.length} chapter
        {b.plan.chapters.length === 1 ? '' : 's'}
      </p>
      <p>{b.plan.premise}</p>
      {w.bridge && <p className="panel-note">How they fit together: {w.bridge.text}</p>}
    </div>
  );
}

function Outline({
  b,
  edit,
  newMission,
  newChapter,
  built,
}: {
  b: Bible;
  edit: (fn: (b: Bible) => void) => void;
  newMission: (i: number) => void;
  newChapter: (c: number) => void;
  built: Set<string>;
}) {
  const places = useMemo(() => new Map(b.world.places.map((p) => [p.id, p])), [b]);
  return (
    <div className="cg-outline" style={{ maxHeight: '52vh', overflow: 'auto' }}>
      {b.plan.chapters.map((ch) => (
        <div key={ch.id} className="cg-chapter">
          <div className="btn-row" style={{ justifyContent: 'space-between' }}>
            <b>
              Chapter {ch.index + 1}: {ch.name}
            </b>
            <button
              className="btn btn-small"
              onClick={() => newChapter(ch.index)}
              data-testid={`cg-new-chapter-${ch.index}`}
              title="Make the chapter's missions again (locked ones stay)"
            >
              <RefreshCw size={13} /> New version
            </button>
          </div>
          <p className="panel-note">{ch.summary}</p>
          <ol start={ch.from + 1} style={{ margin: '4px 0 10px', paddingLeft: 26 }}>
            {b.outline.slice(ch.from, ch.to + 1).map((m) => {
              const p = places.get(m.place);
              const locked = b.locks.includes(m.id) || m.canon === 'locked';
              return (
                <li key={m.id} data-testid={`cg-mission-${m.index}`} style={{ marginBottom: 6 }}>
                  <div className="btn-row" style={{ gap: 6, alignItems: 'center' }}>
                    <input
                      className="input"
                      style={{ flex: 1, minWidth: 120 }}
                      value={m.edits?.title ?? m.title}
                      maxLength={80}
                      disabled={locked}
                      aria-label={`Mission ${m.index + 1} title`}
                      onChange={(e) => edit((x) => (x.outline[m.index].edits = { ...x.outline[m.index].edits, title: e.target.value }))}
                    />
                    <button
                      className="btn btn-small"
                      title={locked ? 'Unlock: it can change again' : 'Lock: keep it as it is'}
                      data-testid={`cg-lock-${m.index}`}
                      onClick={() =>
                        edit((x) => {
                          const o = x.outline[m.index];
                          if (locked) {
                            x.locks = x.locks.filter((id) => id !== o.id);
                            o.canon = 'generated';
                          } else {
                            x.locks = [...x.locks, o.id];
                            o.canon = 'locked';
                          }
                        })
                      }
                    >
                      {locked ? <Lock size={13} /> : <LockOpen size={13} />}
                    </button>
                    <button
                      className="btn btn-small"
                      disabled={locked}
                      title="Make this mission again (the others stay)"
                      data-testid={`cg-new-mission-${m.index}`}
                      onClick={() => newMission(m.index)}
                    >
                      <RefreshCw size={13} />
                    </button>
                  </div>
                  <div className="panel-note">
                    {m.type.replace('-', ' ')} · {p?.name} ({CONDITION_WORDS[m.condition] ?? m.condition}) · {formatMoment(b.world.calendar, m.start)}
                    {m.boss ? ' · boss' : ''}
                    {built.has(m.id) ? ' · built' : ''}
                  </div>
                  {m.review.length > 0 && <div className="panel-note warn">Read again: {m.review.join(' ')}</div>}
                </li>
              );
            })}
          </ol>
        </div>
      ))}
    </div>
  );
}

function BibleView({ b }: { b: Bible }) {
  const w = b.world;
  return (
    <div className="cg-bible" style={{ maxHeight: '52vh', overflow: 'auto' }} data-testid="cg-bible">
      <h4 className="gen-head">The threat</h4>
      <p>
        <b>{w.threat.name}</b>: it began as {w.threat.initial}. {w.outbreak ? `${w.outbreak.transmission}` : ''}
      </p>
      <h4 className="gen-head">People</h4>
      <ul>
        {b.plan.characters.map((c) => (
          <li key={c.id}>
            <b>{c.name}</b>, {c.role}. {c.motivation ? `Wants ${c.motivation}.` : ''} <span className="panel-note">{fateOf(c, STATUS_WORDS)}</span>
          </li>
        ))}
      </ul>
      <h4 className="gen-head">Places</h4>
      <ul>
        {w.places.map((p) => (
          <li key={p.id}>
            <b>{p.name}</b>: {p.what}, {p.region}. {p.history}
          </li>
        ))}
      </ul>
      <h4 className="gen-head">Groups</h4>
      <ul>
        {w.factions.map((f) => (
          <li key={f.id}>
            <b>{f.name}</b> ({f.hostile ? 'hostile' : 'friendly'}): {f.purpose}
          </li>
        ))}
      </ul>
      <h4 className="gen-head">Questions the campaign answers</h4>
      <ul>
        {b.plan.mysteries.map((m) => (
          <li key={m.id}>
            {m.question} <span className="panel-note">{m.reveal >= 0 ? `answered in mission ${m.reveal + 1}` : 'left open'}</span>
          </li>
        ))}
      </ul>
      <h4 className="gen-head">The world's rules</h4>
      <ul>
        {w.rules.map((r, k) => (
          <li key={k}>{r}</li>
        ))}
      </ul>
    </div>
  );
}

function Checks({ findings, orig }: { findings: Finding[]; orig: OriginalityResult | null }) {
  const fixed = findings.filter((f) => f.fixed);
  const kept = findings.filter((f) => !f.fixed && (f.class === 'intentional-mystery' || f.class === 'unreliable'));
  const open = findings.filter((f) => !f.fixed && (f.class === 'contradiction' || f.class === 'missing-explanation'));
  const minor = findings.filter((f) => !f.fixed && f.class === 'minor');
  const list = (xs: Finding[]) => (
    <ul>
      {xs.slice(0, 60).map((f, k) => (
        <li key={k}>
          {f.mission >= 0 ? `Mission ${f.mission + 1}: ` : ''}
          {f.message}
          {f.fixed ? <span className="panel-note"> {f.fixed}</span> : null}
        </li>
      ))}
    </ul>
  );
  return (
    <div className="cg-checks" style={{ maxHeight: '52vh', overflow: 'auto' }} data-testid="cg-checks">
      <p className="panel-note">The plan is checked for mistakes in time, people, places and facts before any map is made.</p>
      {orig && (
        <>
          <p data-testid="cg-originality">{summaryOf(orig)}</p>
          <ul>
            {orig.findings.slice(0, 20).map((f, k) => (
              <li key={k}>
                {f.why} <span className="panel-note">{f.suggestion}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <h4 className="gen-head">Problems left: {open.length}</h4>
      {open.length ? list(open) : <p>None.</p>}
      <h4 className="gen-head">Fixed: {fixed.length}</h4>
      {list(fixed)}
      <h4 className="gen-head">Kept on purpose: {kept.length}</h4>
      {list(kept)}
      <h4 className="gen-head">Small things: {minor.length}</h4>
      {list(minor)}
    </div>
  );
}
