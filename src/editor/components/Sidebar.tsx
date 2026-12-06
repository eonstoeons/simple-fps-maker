/** Left sidebar: maps, textures, enemies, weapons, objects, decorations and the project's own pixel art. */
import {
  BrickWall,
  Box,
  ChevronLeft,
  BookOpen,
  Ellipsis,
  Flag,
  Layers,
  Flower,
  ImageUp,
  Library,
  Map as MapIcon,
  Paintbrush,
  Plus,
  Skull,
  SlidersHorizontal,
  Star,
  Swords,
  Users,
  Zap,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { BUILTIN_DECORATIONS, BUILTIN_TEXTURES, OPEN_TEXTURE, SKY_TEXTURE, getTexture } from '../../assets/builtin';
import { ArtThumb } from './ArtThumb';
import { favouritesFirst, noteRecent, useCollections, useFavourites, useRecent } from '../favourites';
import { BOWS, CROSSBOWS, isArchery } from '../../project/rules';
import { CloseNote, FilterBar, libraryMatcher, packsOf, useCollectionItems, useLibraryFilter } from './LibraryFilter';
import { thingSearchItem, type SearchItem } from '../search';
import { LibraryPanel, importPicture, openMaker } from './LibraryPanel';
import { setTextureDrag, TEXTURE_DRAG_TYPE } from '../map/MapCanvas';
import { levelProblems } from '../problems';
import { store, useEditor } from '../store';
import type { SidebarTab, ToolId } from '../types';
import { ContextMenu, type MenuItem } from './ContextMenu';
import { CeilingIcon, FloorIcon } from './icons';
import { TextureThumb, useProjectTextures, type TextureItem } from './TexturePicker';
import { SpriteThumb } from './SpriteThumb';
import { MARKER_COLORS, PLACEABLE, isMarker } from '../../project/things';
import type { ThingType } from '../../project/types';
import { SIGN_TEMPLATES } from '../../project/story';
import { SignPreview } from './storyControls';
import { StoryPanel } from './StoryPanel';
import { CampaignsPanel } from './CampaignDialogs';
import { ImportPartsButton } from './ImportPartsDialog';

interface TabInfo {
  id: SidebarTab;
  /** The panel's title. */
  label: string;
  /** The word under the icon. */
  short: string;
  /** A tooltip, where the word alone does not say enough. */
  tip?: string;
  icon: ReactNode;
}

const TABS: TabInfo[] = [
  { id: 'maps', label: 'Maps', short: 'Maps', icon: <MapIcon size={17} /> },
  { id: 'walls', label: 'Textures', short: 'Textures', tip: 'Walls, doors and stair steps', icon: <BrickWall size={17} /> },
  { id: 'floors', label: 'Floors', short: 'Floors', icon: <FloorIcon size={17} /> },
  { id: 'ceilings', label: 'Ceilings', short: 'Ceilings', icon: <CeilingIcon size={17} /> },
  { id: 'enemies', label: 'Enemies', short: 'Enemies', icon: <Skull size={17} /> },
  { id: 'weapons', label: 'Weapons', short: 'Weapons', icon: <Swords size={17} /> },
  { id: 'objects', label: 'Objects', short: 'Objects', icon: <Box size={17} /> },
  { id: 'powerups', label: 'Power-ups', short: 'Power-ups', icon: <Zap size={17} /> },
  { id: 'decorations', label: 'Decorations', short: 'Decorations', icon: <Flower size={17} /> },
  { id: 'story', label: 'Story', short: 'Story', tip: 'Events, dialogues, documents, signs and computers', icon: <BookOpen size={17} /> },
  { id: 'campaigns', label: 'Episodes & campaigns', short: 'Episodes', tip: 'Episodes & campaigns', icon: <Layers size={17} /> },
  { id: 'multiplayer', label: 'Multiplayer', short: 'Multiplayer', icon: <Users size={17} /> },
  { id: 'library', label: 'My files', short: 'My files', tip: 'Your own pictures and sounds', icon: <Library size={17} /> },
];

export function Sidebar() {
  const tab = useEditor((s) => s.panels.sidebarTab);
  const open = useEditor((s) => s.panels.left);
  const advanced = useEditor((s) => !!s.project?.settings.multiplayer.enabled);
  // Small screens show the icons only, so the tooltip names the tab.
  const compact = useEditor((s) => s.compact);
  const info = TABS.find((t) => t.id === tab)!;
  const basics = useEditor((s) => s.settings.basics);
  // The Multiplayer tab is there in Advanced mode only; "just the basics" hides it and Episodes.
  const tabs = TABS.filter((t) => (t.id !== 'multiplayer' || (advanced && !basics)) && (t.id !== 'campaigns' || !basics || tab === 'campaigns'));
  return (
    <aside className={`sidebar${open ? '' : ' collapsed'}`} data-testid="sidebar">
      <div className="side-rail" role="tablist" aria-label="Library">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id && open}
            className={`rail-btn${tab === t.id && open ? ' on' : ''}`}
            aria-label={t.label}
            data-tip={t.tip ?? (compact ? t.label : undefined)}
            data-tip-side="right"
            data-testid={`tab-${t.id}`}
            onClick={() => (tab === t.id && open ? store.setPanels({ left: false }) : store.setSidebarTab(t.id))}
          >
            {t.icon}
            <span className="rail-label">{t.short}</span>
          </button>
        ))}
      </div>
      {open && (
        <div className="side-panel">
          <div className="panel-head">
            <h2>{info.label}</h2>
            <button className="icon-btn" data-tip="Hide panel" onClick={() => store.setPanels({ left: false })}>
              <ChevronLeft size={16} />
            </button>
          </div>
          <div className="panel-body">
            {tab === 'maps' && <MapsPanel />}
            {(tab === 'walls' || tab === 'floors' || tab === 'ceilings') && <TexturesPanel key={tab} tab={tab} />}
            {tab === 'enemies' && (
              <ThingGrid
                tab="enemies"
                intro="Click an enemy, then click open floor to place it, or drag it onto a room. Enemies face the player start at first; turn them in the Properties panel."
              >
                <p className="panel-note">
                  Their health, damage, speed and more are in{' '}
                  <button className="link-btn" onClick={() => store.openDialog({ kind: 'game-settings', tab: 'enemies' })}>
                    Game settings
                  </button>
                  . Select a placed enemy to give just that one its own numbers.
                </p>
              </ThingGrid>
            )}
            {tab === 'weapons' && (
              <ThingGrid tab="weapons" intro="Click a weapon, then click open floor to place it, or drag it onto a room.">
                <p className="panel-note">
                  Damage, fire rate, magazines and which weapons players start with are in{' '}
                  <button className="link-btn" onClick={() => store.openDialog({ kind: 'game-settings', tab: 'weapons' })}>
                    Game settings
                  </button>
                  .
                </p>
              </ThingGrid>
            )}
            {tab === 'multiplayer' && (
              <ThingGrid
                search={false}
                tab="multiplayer"
                intro="Where players start in each multiplayer mode, and where horde enemies come in. Click one, then click open floor. They are not seen in the game."
              >
                <p className="panel-note">
                  Co-op players start at the Player Start and the Co-op starts. With no deathmatch or team starts, the game spreads players over the map itself.
                  Choose which modes a map can be played in (Map properties) and which modes each object appears in (select it).{' '}
                  <button className="link-btn" data-testid="mp-settings-link" onClick={() => store.openDialog({ kind: 'game-settings', tab: 'multiplayer' })}>
                    Multiplayer settings
                  </button>
                </p>
              </ThingGrid>
            )}
            {tab === 'objects' && (
              <ThingGrid
                tab="objects"
                intro="Click an object, then click the map to place it, or drag it onto a room. Switches and buttons go beside a wall; select one to link it to doors and lifts. A teleporter needs a teleport destination."
              />
            )}
            {tab === 'powerups' && (
              <ThingGrid
                tab="powerups"
                intro="Click a power-up, then click open floor to place it, or drag it onto a room. The player picks it up by walking over it."
              >
                <p className="panel-note">
                  How long each lasts and how strong it is are in{' '}
                  <button className="link-btn" data-testid="powerups-settings" onClick={() => store.openDialog({ kind: 'game-settings', tab: 'powerups' })}>
                    Game settings → Power-ups
                  </button>
                  .
                </p>
              </ThingGrid>
            )}
            {tab === 'decorations' && <DecorationsPanel />}
            {tab === 'story' && (
              <StoryPanel
                objects={
                  <ThingGrid
                    tab="story"
                    title="Story objects"
                    intro="Signs, notes, computers, people and artifacts. Click one, then click the map. Wall signs and wall computers go beside a wall, like switches."
                  />
                }
              />
            )}
            {tab === 'campaigns' && <CampaignsPanel />}
            {tab === 'library' && <LibraryPanel />}
          </div>
        </div>
      )}
    </aside>
  );
}

