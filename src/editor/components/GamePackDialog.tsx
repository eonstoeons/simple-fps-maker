/**
 * The Generate a game pack window (Maps panel → Generate game pack): a whole game from a few plain choices: a
 * campaign, horde maps, deathmatch and team maps, one look for all of them, music and what Export makes. More
 * choices are folded away. It builds a step at a time ("Making campaign map 2 of 5"), checks every map and the pack
 * as a whole, then adds it all in one undo step and says what it made. A pack that does not pass its checks is
 * never added (fail closed): the window says what is wrong; another seed or other choices make it again.
 */
import { Dices, Package } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { codeFrom } from '../../project/generator';
import { contextOf } from '../../project/generator/project';
import { GENRE_IDS } from '../../project/campaigngen/types';
import { genreName } from '../../project/campaigngen/world';
import { generatePackAsync, packMaps, type PackResult } from '../../project/pack/generate';
import { DEFAULT_PACK_OPTIONS, normalizePackOptions } from '../../project/pack/save';
import { PACK_MAX_CAMPAIGN, PACK_MAX_EACH, type PackOptions } from '../../project/pack/types';
import type { Project } from '../../project/types';
import { store, useEditor } from '../store';
import { Modal } from './Dialogs';
import { OriginalitySummary } from './OriginalityParts';
import { Field, Segmented, Stepper, Toggle } from './controls';
import { CHECKPOINT_DENSITIES, DENSITY_INFO } from '../../project/checkpointgen/density';
import { PicturePick, PlainSelect } from './storyControls';
import { withRespawn, type RespawnChoice } from '../../project/checkpointgen/respawn';
import { CheckpointRespawnChoice } from './CheckpointPanel';
import { interpret } from '../../project/request/interpret';
import { applyToPack, type AppliedPack } from '../../project/request/apply';
import { checkPackParts, checkRequest, scanLevels, type CheckLine } from '../../project/request/check';
import { extraCampaign } from '../../project/request/extra';
import type { Interpretation } from '../../project/request/types';
import { buildCampaignAsync, planIdFor } from '../../project/campaigngen/build';
import { rememberCampaign } from '../../project/originality';
import { DescribeBox, RequestReport, Understood } from './DescribeParts';

const LS = 'sfm.pack.last';
/** DESC: the description last written for a pack. */
const LS_DESC = 'sfm.pack.desc';
const DESC_EXAMPLE =
  'Example: A complete sci-fi horror game called "Deep Signal": a 6-map campaign about a crew stranded on a mining station, two boss fights, co-op, 3 horde maps and 2 deathmatch arenas, music on every map, no zombies.';
function loadOptions(): PackOptions {
  try {
    // The cover and the maps chosen belong to one project: never carried over.
    return { ...normalizePackOptions(JSON.parse(localStorage.getItem(LS) ?? '{}')), cover: null, selected: [] };
  } catch {
    return { ...DEFAULT_PACK_OPTIONS };
  }
}

const THEMES = [...GENRE_IDS.map((g) => ({ id: g as string, name: genreName(g) })), { id: 'random', name: 'Random Everything' }];
const SECOND = [{ id: 'none', name: 'None' }, ...GENRE_IDS.map((g) => ({ id: g as string, name: genreName(g) }))];
const DIFFS = [
  { value: 'easy' as const, label: 'Easy' },
  { value: 'medium' as const, label: 'Medium' },
  { value: 'hard' as const, label: 'Hard' },
  { value: 'insane' as const, label: 'Insane' },
];
const MODE_LABEL = { campaign: 'Campaign', coop: 'Co-op', deathmatch: 'Deathmatch', team: 'Team', horde: 'Horde' } as const;

