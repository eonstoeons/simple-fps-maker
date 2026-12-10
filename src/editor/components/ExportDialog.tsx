/**
 * Export: tick every format wanted, choose what to export (the project, chosen maps, campaigns, game packs or several
 * projects), and make them all in one session (src/editor/exportSession.ts). Each file has its own row with its status,
 * its checks and its download; failed ones can be retried alone. Formats this app cannot make are listed with why.
 *
 * Older scripts and tests drive it the old way and still can: "export-platform-<id>" ticks only that format, and
 * Export makes it and downloads it, saying `Saved "<file>"`.
 */
import {
  AlertTriangle,
  Ban,
  CircleCheck,
  CircleDashed,
  Clock,
  Download,
  KeyRound,
  Loader,
  MonitorPlay,
  OctagonX,
  Package,
  RotateCcw,
  Square,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { targetKey } from '../../project/campaign';
import { defaultPackageId, packageIdProblem, forGame, type ExportPlatform, type ExportSettings } from '../../project/exporting';
import { EMPTY_SELECTION, type ExportSelection } from '../../project/release';
import { emptyPublishing, isEmptyPublishing, itchPart, itchProblem, steamId, steamProblem, type PublishingInfo } from '../../project/publishing';
import { LICENSES, publishingChecks } from '../../export/session/storeart';
import type { Project } from '../../project/types';
import { appHtml, gameAppHtml } from '../../export/game';
import { STATUS_NAMES, isFinished, type ExportJob } from '../../export/session/engine';
import {
  DEFAULT_FORMATS,
  DEFAULT_ZIP,
  FORMATS,
  GAME_FORMATS,
  isStoreFormat,
  UNAVAILABLE_FORMATS,
  ZIP_KINDS,
  ZIP_PARTS,
  cleanFormats,
  cleanZipSettings,
  zipParts,
  type FormatId,
  type ZipSettings,
} from '../../export/session/formats';
import { formatBytes, store, useEditor } from '../store';
import { exportChecks, exportedProject } from '../releases';
import { isPackExport, stuckMaps, stuckMessage } from '../exportPlayable';
import { cancelExport, clearExport, downloadAll, downloadBlob, exportBusy, retryExport, startExport, useActiveExport, type ScopeKind } from '../exportSession';
import { ExportInclude, ExportSummaryTable, type IncludeChoice } from './ExportInclude';
import { ExportHistory } from './ExportHistory';
import type { HistoryEntry } from '../../export/session/history';
import { Field, Segmented, Toggle } from './controls';
import { Modal } from './Dialogs';
import { CommitNumber, CommitText, PicturePick } from './storyControls';
import './export-manager.css';

type AndroidKind = 'apk' | 'studio';

/** The choices the window remembers between exports (in this browser, not in the project). */
interface ExportPrefs {
  remember: boolean;
  formats: FormatId[];
  zip: ZipSettings;
  androidKind: AndroidKind;
  sfmWithoutKey: boolean;
}

const PREFS_KEY = 'sfm-export-prefs';
const DEFAULT_PREFS: ExportPrefs = { remember: true, formats: [...DEFAULT_FORMATS], zip: DEFAULT_ZIP, androidKind: 'apk', sfmWithoutKey: false };

function loadPrefs(): ExportPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null') as Partial<ExportPrefs> | null;
    if (!raw || raw.remember === false) return { ...DEFAULT_PREFS, remember: raw?.remember !== false };
    // Only formats this app makes are ever ticked from memory.
    const formats = cleanFormats(raw.formats);
    return {
      remember: true,
      formats: formats.length ? formats : [...DEFAULT_FORMATS],
      zip: cleanZipSettings(raw.zip),
      androidKind: raw.androidKind === 'studio' ? 'studio' : 'apk',
      sfmWithoutKey: raw.sfmWithoutKey === true,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

function savePrefs(p: ExportPrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(p.remember ? p : { remember: false }));
  } catch {
    // Private windows may refuse: the choice is simply not remembered.
  }
}

const close = () => {
  // Closing stops a running export; finished files are let go with the window.
  clearExport();
  store.closeDialog();
};

