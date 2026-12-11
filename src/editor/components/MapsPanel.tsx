/**
 * The Maps panel (spec 1 §5): the project's maps in collapsible groups by what they are for. Campaign (by campaign
 * and episode, in play order), Horde, Arena (Deathmatch or Team) and Unsorted (no type). A map with several types is
 * in several groups; each row is the same map. Each group has its own New map, which makes a map of that kind with its
 * starter markers.
 */
import { ChevronDown, ChevronRight, Ellipsis, Flag, Gamepad2, Lock, Package, Plus, Sparkles, Users } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { mapsInOrder, newEpisode, type Episode } from '../../project/campaign';
import { MAP_TYPE_COLORS, MAP_TYPE_NAMES, MAP_TYPES, mapTypesOf, multiplayerOn, typeBadges, type MapType, type NewMapKind } from '../../project/mapTypes';
import type { Level, Project } from '../../project/types';
import type { GenMode } from '../../project/generator/rules';
import { addMapToEpisode, moveMapInEpisode, removeMapFromEpisode } from '../episodeMaps';
import { levelProblems } from '../problems';
import { store, useEditor } from '../store';
import { ContextMenu, type MenuItem } from './ContextMenu';
import { ImportPartsButton } from './ImportPartsDialog';

/** Small coloured words for a map's types (only Campaign while multiplayer is off). */
export function TypeBadges({ level, multiplayer }: { level: Pick<Level, 'modes'>; multiplayer: boolean }) {
  const list = typeBadges(level, multiplayer);
  if (!list.length) return null;
  return (
    <span className="type-badges" data-testid="map-types">
      {list.map((t) => (
        <span key={t} className="type-badge" style={{ background: MAP_TYPE_COLORS[t] }}>
          {MAP_TYPE_NAMES[t]}
        </span>
      ))}
    </span>
  );
}

/** Which groups and sub-groups are folded (kept while the editor is open). */
const folded = new Set<string>();

const rename = (id: string, name: string) =>
  store.openDialog({
    kind: 'prompt',
    title: 'Rename map',
    label: 'Map name',
    value: name,
    confirmLabel: 'Rename',
    onConfirm: (v) => {
      store.closeDialog();
      store.renameLevel(id, v);
    },
  });

/** Where a row is: in an episode (its place there), or in a plain list. */
interface RowPlace {
  episode?: Episode;
  /** The ids of the list the row is shown in, in that order: Move up and down go past the map shown next to it. */
  list?: readonly string[];
  /** The list starts with the start map, which stays first (the play-order list). */
  startFirst?: boolean;
}