export function GamePackDialog() {
  const [o, setO] = useState<PackOptions>(loadOptions);
  // CKGEN (Blocks 5-6): the checkpoint behavior; Normal for every new pack (never remembered from the last one).
  const [respawn, setRespawn] = useState<RespawnChoice>('normal');
  const [busy, setBusy] = useState<string | null>(null);
  const [made, setMade] = useState<PackResult | null>(null);
  const [added, setAdded] = useState(false);
  // DESC: the description, what was understood, what was unticked, and the owner's own choices (they win).
  const [desc, setDescState] = useState(() => {
    try {
      return localStorage.getItem(LS_DESC) ?? '';
    } catch {
      return '';
    }
  });
  const setDesc = (t: string) => {
    setDescState(t);
    try {
      localStorage.setItem(LS_DESC, t);
    } catch {
      /* private mode: not remembered */
    }
  };
  const [reading, setReading] = useState<{ it: Interpretation; applied: AppliedPack; base: PackOptions } | null>(null);
  const [dropped, setDropped] = useState<Set<string>>(() => new Set());
  const [report, setReport] = useState<CheckLine[]>([]);
  const [extraNote, setExtraNote] = useState<string[]>([]);
  const touched = useRef(new Set<string>());
  const closed = useRef(false);
  useEffect(
    () => () => {
      closed.current = true;
    },
    [],
  );
  const set = (patch: Partial<PackOptions>) =>
    setO((x) => {
      const n = normalizePackOptions({ ...x, ...patch, campaign: { ...x.campaign, ...(patch.campaign ?? {}) } });
      try {
        localStorage.setItem(LS, JSON.stringify(n));
      } catch {
        /* private mode: not remembered */
      }
      return n;
    });
  const setC = (patch: Partial<PackOptions['campaign']>) => set({ campaign: { ...o.campaign, ...patch } });
  /** Choices made by the owner in the window: they win over the description. */
  const userSet = (patch: Partial<PackOptions>) => {
    for (const k of Object.keys(patch)) if (k !== 'campaign') touched.current.add(k);
    set(patch);
  };
  const userSetC = (patch: Partial<PackOptions['campaign']>) => {
    for (const k of Object.keys(patch)) touched.current.add(`campaign.${k}`);
    setC(patch);
  };
  const withoutDesc = (x: PackOptions): PackOptions => {
    const { brief: _b, tune: _t, ...rest } = x;
    return rest;
  };
  /** DESC: read the description and apply it to the choices. Returns the options to generate with. */
  const readDesc = (dr: ReadonlySet<string> = dropped): PackOptions => {
    if (!desc.trim()) {
      setReading(null);
      const plain = withoutDesc(o);
      if (o.brief || o.tune) set({ ...plain, brief: undefined, tune: undefined });
      return normalizePackOptions(plain);
    }
    const same = reading && reading.it.text === desc;
    const it = same ? reading.it : interpret(desc, { mode: 'pack' });
    const base: PackOptions = same ? { ...reading.base, campaign: { ...reading.base.campaign } } : withoutDesc(o);
    if (same)
      for (const k of touched.current) {
        if (k.startsWith('campaign.')) (base.campaign as unknown as Record<string, unknown>)[k.slice(9)] = (o.campaign as unknown as Record<string, unknown>)[k.slice(9)];
        else (base as unknown as Record<string, unknown>)[k] = (o as unknown as Record<string, unknown>)[k];
      }
    const applied = applyToPack(base, it, { touched: touched.current, dropped: dr });
    setReading({ it, applied, base });
    setO(applied.options);
    try {
      localStorage.setItem(LS, JSON.stringify(applied.options));
    } catch {
      /* private mode: not remembered */
    }
    return applied.options;
  };
  const toggleReq = (id: string) => {
    const next = new Set(dropped);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setDropped(next);
    readDesc(next);
  };
  const total = (o.campaign.enabled ? o.campaign.count : 0) + o.horde + o.deathmatch + o.team;

  /** Into the project, one undo step; false when the project changed meanwhile (nothing added then). */
  const add = (r: PackResult, base: Project): boolean => {
    const cur = store.getState().project;
    const same = (a: Project, b: Project) => Object.keys({ ...a, ...b }).every((k) => k === 'updatedAt' || a[k as keyof Project] === b[k as keyof Project]);
    if (!cur || !same(cur, base)) {
      store.log('warning', 'The project changed while the pack was being made, so nothing was added. Generate it again.', true);
      return false;
    }
    const first = packMaps(r.pack)[0]?.levelId;
    const out = o.campaign.enabled ? withRespawn(r.project, respawn) : r.project;
    if (!store.edit('Generate game pack', (now) => ({ ...out, updatedAt: now.updatedAt }), first)) return false;
    if (first) store.switchLevel(first);
    store.log('info', `Game pack "${r.pack.title}": ${r.pack.validation.summary}`, true);
    for (const n of extraNote) store.log('info', n, true);
    setAdded(true);
    return true;
  };

  const generate = async (seed = o.seed) => {
    const p = store.getState().project;
    if (!p || busy) return;
    // DESC: the description is read (again, if it changed) before generating; the owner's own choices win.
    const cur = desc.trim() || o.brief || o.tune ? (reading && reading.it.text === desc && desc.trim() ? o : readDesc()) : o;
    const it = desc.trim() ? (reading && reading.it.text === desc ? reading.it : interpret(desc, { mode: 'pack' })) : null;
    const extra = it ? (reading && reading.it.text === desc ? reading.applied.extra : applyToPack(withoutDesc(o), it, { touched: touched.current, dropped }).extra) : [];
    const opts = { ...cur, seed };
    if (seed !== o.seed) set({ seed });
    setMade(null);
    setAdded(false);
    setBusy('Starting…');
    try {
      const r = await generatePackAsync(p, opts, {
        ctx: contextOf(p),
        createdAt: Date.now(),
        now: () => performance.now(),
        onProgress: (done, all, doing) => setBusy(`${doing}… (step ${Math.min(done + 1, all + 1)} of ${all + 1})`),
        pause: () => new Promise<void>((ok) => requestAnimationFrame(() => setTimeout(ok, 0))),
        cancelled: () => closed.current,
      });
      if (!r || closed.current) return;
      // DESC: further campaigns the description asked for, built into the same project (the same undo step).
      const bible = r.pack.campaign ? r.project.campaignPlans?.find((x) => x.id === r.pack.campaign!.planId)?.bible : undefined;
      const notes: string[] = [];
      if (r.pack.validation.ok && bible && extra.length) {
        for (const [k, part] of extra.entries()) {
          const eb = extraCampaign(bible, part, k);
          setBusy(`Building ${eb.plan.title}…`);
          const er = await buildCampaignAsync(r.project, eb, {
            ctx: contextOf(r.project),
            recordId: planIdFor(eb.settings),
            createdAt: Date.now(),
            now: () => performance.now(),
            onProgress: (done, total) => setBusy(`Building ${eb.plan.title}: map ${Math.min(done + 1, total)} of ${total}…`),
            pause: () => new Promise<void>((ok) => requestAnimationFrame(() => setTimeout(ok, 0))),
            cancelled: () => closed.current,
          });
          if (!er || closed.current) return;
          r.project = rememberCampaign(er.project, eb, er.record.id, er.record.campaignId, Date.now());
          notes.push(`Also built "${eb.plan.title}" (${er.built} maps) as a separate campaign.`);
        }
      } else if (extra.length && !bible) notes.push('The description asked for more campaigns; they are made only when the pack has a campaign.');
      setExtraNote(notes);
      // DESC: the pack checked against the description (what was done, and what was not).
      if (it) {
        const reqs = it.requirements.filter((x) => !dropped.has(x.id));
        const levels = r.pack.campaign?.levels ?? [];
        // No campaign: only the pack's own parts can be checked; the rest asked of a campaign is said as not done.
        const lines: CheckLine[] = bible
          ? checkRequest(reqs, bible, scanLevels(r.project, levels))
          : reqs.map((x) => ({ id: x.id, label: x.label, status: x.id.startsWith('pack:') ? ('unchecked' as const) : ('not' as const), how: x.id.startsWith('pack:') ? '' : 'The pack has no campaign.' }));
        setReport(checkPackParts(lines, r.pack));
      } else setReport([]);
      setMade(r);
      // Passed every check: in the project now. Otherwise only what is wrong (a failed map is never added).
      if (r.pack.validation.ok) add(r, p);
    } catch (e) {
      store.log('error', `Could not make the game pack: ${(e as Error).message}`, true);
    } finally {
      if (!closed.current) setBusy(null);
    }
  };

  const footer = made ? (
    <>
      {!added && (
        <button className="btn" onClick={() => setMade(null)} disabled={!!busy} data-testid="pack-back">
          Change the choices
        </button>
      )}
      {!added && (
        <button className="btn" onClick={() => generate(codeFrom((Math.random() * 2 ** 32) >>> 0))} disabled={!!busy} data-testid="pack-retry">
          <Dices size={14} /> Try another seed
        </button>
      )}
      <button className="btn btn-primary" onClick={() => store.closeDialog()} data-testid="pack-close">
        {added ? 'Done' : 'Close'}
      </button>
    </>
  ) : (
    <button className="btn btn-primary" onClick={() => generate()} disabled={!!busy || !total} data-testid="pack-generate">
      <Package size={14} /> {busy ? 'Working…' : `Generate ${total} map${total === 1 ? '' : 's'}`}
    </button>
  );

  return (
    <Modal title="Generate a game pack" onClose={() => store.closeDialog()} wide testId="pack-dialog" footer={footer}>
      {busy && (
        <p className="panel-note" role="status" data-testid="pack-progress">
          {busy} Closing the window stops it (nothing is added).
        </p>
      )}
      {made ? (
        <>
          <Made r={made} added={added} />
          {extraNote.map((n, i) => (
            <p key={i} className="panel-note" data-testid="pack-extra-campaign">
              {n}
            </p>
          ))}
          {report.length > 0 && (
            <>
              <h4 className="gs-sub">Your description</h4>
              <RequestReport lines={report} testId="pack-request-report" />
            </>
          )}
        </>
      ) : (
        <>
          {/* DESC: describe the whole game in your own words (optional); the choices below work as before. */}
          <DescribeBox
            text={desc}
            setText={setDesc}
            onRead={() => readDesc()}
            stale={!reading || reading.it.text !== desc}
            testPrefix="pack"
            placeholder={DESC_EXAMPLE}
          />
          {reading && reading.it.text === desc && <Understood it={reading.it} applied={null} dropped={dropped} toggle={toggleReq} testPrefix="pack" />}
          {reading && reading.it.text === desc && (reading.applied.changed.length > 0 || reading.applied.kept.length > 0) && (
            <details open data-testid="pack-changed">
              <summary>Choices changed by the description ({reading.applied.changed.length})</summary>
              <ul>
                {reading.applied.changed.map((c, k) => (
                  <li key={k}>{c}</li>
                ))}
                {reading.applied.kept.map((c, k) => (
                  <li key={`k${k}`}>{c}</li>
                ))}
              </ul>
            </details>
          )}
          <Choices o={o} set={userSet} setC={userSetC} respawn={respawn} setRespawn={setRespawn} />
        </>
      )}
    </Modal>
  );
}