// ---------------------------------------------------------------- maps

function MapsPanel() {
  const project = useEditor((s) => s.project);
  const levelId = useEditor((s) => s.levelId);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  if (!project) return null;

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

  const itemsFor = (id: string, name: string, index: number): MenuItem[] => [
    { label: 'Rename…', action: () => rename(id, name) },
    { label: 'Duplicate', action: () => store.duplicateLevel(id) },
    { label: 'Make this the start map', disabled: project.settings.startLevelId === id, action: () => store.setStartLevel(id) },
    { separator: true },
    { label: 'Move up', disabled: index === 0, action: () => store.moveLevel(id, -1) },
    { label: 'Move down', disabled: index === project.levels.length - 1, action: () => store.moveLevel(id, 1) },
    { separator: true },
    { label: 'Delete map…', danger: true, disabled: project.levels.length === 1, action: () => store.deleteLevel(id) },
  ];

  return (
    <div className="maps-panel">
      <ul className="map-list" data-testid="map-list">
        {project.levels.map((l, i) => {
          const problems = levelProblems(l).filter((p) => p.severity !== 'info').length;
          const isStart = project.settings.startLevelId === l.id;
          return (
            <li
              key={l.id}
              className={`map-row${l.id === levelId ? ' on' : ''}`}
              onClick={() => store.switchLevel(l.id)}
              onDoubleClick={() => rename(l.id, l.name)}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu({ x: e.clientX, y: e.clientY, items: itemsFor(l.id, l.name, i) });
              }}
              data-testid="map-row"
            >
              <div className="map-row-main">
                <span className="map-name">{l.name}</span>
                <span className="map-meta">
                  {l.width} × {l.height}
                  {isStart && (
                    <span className="badge start" data-tip="The game starts on this map">
                      <Flag size={10} /> Start
                    </span>
                  )}
                  {problems > 0 && (
                    <span className="badge warn" data-tip="Problems on this map: see the Problems panel">
                      {problems}
                    </span>
                  )}
                </span>
              </div>
              <button
                className="icon-btn row-menu"
                aria-label="Map actions"
                onClick={(e) => {
                  e.stopPropagation();
                  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                  setMenu({ x: r.left, y: r.bottom + 2, items: itemsFor(l.id, l.name, i) });
                }}
              >
                <Ellipsis size={16} />
              </button>
            </li>
          );
        })}
      </ul>
      <button className="btn btn-block" data-testid="add-map" onClick={() => store.openDialog({ kind: 'new-map' })}>
        <Plus size={15} /> Add map
      </button>
      <ImportPartsButton label="Bring in maps from another project…" testId="import-maps" />
      <p className="panel-note">Double-click a map to rename it. Right-click for more. Put maps in order for your game in the Episodes &amp; campaigns tab.</p>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
    </div>
  );
}

