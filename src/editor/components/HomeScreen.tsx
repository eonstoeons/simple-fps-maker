/** The project browser shown at start-up and after "Open". */
import { Copy, Download, Ellipsis, FolderOpen, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { store, useEditor } from '../store';
import type { ProjectSummary } from '../../project/storage';
import { ContextMenu, type MenuItem } from './ContextMenu';
import { LogoMark } from './icons';

function ago(t: number): string {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(t).toLocaleDateString();
}

export function HomeScreen() {
  const projects = useEditor((s) => s.projects);
  const ready = useEditor((s) => s.ready);
  const file = useRef<HTMLInputElement>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);

  const rename = (p: ProjectSummary) =>
    store.openDialog({
      kind: 'prompt',
      title: 'Rename project',
      label: 'Project name',
      value: p.name,
      confirmLabel: 'Rename',
      onConfirm: (v) => {
        store.closeDialog();
        void store.renameStoredProject(p.id, v);
      },
    });

  const actions = (p: ProjectSummary): MenuItem[] => [
    { label: 'Open', action: () => void store.openProject(p.id) },
    { label: 'Rename…', action: () => rename(p) },
    { label: 'Duplicate', action: () => void store.duplicateStoredProject(p.id) },
    { label: 'Export backup file (.sfm)', action: () => void store.exportPackage(p.id) },
    { separator: true },
    { label: 'Delete…', danger: true, action: () => store.deleteStoredProject(p.id) },
  ];

  return (
    <div className="home" data-testid="home">
      <div className="home-hero">
        <div className="home-brand">
          <LogoMark size={44} />
          <div>
            <h1>Simple FPS Maker</h1>
            <p>Build retro first-person shooters by painting maps. No code.</p>
          </div>
        </div>
        <div className="home-actions">
          <button className="btn btn-primary btn-lg" onClick={() => store.openDialog({ kind: 'new-project' })} data-testid="new-project">
            <Plus size={18} /> New project
          </button>
          <button className="btn btn-lg" onClick={() => file.current?.click()} data-testid="import-project">
            <Upload size={18} /> Import project
          </button>
          <input
            ref={file}
            type="file"
            accept=".sfm,.zip,.json,.html,.htm,.exe,.sh,.apk"
            hidden
            data-testid="import-input"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void store.importPackage(f, f.name);
            }}
          />
        </div>
        <ol className="home-steps">
          <li>
            <b>Draw</b> rooms, corridors and stairs on the grid.
          </li>
          <li>
            <b>Paint</b> walls, floors and ceilings with the texture library.
          </li>
          <li>
            <b>Save</b> in this browser, and download a backup file any time.
          </li>
        </ol>
      </div>

      <section className="home-projects">
        <div className="home-projects-head">
          <h2>Your projects</h2>
          <span className="muted">{projects.length ? `${projects.length} in this browser` : ''}</span>
        </div>
        {!ready ? (
          <div className="empty-note">Opening browser storage…</div>
        ) : projects.length === 0 ? (
          <div className="home-empty" data-testid="home-empty">
            <p className="home-empty-title">No projects yet</p>
            <p>Start a new project from a template, or import a backup file (.sfm) you saved earlier.</p>
            <button className="btn btn-primary" onClick={() => store.openDialog({ kind: 'new-project' })}>
              <Plus size={16} /> Create your first project
            </button>
          </div>
        ) : (
          <ul className="project-grid" data-testid="project-grid">
            {projects.map((p) => (
              <li key={p.id} className="project-card" data-testid="project-card">
                <button className="project-open" onClick={() => void store.openProject(p.id)} aria-label={`Open ${p.name}`}>
                  <div className="project-thumb">{p.thumbnail ? <img src={p.thumbnail} alt="" /> : <FolderOpen size={28} />}</div>
                  <div className="project-meta">
                    <span className="project-name">{p.name}</span>
                    <span className="project-sub">
                      {p.levelCount} map{p.levelCount === 1 ? '' : 's'} · saved {ago(p.updatedAt)}
                    </span>
                  </div>
                </button>
                <div className="project-tools">
                  <button className="icon-btn" data-tip="Rename" onClick={() => rename(p)}>
                    <Pencil size={14} />
                  </button>
                  <button className="icon-btn" data-tip="Duplicate" onClick={() => void store.duplicateStoredProject(p.id)}>
                    <Copy size={14} />
                  </button>
                  <button className="icon-btn" data-tip="Export backup file (.sfm)" onClick={() => void store.exportPackage(p.id)} data-testid="export-project">
                    <Download size={14} />
                  </button>
                  <button className="icon-btn danger" data-tip="Delete" onClick={() => store.deleteStoredProject(p.id)} data-testid="delete-project">
                    <Trash2 size={14} />
                  </button>
                  <button
                    className="icon-btn"
                    aria-label="More"
                    onClick={(e) => {
                      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                      setMenu({ x: r.left, y: r.bottom + 2, items: actions(p) });
                    }}
                  >
                    <Ellipsis size={14} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
    </div>
  );
}