function Choices({
  o,
  set,
  setC,
  respawn,
  setRespawn,
}: {
  o: PackOptions;
  set: (p: Partial<PackOptions>) => void;
  setC: (p: Partial<PackOptions['campaign']>) => void;
  respawn: RespawnChoice;
  setRespawn: (v: RespawnChoice) => void;
}) {
  return (
    <div className="cg-choices" data-testid="pack-choices">
      <p className="panel-note">
        One whole game: a campaign, horde maps and arenas that share one world, with music, the title-screen menus and export choices. Every map is checked
        before the pack is added.
      </p>
      <Field label="Game title">
        <input className="input" value={o.title} maxLength={80} onChange={(e) => set({ title: e.target.value })} data-testid="pack-title" />
      </Field>
      <Field label="Description" hint="Optional: a line about the game, for the campaign card and the export.">
        <input className="input" value={o.description} maxLength={300} onChange={(e) => set({ description: e.target.value })} data-testid="pack-description" />
      </Field>
      <Field label="Cover" hint="A picture from Files / Creation Studio for the campaign card and its title screen.">
        <PicturePick value={o.cover} onChange={(v) => set({ cover: v })} testId="pack-cover" />
      </Field>
      <Field label="Theme">
        <PlainSelect value={o.theme} options={THEMES} onChange={(t) => set({ theme: t })} testId="pack-theme" />
      </Field>
      <Field label="Themes across the maps">
        <Segmented
          value={o.themeMode}
          onChange={(v) => set({ themeMode: v })}
          options={[
            { value: 'one', label: 'One theme for everything', tip: 'Every map in the same world and look.' },
            { value: 'matching', label: 'Campaign places as arenas', tip: "The horde and arena maps are the campaign's own places, each in its own look." },
            { value: 'random', label: 'Random per map', tip: 'Each horde and arena map a theme of its own.' },
          ]}
          testId="pack-theme-mode"
        />
      </Field>

      <h4 className="gs-sub">Campaign</h4>
      <Toggle
        checked={o.campaign.enabled}
        onChange={(v) => setC({ enabled: v })}
        label="A campaign (maps played in order, with episodes)"
        testId="pack-campaign"
      />
      {o.campaign.enabled && (
        <>
          <Field label="Campaign maps">
            <Stepper value={o.campaign.count} min={1} max={PACK_MAX_CAMPAIGN} onChange={(v) => setC({ count: v })} testId="pack-campaign-count" />
          </Field>
          <p className="panel-note" data-testid="pack-gameplay-note">
            Gameplay only: no story is written for you (no people, dialogue, notes or cutscenes). Add your own on any map afterwards.
          </p>
          <Field label="Layout">
            <Segmented
              value={o.campaign.layout}
              onChange={(v) => setC({ layout: v })}
              options={[
                { value: 'straightforward', label: 'Straightforward', tip: 'One clear way through, a few side rooms.' },
                { value: 'exploring', label: 'Some exploring', tip: 'Side areas and a loop or two.' },
                { value: 'complex', label: 'Complex', tip: 'Keys, loops and branches.' },
              ]}
              testId="pack-layout"
            />
          </Field>
          <Field label="Checkpoints" hint={DENSITY_INFO[o.campaign.checkpoints ?? 'normal'].hint}>
            <Segmented
              value={o.campaign.checkpoints ?? 'normal'}
              onChange={(v) => setC({ checkpoints: v })}
              options={CHECKPOINT_DENSITIES.map((d) => ({ value: d, label: DENSITY_INFO[d].name, tip: DENSITY_INFO[d].hint }))}
              testId="pack-checkpoints"
            />
          </Field>
          <CheckpointRespawnChoice value={respawn} onChange={setRespawn} coop={o.campaign.coop} testId="pack-checkpoint-respawn" />
          <Toggle checked={o.campaign.coop} onChange={(v) => setC({ coop: v })} label="Co-op (play the campaign together)" testId="pack-coop" />
        </>
      )}

      <h4 className="gs-sub">Horde and multiplayer</h4>
      <Field label="Horde maps" hint="Survive waves of enemies.">
        <Stepper value={o.horde} min={0} max={PACK_MAX_EACH} onChange={(v) => set({ horde: v })} testId="pack-horde" />
      </Field>
      <Field label="Deathmatch maps" hint="Everyone for themselves.">
        <Stepper value={o.deathmatch} min={0} max={PACK_MAX_EACH} onChange={(v) => set({ deathmatch: v })} testId="pack-deathmatch" />
      </Field>
      <Field label="Team maps" hint="Red against blue.">
        <Stepper value={o.team} min={0} max={PACK_MAX_EACH} onChange={(v) => set({ team: v })} testId="pack-team" />
      </Field>
      <Toggle checked={o.music} onChange={(v) => set({ music: v })} label="Music on every map" testId="pack-music" />
      <Field label="Export">
        <Segmented
          value={o.export}
          onChange={(v) => set({ export: v })}
          options={[
            { value: 'full', label: 'The full game' },
            { value: 'demo', label: 'A smaller demo', tip: 'The first campaign maps and one map of each mode.' },
            { value: 'selected', label: 'Maps I choose', tip: 'Choose them in Export → What to include.' },
          ]}
          testId="pack-export"
        />
      </Field>

      <details className="music-more" data-testid="pack-more">
        <summary>More choices</summary>
        <Field label="Second theme" hint="Mixed into the campaign's world.">
          <PlainSelect value={o.theme2 ?? 'none'} options={SECOND} onChange={(t) => set({ theme2: t === 'none' ? null : t })} testId="pack-theme2" />
        </Field>
        <Field label="Map size">
          <Segmented
            value={o.size}
            onChange={(v) => set({ size: v })}
            options={[
              { value: 'small', label: 'Small' },
              { value: 'medium', label: 'Medium' },
              { value: 'large', label: 'Large' },
            ]}
            testId="pack-size"
          />
        </Field>
        <Field label="Campaign difficulty">
          <Segmented value={o.campaign.difficulty} onChange={(v) => setC({ difficulty: v })} options={DIFFS} testId="pack-difficulty" />
        </Field>
        <Field label="Horde difficulty">
          <Segmented value={o.hordeDifficulty} onChange={(v) => set({ hordeDifficulty: v })} options={DIFFS} testId="pack-horde-difficulty" />
        </Field>
        <Field label="Horde waves" hint="Waves to survive (0: endless). The game's Horde setting.">
          <Stepper value={o.hordeWaves} min={0} max={99} onChange={(v) => set({ hordeWaves: v })} testId="pack-horde-waves" />
        </Field>
        <Field label="Seed" hint="The same seed and choices make the same pack again.">
          <div className="btn-row">
            <input className="input" value={o.seed} maxLength={40} onChange={(e) => set({ seed: e.target.value })} data-testid="pack-seed" />
            <button
              className="btn btn-small"
              title="A new seed"
              onClick={() => set({ seed: codeFrom((Math.random() * 2 ** 32) >>> 0) })}
              data-testid="pack-seed-new"
            >
              <Dices size={14} />
            </button>
          </div>
        </Field>
      </details>
    </div>
  );
}

