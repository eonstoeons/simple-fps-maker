/**
 * RECOV: the Version History window (spec Phases 3, 4, 7, 9): earlier versions of a project, kept in this browser.
 * Tabs: Versions (restore, compare, make a project, download, rename, delete), Recover (unsaved changes left
 * behind, the newest good version, deleted projects), Backup and storage (settings, space used, warnings).
 */
import { useEffect, useState } from 'react';
import { compareProjects, type Comparison } from '../../project/history/compare';
import { KIND_NAMES, type StorageUse, type VersionMeta } from '../../project/history/versions';
import type { Project } from '../../project/types';
import { downloadBytes, formatBytes, store, useEditor } from '../store';
import { Modal } from './Dialogs';
import { Segmented, Stepper } from './controls';

type Tab = 'versions' | 'recover' | 'storage';

const when = (t: number) => new Date(t).toLocaleString();

/**
 * RECOV-LOOP (owner P0, 2026-12-11: "Recover a project" on the home screen only listed deleted projects, so unsaved work
 * left in a project could not be found from there): the projects with unsaved work left behind; opening one offers it back.
 */
function UnsavedWork() {
  const [list, setList] = useState<{ id: string; name: string; savedAt: number }[] | null>(null);
  useEffect(() => {
    let live = true;
    void store.unsavedWork().then((l) => live && setList(l));
    return () => {
      live = false;
    };
  }, []);
  return (
    <>
      <h4>Unsaved work left behind</h4>
      {list === null ? (
        <p className="muted">Looking…</p>
      ) : list.length ? (
        <ul className="vh-list">
          {list.map((u) => (
            <li key={u.id} className="vh-item" data-testid="vh-unsaved">
              <strong>{u.name}</strong> <span className="muted">unsaved changes from {when(u.savedAt)}</span>{' '}
              <button
                className="btn btn-small btn-primary"
                data-testid="vh-unsaved-open"
                onClick={() => {
                  store.closeDialog();
                  void store.openProject(u.id);
                }}
              >
                Open and recover…
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted" data-testid="vh-unsaved-none">
          No project has unsaved work left behind. Open a project from the list to go on with it; its earlier versions are in Version History.
        </p>
      )}
    </>
  );
}
const close = () => store.closeDialog();

/** The name shown for a version: the owner's label, else why it was made. */
export const versionTitle = (v: VersionMeta) => v.label ?? v.reason;

function Status({ v }: { v: VersionMeta }) {
  if (v.validated && v.restorable)
    return (
      <span className="vh-ok" data-tip="Read back from storage and checked: it loads, with all its parts.">
        Checked, safe to restore
      </span>
    );
  return (
    <span className="vh-bad" data-tip={v.problem ?? 'It did not pass its check.'}>
      Did not pass its check: not restorable
    </span>
  );
}

function ComparisonView({ c, a, b, onClose }: { c: Comparison; a: string; b: string; onClose: () => void }) {
  return (
    <div className="vh-compare" data-testid="vh-compare">
      <div className="vh-row-head">
        <strong>
          {a} → {b}
        </strong>
        <button className="btn" onClick={onClose}>
          Close comparison
        </button>
      </div>
      {c.same ? (
        <p data-testid="vh-compare-same">No differences: every part of the two versions is the same.</p>
      ) : (
        c.sections.map((s) => (
          <div key={s.title}>
            <h4>{s.title}</h4>
            <ul className="notice-list">
              {s.lines.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ul>
          </div>
        ))
      )}
      <p className="muted">Not compared: {c.notCompared.join(' ')}</p>
    </div>
  );
}

export function VersionHistoryDialog({ projectId: given, tab: first }: { projectId?: string; tab?: Tab }) {
  const open = useEditor((s) => s.project);
  const projects = useEditor((s) => s.projects);
  const projectId = given ?? open?.id ?? null;
  const isOpen = !!open && open.id === projectId;
  const [tab, setTab] = useState<Tab>(first ?? (projectId ? 'versions' : 'recover'));
  const [list, setList] = useState<VersionMeta[] | null>(null);
  const [all, setAll] = useState<VersionMeta[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirm, setConfirm] = useState<VersionMeta | null>(null);
  const [details, setDetails] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [comparison, setComparison] = useState<{ c: Comparison; a: string; b: string } | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; text: string } | null>(null);
  const [use, setUse] = useState<(StorageUse & { quota?: { usage: number; quota: number } }) | null>(null);
  const [settings, setSettings] = useState(store.versions.settings);
  const [tick, setTick] = useState(0);
  const name = projects.find((p) => p.id === projectId)?.name ?? (isOpen ? open!.name : (list?.[0]?.projectName ?? 'this project'));

  useEffect(() => store.versions.onChange(() => setTick((n) => n + 1)), []);
  useEffect(() => {
    let live = true;
    void (async () => {
      if (projectId) await store.versions.check(projectId); // one damaged since it was made is not offered
      const everything = await store.versions.list();
      if (!live) return;
      setAll(everything);
      setList(projectId ? everything.filter((v) => v.projectId === projectId) : []);
      if (tab === 'storage') {
        const u = await store.versions.usage().catch(() => null);
        if (live) setUse(u);
      }
    })();
    return () => {
      live = false;
    };
  }, [projectId, tab, tick]);

  const run = async (what: string, fn: () => Promise<string | void>) => {
    setBusy(what);
    setNote(null);
    try {
      const msg = await fn();
      if (msg) setNote({ ok: true, text: msg });
    } catch (e) {
      setNote({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(null);
      setTick((n) => n + 1);
    }
  };

  const latestGood = list?.find((v) => v.validated && v.restorable) ?? null;
  const current = async (): Promise<{ p: Project; label: string }> => {
    if (isOpen) return { p: store.getState().project!, label: 'Now (open in the editor)' };
    const stored = await store.storedProject(projectId!);
    if (!stored) throw new Error('This project could not be read, so it cannot be compared.');
    return { p: stored, label: 'Now (last saved)' };
  };

  const compareWith = (v: VersionMeta, other: VersionMeta | 'now') =>
    run('compare', async () => {
      const a = await store.versions.projectOf(v.id);
      const b = other === 'now' ? await current() : { p: await store.versions.projectOf(other.id), label: `${versionTitle(other)} (${when(other.createdAt)})` };
      setComparison({ c: compareProjects(a, b.p), a: `${versionTitle(v)} (${when(v.createdAt)})`, b: b.label });
    });

  const restore = (v: VersionMeta) =>
    run('restore', async () => {
      setConfirm(null);
      const r = isOpen ? await store.versions.restore(v.id) : await store.versions.restoreClosed(v.id);
      if (!r.ok) throw new Error(r.message);
      return r.message;
    });

  const versionsTab = (
    <>
      <div className="vh-actions">
        <button
          className="btn btn-primary"
          data-testid="vh-create"
          disabled={!isOpen || !!busy}
          data-tip={isOpen ? 'Keep the project as it is now, with your unsaved changes' : 'Open the project to make a backup of it'}
          onClick={() =>
            void run('create', async () => {
              const m = await store.versions.createManual();
              return `Backup made: "${versionTitle(m)}" (${when(m.createdAt)}).`;
            })
          }
        >
          Create Backup
        </button>
        <button className="btn" data-testid="vh-restore-latest" disabled={!latestGood || !!busy} onClick={() => latestGood && setConfirm(latestGood)}>
          Restore the latest good version
        </button>
        <button
          className="btn"
          data-testid="vh-compare-picked"
          disabled={picked.length !== 2 || !!busy}
          data-tip="Tick two versions in the list, then compare them"
          onClick={() => {
            const [a, b] = picked.map((id) => list!.find((v) => v.id === id)!).sort((x, y) => x.createdAt - y.createdAt);
            void compareWith(a, b);
          }}
        >
          Compare the two ticked
        </button>
      </div>
      {confirm && (
        <div className="vh-confirm" data-testid="vh-confirm">
          <p>
            <strong>
              Restore "{versionTitle(confirm)}" from {when(confirm.createdAt)}?
            </strong>
          </p>
          <p>Restoring this version will replace the current project state. A backup of your current version will be created automatically first.</p>
          <div className="vh-actions">
            <button className="btn" onClick={() => setConfirm(null)}>
              Cancel
            </button>
            <button className="btn btn-primary" data-testid="vh-confirm-restore" onClick={() => void restore(confirm)}>
              Restore this version
            </button>
          </div>
        </div>
      )}
      {comparison && <ComparisonView {...comparison} onClose={() => setComparison(null)} />}
      {list === null ? (
        <p className="muted">Loading…</p>
      ) : !list.length ? (
        <p className="muted" data-testid="vh-empty">
          No versions yet. One is kept when a project is opened, before big changes (generating, importing, changes to checkpoints, deleting a map…), every{' '}
          {settings.every || 10} minutes while you edit, and whenever you press Create Backup.
        </p>
      ) : (
        <ol className="vh-list" data-testid="vh-list">
          {list.map((v) => (
            <li key={v.id} className="vh-item" data-testid="vh-item" data-kind={v.kind} data-version={v.id}>
              <div className="vh-row-head">
                <label className="vh-pick" data-tip="Tick two to compare them">
                  <input
                    type="checkbox"
                    checked={picked.includes(v.id)}
                    onChange={(e) => setPicked((p) => (e.target.checked ? [...p.filter((x) => x !== v.id), v.id].slice(-2) : p.filter((x) => x !== v.id)))}
                  />
                </label>
                {renaming?.id === v.id ? (
                  <input
                    className="input"
                    value={renaming.text}
                    autoFocus
                    data-esc-reverts
                    data-testid="vh-rename-input"
                    onChange={(e) => setRenaming({ id: v.id, text: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void run('rename', async () => void (await store.versions.rename(v.id, renaming.text), setRenaming(null)));
                      if (e.key === 'Escape') {
                        e.stopPropagation();
                        setRenaming(null);
                      }
                    }}
                  />
                ) : (
                  <strong className="vh-title">{versionTitle(v)}</strong>
                )}
                <span className="muted">{when(v.createdAt)}</span>
              </div>
              <div className="vh-row-sub">
                <span>{KIND_NAMES[v.kind]}</span>
                {v.label && <span className="muted">· {v.reason}</span>}
                <span className="muted">· {v.projectName}</span>
                {v.unsaved && <span className="muted">· had unsaved changes</span>}
                {v.partial && <span className="vh-bad">· made while "{v.partial}" was still running: it may hold only part of it</span>}
                <span>·</span>
                <Status v={v} />
              </div>
              <div className="vh-row-actions">
                <button className="btn btn-small" data-testid="vh-restore" disabled={!v.restorable || !!busy} onClick={() => setConfirm(v)}>
                  Restore…
                </button>
                <button className="btn btn-small" data-testid="vh-compare-now" disabled={!v.restorable || !!busy} onClick={() => void compareWith(v, 'now')}>
                  Compare with now
                </button>
                <button
                  className="btn btn-small"
                  data-testid="vh-duplicate"
                  disabled={!v.restorable || !!busy}
                  data-tip="Make this version a project of its own; this project is not changed"
                  onClick={() =>
                    void run('duplicate', async () => (await store.versions.duplicate(v.id), `Made it a new project. Find it on the project screen.`))
                  }
                >
                  Make a project of it
                </button>
                <button
                  className="btn btn-small"
                  data-testid="vh-download"
                  disabled={!v.restorable || !!busy}
                  data-tip="Download it as a backup file (.sfm) to keep somewhere safe outside this browser"
                  onClick={() =>
                    void run('download', async () => {
                      const f = await store.versions.backupFile(v.id);
                      downloadBytes(f.bytes, f.name, 'application/zip');
                      return `Downloaded "${f.name}" (${formatBytes(f.bytes.length)}).`;
                    })
                  }
                >
                  Download
                </button>
                <button className="btn btn-small" data-testid="vh-rename" disabled={!!busy} onClick={() => setRenaming({ id: v.id, text: v.label ?? '' })}>
                  Rename
                </button>
                <button
                  className="btn btn-small"
                  data-testid="vh-delete"
                  disabled={!!busy || v.id === latestGood?.id}
                  data-tip={v.id === latestGood?.id ? 'The newest good version is always kept' : 'Delete this version'}
                  onClick={() => void run('delete', async () => (await store.versions.remove(v.id), 'Deleted that version.'))}
                >
                  Delete
                </button>
                <button className="link-btn" onClick={() => setDetails(details === v.id ? null : v.id)}>
                  {details === v.id ? 'Hide details' : 'Details'}
                </button>
              </div>
              {details === v.id && (
                <ul className="notice-list vh-details" data-testid="vh-details">
                  <li>Version id: {v.id}</li>
                  <li>Project id: {v.projectId}</li>
                  <li>
                    Made by Simple FPS Maker - Retro {v.appVersion}, project format {v.formatVersion}
                  </li>
                  <li>
                    Size: {formatBytes(v.projectBytes)} for the project, {formatBytes(v.assetBytes)} of pictures and sounds (shared with other versions)
                  </li>
                  <li>
                    {v.levelCount} map{v.levelCount === 1 ? '' : 's'}
                    {v.contents
                      ? `, ${v.contents.objects} objects, ${v.contents.checkpoints} checkpoints, ${v.contents.episodes} episodes, ${v.contents.campaigns} campaigns`
                      : ''}
                  </li>
                  {v.missing.length > 0 && <li>Already missing when it was made: {v.missing.join(', ')}</li>}
                  {v.problem && <li>Problem: {v.problem}</li>}
                </ul>
              )}
            </li>
          ))}
        </ol>
      )}
    </>
  );

  const deleted = [...new Map(all.filter((v) => !projects.some((p) => p.id === v.projectId)).map((v) => [v.projectId, v])).values()];
  const recoverTab = (
    <div data-testid="vh-recover">
      {projectId && (
        <>
          <h4>{name}</h4>
          {latestGood ? (
            <p>
              The newest good version is "{versionTitle(latestGood)}" from {when(latestGood.createdAt)}.{' '}
              <button className="btn btn-small btn-primary" data-testid="vh-recover-latest" disabled={!!busy} onClick={() => setConfirm(latestGood)}>
                Restore it…
              </button>
            </p>
          ) : (
            <p className="muted">There is no checked version of this project yet.</p>
          )}
          {confirm && tab === 'recover' && (
            <div className="vh-confirm">
              <p>Restoring this version will replace the current project state. A backup of your current version will be created automatically first.</p>
              <div className="vh-actions">
                <button className="btn" onClick={() => setConfirm(null)}>
                  Cancel
                </button>
                <button className="btn btn-primary" data-testid="vh-confirm-restore" onClick={() => void restore(confirm)}>
                  Restore this version
                </button>
              </div>
            </div>
          )}
          <p className="muted">
            Unsaved changes left behind when the page closed are offered when you open the project. Copies you chose not to recover are kept here as "Recovery
            copy" versions.
          </p>
        </>
      )}
      {!projectId && <UnsavedWork />}
      <h4>Deleted projects</h4>
      {deleted.length ? (
        <ul className="vh-list">
          {deleted.map((v) => (
            <li key={v.projectId} className="vh-item" data-testid="vh-deleted">
              <strong>{v.projectName}</strong> <span className="muted">newest version {when(v.createdAt)}</span>{' '}
              <button
                className="btn btn-small"
                disabled={!!busy || !v.restorable}
                data-testid="vh-bring-back"
                onClick={() =>
                  void run('duplicate', async () => (await store.versions.duplicate(v.id, v.projectName), `"${v.projectName}" is back as a project.`))
                }
              >
                Bring it back as a project
              </button>{' '}
              <button
                className="btn btn-small"
                disabled={!!busy}
                onClick={() => void run('delete', async () => `Deleted ${await store.versions.removeProject(v.projectId)} versions of "${v.projectName}".`)}
              >
                Delete its versions
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">No versions of deleted projects are kept.</p>
      )}
    </div>
  );

  const set = (patch: Partial<typeof settings>) => setSettings(store.versions.updateSettings(patch));
  const low = use?.quota && use.quota.usage / use.quota.quota > 0.8;
  const storageTab = (
    <div className="settings-list" data-testid="vh-storage">
      <div className="field">
        <span className="field-label">Automatic backup every</span>
        <Stepper value={settings.every} min={0} max={240} onChange={(every) => set({ every })} suffix=" min" testId="vh-every" />
      </div>
      <p className="muted indent">Only when something changed. 0 turns the timed backups off (backups before big changes are still made).</p>
      <div className="field">
        <span className="field-label">Keep automatic backups</span>
        <Stepper value={settings.keepAuto} min={1} max={200} onChange={(keepAuto) => set({ keepAuto })} testId="vh-keep-auto" />
      </div>
      <div className="field">
        <span className="field-label">Keep backups made before big changes</span>
        <Stepper value={settings.keepBeforeOps} min={1} max={200} onChange={(keepBeforeOps) => set({ keepBeforeOps })} testId="vh-keep-ops" />
      </div>
      <div className="field">
        <span className="field-label">Keep recovery copies</span>
        <Stepper value={settings.keepRecovery} min={1} max={50} onChange={(keepRecovery) => set({ keepRecovery })} testId="vh-keep-recovery" />
      </div>
      <p className="muted indent">
        Older ones beyond these numbers are cleaned up, per project. Manual backups are kept until you delete them, and the newest good version of each project
        is always kept.
      </p>
      {use ? (
        <ul className="notice-list" data-testid="vh-usage">
          <li>Backup storage used: {formatBytes(use.bytes)}</li>
          <li>Stored versions: {use.versions}</li>
          <li>Automatic backups: {use.auto}</li>
          <li>Manual backups: {use.manual}</li>
          <li>Made before big changes: {use.beforeOps}</li>
          <li>Recovery copies: {use.recovery}</li>
          {use.failed > 0 && <li className="vh-bad">Versions that did not pass their check: {use.failed}</li>}
          {use.quota && (
            <li>
              This browser's storage for Simple FPS Maker - Retro: {formatBytes(use.quota.usage)} used of about {formatBytes(use.quota.quota)}
            </li>
          )}
        </ul>
      ) : (
        <p className="muted">Working out the space used…</p>
      )}
      {low && (
        <p className="vh-bad" data-testid="vh-low">
          Storage is getting full. Delete versions you no longer need, or download backup files and delete old projects.
        </p>
      )}
      {store.versions.lastError && <p className="vh-bad">Last problem: {store.versions.lastError}</p>}
      <p className="muted">
        Versions are kept in this browser only. Clearing the browser's data, or a disk failure, deletes them with your projects. To keep a copy somewhere else,
        download a backup file (.sfm) and keep it on another disk or online.
      </p>
    </div>
  );

  return (
    <Modal
      title={projectId ? `Version History: ${name}` : 'Recover a project'}
      onClose={close}
      wide
      testId="version-history"
      footer={
        <button className="btn btn-primary" onClick={close}>
          Done
        </button>
      }
    >
      <Segmented
        value={tab}
        testId="vh-tabs"
        options={[
          ...(projectId ? [{ value: 'versions' as const, label: 'Versions' }] : []),
          { value: 'recover' as const, label: 'Recover' },
          { value: 'storage' as const, label: 'Backup and storage' },
        ]}
        onChange={(t) => {
          setTab(t);
          setConfirm(null);
          setComparison(null);
        }}
      />
      {busy && <p className="muted">Working…</p>}
      {note && (
        <p className={note.ok ? 'vh-ok' : 'vh-bad'} data-testid="vh-note">
          {note.text}
        </p>
      )}
      {tab === 'versions' && projectId ? versionsTab : tab === 'storage' ? storageTab : recoverTab}
    </Modal>
  );
}
