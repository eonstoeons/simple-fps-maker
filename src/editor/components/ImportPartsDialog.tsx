/**
 * Import from Another Project: choose a project saved in this browser or a backup file (.sfm, or a game made with
 * Simple FPS Maker - Retro), tick what to bring in, see exactly what will come in (renamed names, pictures already here,
 * anything that cannot come in) and confirm. Nothing in this project is changed or replaced (project/importing.ts).
 */
import { useEffect, useState } from 'react';
import type { ImportPick, ImportPlan, ImportSource } from '../../project/importing';
import { store, useEditor } from '../store';
import { Modal } from './Dialogs';

type Kind = 'campaigns' | 'levels' | 'episodes' | 'sequences' | 'documents';
const KINDS: readonly Kind[] = ['campaigns', 'levels', 'episodes', 'sequences', 'documents'];

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The import preview: what will come in, and anything to know first. */
function ImportPreviewList({ plan }: { plan: ImportPlan }) {
  const p = plan.preview;
  const story = p.story.sequences + p.story.documents + p.story.dialogues;
  const row = (id: string, label: string, n: number, names?: string[]) => (
    <li data-testid={`import-preview-${id}`}>
      <strong>{label}:</strong> {n}
      {names && names.length > 0 && (
        <small className="muted">
          {' '}
          ({names.slice(0, 8).join(', ')}
          {names.length > 8 ? `, and ${names.length - 8} more` : ''})
        </small>
      )}
    </li>
  );
  return (
    <section className="import-preview" data-testid="import-preview">
      <h3 className="sub-head">What will be imported</h3>
      <ul className="import-preview-list">
        {row('maps', 'Maps', p.maps.length, p.maps)}
        {row('campaigns', 'Campaigns', p.campaigns.length, p.campaigns)}
        {row('episodes', 'Episodes', p.episodes.length, p.episodes)}
        {row('story', 'Story items (sequences, documents, dialogues)', story)}
        <li data-testid="import-preview-assets">
          <strong>Pictures and sounds:</strong> {p.assets.length} new
          {p.sameAssets.length > 0 && (
            <small className="muted"> ({plural(p.sameAssets.length, 'is', 'are')} already in this project, exactly the same, so not copied again)</small>
          )}
        </li>
        {p.settings.length > 0 && row('settings', 'Game settings', p.settings.length)}
      </ul>
      {p.conflicts.length > 0 && (
        <div data-testid="import-preview-conflicts">
          <h4 className="sub-head">Names already used here (the imported ones are renamed)</h4>
          <ul className="export-problems">
            {p.conflicts.map((c, i) => (
              <li key={i}>
                {c.what[0].toUpperCase() + c.what.slice(1)} "{c.from}" becomes "{c.to}"
              </li>
            ))}
          </ul>
        </div>
      )}
      {p.unsupported.length > 0 && (
        <div data-testid="import-preview-unsupported">
          <h4 className="sub-head">What cannot come in as it was</h4>
          <ul className="export-problems">
            {p.unsupported.map((m, i) => (
              <li key={i} className="warning">
                {m}
              </li>
            ))}
          </ul>
        </div>
      )}
      {p.missing.length > 0 && (
        <div data-testid="import-preview-missing">
          <h4 className="sub-head">Missing</h4>
          <ul className="export-problems">
            {p.missing.map((m, i) => (
              <li key={i} className="warning">
                {m}
              </li>
            ))}
          </ul>
        </div>
      )}
      {[...p.settings, ...p.notes].map((n, i) => (
        <p key={i} className="panel-note">
          {n}
        </p>
      ))}
    </section>
  );
}