function Made({ r, added }: { r: PackResult; added: boolean }) {
  const project = useEditor((s) => s.project);
  const v = r.pack.validation;
  const names = new Map((added && project ? project : r.project).levels.map((l) => [l.id, l.name]));
  const checks = new Map(v.maps.map((m) => [m.levelId, m]));
  const groups = [
    ['campaign', r.pack.campaign?.levels ?? []],
    ['horde', r.pack.horde.map((m) => m.levelId)],
    ['deathmatch', r.pack.deathmatch.map((m) => m.levelId)],
    ['team', r.pack.team.map((m) => m.levelId)],
  ] as const;
  return (
    <div className="cg-plan" data-testid="pack-made">
      <p className={v.ok ? 'panel-note' : 'panel-note warn'} data-testid="pack-summary">
        {v.summary} {added ? 'It is in the project now (one Undo takes it all away).' : v.ok ? '' : 'It has not been added.'}
      </p>
      {r.originality && <OriginalitySummary result={r.originality} />}
      {v.leftOut.map((x, i) => (
        <p key={`l${i}`} className="panel-note warn" data-testid="pack-left-out">
          {x}
        </p>
      ))}
      {!!v.problems.length && (
        <ul className="cg-findings" data-testid="pack-problems">
          {v.problems.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
      )}
      {groups
        .filter(([, ids]) => ids.length)
        .map(([mode, ids]) => (
          <div key={mode} data-testid={`pack-maps-${mode}`}>
            <h4 className="gs-sub">
              {MODE_LABEL[mode]}
              {mode === 'campaign' && r.pack.campaign?.coop ? ' (co-op too)' : ''}
            </h4>
            <ul className="cg-findings">
              {ids.map((id) => (
                <li key={id} data-testid="pack-map">
                  {names.get(id) ?? id} {checks.get(id)?.ok ? '✓' : '✗'}
                </li>
              ))}
            </ul>
          </div>
        ))}
      {r.pack.options.export === 'selected' && added && (
        <p className="panel-note">The export preset “{r.pack.title}: selected maps” holds every map for now: choose the maps in Export → What to include.</p>
      )}
    </div>
  );
}