const tabCategory = (tab: 'walls' | 'floors' | 'ceilings') => (tab === 'walls' ? 'wall' : tab === 'floors' ? 'floor' : 'ceiling');

// ---------------------------------------------------------------- textures

const INTROS = {
  walls:
    'Click a wall to paint with it. Drag one onto a room to repaint all of its walls. Right-click one to make it a favourite, put it in a collection, or make an adjusted copy.',
  floors: 'Click a floor to paint with it. Drag one onto a room to repaint its whole floor. Opening cuts a hole down to the floor below.',
  ceilings: "Click a ceiling to paint with it. Open Sky shows the level's sky above. Drag one onto a room to repaint its ceiling.",
};

/** Walls, Floors or Ceilings: a search box, the built-in textures (favourites first), then the project's own. */
function TexturesPanel({ tab }: { tab: 'walls' | 'floors' | 'ceilings' }) {
  const [filter, setFilter] = useLibraryFilter();
  const favs = useFavourites();
  const collections = useCollections();
  const own = useProjectTextures();
  const category = tab === 'walls' ? 'wall' : tab === 'floors' ? 'floor' : 'ceiling';
  const mine = useProjectTextures(category);
  const recent = useRecent();
  const q = filter.q;
  const of = (c: string) => BUILTIN_TEXTURES.filter((t) => t.category === c);
  const lists: { title?: string; items: readonly TextureItem[]; slot: 'wall' | 'floor' | 'ceiling' | 'door' | 'step'; tool: ToolId }[] =
    tab === 'walls'
      ? [
          { items: of('wall'), slot: 'wall', tool: 'wall' },
          // Any of the project's own textures can be a door too.
          { title: 'Doors', items: [...of('door'), ...own], slot: 'door', tool: 'door' },
          { title: 'Stair steps', items: of('trim'), slot: 'step', tool: 'stairs' },
        ]
      : tab === 'floors'
        ? [{ items: [...of('floor'), OPEN_TEXTURE], slot: 'floor', tool: 'floor' }]
        : [{ items: [SKY_TEXTURE, ...of('ceiling')], slot: 'ceiling', tool: 'ceiling' }];
  // One search over everything in the tab, so "closest matches" are judged together.
  const { test, close } = libraryMatcher(filter, favs, collections, [...lists.flatMap((l) => l.items), ...mine]);
  const sections = lists.map((l) => ({ ...l, items: favouritesFirst(l.items.filter(test), favs) }));
  const found = sections.reduce((n, s) => n + s.items.length, 0);
  return (
    <>
      <p className="panel-note">{INTROS[tab]}</p>
      <FilterBar
        value={filter}
        onChange={setFilter}
        testId="tex"
        label="textures"
        packs={packsOf(BUILTIN_TEXTURES.filter((t) => t.category === tabCategory(tab)))}
      />
      {!q && !filter.show && !filter.pack && (
        <RecentRow
          ids={recent.filter((id) => BUILTIN_TEXTURES.some((t) => t.id === id && t.category === tabCategory(tab)) || own.some((t) => t.id === id))}
          kind="texture"
          onPick={(id) => {
            const slot = tab === 'walls' ? 'wall' : tab === 'floors' ? 'floor' : 'ceiling';
            store.setBrush({ [slot]: id });
            store.setTool(slot);
            store.closeOverlays();
          }}
        />
      )}
      {(q || filter.show || filter.pack) && found === 0 && (
        <p className="panel-note side-empty">{filter.show ? 'Nothing here matches.' : 'No built-in textures with that name.'}</p>
      )}
      {close && <CloseNote testId="tex" />}
      {sections.map(
        (s) =>
          s.items.length > 0 && (
            <div key={s.slot}>
              {s.title && <h3 className="sub-head">{s.title}</h3>}
              <TextureGrid items={s.items} slot={s.slot} tool={s.tool} />
            </div>
          ),
      )}
      <MyTextures category={category} items={mine.filter(test)} />
    </>
  );
}

