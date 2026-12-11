/** The project browser shown at start-up and after "Open". */
import { Bot, Copy, Download, Ellipsis, FolderOpen, Gamepad2, History, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { store, useEditor } from '../store';
import type { ProjectSummary } from '../../project/storage';
import { GENRES } from '../../project/genres';
import { ContextMenu, type MenuItem } from './ContextMenu';
import { LogoMark } from './icons';
import { APP_VERSION_LABEL } from '../../project/package';
// DEMO (owner, 2026-12-11): the promotional package's demo campaign, built into the app (and so into the standalone
// file: Vite inlines it). Opened like any imported backup file, so opening it again asks to replace or keep both.
import DEMO_SFM from '../../assets/demo/the-long-way-round.sfm?url';

function ago(t: number): string {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(t).toLocaleDateString();
}

const AI_GUIDE = 'https://github.com/eonstoeons/simple-fps-maker/blob/main/docs/AI_GUIDE.md';
const AI_PROMPT = `Open Simple FPS Maker - Retro in a browser you can control. The page has a window.sfm object with commands for everything the editor does (sfm.help() lists them). Use it to make this game: [describe your game: the style, the maps, the enemies, the story]. Build whole maps with sfm.buildLevel, check sfm.problems() until there are none, play-test with sfm.play, and tell me what you made.`;

/** Short names for the ready-to-play games, for the quick-start buttons. */
const SHORT: Record<string, string> = { horror: 'Horror', classic: 'Classic', military: 'Military', scifi: 'Sci-fi', fantasy: 'Fantasy', survival: 'Survival' };

/** One click to a small game in a style: a project made from its template, ready to play. */
function QuickStart() {
  const [busy, setBusy] = useState(false);
  const start = async (id: (typeof GENRES)[number]['id']) => {
    if (busy) return;
    setBusy(true);
    try {
      await store.createProject(`${SHORT[id]} game`, id);
    } catch (e) {
      store.log('error', `Could not create the project: ${(e as Error).message}`, true);
      setBusy(false);
    }
  };
  const demo = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const blob = await (await fetch(DEMO_SFM)).blob();
      await store.importPackage(blob, 'The Long Way Round - Zombie Outbreak.sfm', { open: true });
    } catch (e) {
      store.log('error', `Could not open the demo campaign: ${(e as Error).message}`, true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="home-quick" data-testid="home-quick">
      <h3>
        <Gamepad2 size={15} /> Start from a game, ready to play
      </h3>
      <div className="home-quick-row">
        {GENRES.map((g) => (
          <button key={g.id} className="btn" disabled={busy} data-tip={g.description} onClick={() => void start(g.id)} data-testid={`quick-${g.id}`}>
            {SHORT[g.id]}
          </button>
        ))}
      </div>
      {/* DEMO-1: a row of its own, the whole width (in a third of it, its long name spilled over the Sci-fi button above). */}
      <div className="home-quick-row home-quick-demo">
        <button
          className="btn"
          disabled={busy}
          data-tip="A finished 5-map zombie outbreak campaign in 3 episodes, made with the campaign generator: play it, or open it to see how it is made."
          onClick={() => void demo()}
          data-testid="quick-demo"
        >
          Demo campaign: The Long Way Round
        </button>
      </div>
    </div>
  );
}

/** How to have an AI assistant build with you. It explains; it does not call any AI itself. */
function MakeWithAi() {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    void navigator.clipboard?.writeText(AI_PROMPT).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      },
      () => store.log('warning', 'Could not copy. Select the text and copy it yourself.', true),
    );
  };
  return (
    <details className="home-ai" data-testid="home-ai">
      <summary>
        <Bot size={15} /> Make it with AI (optional)
      </summary>
      <p>
        An AI assistant that can drive a web browser (for example Claude Code or Codex) can build with you. It uses the same commands as the editor, so
        everything it makes shows up here and you can change it by hand, undo it, or keep going yourself.
      </p>
      <p>Give it a prompt like this one, with your own idea in the brackets:</p>
      <pre className="home-ai-prompt" data-testid="home-ai-prompt">
        {AI_PROMPT}
      </pre>
      <div className="home-ai-actions">
        <button className="btn" onClick={copy} data-testid="home-ai-copy">
          <Copy size={14} /> {copied ? 'Copied' : 'Copy the prompt'}
        </button>
        <a className="btn" href={AI_GUIDE} target="_blank" rel="noreferrer">
          Read the AI guide
        </a>
      </div>
      <p className="muted">Nothing here sends your work anywhere. The assistant works in your own browser.</p>
    </details>
  );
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
    { label: 'Version History…', action: () => store.openDialog({ kind: 'versions', projectId: p.id }) },
    { separator: true },
    { label: 'Delete…', danger: true, action: () => store.deleteStoredProject(p.id) },
  ];

  return (
    <div className="home" data-testid="home">
      <div className="home-hero">
        <div className="home-brand">
          <LogoMark size={44} />
          <div>
            <h1>Simple FPS Maker - Retro</h1>
            <span className="home-version" data-testid="app-version">
              {APP_VERSION_LABEL}
            </span>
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
          <button className="btn btn-lg" onClick={() => store.openDialog({ kind: 'versions', tab: 'recover' })} data-testid="recover-project">
            <History size={18} /> Recover a project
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
              if (f) void store.importPackage(f, f.name, { open: true });
            }}
          />
        </div>
        <QuickStart />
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
        <MakeWithAi />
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