function MapRow({ level, project, place, mp, onMenu }: { level: Level; project: Project; place: RowPlace; mp: boolean; onMenu: (e: { x: number; y: number }, items: MenuItem[]) => void }) {
  const levelId = useEditor((s) => s.levelId);
  const problems = levelProblems(level).filter((p) => p.severity !== 'info').length;
  const isStart = project.settings.startLevelId === level.id;
  // (Its place in the list it is shown in: Move up and down go past the map shown next to it there.)
  const shown = place.list ?? project.levels.map((l) => l.id);
  const index = shown.indexOf(level.id);
  const first = place.startFirst ? 1 : 0;
  const types = mapTypesOf(level);
  const ep = place.episode;
  const items = (): MenuItem[] => [
    { label: 'Rename…', action: () => rename(level.id, level.name) },
    { label: 'Duplicate', action: () => store.duplicateLevel(level.id) },
    { label: 'Make this the start map', disabled: isStart, action: () => store.setStartLevel(level.id) },
    { separator: true },
    ...(ep
      ? ([
          { label: 'Move up in the episode', disabled: ep.levels[0] === level.id, action: () => moveMapInEpisode(ep.id, level.id, -1) },
          { label: 'Move down in the episode', disabled: ep.levels.at(-1) === level.id, action: () => moveMapInEpisode(ep.id, level.id, 1) },
          { label: `Take out of ${ep.name} (the map stays)`, action: () => removeMapFromEpisode(ep.id, level.id) },
        ] as MenuItem[])
      : ([
          { label: 'Move up', disabled: index <= first, action: () => store.moveLevel(level.id, -1, shown) },
          { label: 'Move down', disabled: index < first || index >= shown.length - 1, action: () => store.moveLevel(level.id, 1, shown) },
        ] as MenuItem[])),
    ...project.episodes
      .filter((e) => !e.levels.includes(level.id))
      .slice(0, 8)
      .map((e) => ({ label: `Add to ${e.name}`, action: () => addMapToEpisode(e.id, level.id) })),
    { separator: true },
    ...MAP_TYPES.filter((t) => mp || t === 'campaign').map((t) => ({
      label: `${types[t] ? '✓' : '○'} ${MAP_TYPE_NAMES[t]} map`,
      action: () => store.setMapTypes(level.id, { [t]: !types[t] }),
    })),
    { separator: true },
    { label: 'Delete map…', danger: true, disabled: project.levels.length === 1, action: () => store.deleteLevel(level.id) },
  ];
  return (
    <li
      className={`map-row${level.id === levelId ? ' on' : ''}`}
      onClick={() => store.switchLevel(level.id)}
      onDoubleClick={() => rename(level.id, level.name)}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu({ x: e.clientX, y: e.clientY }, items());
      }}
      data-testid="map-row"
      data-map={level.id}
    >
      <div className="map-row-main">
        <span className="map-name">{level.name}</span>
        <span className="map-meta">
          {level.width} × {level.height}
          {isStart && (
            <span className="badge start" data-tip="The game starts on this map">
              <Flag size={10} /> Start
            </span>
          )}
          {level.generated?.locked && (
            <span className="badge" data-tip="Generated · locked: made by Pure Boomer Shooter Mode" data-testid="map-locked">
              <Lock size={10} /> Locked
            </span>
          )}
          {problems > 0 && (
            <span className="badge warn" data-tip="Problems on this map: see the Problems panel">
              {problems}
            </span>
          )}
        </span>
        <TypeBadges level={level} multiplayer={mp} />
      </div>
      <button
        className="icon-btn row-menu"
        aria-label="Map actions"
        onClick={(e) => {
          e.stopPropagation();
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          onMenu({ x: r.left, y: r.bottom + 2 }, items());
        }}
      >
        <Ellipsis size={16} />
      </button>
    </li>
  );
}

function Fold({ id, title, count, children, head, sub }: { id: string; title: ReactNode; count?: number; children: ReactNode; head?: ReactNode; sub?: boolean }) {
  const [, redraw] = useState(0);
  const open = !folded.has(id);
  const toggle = () => {
    if (open) folded.add(id);
    else folded.delete(id);
    redraw((n) => n + 1);
  };
  return (
    <div className={sub ? 'map-sub' : 'map-group'} data-testid={`map-group-${id}`}>
      <button className={sub ? 'map-sub-head' : 'map-group-head'} aria-expanded={open} data-testid={`map-group-${id}-head`} onClick={toggle}>
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        <span className="grow">{title}</span>
        {count !== undefined && <span className="count">{count}</span>}
      </button>
      {open && head}
      {open && children}
    </div>
  );
}

const newMap = (mapKind: NewMapKind, episode?: string) => store.openDialog({ kind: 'new-map', mapKind, ...(episode ? { episode } : {}) });

function NewMapButton({ kind, testId, label = 'New map', episode }: { kind: NewMapKind; testId: string; label?: string; episode?: string }) {
  return (
    <button className="btn btn-small map-group-new" data-testid={testId} onClick={() => newMap(kind, episode)}>
      <Plus size={13} /> {label}
    </button>
  );
}

/** Generate a map (the built-in generator: GenerateDialog), pre-set to a section's mode. */
function GenerateButton({ mode, testId, label = 'Generate', episode }: { mode?: GenMode; testId: string; label?: string; episode?: string }) {
  return (
    <button
      className="btn btn-small map-group-new"
      data-testid={testId}
      data-tip="Make a whole map from a theme, a mode and a few choices."
      onClick={() => store.openDialog({ kind: 'generate', ...(mode ? { mode } : {}), ...(episode ? { episode } : {}) })}
    >
      <Sparkles size={13} /> {label}
    </button>
  );
}