function TextureGrid({
  items,
  slot,
  tool,
  mine,
}: {
  items: TextureItem[];
  slot: 'wall' | 'floor' | 'ceiling' | 'door' | 'step';
  tool: ToolId;
  /** The project's own textures: double-click edits them. */
  mine?: boolean;
}) {
  const current = useEditor((s) => s.brush[slot]);
  const favs = useFavourites();
  const collectionItems = useCollectionItems();
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const dragUse = slot === 'wall' || slot === 'floor' || slot === 'ceiling' ? slot : null;
  const special = (id: string) => id === SKY_TEXTURE.id || id === OPEN_TEXTURE.id;
  const itemsFor = (t: TextureItem): MenuItem[] => {
    const own = store.getState().project?.assets.find((a) => a.id === t.id);
    return [
      ...(own
        ? [
            {
              label: 'Edit…',
              action: () => (own.adjust ? store.openDialog({ kind: 'adjust-texture', assetId: own.id }) : openMaker({ art: 'texture', assetId: own.id })),
            },
          ]
        : []),
      ...collectionItems(t.id),
      { separator: true },
      { label: 'Make an adjusted copy…', action: () => store.openDialog({ kind: 'adjust-texture', from: t.id }) },
    ];
  };
  return (
    <>
      <div className="tex-grid" data-testid={`tex-grid-${slot}`}>
        {items.map((t) => (
          <button
            key={t.id}
            onContextMenu={(e) => {
              if (special(t.id)) return;
              e.preventDefault();
              setMenu({ x: e.clientX, y: e.clientY, items: itemsFor(t) });
            }}
            className={`tex-card${current === t.id ? ' on' : ''}${favs.has(t.id) ? ' fav' : ''}`}
            data-testid={slot === 'door' && !getTexture(t.id) ? `door-tex-${t.id}` : `tex-${t.id}`}
            data-tip={dragUse ? `${t.name}: click to paint, or drag onto the map` : t.name}
            data-tip-pic={special(t.id) ? undefined : `tex:${t.id}`}
            data-tip-side="right"
            draggable={!!dragUse}
            onDragStart={(e) => {
              if (!dragUse) return;
              e.dataTransfer.setData(TEXTURE_DRAG_TYPE, JSON.stringify({ use: dragUse, id: t.id }));
              e.dataTransfer.effectAllowed = 'copy';
              setTextureDrag({ use: dragUse, id: t.id });
            }}
            onDragEnd={() => setTextureDrag(null)}
            onDoubleClick={
              mine
                ? () =>
                    store.getState().project?.assets.find((a) => a.id === t.id)?.adjust
                      ? store.openDialog({ kind: 'adjust-texture', assetId: t.id })
                      : openMaker({ art: 'texture', assetId: t.id })
                : undefined
            }
            onClick={() => {
              store.setBrush({ [slot]: t.id });
              store.setTool(tool);
              store.closeOverlays();
              noteRecent(t.id);
            }}
          >
            <TextureThumb id={t.id} size={64} />
            <span className="tex-card-name">{t.name}</span>
            {favs.has(t.id) && (
              <span className="fav-star" aria-label="Favourite" data-testid={`fav-${t.id}`}>
                <Star size={11} fill="currentColor" />
              </span>
            )}
          </button>
        ))}
      </div>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
    </>
  );
}

