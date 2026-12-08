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

const LS = 'sfm.pack.last';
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
    setAdded(true);
    return true;
  };

  const generate = async (seed = o.seed) => {
    const p = store.getState().project;
    if (!p || busy) return;
    const opts = { ...o, seed };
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
      {made ? <Made r={made} added={added} /> : <Choices o={o} set={set} setC={setC} respawn={respawn} setRespawn={setRespawn} />}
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
      <Field label="Cover" hint="A picture from My files for the campaign card and its title screen.">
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
          <Toggle checked={o.campaign.story} onChange={(v) => setC({ story: v })} label="Story (people, notes and choices)" testId="pack-story" />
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