export function MapsPanel() {
  const project = useEditor((s) => s.project);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  if (!project) return null;
  const mp = multiplayerOn(project);
  const byId = new Map(project.levels.map((l) => [l.id, l]));
  const types = new Map(project.levels.map((l) => [l.id, mapTypesOf(l)]));
  const is = (l: Level, t: MapType) => types.get(l.id)![t];
  const onMenu = (at: { x: number; y: number }, items: MenuItem[]) => setMenu({ ...at, items });
  const row = (l: Level, place: RowPlace = {}, key = l.id) => <MapRow key={key} level={l} project={project} place={place} mp={mp} onMenu={onMenu} />;
  const list = (levels: Level[], place: RowPlace = {}) => {
    const ids = levels.map((l) => l.id);
    return (
      <ul className="map-list" data-testid="map-list">
        {levels.map((l, i) => row(l, { ...place, list: ids }, `${l.id}:${i}`))}
      </ul>
    );
  };

  // Campaign: each campaign's episodes, then episodes in no campaign, then Campaign maps in no episode.
  const inEpisode = new Set(project.episodes.flatMap((e) => e.levels));
  const looseCampaign = project.levels.filter((l) => is(l, 'campaign') && !inEpisode.has(l.id));
  const campaignCount = project.levels.filter((l) => is(l, 'campaign') || inEpisode.has(l.id)).length;
  const epInCampaign = new Set(project.campaigns.flatMap((c) => c.episodes));
  const episodeBlock = (e: Episode, key: string) => (
    <Fold key={key} id={`ep:${key}`} sub title={e.name} count={e.levels.length}>
      {list(
        e.levels.map((id) => byId.get(id)).filter((l): l is Level => !!l),
        { episode: e },
      )}
      <div className="btn-row map-group-new">
        <NewMapButton kind="campaign" episode={e.id} testId={`add-map-episode-${e.id}`} label="New map in this episode" />
        <AddExisting project={project} episode={e} />
      </div>
    </Fold>
  );
  const ordered = project.episodes.length ? looseCampaign : mapsInOrder(project).map((id) => byId.get(id)!);
  const horde = project.levels.filter((l) => is(l, 'horde'));
  const arena = project.levels.filter((l) => is(l, 'deathmatch') || is(l, 'team'));
  const unsorted = project.levels.filter((l) => MAP_TYPES.every((t) => !is(l, t)) && !inEpisode.has(l.id));
  const offNote = !mp && (
    <p className="panel-note" data-testid="map-group-mp-off">
      Multiplayer is off, so these maps are not in the game now. They are kept.{' '}
      <button className="link-btn" onClick={() => store.openDialog({ kind: 'game-settings', tab: 'multiplayer' })}>
        Turn it on
      </button>
    </p>
  );

  return (
    <div className="maps-panel">
      <div className="btn-row map-generate-top">
        <GenerateButton testId="generate-map" label="Generate map" />
        <button className="btn btn-small" data-testid="generate-campaign" title="A whole campaign of 1 to 100 playable maps in order (gameplay only: add your own story afterwards)" onClick={() => store.openDialog({ kind: 'campaign-gen' })}>
          <Sparkles size={13} /> Generate campaign
        </button>
        <button
          className="btn btn-small"
          data-testid="generate-pack"
          title="A whole game at once: a campaign, horde maps and arenas in one world, with music"
          onClick={() => store.openDialog({ kind: 'pack-gen' })}
        >
          <Package size={13} /> Generate game pack
        </button>
      </div>
      <Fold id="campaign" title="Campaign" count={campaignCount}>
        {project.campaigns.map((c) => (
          <Fold key={c.id} id={`cmp:${c.id}`} sub title={<b>{c.name}</b>} count={c.episodes.length}>
            {c.episodes
              .map((id) => project.episodes.find((e) => e.id === id))
              .filter((e): e is Episode => !!e)
              .map((e) => episodeBlock(e, `${c.id}:${e.id}`))}
            <button className="btn btn-small map-group-new" data-testid={`episode-new-in-${c.id}`} onClick={() => newEpisodeIn(project, c.id)}>
              <Plus size={13} /> New episode
            </button>
            {(project.campaignPlans ?? []).filter((r) => r.campaignId === c.id).map((r) => (
              <button key={r.id} className="btn btn-small map-group-new" data-testid={`campaign-plan-${c.id}`} data-tip="The generated campaign's plan: change missions and build again." onClick={() => store.openDialog({ kind: 'campaign-gen', record: r.id })}>
                <Sparkles size={13} /> Campaign plan
              </button>
            ))}
          </Fold>
        ))}
        {project.episodes.filter((e) => !epInCampaign.has(e.id)).map((e) => episodeBlock(e, e.id))}
        {project.episodes.length > 0 && looseCampaign.length > 0 && <p className="panel-note map-sub-note">Not in an episode yet:</p>}
        {!project.episodes.length && ordered.length > 1 && <p className="panel-note map-sub-note">Every map in order (the start map first):</p>}
        {list(ordered, { startFirst: !project.episodes.length && ordered[0]?.id === project.settings.startLevelId })}
        <div className="btn-row map-group-new">
          <NewMapButton kind="campaign" testId="add-map" />
          <GenerateButton mode="campaign" testId="generate-map-campaign" />
          {project.campaigns.length === 0 && (
            <button className="btn btn-small" data-testid="episode-new-in-none" onClick={() => newEpisodeIn(project, null)}>
              <Plus size={13} /> New episode
            </button>
          )}
        </div>
      </Fold>
      <Fold id="horde" title={<>Horde {!mp && <Users size={11} />}</>} count={horde.length}>
        {offNote}
        {list(horde)}
        <div className="btn-row map-group-new">
          <NewMapButton kind="horde" testId="add-map-horde" />
          <GenerateButton mode="horde" testId="generate-map-horde" />
        </div>
      </Fold>
      <Fold id="arena" title={<>Arena {!mp && <Gamepad2 size={11} />}</>} count={arena.length}>
        {offNote}
        {list(arena)}
        <div className="btn-row map-group-new">
          <NewMapButton kind="arena" testId="add-map-arena" />
          <GenerateButton mode="deathmatch" testId="generate-map-arena" />
        </div>
      </Fold>
      <Fold id="unsorted" title="Unsorted" count={unsorted.length}>
        {unsorted.length === 0 && <p className="panel-note">Maps with no type show here.</p>}
        {list(unsorted)}
        <NewMapButton kind="none" testId="add-map-unsorted" />
      </Fold>
      <ImportPartsButton testId="import-maps" />
      <p className="panel-note">
        Double-click a map to rename it. Right-click for more: what it is for, and putting it in an episode. Episode details are in the Episodes &amp; campaigns
        tab.
      </p>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
    </div>
  );
}