// ---------------------------------------------------------------- weapons and objects

/** A start or horde entry marker's picture: its colour, and the way it faces. */
function MarkerPic({ type }: { type: ThingType }) {
  const color = MARKER_COLORS[type as keyof typeof MARKER_COLORS] ?? '#ffffff';
  const horde = type === 'horde_spawn';
  return (
    <svg width={64} height={64} viewBox="0 0 64 64" aria-hidden>
      <circle
        cx={32}
        cy={32}
        r={22}
        fill={horde ? 'none' : color}
        fillOpacity={0.85}
        stroke={color}
        strokeWidth={horde ? 4 : 3}
        strokeDasharray={horde ? '6 5' : undefined}
      />
      {horde ? (
        <text x={32} y={39} textAnchor="middle" fontSize={20} fill={color}>
          ☠
        </text>
      ) : (
        <path d="M22 32h16M32 24l9 8-9 8" stroke="#111" strokeWidth={4} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      )}
    </svg>
  );
}

const TAB_NAMES = { weapons: 'weapons', objects: 'objects', powerups: 'power-ups', enemies: 'enemies', story: 'story objects', multiplayer: 'markers' };

/** What the search looks at for each placeable thing (made once, so results can be remembered). */
const THING_SEARCH = new Map(PLACEABLE.map((t) => [t.type, thingSearchItem(t)]));

