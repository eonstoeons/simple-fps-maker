/** Bottom panel: problems, activity log, project info and debug info, plus the status line. */
import { ChevronDown, ChevronUp, CircleX, Info, ListChecks, LocateFixed, Route, ShieldCheck, SquarePen, TriangleAlert, Undo2, Wrench } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { getTexture } from '../../assets/builtin';
import { countBySeverity, type Problem } from '../../project/validate';
import { OPEN, SKY } from '../../project/types';
import { hoverStore } from '../hover';
import { fixFor, fixProblem } from '../fixes';
import { levelProblems, projectProblems } from '../problems';
import { checkAndFixMap, checkOpenMap, checkWholeCampaign } from '../playableFix';
import { store, useEditor } from '../store';
import type { BottomTab } from '../types';
import { logCheckpointFindings } from '../checkpointActions';
import { canUndoSpawnFix, checkSpawnPoints, fixSpawnPoints, undoSpawnFix } from '../spawnCheck';

const SEV_ICON = {
  error: <CircleX size={15} />,
  warning: <TriangleAlert size={15} />,
  info: <Info size={15} />,
};

export function BottomPanel() {
  const open = useEditor((s) => s.panels.bottom);
  const tab = useEditor((s) => s.panels.bottomTab);
  const basics = useEditor((s) => s.settings.basics);
  const project = useEditor((s) => s.project);
  const levelId = useEditor((s) => s.levelId);
  const level = project?.levels.find((l) => l.id === levelId) ?? null;
  const problems = level ? levelProblems(level) : [];
  const counts = countBySeverity(problems);
  const all: { id: BottomTab; label: string; badge?: number; tone?: string }[] = [
    { id: 'problems', label: 'Problems', badge: counts.error + counts.warning, tone: counts.error ? 'error' : 'warn' },
    { id: 'activity', label: 'Activity' },
    { id: 'info', label: 'Project' },
    { id: 'debug', label: 'Debug' },
  ];
  // "Just the basics" (Settings) leaves out the Debug panel.
  const tabs = all.filter((t) => t.id !== 'debug' || !basics || tab === 'debug');
  const select = (id: BottomTab) => store.setPanels({ bottomTab: id, bottom: true });

  return (
    // With only a line or two of problems to show, the panel is only as tall as they are: more room for the map.
    <section className={`bottom${open ? '' : ' collapsed'}${open && tab === 'problems' && problems.length <= 2 ? ' fit' : ''}`} data-testid="bottom-panel">
      <div className="bottom-bar">
        <div className="bottom-tabs" role="tablist">
          {tabs.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={open && tab === t.id}
              className={`bottom-tab${open && tab === t.id ? ' on' : ''}`}
              onClick={() => (open && tab === t.id ? store.setPanels({ bottom: false }) : select(t.id))}
              data-testid={`bottom-tab-${t.id}`}
            >
              {t.label}
              {!!t.badge && <span className={`badge ${t.tone}`}>{t.badge}</span>}
            </button>
          ))}
        </div>
        <StatusLine />
        <button className="icon-btn" data-tip={open ? 'Hide panel' : 'Show panel'} data-tip-side="above" onClick={() => store.setPanels({ bottom: !open })}>
          {open ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
        </button>
      </div>
      {open && (
        <div className="bottom-body">
          {tab === 'problems' && level && <PlayChecks />}
          {tab === 'problems' && <ProblemsList problems={problems} />}
          {tab === 'activity' && <ActivityList />}
          {tab === 'info' && <ProjectInfo />}
          {tab === 'debug' && <DebugInfo />}
        </div>
      )}
    </section>
  );
}

/** Story problems with no place on the map: open what they are about instead. */
function openStory(p: Problem): (() => void) | null {
  const [kind, id] = p.id.split(':');
  const go = (then: () => void) => () => {
    if (p.levelId !== store.getState().levelId) store.switchLevel(p.levelId);
    then();
  };
  if (kind === 'event-missing' || kind === 'event-empty' || kind === 'event-blank') return go(() => store.openDialog({ kind: 'story-event', id }));
  if (kind === 'episode-event-empty' || kind === 'episode-event-blank') {
    const ep = store.getState().project?.episodes.find((e) => e.story?.events.some((x) => x.id === id));
    return ep ? go(() => store.openDialog({ kind: 'story-event', id, episode: ep.id })) : null;
  }
  if (kind === 'cutscene-missing') return go(() => store.openDialog({ kind: 'story-cutscene', id }));
  if (kind === 'map-story-missing') return go(() => store.setSidebarTab('story'));
  return null;
}