/** "Add a map" for an episode: a menu of the maps not in it yet. */
function AddExisting({ project, episode }: { project: Project; episode: Episode }) {
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const left = project.levels.filter((l) => !episode.levels.includes(l.id));
  if (!left.length) return null;
  return (
    <>
      <button
        className="btn btn-small"
        data-testid={`add-existing-${episode.id}`}
        onClick={(e) => {
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          setMenu({ x: r.left, y: r.bottom + 2 });
        }}
      >
        <Plus size={13} /> Add a map
      </button>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          items={left.map((l) => ({ label: l.name, action: () => addMapToEpisode(episode.id, l.id) }))}
          onClose={() => setMenu(null)}
        />
      )}
    </>
  );
}

/** A new episode, in a campaign (last) or in none, opened to fill in. */
function newEpisodeIn(project: Project, campaignId: string | null): void {
  const taken = project.episodes.map((e) => e.name);
  let name = `Episode ${project.episodes.length + 1}`;
  for (let i = 2; taken.includes(name); i++) name = `Episode ${project.episodes.length + i}`;
  const ep = newEpisode(name);
  const ok = store.edit('New episode', (p) => ({
    ...p,
    episodes: [...p.episodes, ep],
    campaigns: campaignId ? p.campaigns.map((c) => (c.id === campaignId ? { ...c, episodes: [...c.episodes, ep.id] } : c)) : p.campaigns,
  }));
  if (ok) store.openDialog({ kind: 'episode', id: ep.id });
}
