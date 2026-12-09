import { FilePlus, FolderOpen, Package, Play, Redo2, Save, Search, Settings, Undo2, FileArchive, SquarePlay, MonitorPlay, Users, History } from 'lucide-react';
import { useState } from 'react';
import { ContextMenu, type MenuItem } from './ContextMenu';
import { playTargetFor } from '../../project/campaign';
import { store, useEditor } from '../store';
import { playFromTitle, testMultiplayer, testableMode } from '../playModes';
import { LogoMark } from './icons';
import { APP_VERSION_LABEL } from '../../project/package';

function savedLabel(dirty: boolean, saving: boolean, autosavedAt: number | null): { text: string; tone: string; tip: string } {
  if (saving) return { text: 'Saving…', tone: 'busy', tip: 'Saving the project.' };
  if (!dirty) return { text: 'All changes saved', tone: 'ok', tip: 'Everything is saved in this browser.' };
  const tip = 'Not saved yet: press Save (Ctrl+S). Until then a recovery copy of your changes is kept, so closing the browser loses nothing.';
  if (autosavedAt) return { text: 'Unsaved · recovery copy kept', tone: 'warn', tip };
  return { text: 'Unsaved changes', tone: 'warn', tip };
}

export function Toolbar() {
  const project = useEditor((s) => s.project);
  const saved = useEditor((s) => s.savedProject);
  const saving = useEditor((s) => s.saving);
  const autosavedAt = useEditor((s) => s.autosavedAt);
  const past = useEditor((s) => s.past);
  const future = useEditor((s) => s.future);
  const levelId = useEditor((s) => s.levelId);
  const dirty = !!project && project !== saved;
  /** The map is in an episode: Play goes on through it (and its campaign), so playing just this map is offered too. */
  const inGame = !!project && !!levelId && playTargetFor(project, levelId).kind !== 'maps' && playTargetFor(project, levelId).kind !== 'map';
  /** Test Multiplayer: the mode the current map would be tested in (null: it has no multiplayer type). */
  const testMode = project ? testableMode(project, levelId) : null;
  const status = savedLabel(dirty, saving, autosavedAt);
  const undoLabel = past.length ? `Undo ${past[past.length - 1].label}` : 'Nothing to undo';
  const redoLabel = future.length ? `Redo ${future[0].label}` : 'Nothing to redo';
  // RECOV: the project's Version History menu.
  const [historyMenu, setHistoryMenu] = useState<{ x: number; y: number } | null>(null);
  const historyItems: MenuItem[] = [
    { label: 'Version History…', action: () => store.openDialog({ kind: 'versions' }) },
    {
      label: 'Create Backup',
      action: () => void store.versions.createManual().catch((e: Error) => store.log('error', `No backup was made: ${e.message}`, true)),
    },
    { label: 'Recover Project…', action: () => store.openDialog({ kind: 'versions', tab: 'recover' }) },
    { separator: true },
    { label: 'Backup and Storage Settings…', action: () => store.openDialog({ kind: 'versions', tab: 'storage' }) },
  ];

  return (
    <header className="toolbar" data-testid="toolbar">
      <div className="brand">
        <LogoMark />
        <div className="brand-text">
          <span className="brand-name">Simple FPS Maker - Retro</span>
          <span className="brand-sub">{APP_VERSION_LABEL}</span>
        </div>
      </div>

      <div className="tb-group">
        <button
          className="tb-btn"
          data-tip="New project"
          data-key="Ctrl+N"
          onClick={() => store.guardUnsaved(() => store.openDialog({ kind: 'new-project' }), 'start a new project')}
        >
          <FilePlus size={17} />
          <span>New</span>
        </button>
        <button className="tb-btn" data-tip="Open another project" data-key="Ctrl+O" onClick={() => store.closeProject()}>
          <FolderOpen size={17} />
          <span>Open</span>
        </button>
        <button
          className={`tb-btn${dirty ? ' attention' : ''}`}
          data-tip="Save the project in this browser"
          data-key="Ctrl+S"
          data-testid="save-button"
          disabled={!project || saving}
          onClick={() => void store.save()}
        >
          <Save size={17} />
          <span>Save</span>
        </button>
        <button className="tb-btn" data-tip="Download a backup file of this project (.sfm)" onClick={() => void store.exportPackage()}>
          <FileArchive size={17} />
          <span>Backup</span>
        </button>
        <button
          className="tb-btn"
          data-tip="Version History: earlier versions of this project, Create Backup, Recover Project"
          data-testid="history-button"
          disabled={!project}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setHistoryMenu({ x: r.left, y: r.bottom + 4 });
          }}
        >
          <History size={17} />
          <span>History</span>
        </button>
        {historyMenu && <ContextMenu x={historyMenu.x} y={historyMenu.y} items={historyItems} onClose={() => setHistoryMenu(null)} />}
      </div>

      <div className="tb-group">
        <button className="tb-btn icon" data-tip={undoLabel} data-key="Ctrl+Z" data-testid="undo-button" disabled={!past.length} onClick={() => store.undo()}>
          <Undo2 size={17} />
        </button>
        <button className="tb-btn icon" data-tip={redoLabel} data-key="Ctrl+Y" data-testid="redo-button" disabled={!future.length} onClick={() => store.redo()}>
          <Redo2 size={17} />
        </button>
      </div>

      <div className="tb-group tb-play-group">
        <button
          className="tb-btn play"
          data-tip={
            inGame
              ? "Play this map in the game. On an episode's first map, the episode's title card and intro come first (Begin or Skip goes past them). At its exit the game goes on as players get it (the next map, or the episode ending and the next episode). Esc pauses; the pause menu goes back to the editor."
              : 'Play this map in the game. Esc pauses; the pause menu goes back to the editor.'
          }
          data-key="F5"
          data-testid="play-button"
          onClick={() => store.startPlay()}
        >
          <Play size={17} />
          <span>Play</span>
        </button>
        {inGame && levelId && (
          <button
            className="tb-btn icon"
            data-tip="Play this map only: no title card or intro first, and the game ends at its exit"
            data-key="Shift+F5"
            data-testid="play-map-only"
            onClick={() => store.startPlay({ kind: 'map', id: levelId })}
          >
            <SquarePlay size={17} />
          </button>
        )}
        <button
          className="tb-btn icon"
          data-tip="Play from Title Screen: your game as players get it, with its title screen and every menu (Campaign, Co-op, Horde, Multiplayer)."
          data-testid="play-from-title"
          disabled={!project}
          onClick={() => void playFromTitle()}
        >
          <MonitorPlay size={17} />
        </button>
        <button
          className="tb-btn icon"
          data-tip={
            testMode
              ? 'Test Multiplayer: the multiplayer setup for this map, with 3 bots. Change the mode, bots or difficulty, then Start.'
              : 'Test Multiplayer: tick Co-op, Deathmatch, Team or Horde for this map first (Map properties, This map is for).'
          }
          data-testid="test-multiplayer"
          disabled={!project || !testMode}
          onClick={() => void testMultiplayer()}
        >
          <Users size={17} />
        </button>
        <button
          className="tb-btn"
          data-tip="Make your finished game: a web page, or a program for Windows, Mac, Linux or Android."
          data-testid="export-button"
          disabled={!project}
          onClick={() => store.openDialog({ kind: 'export' })}
        >
          <Package size={17} />
          <span>Export</span>
        </button>
      </div>

      <div className="tb-spacer" />

      {project && (
        <div className="tb-project">
          <button
            className="tb-project-name"
            data-tip="Rename project"
            onClick={() =>
              store.openDialog({
                kind: 'prompt',
                title: 'Rename project',
                label: 'Project name',
                value: project.name,
                confirmLabel: 'Rename',
                onConfirm: (v) => {
                  store.closeDialog();
                  store.renameProject(v);
                },
              })
            }
          >
            {project.name}
          </button>
          <span className={`tb-status ${status.tone}`} data-testid="save-status" data-tip={status.tip}>
            <i />
            {status.text}
          </span>
        </div>
      )}

      <button
        className="tb-btn icon"
        data-testid="open-commands"
        data-tip="Find a command: type what you want to do"
        data-key="Ctrl+K"
        onClick={() => store.openDialog({ kind: 'commands' })}
      >
        <Search size={17} />
      </button>
      <button
        className="tb-btn icon"
        data-testid="open-settings"
        data-tip="Settings and keyboard shortcuts"
        onClick={() => store.openDialog({ kind: 'settings' })}
      >
        <Settings size={17} />
      </button>
    </header>
  );
}