/** PROG: can the map (or every map of the campaign) be finished, and the fixer (src/editor/playableFix.ts). */
function PlayChecks() {
  return (
    <div className="problem-checks" data-testid="play-checks">
      <button className="mini-btn" data-testid="check-map" data-tip="Check that this map can be finished on every difficulty. It changes nothing." data-tip-side="above" onClick={() => {
        checkOpenMap();
        logCheckpointFindings();
      }}>
        <Route size={13} /> Check map
      </button>
      <button
        className="mini-btn problem-fix"
        data-testid="check-fix-map"
        data-tip="Check this map and repair what stops it being finished (keys, switches, objects in the way, pits). One undo step."
        data-tip-side="above"
        onClick={() => {
          checkAndFixMap();
          logCheckpointFindings();
        }}
      >
        <Wrench size={13} /> Check and fix map
      </button>
      <button className="mini-btn" data-testid="check-campaign" data-tip="Check every map of the campaign, in the order it is played." data-tip-side="above" onClick={() => checkWholeCampaign()}>
        <ListChecks size={13} /> Check whole campaign
      </button>
      {/* SPWN-ED: every place a player can appear, checked with the game's own collision (spawnCheck.ts). */}
      <button
        className="mini-btn"
        data-testid="check-spawns"
        data-tip="Check every spawn point (player start, co-op, deathmatch and team starts, checkpoints, teleporter landings): room to stand, solid floor, head room and a way to walk off. Unsafe ones get a red ring. It changes nothing."
        data-tip-side="above"
        onClick={() => checkSpawnPoints()}
      >
        <ShieldCheck size={13} /> Check spawn points
      </button>
      <button
        className="mini-btn problem-fix"
        data-testid="fix-spawns"
        data-tip="Move each unsafe spawn point to the nearest safe spot. You see the moves first, and it is one undo step."
        data-tip-side="above"
        onClick={() => fixSpawnPoints()}
      >
        <Wrench size={13} /> Fix spawn points
      </button>
      {canUndoSpawnFix() && (
        <button className="mini-btn" data-testid="undo-spawn-fix" data-tip="Put the spawn points back where they were before the last fix." data-tip-side="above" onClick={() => undoSpawnFix()}>
          <Undo2 size={13} /> Undo spawn fix
        </button>
      )}
    </div>
  );
}

function ProblemsList({ problems }: { problems: Problem[] }) {
  const project = useEditor((s) => s.project);
  const levelId = useEditor((s) => s.levelId);
  const elsewhere = project ? projectProblems(project).filter((p) => p.levelId !== levelId && p.severity !== 'info') : [];
  if (!problems.length)
    return (
      <div className="empty-note good" data-testid="no-problems">
        No problems on this map. Press Play to try it.
      </div>
    );
  // With no floor at all there is nowhere to put a player start yet.
  const noFloor = problems.some((p) => p.id === 'no-floor');
  return (
    <ul className="problem-list" data-testid="problem-list">
      {problems.map((p) => {
        const kind = p.id.split(':')[0];
        const fix = kind === 'no-start' && noFloor ? null : fixFor(p);
        const open = openStory(p);
        return (
          <li key={p.id} className={`problem ${p.severity}`} data-testid={`problem-${kind}`}>
            <span className="problem-icon">{SEV_ICON[p.severity]}</span>
            <div className="problem-text">
              <span className="problem-msg">{p.message}</span>
              {p.hint && <span className="problem-hint">{p.hint}</span>}
            </div>
            <span className="problem-actions">
              {fix && (
                <button className="mini-btn problem-fix" data-tip={fix} data-tip-side="above" data-testid={`fix-${kind}`} onClick={() => fixProblem(p)}>
                  <Wrench size={13} /> Fix it
                </button>
              )}
              {open && (
                <button className="mini-btn" data-testid={`open-${kind}`} onClick={open}>
                  <SquarePen size={13} /> Open
                </button>
              )}
              {(p.at || p.cells) && (
                <button className="mini-btn" onClick={() => store.showProblem(p)}>
                  <LocateFixed size={13} /> Show
                </button>
              )}
            </span>
          </li>
        );
      })}
      {elsewhere.length > 0 && (
        <li className="problem info">
          <span className="problem-icon">{SEV_ICON.info}</span>
          <div className="problem-text">
            <span className="problem-msg">
              Other maps have {elsewhere.length} more problem{elsewhere.length === 1 ? '' : 's'}.
            </span>
          </div>
          <button className="mini-btn" onClick={() => store.showProblem(elsewhere[0])}>
            Go
          </button>
        </li>
      )}
    </ul>
  );
}