function ThingGrid({
  tab,
  intro,
  title,
  search = true,
  children,
}: {
  tab: 'weapons' | 'objects' | 'powerups' | 'enemies' | 'story' | 'multiplayer';
  intro: string;
  /** A heading above the list (when the tab holds more than this list). */
  title?: string;
  /** Show a search box above the list. */
  search?: boolean;
  children?: ReactNode;
}) {
  const current = useEditor((s) => s.brush.thing);
  const tool = useEditor((s) => s.tool);
  const [filter, setFilter] = useLibraryFilter();
  const favs = useFavourites();
  const collections = useCollections();
  const all = PLACEABLE.filter((t) => t.tab === tab);
  const { test, close } = libraryMatcher(
    filter,
    favs,
    collections,
    all.map((t) => THING_SEARCH.get(t.type)!),
  );
  const list = all.filter((t) => test(THING_SEARCH.get(t.type)!));
  const card = (t: (typeof PLACEABLE)[number]) => (
    <button
      key={t.type}
      className={`thing-card${current === t.type && tool === 'thing' ? ' on' : ''}`}
      data-testid={`thing-${t.type}`}
      data-tip={`${t.name}: click, then click the map. Or drag it onto the map.`}
      data-tip-pic={t.sprite ? `sprite:${t.sprite}` : undefined}
      data-tip-side="right"
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(TEXTURE_DRAG_TYPE, JSON.stringify({ use: 'thing', id: t.type }));
        e.dataTransfer.effectAllowed = 'copy';
        setTextureDrag({ use: 'thing', id: t.type });
      }}
      onDragEnd={() => setTextureDrag(null)}
      onClick={() => {
        store.setBrush({ thing: t.type as Exclude<ThingType, 'player_start'> });
        store.setTool('thing');
        store.closeOverlays();
      }}
    >
      <span className="thing-card-pic">
        {t.sprite ? (
          <SpriteThumb id={t.sprite} size={64} />
        ) : isMarker(t.type) ? (
          <MarkerPic type={t.type} />
        ) : (
          <SignPreview style={SIGN_TEMPLATES[0].style} post={t.type === 'sign_post'} image={null} width={64} />
        )}
      </span>
      <span className="thing-card-text">
        <span className="thing-card-name">{t.name}</span>
        <span className="thing-card-hint">{t.hint}</span>
      </span>
    </button>
  );
  const groups = THING_GROUPS[tab];
  return (
    <>
      {title && <h3 className="sub-head">{title}</h3>}
      <p className="panel-note">{intro}</p>
      {search && <FilterBar value={filter} onChange={setFilter} testId={`things-${tab}`} label={TAB_NAMES[tab]} showChoice={false} />}
      {close && <CloseNote testId={`things-${tab}`} />}
      {!list.length && (
        <p className="panel-note side-empty" data-testid={`things-${tab}-none`}>
          Nothing here matches.
        </p>
      )}
      <div className="thing-grid" data-testid={`thing-grid-${tab}`}>
        {groups
          ? groups.map((g) => {
              const cards = list.filter(g.has);
              return cards.length
                ? [
                    <h3 key={`h-${g.id}`} className="sub-head thing-group">
                      {g.name}
                    </h3>,
                    ...cards.map(card),
                  ]
                : [];
            })
          : list.map(card)}
      </div>
      {children}
    </>
  );
}

/** Long object lists, in groups. */
const THING_GROUPS: Partial<Record<string, { id: string; name: string; has: (t: (typeof PLACEABLE)[number]) => boolean }[]>> = {
  weapons: [
    { id: 'guns', name: 'Guns and close combat', has: (t) => !!t.weapon && !isArchery(t.weapon) },
    { id: 'bows', name: 'Bows (hold to draw, let go to shoot)', has: (t) => !!t.weapon && BOWS.includes(t.weapon) },
    { id: 'crossbows', name: 'Crossbows', has: (t) => !!t.weapon && CROSSBOWS.includes(t.weapon) },
  ],
};

