/**
 * Export the game: choose what it plays (every map, an episode or a
 * campaign) and for which system, check it, and download it.
 */
import { AlertTriangle, CircleCheck, Download, KeyRound, MonitorPlay, OctagonX, Package } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { targetKey } from '../../project/campaign';
import { PLATFORMS, defaultPackageId, packageIdProblem, forGame, type ExportPlatform, type ExportSettings } from '../../project/exporting';
import { EMPTY_SELECTION, type ExportSelection } from '../../project/release';
import type { Project } from '../../project/types';
import { buildAndroidProject } from '../../export/android';
import { buildApk, type IconMaker } from '../../export/apk/apk';
import { createSigningKey } from '../../export/apk/apksign';
import { loadShell } from '../../export/apk/shell';
import { appHtml, gameAppHtml } from '../../export/game';
import { buildLinuxSh, buildMacZip, buildWindowsExe, safeFileName } from '../../export/desktop';
import { encodePng, makeCanvas, ctx2d } from '../art';
import { downloadBytes, formatBytes, store, useEditor } from '../store';
import { exportChecks, exportedProject, gameHtmlFor, iconPng } from '../releases';
import { isPackExport, stuckMaps, stuckMessage } from '../exportPlayable';
import { ExportInclude, ExportSummaryTable, type IncludeChoice } from './ExportInclude';
import { Field, Segmented, Toggle } from './controls';
import { Modal } from './Dialogs';
import { CommitNumber, CommitText, PicturePick } from './storyControls';

const close = () => store.closeDialog();

/** The chosen icon picture at the Android icon sizes (null: the standard icon). */
function apkIcon(id: string | null): IconMaker | undefined {
  const img = id ? store.artImage(id) : null;
  if (!img) return undefined;
  return (size, kind) => {
    const c = makeCanvas(size, size);
    const g = ctx2d(c);
    // Adaptive icons (Android 8+) show the middle two thirds of the picture.
    const box = kind === 'foreground' ? Math.round((size * 2) / 3) : size;
    g.imageSmoothingEnabled = Math.max(img.width, img.height) > 128;
    const k = box / Math.max(img.width, img.height);
    const w = img.width * k;
    const h = img.height * k;
    g.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
    return encodePng(c);
  };
}

type AndroidKind = 'apk' | 'studio';

/** About how big an exported web page will be: the game itself plus the project's own pictures and sounds (written as text, a third bigger). */
function useGameSize(part: Project | null): number | null {
  const projectId = part?.id;
  const assets = part?.assets.map((a) => a.file ?? a.id).join('|') ?? '';
  const [size, setSize] = useState<number | null>(null);
  useEffect(() => {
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
  }, [projectId, assets]);
  return size;
}