function ActivityList() {
  const log = useEditor((s) => s.log);
  if (!log.length) return <div className="empty-note">Saves, imports and other activity will be listed here.</div>;
  return (
    <ul className="activity-list" data-testid="activity-list">
      {[...log].reverse().map((e) => (
        <li key={e.id} className={`activity ${e.level}`}>
          <time>{new Date(e.time).toLocaleTimeString()}</time>
          <span>{e.message}</span>
          {e.area && (
            <button className="mini-btn" data-testid="activity-show" onClick={() => store.showArea(e.area!)}>
              <LocateFixed size={13} /> Show
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

function ProjectInfo() {
  const project = useEditor((s) => s.project);
  const saved = useEditor((s) => s.savedProject);
  if (!project) return null;
  let cells = 0;
  let floors = 0;
  for (const l of project.levels) {
    floors += l.floors.length;
    for (const f of l.floors) for (const c of f.cells) if (c.kind !== 'empty') cells++;
  }
  return (
    <dl className="info-grid">
      <dt>Project</dt>
      <dd>{project.name}</dd>
      <dt>Game title</dt>
      <dd>{project.settings.title}</dd>
      <dt>Maps</dt>
      <dd>{project.levels.length}</dd>
      <dt>Floors</dt>
      <dd>{floors}</dd>
      <dt>Built cells</dt>
      <dd>{cells.toLocaleString()}</dd>
      <dt>Your pictures</dt>
      <dd>{project.assets.filter((a) => a.kind === 'texture' || a.kind === 'sprite').length}</dd>
      <dt>Created</dt>
      <dd>{new Date(project.createdAt).toLocaleString()}</dd>
      <dt>Last saved</dt>
      <dd>{saved ? new Date(saved.updatedAt).toLocaleString() : 'Not saved yet'}</dd>
      <dt>Stored in</dt>
      <dd>This browser (IndexedDB). Use Backup to keep a copy as a file.</dd>
    </dl>
  );
}

function DebugInfo() {
  const view = useEditor((s) => (s.levelId ? s.views[s.levelId] : undefined));
  const past = useEditor((s) => s.past.length);
  const future = useEditor((s) => s.future.length);
  const tool = useEditor((s) => s.tool);
  const sel = useEditor((s) => s.selection);
  const level = store.level;
  return (
    <dl className="info-grid mono">
      <dt>Map id</dt>
      <dd>{level?.id}</dd>
      <dt>Zoom</dt>
      <dd>{view ? `${view.zoom.toFixed(1)} px/cell, offset ${Math.round(view.x)}, ${Math.round(view.y)}` : '-'}</dd>
      <dt>Tool</dt>
      <dd>{tool}</dd>
      <dt>Selection</dt>
      <dd>
        {sel.cells.length} cells, {sel.things.length} objects
      </dd>
      <dt>History</dt>
      <dd>
        {past} undo, {future} redo
      </dd>
    </dl>
  );
}

function StatusLine() {
  const hover = useSyncExternalStore(hoverStore.subscribe, hoverStore.get);
  const project = useEditor((s) => s.project);
  const levelId = useEditor((s) => s.levelId);
  const floorId = useEditor((s) => s.floorId);
  const map = project?.levels.find((l) => l.id === levelId);
  const level = map && (map.floors.find((f) => f.id === floorId) ?? map.floors[0]);
  if (!map || !level) return <div className="status-line" />;
  const where = map.floors.length > 1 ? `${level.name} · ` : '';
  let text = `${where}${map.width} × ${map.height} map`;
  if (hover && hover.x >= 0 && hover.y >= 0 && hover.x < level.width && hover.y < level.height) {
    const c = level.cells[hover.y * level.width + hover.x];
    const name = (id: string) => (id === SKY ? 'Open Sky' : (getTexture(id)?.name ?? id));
    if (c.kind === 'empty') text = `${where}${hover.x}, ${hover.y} · Empty`;
    else if (c.kind === 'wall') text = `${where}${hover.x}, ${hover.y} · Wall · ${name(c.wall)}`;
    else
      text = `${where}${hover.x}, ${hover.y} · ${c.door ? 'Door' : c.floor === OPEN ? 'Opening' : 'Floor'} · ${name(c.floor)} · floor ${c.floorHeight} · ceiling ${c.ceilingHeight} · light ${c.light}%`;
  }
  return (
    <div className="status-line" data-testid="status-line">
      {text}
    </div>
  );
}