/** "Recently used": the last textures or decorations picked, for this list. */
function RecentRow({ ids, kind, onPick }: { ids: readonly string[]; kind: 'texture' | 'sprite'; onPick: (id: string) => void }) {
  if (!ids.length) return null;
  return (
    <div className="lib-recent" data-testid={`recent-${kind}`}>
      <h3 className="sub-head">Recently used</h3>
      <div className="lib-recent-row">
        {ids.slice(0, 8).map((id) => (
          <button key={id} className="lib-recent-item" data-testid={`recent-${id}`} data-tip="Recently used: click to use it again" onClick={() => onPick(id)}>
            {kind === 'texture' ? <TextureThumb id={id} size={36} /> : <SpriteThumb id={id} size={36} />}
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- the project's own pixel art

/** The project's textures for one use (those the search finds), under the built-in ones. */
function MyTextures({ category, items }: { category: 'wall' | 'floor' | 'ceiling'; items: TextureItem[] }) {
  const slot = category;
  return (
    <>
      <h3 className="sub-head">Your {category === 'wall' ? 'wall' : category} textures</h3>
      {items.length > 0 && <TextureGrid items={items} slot={slot} tool={category} mine />}
      <div className="btn-row">
        <button className="btn btn-small" data-testid={`draw-texture-${category}`} onClick={() => openMaker({ art: 'texture', category })}>
          <Paintbrush size={14} /> Draw one
        </button>
        <button className="btn btn-small" data-testid={`import-texture-${category}`} onClick={() => importPicture('texture', category)}>
          <ImageUp size={14} /> From a picture
        </button>
      </div>
      <button
        className="btn btn-small btn-block"
        data-testid={`adjust-texture-${category}`}
        data-tip="A copy of any texture with other colours, turned, shifted or bigger"
        onClick={() => store.openDialog({ kind: 'adjust-texture', from: store.getState().brush[category] })}
      >
        <SlidersHorizontal size={14} /> Adjust a texture…
      </button>
    </>
  );
}

function DecorationsPanel() {
  const assets = useEditor((s) => s.project?.assets);
  const brush = useEditor((s) => s.brush);
  const tool = useEditor((s) => s.tool);
  const favs = useFavourites();
  const collections = useCollections();
  const collectionItems = useCollectionItems();
  const [filter, setFilter] = useLibraryFilter();
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const q = filter.q;
  const own = (assets ?? []).filter((a) => a.kind === 'sprite');
  const { test, close } = libraryMatcher<SearchItem & { id: string }>(filter, favs, collections, [...BUILTIN_DECORATIONS, ...own]);
  const sprites = own.filter(test);
  const builtins = favouritesFirst(BUILTIN_DECORATIONS.filter(test), favs);
  const recent = useRecent();
  const pick = (art: string) => {
    store.setBrush({ thing: 'decoration', art });
    store.setTool('thing');
    store.closeOverlays();
    noteRecent(art);
  };
  const on = (art: string) => tool === 'thing' && brush.thing === 'decoration' && brush.art === art;
  return (
    <>
      <p className="panel-note">
        Click a decoration, then click open floor to place it. Select a placed one to change its size or whether players can walk through it. Right-click one to
        make it a favourite or put it in a collection.
      </p>
      <FilterBar value={filter} onChange={setFilter} testId="deco" label="decorations" packs={packsOf(BUILTIN_DECORATIONS)} />
      {!q && !filter.show && !filter.pack && (
        <RecentRow ids={recent.filter((id) => BUILTIN_DECORATIONS.some((d) => d.id === id) || sprites.some((a) => a.id === id))} kind="sprite" onPick={pick} />
      )}
      {close && <CloseNote testId="deco" />}
      {(q || filter.show || filter.pack) && !builtins.length && (
        <p className="panel-note side-empty" data-testid="deco-none">
          No built-in decorations match.
        </p>
      )}
      {builtins.length > 0 && (
        <div className="tex-grid" data-testid="deco-builtin-grid">
          {builtins.map((d) => (
            <button
              key={d.id}
              className={`tex-card${on(d.id) ? ' on' : ''}${favs.has(d.id) ? ' fav' : ''}`}
              data-testid={`deco-${d.id}`}
              data-tip={`${d.name}${d.solid ? '' : ' (players walk through it)'}: click, then click the map`}
              data-tip-pic={`sprite:${d.id}`}
              data-tip-side="right"
              onClick={() => pick(d.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu({ x: e.clientX, y: e.clientY, items: collectionItems(d.id) });
              }}
            >
              <span className="tex-thumb deco-thumb">
                <SpriteThumb id={d.id} size={64} />
              </span>
              <span className="tex-card-name">{d.name}</span>
              {favs.has(d.id) && (
                <span className="fav-star" aria-label="Favourite" data-testid={`fav-${d.id}`}>
                  <Star size={11} fill="currentColor" />
                </span>
              )}
            </button>
          ))}
        </div>
      )}
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
      <h3 className="sub-head">Your sprites</h3>
      {sprites.length === 0 && (
        <p className="panel-note side-empty" data-testid="deco-empty">
          {q || filter.show ? 'None of your sprites matches.' : 'You have no sprites yet. Draw one, or turn a picture from your computer into one.'}
        </p>
      )}
      <div className="tex-grid" data-testid="deco-grid">
        {sprites.map((a) => (
          <button
            key={a.id}
            className={`tex-card${tool === 'thing' && brush.thing === 'decoration' && brush.art === a.id ? ' on' : ''}`}
            data-testid={`deco-${a.id}`}
            data-tip={`${a.name}: click, then click the map`}
            data-tip-pic={`art:${a.id}`}
            data-tip-side="right"
            onClick={() => {
              store.setBrush({ thing: 'decoration', art: a.id });
              store.setTool('thing');
              store.closeOverlays();
            }}
          >
            <span className="tex-thumb deco-thumb">
              <ArtThumb id={a.id} size={64} />
            </span>
            <span className="tex-card-name">{a.name}</span>
          </button>
        ))}
      </div>
      <div className="btn-row">
        <button className="btn btn-small" data-testid="draw-sprite" onClick={() => openMaker({ art: 'sprite' })}>
          <Paintbrush size={14} /> Draw a sprite
        </button>
        <button className="btn btn-small" data-testid="import-sprite" onClick={() => importPicture('sprite')}>
          <ImageUp size={14} /> From a picture
        </button>
      </div>
    </>
  );
}
