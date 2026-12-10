/**
 * The Export window's history (Export & Publishing, 2026-12-10): the exports made in this browser, newest first, with
 * what each made and how its checks went, whether the project has changed since (so the build is out of date), what
 * differs from the export before, and Repeat, which ticks the same choices again for the person to export.
 */
import { useEffect, useMemo, useState } from 'react';
import { serializeProject } from '../../project/normalize';
import type { Project } from '../../project/types';
import { formatInfo } from '../../export/session/formats';
import { compareEntries, fingerprint, loadHistory, saveHistory, sizeWords, staleness, type HistoryEntry } from '../../export/session/history';
import { Toggle } from './controls';

const STATUS_WORDS: Record<HistoryEntry['files'][number]['status'], string> = {
  completed: 'made',
  failed: 'failed',
  skipped: 'skipped',
  cancelled: 'cancelled',
};

function included(e: HistoryEntry): string {
  if (e.config.scope === 'maps') return `${e.config.ids.length} chosen map${e.config.ids.length === 1 ? '' : 's'}`;
  if (e.config.scope === 'campaigns') return `${e.config.ids.length} campaign${e.config.ids.length === 1 ? '' : 's'}`;
  if (e.config.scope === 'packs') return `${e.config.ids.length} game pack${e.config.ids.length === 1 ? '' : 's'}`;
  if (e.config.scope === 'projects') return `${e.config.ids.length} saved project${e.config.ids.length === 1 ? '' : 's'}`;
  if (e.config.preset) return `preset "${e.config.preset}"`;
  return e.config.choice === 'custom' ? 'a chosen part of the project' : 'the whole project';
}

export function ExportHistory({
  project,
  busy,
  refresh,
  onRepeat,
}: {
  project: Project;
  busy: boolean;
  /** Changes when an export ends, to read the list again. */
  refresh: unknown;
  onRepeat: (e: HistoryEntry) => string;
}) {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const [list, setList] = useState<HistoryEntry[]>(loadHistory);
  const [message, setMessage] = useState('');
  useEffect(() => setList(loadHistory()), [refresh, open]);
  // The project's fingerprint now, only while the list is open (it reads the whole project).
  const now = useMemo(() => (open ? fingerprint(serializeProject(project)) : null), [open, project]);
  const mine = list.filter((e) => e.project.id === project.id);
  const shown = all ? list : mine;
  const put = (next: HistoryEntry[]) => {
    saveHistory(next);
    setList(loadHistory());
  };

  return (
    <details className="export-history" data-testid="export-history" open={open} onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
      <summary className="sub-head">Export history ({mine.length})</summary>
      <p className="panel-note">
        The exports made in this browser, newest first (the last 40), kept here only: names, choices and results, never keys or ids. Files go where your browser
        saves downloads; this list cannot see that folder.
      </p>
      <Toggle checked={all} testId="export-history-all" label="Show other projects' exports too" onChange={setAll} />
      {message && (
        <p className="panel-note" data-testid="export-history-message">
          {message}
        </p>
      )}
      {!shown.length && <p className="panel-note">No exports yet{all ? '' : ' of this project'}.</p>}
      <ul className="export-history-list">
        {shown.map((e) => {
          const state = staleness(e, { id: project.id, fingerprint: now });
          const before = list.slice(list.indexOf(e) + 1).find((x) => x.project.id === e.project.id);
          const diff = before ? compareEntries(e, before) : [];
          return (
            <li key={e.id} data-testid="export-history-entry" data-stale={state}>
              <div>
                <strong>{e.name}</strong> · version {e.version || '(none)'} · {new Date(e.at).toLocaleString()}
                {e.project.id !== project.id && <> · from "{e.project.title}"</>}
              </div>
              <div className={state === 'changed' ? 'panel-note warn' : 'panel-note'} data-testid="export-history-state">
                {state === 'same'
                  ? 'Made from the project exactly as it is now.'
                  : state === 'changed'
                    ? 'The project has changed since: these files are out of date.'
                    : state === 'unknown'
                      ? 'Made from saved projects in the list: not compared with this one.'
                      : 'Another project.'}{' '}
                It included {included(e)}.
              </div>
              <ul className="export-history-files">
                {e.files.map((f) => (
                  <li key={`${f.format}-${f.file}`} data-testid="export-history-file">
                    <code>{f.file}</code> ({formatInfo(f.format).name}): {STATUS_WORDS[f.status]}
                    {f.status === 'completed' && <>, {sizeWords(f.bytes)}</>}
                    {f.status === 'completed' && (f.downloaded ? ', saved to your downloads' : ', not saved from the window')}
                    {f.error && <> · {f.error}</>}
                    {f.checks.length > 0 && (
                      <details>
                        <summary>Checks</summary>
                        <ul>
                          {f.checks.map((c, i) => (
                            <li key={i}>{c}</li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </li>
                ))}
              </ul>
              {e.notes.map((n, i) => (
                <p key={i} className="panel-note">
                  {n}
                </p>
              ))}
              {diff.length > 0 && (
                <p className="panel-note" data-testid="export-history-diff">
                  Compared with the export before: {diff.join('; ')}.
                </p>
              )}
              <div className="story-row">
                {e.project.id === project.id && (
                  <button
                    className="btn btn-small"
                    data-testid="export-history-repeat"
                    disabled={busy}
                    data-tip="Tick the same formats and choices again; Export then makes them from the project as it is now"
                    onClick={() => setMessage(onRepeat(e))}
                  >
                    Repeat
                  </button>
                )}
                <button className="btn btn-small" data-testid="export-history-forget" onClick={() => put(list.filter((x) => x.id !== e.id))}>
                  Forget
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {mine.length > 0 && (
        <button className="btn btn-small" data-testid="export-history-clear" onClick={() => put(list.filter((x) => x.project.id !== project.id))}>
          Forget this project's exports
        </button>
      )}
    </details>
  );
}
