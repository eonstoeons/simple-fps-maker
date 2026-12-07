/** Bring maps, episodes, story sequences and documents in from another project or exported game. */
import { useState } from 'react';
import type { ImportedPackage } from '../../project/package';
import { store } from '../store';
import { Modal } from './Dialogs';

type Kind = 'levels' | 'episodes' | 'sequences' | 'documents';

export function ImportPartsDialog({ source, fileName }: { source: ImportedPackage; fileName: string }) {
  const src = source.project;
  const [pick, setPick] = useState<Record<Kind, Set<string>>>({ levels: new Set(), episodes: new Set(), sequences: new Set(), documents: new Set() });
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
      k: 'levels',
      title: 'Maps',
      items: src.levels.map((l) => ({ id: l.id, name: l.name, note: `${l.floors.length} floor${l.floors.length === 1 ? '' : 's'}` })),
    },
    { k: 'episodes', title: 'Episodes (bring their maps too)', items: src.episodes.map((e) => ({ id: e.id, name: e.name, note: `${e.levels.length} maps` })) },
    { k: 'sequences', title: 'Story sequences', items: src.story.sequences.map((q) => ({ id: q.id, name: q.name, note: `${q.slides.length} slides` })) },
    { k: 'documents', title: 'Documents', items: src.story.documents.map((d) => ({ id: d.id, name: d.name, note: d.title })) },
  ];
  const count = pick.levels.size + pick.episodes.size + pick.sequences.size + pick.documents.size;
  const run = async () => {
    const mine = store.getState().dialog;
    setBusy(true);
    const n = await store.importParts(source, {
      levels: [...pick.levels],
      episodes: [...pick.episodes],
      sequences: [...pick.sequences],
      documents: [...pick.documents],
    });
    setBusy(false);
    // Only this window, if it is still open: never one opened while the work was going on.
    if (n) store.closeDialogIf(mine);
  };
  return (
    <Modal
      title={`Bring in from "${src.name}"`}
      wide
      onClose={() => store.closeDialog()}
      testId="import-parts-dialog"
      footer={
        <>
          <button className="btn" onClick={() => store.closeDialog()}>
            Cancel
          </button>
          <button className="btn btn-primary" data-testid="import-parts-go" disabled={!count || busy} onClick={() => void run()}>
            {busy ? 'Bringing them in…' : `Bring in ${count || ''}`.trim()}
          </button>
        </>
      }
    >
      <p className="muted">
        From <strong>{fileName}</strong>. Tick what you want. Pictures, sounds and story they use come with them. Nothing in this project is changed or
        replaced, and Ctrl+Z takes it all back out.
      </p>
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
    </Modal>
  );
}

/** A button that asks for another project file (or exported game) and opens the window above. */
export function ImportPartsButton({ label = 'Bring in from another project…', testId = 'import-parts' }: { label?: string; testId?: string }) {
  return (
    <label
      className="btn btn-small file-btn"
      data-testid={testId}
      data-tip="Copy maps, episodes or story from a backup file (.sfm) or a game made with Simple FPS Maker."
    >
      {label}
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
    </label>
  );
}