export function ExportDialog() {
  const project = useEditor((s) => s.project);
  const [platform, setPlatform] = useState<ExportPlatform>('html');
  const [androidKind, setAndroidKind] = useState<AndroidKind>('apk');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  // What to include: everything (one click, as always), a saved preset, or only what is chosen (ExportInclude).
  const [choice, setChoice] = useState<IncludeChoice>('all');
  const [sel, setSel] = useState<ExportSelection>(EMPTY_SELECTION);
  const selection = choice === 'all' ? null : sel;
  const exported = useMemo(() => (project ? exportedProject(project, selection) : null), [project, selection]);
  const size = useGameSize(exported?.project ?? null);
  if (!project || !exported) return null;
  const ex = project.settings.export;
  // The game is made from `part`: the project, or the chosen part of it (and what that part plays).
  const part = exported.project;
  const target = exported.target;
  const set = (label: string, patch: Partial<ExportSettings>) => store.updateGameSettings(label, (s) => ({ ...s, export: { ...s.export, ...patch } }));
  const preset = (ex.presets ?? []).find((x) => x.id === choice);
  const problems = exportChecks(project, part, target, platform, preset);
  const errors = problems.filter((p) => p.severity === 'error');
  // Maps a player would be stuck on: a game pack's preset refuses them (errors above); the creator's own export lists
  // them as a warning and still exports with one click. Checked once per map version (exportPlayable.ts).
  const stuck = isPackExport(project, preset) ? [] : stuckMaps(project, part, false);
  const title = project.settings.title || project.name;
  const info = PLATFORMS.find((p) => p.id === platform)!;

  const run = async () => {
    setBusy(true);
    setDone(null);
    try {
      // The game: everything, or only the chosen part (releases.ts). The signing key and presets never go inside it;
      // only the built-in pictures it shows go in (src/export/builtins.ts).
      const { html } = await gameHtmlFor(project, selection);
      const icon = await iconPng(ex.icon);
      const name = safeFileName(title);
      const desktop = { title, gameId: `${name}-${project.id.slice(-6)}`, version: ex.version, fullscreen: ex.fullscreen, iconPng: icon ?? undefined };
      let out: Uint8Array;
      let file: string;
      let mime = 'application/octet-stream';
      switch (platform) {
        case 'html':
          out = html;
          file = `${name}.html`;
          mime = 'text/html';
          break;
        case 'windows':
          out = await buildWindowsExe(html, desktop);
          file = `${name}.exe`;
          break;
        case 'mac':
          out = await buildMacZip(html, desktop);
          file = `${name} (Mac).zip`;
          mime = 'application/zip';
          break;
        case 'linux':
          out = await buildLinuxSh(html, desktop);
          file = `${name}.sh`;
          mime = 'application/x-sh';
          break;
        case 'android':
          if (androidKind === 'apk') {
            let key = ex.signingKey;
            if (!key) {
              // Made once; every later APK of this project is signed with it.
              key = await createSigningKey(ex.author.trim() || title);
              await store.keepSigningKey(key);
            }
            out = await buildApk(await loadShell(), html, {
              title,
              packageId: ex.packageId,
              versionName: ex.version,
              versionCode: ex.versionCode,
              orientation: ex.orientation,
              key,
              icon: apkIcon(ex.icon),
            });
            file = `${name}.apk`;
            mime = 'application/vnd.android.package-archive';
            break;
          }
          out = await buildAndroidProject(html, {
            title,
            packageId: ex.packageId,
            version: ex.version,
            versionCode: ex.versionCode,
            orientation: ex.orientation,
            iconPng: icon,
          });
          file = `${name} (Android Studio project).zip`;
          mime = 'application/zip';
          break;
      }
      downloadBytes(out, file, mime);
      const msg = `Saved "${file}" (${formatBytes(out.length)}) to your downloads.`;
      setDone(msg);
      store.log('success', msg, true);
    } catch (e) {
      const msg = `The export did not work: ${(e as Error).message}`;
      setDone(msg);
      store.log('error', msg, true);
    } finally {
      setBusy(false);
    }
  };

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
          <button className="btn btn-primary" data-testid="export-go" disabled={busy || errors.length > 0} onClick={() => void run()}>
            <Download size={14} /> {busy ? 'Making it…' : `Export for ${info.name}`}
          </button>
        </>
      }
    >
      <div className="story-form">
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
        <div className="export-platforms" role="radiogroup" aria-label="System">
          {PLATFORMS.map((p) => (
            <button
              key={p.id}
              role="radio"
              aria-checked={platform === p.id}
              className={`export-platform${platform === p.id ? ' on' : ''}`}
              data-testid={`export-platform-${p.id}`}
              onClick={() => setPlatform(p.id)}
            >
              <strong>{p.name}</strong>
              <span>{p.file}</span>
            </button>
          ))}
        </div>
        <p className="panel-note" data-testid="export-platform-note">
          {info.note}
          {platform === 'windows' &&
            ' Windows may warn that the program is from an unknown publisher (choose More info → Run anyway). Share the web page too, for anyone whose PC blocks it.'}
          {platform === 'mac' &&
            ' The first time, the player right-clicks the app and chooses Open (or allows it in Privacy & Security). The zip has a READ ME with the steps.'}
          {platform === 'android' &&
            androidKind === 'studio' &&
            ' The Android Studio project: open it in Android Studio (free) and build the app there; the zip has a READ ME with the steps.'}
        </p>
        {platform === 'android' && (
          <Field label="Make" plain>
            <Segmented<AndroidKind>
              value={androidKind}
              testId="export-android-kind"
              options={[
                { value: 'apk', label: 'Android app (.apk)', tip: 'A signed app, ready to install on a phone or tablet.' },
                { value: 'studio', label: 'Android Studio project (.zip)', tip: 'To build the app yourself, for example for the Google Play Store.' },
              ]}
              onChange={setAndroidKind}
            />
          </Field>
        )}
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
          <Toggle checked={ex.fullscreen} testId="export-fullscreen" label="Start full screen" onChange={(v) => set('Change full screen', { fullscreen: v })} />
        </div>
        {platform === 'android' && (
          <div className="story-grid">
            <Field label="App id" stacked hint="Unique, like com.yourname.yourgame. Keep it the same for every update: a different id makes a different app.">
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
        )}
        {platform === 'android' && androidKind === 'apk' && (
          <div data-testid="export-apk-help">
            <p className="panel-note">
              <strong>Installing it on a phone:</strong> copy the .apk file to the phone (or download it there) and tap it. The first time, the phone asks you
              to allow installing apps from that place (your file manager or browser): allow it, go back and tap Install. Google Play Protect may say it does
              not know the developer; choose to install anyway.
            </p>
            <p className="panel-note" data-testid="export-apk-key">
              <KeyRound size={13} />{' '}
              {ex.signingKey
                ? `Signed with this project’s own key (made ${new Date(ex.signingKey.created).toLocaleDateString()}). An update installs over the old app when it has the same app id and a higher version number. The key is saved in this project and its backups (.sfm), so keep a backup.`
                : 'The first export makes a signing key and saves it in this project. Every later version is signed with it, so updates install over the old app. Keep a backup of the project (.sfm): it holds the key.'}
            </p>
          </div>
        )}
        <h3 className="sub-head">What the game holds</h3>
        <ExportSummaryTable part={part} />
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
        {errors.length > 0 && <p className="panel-note warn">Fix the problems marked in red to export.</p>}
        {stuck.length > 0 && (
          <div className="panel-note warn" data-testid="export-stuck">
            <p>
              <AlertTriangle size={14} /> {stuck.length === 1 ? "This map can't" : "These maps can't"} be finished yet, so players would get stuck (the game
              still exports):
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
        {size !== null && (
          <p className="muted" data-testid="export-size">
            The game file will be about {formatBytes(size)}
            {platform === 'html' ? '' : ' before packing for this system'}.
          </p>
        )}
        {done && (
          <p className="panel-note" data-testid="export-done">
            <Package size={13} /> {done}
          </p>
        )}
      </div>
    </Modal>
  );
}