/** About how big an exported web page will be: the game itself plus the project's own pictures and sounds (written as text, a third bigger). */
function useGameSize(part: Project | null, on: boolean): number | null {
  const projectId = part?.id;
  const assets = part?.assets.map((a) => a.file ?? a.id).join('|') ?? '';
  const [size, setSize] = useState<number | null>(null);
  useEffect(() => {
    if (!on) return;
    let live = true;
    (async () => {
      try {
        // The game without the built-in pictures it never shows, as the export makes it.
        const p = part;
        const [html, files] = await Promise.all([p ? gameAppHtml(forGame(p)) : appHtml(), store.projectFiles()]);
        let own = 0;
        // Only the files of the pictures and sounds the game keeps.
        for (const a of p?.assets ?? []) own += files.get(a.file ?? a.id)?.length ?? 0;
        if (live) setSize(html.length + Math.ceil((own * 4) / 3) + 4096);
      } catch {
        if (live) setSize(null); // a copy that cannot export says so when exporting
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, assets, on]);
  return size;
}

const SCOPES: { id: ScopeKind; name: string }[] = [
  { id: 'project', name: 'This project' },
  { id: 'maps', name: 'Chosen maps (each its own files)' },
  { id: 'campaigns', name: 'Whole campaigns (each its own files)' },
  { id: 'packs', name: 'Game packs (each its own files)' },
  { id: 'projects', name: 'Several projects (each its own files)' },
];

const STATUS_ICON: Record<ExportJob['status'], typeof Clock> = {
  waiting: Clock,
  preparing: Loader,
  exporting: Loader,
  packaging: Loader,
  validating: Loader,
  completed: CircleCheck,
  failed: OctagonX,
  skipped: Ban,
  cancelled: CircleDashed,
};

function JobRow({ job, busy }: { job: ExportJob; busy: boolean }) {
  const Icon = STATUS_ICON[job.status];
  const working = !isFinished(job.status) && job.status !== 'waiting';
  return (
    <li className={`export-job ${job.status}`} data-testid="export-job" data-format={job.format} data-status={job.status} data-file={job.file}>
      <div className="export-job-main">
        <Icon size={15} className={working ? 'spin' : undefined} />
        <div className="export-job-text">
          <strong>{job.file}</strong>
          <span data-testid="export-job-status">
            {STATUS_NAMES[job.status]}
            {job.status === 'completed' && job.bytes !== null ? ` · ${formatBytes(job.bytes)}` : ''}
            {job.status === 'failed' && job.error ? `: ${job.error}` : ''}
            {working || job.status === 'skipped' ? ` · ${job.step}` : ''}
          </span>
        </div>
        <div className="export-job-actions">
          {job.status === 'completed' && job.blob && (
            <button className="btn btn-small" data-testid="export-job-download" onClick={() => downloadBlob(job.blob!, job.file)}>
              <Download size={13} /> Download
            </button>
          )}
          {(job.status === 'failed' || job.status === 'cancelled') && (
            <button className="btn btn-small" data-testid="export-job-retry" disabled={busy} onClick={() => retryExport([job.id])}>
              <RotateCcw size={13} /> Retry
            </button>
          )}
        </div>
      </div>
      {(job.checks.length > 0 || job.notes.length > 0 || job.error) && (
        <details className="export-job-details" data-testid="export-job-details">
          <summary>Details</summary>
          {job.error && <p className="warn">What went wrong: {job.error}</p>}
          {job.checks.length > 0 && (
            <>
              <p>Checked before it was marked done:</p>
              <ul>
                {job.checks.map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ul>
            </>
          )}
          {job.notes.length > 0 && (
            <>
              <p>Good to know:</p>
              <ul>
                {job.notes.map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ul>
            </>
          )}
          {job.ms !== null && (
            <p className="muted">
              Took {(job.ms / 1000).toFixed(1)} s{job.attempts > 1 ? ` (attempt ${job.attempts})` : ''}.
            </p>
          )}
        </details>
      )}
    </li>
  );
}

function Results() {
  const { exp } = useActiveExport();
  const [zipping, setZipping] = useState(false);
  if (!exp) return null;
  const s = exp.session;
  const c = s.counts();
  const busy = s.busy;
  const failed = c.failed + c.cancelled;
  return (
    <section className="export-results" data-testid="export-results" data-busy={busy ? 'yes' : 'no'}>
      <h3 className="sub-head">{busy ? 'Exporting' : 'Export finished'}</h3>
      <p className="muted" data-testid="export-progress">
        {c.finished} of {c.total} file{c.total === 1 ? '' : 's'} finished
        {c.completed ? ` · ${c.completed} made` : ''}
        {c.failed ? ` · ${c.failed} failed` : ''}
        {c.skipped ? ` · ${c.skipped} skipped` : ''}
        {c.cancelled ? ` · ${c.cancelled} cancelled` : ''}
      </p>
      <ul className="export-jobs">
        {s.jobs.map((j) => (
          <JobRow key={j.id} job={j} busy={busy} />
        ))}
      </ul>
      {exp.notes.map((n, i) => (
        <p key={i} className="panel-note warn">
          <AlertTriangle size={13} /> {n}
        </p>
      ))}
      <div className="story-row">
        {busy && (
          <button className="btn" data-testid="export-cancel" onClick={() => cancelExport()}>
            <Square size={13} /> Cancel export
          </button>
        )}
        {!busy && c.completed > 1 && (
          <button
            className="btn"
            data-testid="export-download-all"
            disabled={zipping}
            onClick={async () => {
              setZipping(true);
              try {
                const name = await downloadAll();
                if (name) store.log('success', `Saved "${name}" to your downloads.`, true);
              } catch (e) {
                store.log('error', `Could not make the zip of every file: ${(e as Error).message}`, true);
              } finally {
                setZipping(false);
              }
            }}
          >
            <Download size={13} /> {zipping ? 'Making the zip…' : `Download all (${c.completed} files in one .zip)`}
          </button>
        )}
        {!busy && failed > 0 && (
          <button className="btn" data-testid="export-retry-failed" onClick={() => retryExport()}>
            <RotateCcw size={13} /> Retry {failed === 1 ? 'the one that did not finish' : `the ${failed} that did not finish`}
          </button>
        )}
        {!busy && (
          <button className="btn" data-testid="export-new" onClick={() => clearExport()}>
            Clear this list
          </button>
        )}
      </div>
    </section>
  );
}

export function ExportDialog() {
  const project = useEditor((s) => s.project);
  const savedProjects = useEditor((s) => s.projects);
  const { exp } = useActiveExport();
  const [prefs, setPrefsState] = useState<ExportPrefs>(loadPrefs);
  const setPrefs = (patch: Partial<ExportPrefs>) =>
    setPrefsState((p) => {
      const next = { ...p, ...patch };
      savePrefs(next);
      return next;
    });
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // What to include: everything (one click, as always), a saved preset, or only what is chosen (ExportInclude).
  const [choice, setChoice] = useState<IncludeChoice>('all');
  const [sel, setSel] = useState<ExportSelection>(EMPTY_SELECTION);
  const [scope, setScope] = useState<ScopeKind>('project');
  const [ids, setIds] = useState<Record<ScopeKind, string[]>>({ project: [], maps: [], campaigns: [], packs: [], projects: project ? [project.id] : [] });
  const selection = choice === 'all' ? null : sel;
  const exported = useMemo(() => (project ? exportedProject(project, selection) : null), [project, selection]);
  const formats = prefs.formats;
  const games = formats.filter((f) => (GAME_FORMATS as readonly string[]).includes(f));
  const size = useGameSize(exported?.project ?? null, games.length > 0 && scope === 'project');
  if (!project || !exported) return null;
  const ex = project.settings.export;
  // The game is made from `part`: the project, or the chosen part of it (and what that part plays).
  const part = exported.project;
  const target = exported.target;
  const set = (label: string, patch: Partial<ExportSettings>) => store.updateGameSettings(label, (s) => ({ ...s, export: { ...s.export, ...patch } }));
  const preset = (ex.presets ?? []).find((x) => x.id === choice);
  const platform: ExportPlatform = formats.includes('android') ? 'android' : formats.includes('mac') ? 'mac' : formats.includes('linux') ? 'linux' : 'html';
  // The itch.io and Steam packages hold the game too, so they need what a game needs.
  const publishes = formats.includes('itch') || formats.includes('steam');
  const pub = ex.publishing ?? emptyPublishing();
  const setPub = (label: string, change: (p: PublishingInfo) => PublishingInfo) => {
    const next = change(structuredClone(pub));
    set(label, { publishing: isEmptyPublishing(next) ? undefined : next });
  };
  const steamPlatforms = (['windows', 'mac', 'linux'] as const).filter((p) => formats.includes(p));
  // What to look at before a store page goes up (the packages say the same; sizes unknown here are not judged).
  const artSizes = Object.fromEntries(project.assets.map((a) => [a.id, { w: a.width ?? Infinity, h: a.height ?? Infinity }]));
  const storeChecks = [
    ...new Set(
      (['itch', 'steam'] as const)
        .filter((s) => formats.includes(s))
        .flatMap((s) => publishingChecks(ex.publishing, { title: project.settings.title || project.name, description: ex.description, store: s, art: artSizes })),
    ),
  ];
  const listedLicense = LICENSES.some((l) => l.id === pub.license);
  const checksOn = scope === 'project' && (games.length > 0 || formats.includes('zip') || publishes);
  const problems = checksOn ? exportChecks(project, part, target, platform, preset) : [];
  const errors = problems.filter((p) => p.severity === 'error');
  // Maps a player would be stuck on: a game pack's preset refuses them (errors above); the creator's own export lists
  // them as a warning and still exports with one click. Checked once per map version (exportPlayable.ts).
  const stuck = checksOn && !isPackExport(project, preset) ? stuckMaps(project, part, false) : [];
  const title = project.settings.title || project.name;
  const busy = starting || exportBusy();
  const tick = (f: FormatId, on: boolean) => setPrefs({ formats: cleanFormats(on ? [...formats, f] : formats.filter((x) => x !== f)) });
  const scopeIds = ids[scope];
  const needIds = scope !== 'project' && scopeIds.length === 0;
  const gameBlocked = errors.length > 0 && (games.length > 0 || publishes || (formats.includes('zip') && prefs.zip.kind !== 'editable'));
  const canGo = !busy && formats.length > 0 && !needIds && !gameBlocked;
  const zipHas = zipParts(prefs.zip);
  const count = formats.length * (scope === 'project' ? 1 : scopeIds.length);

  const run = async () => {
    // A double click (or a second click before the window redraws) never starts a second session.
    if (!canGo || exportBusy()) return;
    setStarting(true);
    setError(null);
    try {
      await startExport({
        formats,
        scope,
        ids: scopeIds,
        selection: scope === 'project' ? selection : null,
        preset: scope === 'project' ? preset : undefined,
        androidKind: prefs.androidKind,
        zip: prefs.zip,
        sfmWithoutKey: prefs.sfmWithoutKey,
      });
    } catch (e) {
      const msg = `The export did not start: ${(e as Error).message}`;
      setError(msg);
      store.log('error', msg, true);
    } finally {
      setStarting(false);
    }
  };

  // Export history: Repeat ticks the same choices again (the person then presses Export, with every check as usual).
  const repeat = (e: HistoryEntry): string => {
    const c = e.config;
    setPrefs({ formats: c.formats, zip: c.zip, androidKind: c.androidKind, sfmWithoutKey: c.sfmWithoutKey });
    const sc = SCOPES.find((s) => s.id === c.scope)?.id ?? 'project';
    setScope(sc);
    const gone: string[] = [];
    if (sc !== 'project') setIds((m) => ({ ...m, [sc]: c.ids }));
    else if (c.choice === 'custom' && c.selection) {
      setChoice('custom');
      setSel(c.selection);
    } else {
      const p = c.choice === 'all' ? undefined : (ex.presets ?? []).find((x) => x.id === c.choice);
      if (c.choice !== 'all' && !p) gone.push(`the preset "${c.preset ?? c.choice}" no longer exists, so everything is included`);
      setChoice(p ? p.id : 'all');
      setSel(p ? { campaigns: p.campaigns, episodes: p.episodes, maps: p.maps, horde: p.horde, arena: p.arena } : EMPTY_SELECTION);
    }
    return `The same choices are ticked again${gone.length ? ` (${gone.join('; ')})` : ''}. Press Export to make them from the project as it is now.`;
  };

  const toggleId = (id: string, on: boolean) =>
    setIds((m) => ({ ...m, [scope]: on ? [...m[scope].filter((x) => x !== id), id] : m[scope].filter((x) => x !== id) }));
  const scopeList: { id: string; name: string }[] =
    scope === 'maps'
      ? project.levels.map((l, i) => ({ id: l.id, name: `${String(i + 1).padStart(2, '0')} ${l.name}` }))
      : scope === 'campaigns'
        ? project.campaigns.map((c) => ({ id: c.id, name: c.name }))
        : scope === 'packs'
          ? (project.packs ?? []).map((pk) => ({ id: pk.id, name: pk.title }))
          : scope === 'projects'
            ? [
                { id: project.id, name: `${project.name} (open now)` },
                ...savedProjects.filter((p) => p.id !== project.id).map((p) => ({ id: p.id, name: p.name })),
              ]
            : [];
  const targets = [
    { id: 'maps', name: 'Every map, in order (start map first)' },
    ...part.campaigns.map((c) => ({ id: `campaign:${c.id}`, name: `Campaign: ${c.name}` })),
    ...part.episodes.map((e) => ({ id: `episode:${e.id}`, name: `Episode: ${e.name}` })),
    ...part.levels.map((l) => ({ id: `map:${l.id}`, name: `One map: ${l.name}` })),
  ];

  return (
    <Modal
      title="Export your game"
      wide
      onClose={close}
      testId="export-dialog"
      footer={
        <>
          <button className="btn" data-testid="export-try" onClick={() => (close(), store.startPlay(target, true))}>
            <MonitorPlay size={14} /> Play it as players will
          </button>
          {exp?.session.busy && (
            <button className="btn" data-testid="export-cancel-footer" onClick={() => cancelExport()}>
              <Square size={14} /> Cancel export
            </button>
          )}
          <button className="btn btn-primary" data-testid="export-go" disabled={!canGo} onClick={() => void run()}>
            <Download size={14} />{' '}
            {busy
              ? 'Exporting…'
              : count <= 1
                ? `Export ${formats.length ? FORMATS.find((f) => f.id === formats[0])!.name : ''}`
                : `Export selected (${count} files)`}
          </button>
        </>
      }
    >
      <div className="story-form">
        <Results />
        {exp?.summary && (
          <p className="panel-note" data-testid="export-done">
            <Package size={13} /> {exp.summary}
          </p>
        )}
        {error && (
          <p className="panel-note warn" data-testid="export-error">
            <Package size={13} /> {error}
          </p>
        )}
        <fieldset className="export-form" disabled={busy}>
          <h3 className="sub-head">Formats</h3>
          <ul className="export-formats" data-testid="export-formats">
            {FORMATS.filter((f) => !isStoreFormat(f.id)).map((f) => (
              <li key={f.id} className={formats.includes(f.id) ? 'on' : ''}>
                <label className="export-format">
                  <input
                    type="checkbox"
                    checked={formats.includes(f.id)}
                    data-testid={`export-format-${f.id}`}
                    onChange={(e) => tick(f.id, e.target.checked)}
                  />
                  <span className="export-format-name">
                    <strong>{f.name}</strong> <code>{f.id === 'android' && prefs.androidKind === 'studio' ? '.zip' : f.file}</code>
                  </span>
                  <span className="export-format-note">{f.note}</span>
                </label>
                <button
                  className="btn btn-small export-only"
                  data-testid={`export-platform-${f.id}`}
                  data-tip={`Tick only ${f.name}`}
                  onClick={() => setPrefs({ formats: [f.id] })}
                >
                  Only this
                </button>
              </li>
            ))}
            {UNAVAILABLE_FORMATS.map((f) => (
              <li key={f.id} className="unavailable">
                <label className="export-format">
                  <input type="checkbox" checked={false} disabled data-testid={`export-format-${f.id}`} />
                  <span className="export-format-name">
                    <strong>{f.name}</strong> <code>{f.file}</code>
                  </span>
                  <span className="export-format-note" data-testid={`export-format-${f.id}-reason`}>
                    Not available here. {f.reason}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <p className="panel-note">
            Pictures and animations on their own (sprite sheets, frames, GIF, BMP, JSON):{' '}
            <button className="btn btn-small" data-testid="export-pictures" onClick={() => store.openDialog({ kind: 'asset-export' })}>
              Export pictures…
            </button>
          </p>
          <h3 className="sub-head">For stores</h3>
          <p className="panel-note">Packages to upload yourself, with the builds ticked above inside. Select all leaves these out.</p>
          <ul className="export-formats" data-testid="export-store-formats">
            {FORMATS.filter((f) => isStoreFormat(f.id)).map((f) => (
              <li key={f.id} className={formats.includes(f.id) ? 'on' : ''}>
                <label className="export-format">
                  <input
                    type="checkbox"
                    checked={formats.includes(f.id)}
                    data-testid={`export-format-${f.id}`}
                    onChange={(e) => tick(f.id, e.target.checked)}
                  />
                  <span className="export-format-name">
                    <strong>{f.name}</strong> <code>{f.file}</code>
                  </span>
                  <span className="export-format-note">{f.note}</span>
                </label>
                <button
                  className="btn btn-small export-only"
                  data-testid={`export-platform-${f.id}`}
                  data-tip={`Tick only ${f.name}`}
                  onClick={() => setPrefs({ formats: [f.id] })}
                >
                  Only this
                </button>
              </li>
            ))}
          </ul>
          <div className="story-row export-format-buttons">
            <button
              className="btn btn-small"
              data-testid="export-select-all"
              onClick={() => setPrefs({ formats: FORMATS.map((f) => f.id).filter((id) => !isStoreFormat(id)) })}
            >
              Select all
            </button>
            <button className="btn btn-small" data-testid="export-clear" onClick={() => setPrefs({ formats: [] })}>
              Clear
            </button>
            <button
              className="btn btn-small"
              data-testid="export-defaults"
              onClick={() => setPrefs({ formats: [...DEFAULT_FORMATS], zip: DEFAULT_ZIP, androidKind: 'apk', sfmWithoutKey: false })}
            >
              Restore default
            </button>
            <Toggle checked={prefs.remember} testId="export-remember" label="Remember my choice" onChange={(v) => setPrefs({ remember: v })} />
          </div>
          {!formats.length && <p className="panel-note warn">Tick at least one format to export.</p>}

          <h3 className="sub-head">What to export</h3>
          <Field label="Export" stacked>
            <select className="select" value={scope} data-testid="export-scope" onChange={(e) => setScope(e.target.value as ScopeKind)}>
              {SCOPES.map((s) => (
                <option
                  key={s.id}
                  value={s.id}
                  disabled={(s.id === 'campaigns' && !project.campaigns.length) || (s.id === 'packs' && !(project.packs ?? []).length)}
                >
                  {s.name}
                  {s.id === 'campaigns' && !project.campaigns.length ? ' (this project has none)' : ''}
                  {s.id === 'packs' && !(project.packs ?? []).length ? ' (this project has none)' : ''}
                </option>
              ))}
            </select>
          </Field>
          {scope !== 'project' && (
            <div className="export-scope-list" data-testid="export-scope-list">
              <div className="story-row">
                <button className="btn btn-small" data-testid="export-scope-all" onClick={() => setIds((m) => ({ ...m, [scope]: scopeList.map((x) => x.id) }))}>
                  All
                </button>
                <button className="btn btn-small" data-testid="export-scope-none" onClick={() => setIds((m) => ({ ...m, [scope]: [] }))}>
                  None
                </button>
                <span className="muted">
                  {scopeIds.length} chosen
                  {scope === 'maps' ? ' · each map is made as its own game and project, in this order' : ''}
                  {scope === 'campaigns' ? ' · each campaign stays whole, its maps in their order' : ''}
                  {scope === 'projects' ? ' · each saved project is exported as it was last saved (the open one as it is now)' : ''}
                </span>
              </div>
              {scopeList.map((x) => (
                <label key={x.id} className="export-scope-item">
                  <input
                    type="checkbox"
                    checked={scopeIds.includes(x.id)}
                    data-testid={`export-scope-${scope === 'maps' ? 'map' : scope === 'campaigns' ? 'campaign' : scope === 'packs' ? 'pack' : 'project'}-${x.id}`}
                    onChange={(e) => toggleId(x.id, e.target.checked)}
                  />
                  {x.name}
                </label>
              ))}
              {needIds && <p className="panel-note warn">Tick at least one.</p>}
            </div>
          )}
          {scope === 'project' && (
            <>
              <Field label="What to include" stacked hint="Export includes everything unless you choose otherwise. Save a choice as a preset, like a demo.">
                <ExportInclude
                  project={project}
                  choice={choice}
                  sel={sel}
                  onChoice={(c, s) => {
                    setChoice(c);
                    setSel(s);
                  }}
                />
              </Field>
              <Field label="What the game plays" stacked>
                <select
                  className="select"
                  value={targetKey(target)}
                  data-testid="export-target"
                  onChange={(e) => set('Choose what to export', { play: e.target.value })}
                >
                  {targets.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </Field>
            </>
          )}

          {(games.length > 0 || formats.includes('zip') || publishes) && (
            <section data-testid="export-settings-game">
              <h3 className="sub-head">Game details</h3>
              <div className="story-grid">
                <Field label="Game title" stacked>
                  <CommitText value={project.settings.title} maxLength={80} testId="export-title" onCommit={(v) => store.setGameTitle(v)} />
                </Field>
                <Field label="Version" stacked>
                  <CommitText value={ex.version} maxLength={20} testId="export-version" onCommit={(v) => set('Change version', { version: v || '1.0' })} />
                </Field>
                <Field label="Made by" stacked>
                  <CommitText value={ex.author} maxLength={80} testId="export-author" onCommit={(v) => set('Change author', { author: v })} />
                </Field>
                <Field label="Icon" stacked hint="One of your pictures. Square works best.">
                  <PicturePick value={ex.icon} none="The standard icon" testId="export-icon" onChange={(v) => set('Change icon', { icon: v })} />
                </Field>
              </div>
              <Field label="Description" stacked hint="Shown on the title screen under the name.">
                <CommitText
                  multiline
                  rows={2}
                  maxLength={1000}
                  value={ex.description}
                  testId="export-description"
                  onCommit={(v) => set('Change description', { description: v })}
                />
              </Field>
              <div className="story-row">
                <Toggle
                  checked={ex.fullscreen}
                  testId="export-fullscreen"
                  label="Start full screen"
                  onChange={(v) => set('Change full screen', { fullscreen: v })}
                />
              </div>
            </section>
          )}
          {formats.includes('windows') && (
            <p className="panel-note" data-testid="export-settings-windows">
              <strong>Windows:</strong> Windows may warn that the program is from an unknown publisher (choose More info → Run anyway). Share the web page too,
              for anyone whose PC blocks it.
            </p>
          )}
          {formats.includes('mac') && (
            <p className="panel-note" data-testid="export-settings-mac">
              <strong>macOS:</strong> the first time, the player right-clicks the app and chooses Open (or allows it in Privacy & Security). The zip has a READ
              ME with the steps, and a script that makes a .dmg on a Mac.
            </p>
          )}
          {formats.includes('linux') && (
            <p className="panel-note" data-testid="export-settings-linux">
              <strong>Linux:</strong> one file to run; it opens the game in Chrome, Chromium, Brave or Edge, or the default browser.
            </p>
          )}
          {formats.includes('android') && (
            <section data-testid="export-settings-android">
              <h3 className="sub-head">Android</h3>
              <Field label="Make" plain>
                <Segmented<AndroidKind>
                  value={prefs.androidKind}
                  testId="export-android-kind"
                  options={[
                    { value: 'apk', label: 'Android app (.apk)', tip: 'A signed app, ready to install on a phone or tablet.' },
                    { value: 'studio', label: 'Android Studio project (.zip)', tip: 'To build the app yourself, for example for the Google Play Store.' },
                  ]}
                  onChange={(v) => setPrefs({ androidKind: v })}
                />
              </Field>
              {prefs.androidKind === 'studio' && (
                <p className="panel-note">
                  The Android Studio project: open it in Android Studio (free) and build the app there; the zip has a READ ME with the steps.
                </p>
              )}
              <div className="story-grid">
                <Field
                  label="App id"
                  stacked
                  hint="Unique, like com.yourname.yourgame. Keep it the same for every update: a different id makes a different app."
                >
                  <CommitText value={ex.packageId} maxLength={150} testId="export-package" onCommit={(v) => set('Change app id', { packageId: v.trim() })} />
                </Field>
                <Field label="Version number" stacked hint="A whole number. Raise it by one for every update.">
                  <CommitNumber
                    value={ex.versionCode}
                    min={1}
                    max={2100000000}
                    testId="export-version-code"
                    onCommit={(v) => set('Change version number', { versionCode: v })}
                  />
                </Field>
                <Field label="Screen" plain>
                  <Segmented<ExportSettings['orientation']>
                    value={ex.orientation}
                    options={[
                      { value: 'landscape', label: 'Sideways' },
                      { value: 'portrait', label: 'Upright' },
                      { value: 'any', label: 'Either' },
                    ]}
                    onChange={(v) => set('Change screen direction', { orientation: v })}
                  />
                </Field>
                {ex.packageId !== defaultPackageId(title) && (
                  <div className="story-row">
                    <button
                      className="btn"
                      data-testid="export-package-from-title"
                      onClick={() => set('Change app id', { packageId: defaultPackageId(title) })}
                      data-tip={`Use ${defaultPackageId(title)}`}
                    >
                      App id from the title
                    </button>
                  </div>
                )}
                {packageIdProblem(ex.packageId) && <p className="panel-note warn">{packageIdProblem(ex.packageId)}</p>}
              </div>
              {scope !== 'project' && scope !== 'projects' && (
                <p className="panel-note">
                  Each map, campaign or pack becomes its own app: its app id gets “.part1”, “.part2”… added, so they install side by side.
                </p>
              )}
              {prefs.androidKind === 'apk' && (
                <div data-testid="export-apk-help">
                  <p className="panel-note">
                    <strong>Installing it on a phone:</strong> copy the .apk file to the phone (or download it there) and tap it. The first time, the phone asks
                    you to allow installing apps from that place (your file manager or browser): allow it, go back and tap Install. Google Play Protect may say
                    it does not know the developer; choose to install anyway.
                  </p>
                  <p className="panel-note" data-testid="export-apk-key">
                    <KeyRound size={13} />{' '}
                    {ex.signingKey
                      ? `Signed with this project’s own key (made ${new Date(ex.signingKey.created).toLocaleDateString()}). An update installs over the old app when it has the same app id and a higher version number. The key is saved in this project and its backups (.sfm), so keep a backup.`
                      : 'The first export makes a signing key and saves it in this project. Every later version is signed with it, so updates install over the old app. Keep a backup of the project (.sfm): it holds the key.'}
                  </p>
                </div>
              )}
            </section>
          )}
          {formats.includes('sfm') && (
            <section data-testid="export-settings-sfm">
              <h3 className="sub-head">Editable project (.sfm)</h3>
              <p className="panel-note">
                {scope === 'project'
                  ? 'The whole project, whatever the game includes: every map, campaign, checkpoint, game mode, story item, setting and your own pictures and sounds. It is read back and checked before it is offered.'
                  : 'Each one as its own project, holding only it and what it uses. Each is read back and checked before it is offered.'}
              </p>
              {ex.signingKey && (
                <Toggle
                  checked={prefs.sfmWithoutKey}
                  testId="export-sfm-without-key"
                  label="Leave out the Android signing key (when giving the project to someone else)"
                  onChange={(v) => setPrefs({ sfmWithoutKey: v })}
                />
              )}
            </section>
          )}
          {publishes && (
            <section data-testid="export-settings-publishing">
              <h3 className="sub-head">Publishing</h3>
              <p className="panel-note">
                Kept with the project, never inside the game. Nothing is uploaded from here: the packages hold the files and the commands (butler for itch.io,
                SteamCMD for Steam), which keep their own logins on your computer.
              </p>
              {formats.includes('itch') && (
                <>
                  <Field label="itch.io name" hint="Your page address: NAME.itch.io">
                    <CommitText
                      value={pub.itch.user}
                      maxLength={80}
                      testId="export-itch-user"
                      onCommit={(v) => setPub('Change itch.io name', (p) => ({ ...p, itch: { ...p.itch, user: itchPart(v) } }))}
                    />
                  </Field>
                  <Field label="Game page" hint="The last part of its address: NAME.itch.io/GAME">
                    <CommitText
                      value={pub.itch.game}
                      maxLength={80}
                      testId="export-itch-game"
                      onCommit={(v) => setPub('Change itch.io game page', (p) => ({ ...p, itch: { ...p.itch, game: itchPart(v) } }))}
                    />
                  </Field>
                  {itchProblem(pub) && (
                    <p className="panel-note" data-testid="export-itch-problem">
                      {itchProblem(pub)}
                    </p>
                  )}
                </>
              )}
              {formats.includes('steam') && (
                <>
                  <Field label="Steam App ID" hint="From your app's page on Steamworks (a number)">
                    <CommitText
                      value={pub.steam.appId}
                      maxLength={12}
                      testId="export-steam-app"
                      onCommit={(v) => setPub('Change Steam App ID', (p) => ({ ...p, steam: { ...p.steam, appId: steamId(v) } }))}
                    />
                  </Field>
                  {(steamPlatforms.length ? steamPlatforms : (['windows'] as const)).map((k) => (
                    <Field
                      key={k}
                      label={`${k === 'mac' ? 'macOS' : k === 'linux' ? 'Linux' : 'Windows'} depot ID`}
                      hint="From the app's Depots page on Steamworks"
                    >
                      <CommitText
                        value={pub.steam.depots[k]}
                        maxLength={12}
                        testId={`export-steam-depot-${k}`}
                        onCommit={(v) =>
                          setPub('Change Steam depot ID', (p) => ({ ...p, steam: { ...p.steam, depots: { ...p.steam.depots, [k]: steamId(v) } } }))
                        }
                      />
                    </Field>
                  ))}
                  <p className="panel-note" data-testid="export-steam-problem">
                    {steamProblem(pub, steamPlatforms.length ? steamPlatforms : ['windows']) ||
                      'The build script is made with these ids. Steam needs at least one desktop file: tick Windows, macOS or Linux above (Windows is used when none is).'}
                  </p>
                </>
              )}
              <Field label="Store page: one line" hint="Under the title on the store page">
                <CommitText
                  value={pub.store.subtitle}
                  maxLength={160}
                  testId="export-store-subtitle"
                  onCommit={(v) => setPub('Change store line', (p) => ({ ...p, store: { ...p.store, subtitle: v.trim() } }))}
                />
              </Field>
              <Field label="Short description" stacked>
                <CommitText
                  value={pub.store.short}
                  multiline
                  rows={2}
                  maxLength={600}
                  testId="export-store-short"
                  onCommit={(v) => setPub('Change short description', (p) => ({ ...p, store: { ...p.store, short: v.trim() } }))}
                />
              </Field>
              <Field label="Description" stacked hint="Left empty, the packages carry a draft from what the game holds, marked as a draft">
                <CommitText
                  value={pub.store.description}
                  multiline
                  rows={5}
                  maxLength={12000}
                  testId="export-store-description"
                  onCommit={(v) => setPub('Change store description', (p) => ({ ...p, store: { ...p.store, description: v.trim() } }))}
                />
              </Field>
              <Field label="Tags" hint="Separated by commas">
                <CommitText
                  value={pub.store.tags.join(', ')}
                  maxLength={600}
                  testId="export-store-tags"
                  onCommit={(v) =>
                    setPub('Change store tags', (p) => ({
                      ...p,
                      store: {
                        ...p.store,
                        tags: [
                          ...new Set(
                            v
                              .split(',')
                              .map((t) => t.trim().slice(0, 40))
                              .filter(Boolean),
                          ),
                        ].slice(0, 20),
                      },
                    }))
                  }
                />
              </Field>
              <Field label="Content warnings" hint="In plain words: violence, blood, flashing lights…">
                <CommitText
                  value={pub.store.warnings}
                  maxLength={1000}
                  testId="export-store-warnings"
                  onCommit={(v) => setPub('Change content warnings', (p) => ({ ...p, store: { ...p.store, warnings: v.trim() } }))}
                />
              </Field>
              <Field
                label="Cover picture"
                hint={`${formats.includes('itch') ? 'The itch.io cover (630 × 500)' : ''}${formats.includes('itch') && formats.includes('steam') ? ' and the' : ''}${formats.includes('steam') ? `${formats.includes('itch') ? '' : 'The'} Steam capsules` : ''} are made from it: whole, with bars where the shape differs`}
              >
                <PicturePick value={pub.art.cover} testId="export-store-cover" onChange={(v) => setPub('Change cover picture', (p) => ({ ...p, art: { ...p.art, cover: v } }))} />
              </Field>
              {formats.includes('steam') && (
                <>
                  <Field label="Logo" hint="The Steam library logo is made from it, on a clear background">
                    <PicturePick value={pub.art.logo} testId="export-store-logo" onChange={(v) => setPub('Change logo', (p) => ({ ...p, art: { ...p.art, logo: v } }))} />
                  </Field>
                  <Field label="Screenshots" stacked hint="Your own pictures of the game, in order (Steam asks for 1920 × 1080 or larger); none are made up">
                    {pub.art.screenshots.map((id, i) => (
                      <PicturePick
                        key={`${id}-${i}`}
                        value={id}
                        none="Remove"
                        testId={`export-store-shot-${i}`}
                        onChange={(v) =>
                          setPub(v ? 'Change screenshot' : 'Remove screenshot', (p) => ({
                            ...p,
                            art: { ...p.art, screenshots: v ? p.art.screenshots.map((x, j) => (j === i ? v : x)) : p.art.screenshots.filter((_, j) => j !== i) },
                          }))
                        }
                      />
                    ))}
                    <PicturePick
                      value={null}
                      none="Add a screenshot…"
                      testId="export-store-shot-add"
                      onChange={(v) => v && setPub('Add screenshot', (p) => ({ ...p, art: { ...p.art, screenshots: [...p.art.screenshots, v] } }))}
                    />
                  </Field>
                </>
              )}
              <Field label="Licence" stacked hint="What players may do with the game. Nothing is assumed: choose one, or write your own terms">
                <select
                  className="select"
                  data-testid="export-store-license"
                  value={listedLicense ? pub.license : ''}
                  onChange={(e) => setPub('Change licence', (p) => ({ ...p, license: e.target.value }))}
                >
                  <option value="">{pub.license && !listedLicense ? 'Your own terms (below)' : 'Not chosen'}</option>
                  {LICENSES.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
                <CommitText
                  value={listedLicense ? '' : pub.license}
                  maxLength={200}
                  placeholder="Or write your own terms"
                  testId="export-store-license-own"
                  onCommit={(v) => v.trim() !== (listedLicense ? '' : pub.license) && setPub('Change licence', (p) => ({ ...p, license: v.trim() }))}
                />
              </Field>
              {storeChecks.length > 0 && (
                <ul className="panel-note" data-testid="export-store-checks">
                  {storeChecks.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              )}
            </section>
          )}
          {formats.includes('zip') && (
            <section data-testid="export-settings-zip">
              <h3 className="sub-head">ZIP package</h3>
              <Field label="Package" stacked hint={ZIP_KINDS.find((k) => k.id === prefs.zip.kind)?.note}>
                <select
                  className="select"
                  value={prefs.zip.kind}
                  data-testid="export-zip-kind"
                  onChange={(e) => setPrefs({ zip: { ...prefs.zip, kind: e.target.value as ZipSettings['kind'] } })}
                >
                  {ZIP_KINDS.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.name}
                    </option>
                  ))}
                </select>
              </Field>
              {prefs.zip.kind === 'custom' && (
                <div className="export-zip-parts">
                  {ZIP_PARTS.map((p) => (
                    <label key={p.id} className="export-scope-item" data-tip={p.note}>
                      <input
                        type="checkbox"
                        checked={prefs.zip.parts.includes(p.id)}
                        data-testid={`export-zip-part-${p.id}`}
                        onChange={(e) =>
                          setPrefs({
                            zip: cleanZipSettings({
                              kind: 'custom',
                              parts: e.target.checked ? [...prefs.zip.parts, p.id] : prefs.zip.parts.filter((x) => x !== p.id),
                            }),
                          })
                        }
                      />
                      {p.name}
                    </label>
                  ))}
                  {!prefs.zip.parts.length && <p className="panel-note warn">Tick at least one part, or the package is skipped.</p>}
                </div>
              )}
              <p className="muted" data-testid="export-zip-plan">
                One folder with{' '}
                {[
                  zipHas.has('project') && 'Project/ (the .sfm)',
                  zipHas.has('assets') && 'Project/Assets/',
                  (zipHas.has('html') || zipHas.has('builds')) && 'Builds/',
                  (zipHas.has('docs') || zipHas.has('metadata') || zipHas.has('builtins')) && 'Documentation/',
                ]
                  .filter(Boolean)
                  .join(', ') || 'nothing'}
                . Only folders with something in them are made.
                {zipHas.has('builds') && !games.some((g) => g !== 'html') && ' No other game files are ticked, so Builds/ holds the web page only.'}
              </p>
            </section>
          )}

          {scope === 'project' && (
            <>
              <h3 className="sub-head">What the game holds</h3>
              <ExportSummaryTable part={part} />
            </>
          )}
          {checksOn && (
            <>
              <h3 className="sub-head">Checks</h3>
              <ul className="export-problems" data-testid="export-problems">
                {problems.length === 0 && (
                  <li className="ok">
                    <CircleCheck size={15} /> Everything looks ready.
                  </li>
                )}
                {problems.map((p, i) => (
                  <li key={i} className={p.severity}>
                    {p.severity === 'error' ? <OctagonX size={15} /> : <AlertTriangle size={15} />} {p.message}
                  </li>
                ))}
              </ul>
              {gameBlocked && (
                <p className="panel-note warn">
                  Fix the problems marked in red to export the game.
                  {formats.includes('sfm') ? ' Or untick the game formats to export only the editable project.' : ''}
                </p>
              )}
              {stuck.length > 0 && (
                <div className="panel-note warn" data-testid="export-stuck">
                  <p>
                    <AlertTriangle size={14} /> {stuck.length === 1 ? "This map can't" : "These maps can't"} be finished yet, so players would get stuck (the
                    game still exports):
                  </p>
                  <ul>
                    {stuck.map((x) => (
                      <li key={x.mapId} data-testid="export-stuck-map">
                        {stuckMessage(x)}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
          {size !== null && games.length > 0 && scope === 'project' && (
            <p className="muted" data-testid="export-size">
              The game file will be about {formatBytes(size)}
              {games.length === 1 && games[0] === 'html' ? '' : ' before packing for each system'}.
            </p>
          )}
        </fieldset>
        <ExportHistory project={project} busy={busy} refresh={`${exp?.finishedAt ?? ''}${exp?.summary ?? ''}`} onRepeat={repeat} />
      </div>
    </Modal>
  );
}