export function ImportPartsDialog({ source, fileName }: { source: ImportSource; fileName: string }) {
  const src = source.project;
  const empty = (): Record<Kind, Set<string>> => ({ campaigns: new Set(), levels: new Set(), episodes: new Set(), sequences: new Set(), documents: new Set() });
  const [pick, setPick] = useState<Record<Kind, Set<string>>>(empty);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const toggle = (k: Kind, id: string) =>
    setPick((p) => {
      const n = new Set(p[k]);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return { ...p, [k]: n };
    });
  const groups: { k: Kind; title: string; items: { id: string; name: string; note: string }[] }[] = [
    {
      k: 'campaigns',
      title: 'Campaigns (bring their episodes and maps)',
      items: src.campaigns.map((c) => ({ id: c.id, name: c.name, note: plural(c.episodes.length, 'episode') })),
    },
    {
      k: 'levels',
      title: 'Maps',
      items: src.levels.map((l) => ({ id: l.id, name: l.name, note: plural(l.floors.length, 'floor') })),
    },
    { k: 'episodes', title: 'Episodes (bring their maps)', items: src.episodes.map((e) => ({ id: e.id, name: e.name, note: plural(e.levels.length, 'map') })) },
    { k: 'sequences', title: 'Story sequences', items: src.story.sequences.map((q) => ({ id: q.id, name: q.name, note: plural(q.slides.length, 'slide') })) },
    { k: 'documents', title: 'Documents (notes, journals…)', items: src.story.documents.map((d) => ({ id: d.id, name: d.name, note: d.title })) },
  ];
  const everything = groups.every((g) => g.items.every((it) => pick[g.k].has(it.id)));
  const tickAll = () =>
    setPick(everything ? empty() : (Object.fromEntries(groups.map((g) => [g.k, new Set(g.items.map((it) => it.id))])) as Record<Kind, Set<string>>));
  const chosen: ImportPick | undefined = everything
    ? undefined
    : {
        campaigns: [...pick.campaigns],
        levels: [...pick.levels],
        episodes: [...pick.episodes],
        sequences: [...pick.sequences],
        documents: [...pick.documents],
      };
  const key = KINDS.map((k) => [...pick[k]].sort().join(',')).join('|');
  const projectNow = useEditor((s) => s.project);
  useEffect(() => {
    let live = true;
    void store.planImportFrom(source, chosen).then((p) => {
      if (live) setPlan(p);
    });
    return () => {
      live = false;
    };
    // The preview is worked out again when the ticks (or this project) change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, source, projectNow]);
  const count = plan?.preview.count ?? 0;
  const run = async () => {
    const mine = store.getState().dialog;
    setBusy(true);
    const n = await store.importParts(source, chosen);
    setBusy(false);
    // Only this window, if it is still open: never one opened while the work was going on.
    if (n) store.closeDialogIf(mine);
  };
  return (
    <Modal
      title={`Import from "${src.name}"`}
      wide
      onClose={() => store.closeDialog()}
      testId="import-parts-dialog"
      footer={
        <>
          <button className="btn" data-testid="import-parts-cancel" onClick={() => store.closeDialog()}>
            Cancel
          </button>
          <button className="btn btn-primary" data-testid="import-parts-go" disabled={!count || busy} onClick={() => void run()}>
            {busy ? 'Importing…' : count ? `Import ${count}` : 'Import'}
          </button>
        </>
      }
    >
      <p className="muted">
        From <strong>{fileName}</strong>. Tick what you want. The pictures, sounds and story they use come with them. Nothing in this project is changed or
        replaced: a name already used here gets “(Imported)” added, and Ctrl+Z takes the whole import back out.
      </p>
      <div className="btn-row">
        <button className="btn btn-small" data-testid="import-parts-all" onClick={tickAll}>
          {everything ? 'Untick everything' : 'Tick everything'}
        </button>
      </div>
      <div className="import-groups">
        {groups.map((g) => (
          <section key={g.k} className="import-group" data-testid={`import-parts-${g.k}`}>
            <h3 className="sub-head">{g.title}</h3>
            {g.items.length === 0 && <p className="panel-note">None.</p>}
            {g.items.map((it) => (
              <label key={it.id} className="check-row">
                <input type="checkbox" checked={pick[g.k].has(it.id)} data-testid={`import-part-${it.id}`} onChange={() => toggle(g.k, it.id)} />
                <span>{it.name}</span>
                {it.note && <small className="muted">{it.note}</small>}
              </label>
            ))}
          </section>
        ))}
      </div>
      {plan && count > 0 ? (
        <ImportPreviewList plan={plan} />
      ) : (
        <p className="panel-note" data-testid="import-preview-none">
          Tick something to see what will be imported.
        </p>
      )}
    </Modal>
  );
}

/** Import from Another Project, step one: a project saved in this browser, or a backup file. */
export function ImportSourceDialog() {
  const projects = useEditor((s) => s.projects);
  const here = useEditor((s) => s.project?.id);
  const others = projects.filter((p) => p.id !== here);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void store.refreshProjects();
  }, []);
  return (
    <Modal
      title="Import from Another Project"
      onClose={() => store.closeDialog()}
      testId="import-source-dialog"
      footer={
        <button className="btn" onClick={() => store.closeDialog()}>
          Cancel
        </button>
      }
    >
      <p className="muted">Bring maps, campaigns, episodes and story from another project into this one. You see what will come in before anything changes.</p>
      <h3 className="sub-head">A project saved here</h3>
      {others.length === 0 && <p className="panel-note">There are no other projects in this browser.</p>}
      <ul className="import-source-list" data-testid="import-source-projects">
        {others.map((p) => (
          <li key={p.id} className="check-row">
            <span>{p.name}</span>
            <small className="muted">{plural(p.levelCount, 'map')}</small>
            <button
              className="btn btn-small"
              disabled={busy}
              data-testid={`import-source-project-${p.id}`}
              onClick={() => {
                setBusy(true);
                void store.importPartsFromProject(p.id).finally(() => setBusy(false));
              }}
            >
              Choose
            </button>
          </li>
        ))}
      </ul>
      <h3 className="sub-head">A backup file</h3>
      <label className="btn btn-small file-btn" data-testid="import-source-file-button" data-tip="A backup file (.sfm), or a game made with Simple FPS Maker - Retro.">
        Choose a file (.sfm)…
        <input
          type="file"
          hidden
          accept=".sfm,.zip,.json,.html,.htm,.exe,.sh,.apk"
          data-testid="import-source-file"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void store.importPartsFile(f, f.name);
          }}
        />
      </label>
    </Modal>
  );
}

/** The Import from Another Project button (its hidden file box takes a file straight away too). */
export function ImportPartsButton({ label = 'Import from Another Project…', testId = 'import-parts' }: { label?: string; testId?: string }) {
  return (
    <>
      <button
        className="btn btn-small"
        data-testid={testId}
        data-tip="Bring maps, campaigns, episodes or story in from another project saved here, or from a backup file (.sfm)."
        onClick={() => store.openDialog({ kind: 'import-source' })}
      >
        {label}
      </button>
      <input
        type="file"
        hidden
        accept=".sfm,.zip,.json,.html,.htm,.exe,.sh,.apk"
        data-testid={`${testId}-file`}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void store.importPartsFile(f, f.name);
        }}
      />
    </>
  );
}
