/** Left sidebar: maps, textures, creatures, weapons, objects, decorations and the project's own pixel art. */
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
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BUILTIN_DECORATIONS, BUILTIN_TEXTURES, OPEN_TEXTURE, SKY_TEXTURE, getSprite, getTexture } from '../../assets/builtin';
import { CREATURE_GROUPS, GENRE_PACKS } from '../../assets/creatures';
import { CREATURE_LIST, PROP_LIST, getCreature, getProp, type Creature, type Prop } from '../../assets/library';
import { libraryThumb, readyThumb } from '../../assets/thumbs';
import { textureCache } from '../map/textureCache';
import { ArtThumb } from './ArtThumb';
import { favouritesFirst, noteRecent, useCollections, useFavourites, useRecent } from '../favourites';
import { BOWS, CROSSBOWS, isArchery } from '../../project/rules';
import { CloseNote, FilterBar, libraryMatcher, packsOf, useCollectionItems, useLibraryFilter, type LibraryFilter } from './LibraryFilter';
import { PackWeaponList, WeaponFilters, ownWeaponKind, packWeaponsFound, useStripWheel } from './WeaponLibrary';
import { PACK_WEAPON_LIST, type PackWeaponKind } from '../../assets/weaponPacks';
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
import { CheckpointPic } from './CheckpointPic';
import { MARKER_COLORS, PLACEABLE, creatureHint, isMarker, npcCreature } from '../../project/things';
import type { ThingType } from '../../project/types';
import { SIGN_TEMPLATES } from '../../project/story';
import { SignPreview } from './storyControls';
import { StoryPanel } from './StoryPanel';
import { CampaignsPanel } from './CampaignDialogs';
import { ImportPartsButton } from './ImportPartsDialog';
import { KindFilters, kindTest, RoomTextureActions, type KindFilter } from './SurfaceTools';
import { textureSentence } from '../textureFilters';
import { commands } from '../commands';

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
  { id: 'enemies', label: 'Creatures', short: 'Creatures', tip: 'Enemies, monsters, animals and people', icon: <Skull size={17} /> },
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
  useLibraryPictures();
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
            {tab === 'enemies' && <CreaturesPanel />}
            {tab === 'weapons' && (
              <WeaponsPanel>
                <p className="panel-note">
                  Damage, fire rate, magazines and which weapons players start with are in{' '}
                  <button className="link-btn" onClick={() => store.openDialog({ kind: 'game-settings', tab: 'weapons' })}>
                    Game settings
                  </button>
                  .
                </p>
              </WeaponsPanel>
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
  const [kinds, setKinds] = useState<KindFilter>({ condition: '', structure: '' });
  const kindOk = category === 'wall' ? () => true : kindTest(category, kinds);
  // The filter rows are one line each, scrolled sideways: the mouse wheel over one scrolls it.
  const filtersRef = useStripWheel();
  const q = filter.q || kinds.condition || kinds.structure;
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
  const sections = lists.map((l) => ({
    ...l,
    items: favouritesFirst(
      l.items.filter((t) => test(t) && kindOk(t)),
      favs,
    ),
  }));
  const found = sections.reduce((n, s) => n + s.items.length, 0);
  return (
    <>
      <p className="panel-note">{INTROS[tab]}</p>
      <div className="tex-filters" ref={filtersRef}>
        <FilterBar
          value={filter}
          onChange={setFilter}
          testId="tex"
          label="textures"
          packs={packsOf(BUILTIN_TEXTURES.filter((t) => t.category === tabCategory(tab)))}
        />
        {category !== 'wall' && <KindFilters category={category} items={of(category)} value={kinds} onChange={setKinds} />}
        <RoomTextureActions part={category} />
      </div>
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
        <p className="panel-note side-empty" data-testid="tex-none">
          {filter.show || kinds.condition || kinds.structure ? 'Nothing here matches.' : 'No built-in textures with that name.'}
        </p>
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
      <MyTextures category={category} items={mine.filter((t) => test(t) && kindOk(t))} />
    </>
  );
}

/**
 * A name as a library card shows it: cut short with "…" past 48 letters. The card's label breaks
 * anywhere to fit 64 pixels, and a very long name (one from an old or edited file) would make
 * thousands of lines that take the browser seconds or minutes to lay out.
 */
function cardName(name: string): string {
  return name.length > 48 ? `${name.slice(0, 46).trimEnd()}…` : name;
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
      ...(dragUse
        ? [
            {
              label: 'Apply to the selected rooms',
              disabled: !store.getState().selection.cells.length || t.id === OPEN_TEXTURE.id,
              action: () => commands.applyTextureToRooms(dragUse, t.id),
            },
            { label: 'Put in place of another texture…', action: () => store.openDialog({ kind: 'replace-texture', part: dragUse, to: t.id }) },
            { separator: true as const },
          ]
        : []),
      ...collectionItems(t.id),
      { separator: true },
      { label: 'Make an adjusted copy…', action: () => store.openDialog({ kind: 'adjust-texture', from: t.id }) },
    ];
  };
  // What a built-in texture looks like, in a sentence from its name and tags; the name alone when they add nothing.
  const blurb = (t: TextureItem) => (special(t.id) ? '' : textureSentence(t));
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
            data-tip={`${blurb(t) || `${t.name}.`}${dragUse ? ' Click to paint, or drag onto the map.' : ''}`}
            aria-description={blurb(t) || undefined}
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
            <span className="tex-card-name">{cardName(t.name)}</span>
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
  packs,
  filters,
  keep,
  after,
  children,
}: {
  tab: 'weapons' | 'objects' | 'powerups' | 'enemies' | 'story' | 'multiplayer';
  intro: string;
  /** A heading above the list (when the tab holds more than this list). */
  title?: string;
  /** Show a search box above the list. */
  search?: boolean;
  /** Theme packs to offer as quick filters (one line, under the search). */
  packs?: readonly string[];
  /** More filter rows under the search, one line each. */
  filters?: ReactNode;
  /** Also keeps only the things this lets through. */
  keep?: (t: (typeof PLACEABLE)[number]) => boolean;
  /** More below the list, with the search and theme as typed and picked (the Weapons tab's weapon library), and how many it finds. */
  after?: { render: (filter: LibraryFilter) => ReactNode; found: (filter: LibraryFilter) => number };
  children?: ReactNode;
}) {
  const stripRef = useStripWheel();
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
  const list = all.filter((t) => test(THING_SEARCH.get(t.type)!) && (!keep || keep(t)));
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
        ) : t.type === 'checkpoint' ? (
          <CheckpointPic size={64} />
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
      {search && (packs || filters) ? (
        <div className="tex-filters" ref={stripRef}>
          <FilterBar value={filter} onChange={setFilter} testId={`things-${tab}`} label={TAB_NAMES[tab]} showChoice={false} packs={packs} />
          {filters}
        </div>
      ) : (
        search && <FilterBar value={filter} onChange={setFilter} testId={`things-${tab}`} label={TAB_NAMES[tab]} showChoice={false} />
      )}
      {close && <CloseNote testId={`things-${tab}`} />}
      {!list.length && !after?.found(filter) && (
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
      {after?.render(filter)}
      {children}
    </>
  );
}

/** The Weapons tab: the game's own weapons, then the weapon library, under one search with theme, kind and group filters. */
function WeaponsPanel({ children }: { children: ReactNode }) {
  const [kind, setKind] = useState<PackWeaponKind | ''>('');
  const [group, setGroup] = useState('');
  return (
    <ThingGrid
      tab="weapons"
      intro="Click a weapon, then click open floor to place it, or drag it onto a room. The weapon library below has over two hundred more."
      packs={WEAPON_THEMES}
      filters={<WeaponFilters kind={kind} group={group} onKind={setKind} onGroup={setGroup} />}
      // A library group or theme shows only library weapons; a kind, the game's own of that kind too.
      keep={(t) => !group && (!kind || (!!t.weapon && ownWeaponKind(t.weapon) === kind))}
      after={{
        render: (f) => <PackWeaponList filter={f} kind={kind} group={group} />,
        found: (f) => packWeaponsFound(f, kind, group).length,
      }}
    >
      {children}
    </ThingGrid>
  );
}

const WEAPON_THEMES = packsOf(PACK_WEAPON_LIST);

/** Long object lists, in groups. */
const THING_GROUPS: Partial<Record<string, { id: string; name: string; has: (t: (typeof PLACEABLE)[number]) => boolean }[]>> = {
  weapons: [
    { id: 'guns', name: 'Guns and close combat', has: (t) => !!t.weapon && !isArchery(t.weapon) },
    { id: 'bows', name: 'Bows (hold to draw, let go to shoot)', has: (t) => !!t.weapon && BOWS.includes(t.weapon) },
    { id: 'crossbows', name: 'Crossbows', has: (t) => !!t.weapon && CROSSBOWS.includes(t.weapon) },
  ],
};

// ---------------------------------------------------------------- creatures and props from the library

/** Cards a group shows before "Show all" (so hundreds of creatures stay quick to show). */
const GROUP_PREVIEW = 12;
/** A search shows every match in a group up to this many. */
const SEARCH_SHOWS = 60;
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/**
 * A library creature's or prop's picture, cut from its sheet when the card first comes
 * into view (so opening the tab never decodes hundreds of sheets).
 */
export function LibThumb({ id, size }: { id: string; size: number }) {
  const ref = useRef<HTMLImageElement>(null);
  const [src, setSrc] = useState(() => readyThumb(id));
  useEffect(() => {
    const ready = readyThumb(id);
    if (ready) {
      setSrc(ready);
      return;
    }
    setSrc('');
    const el = ref.current;
    if (!el) return;
    let live = true;
    const load = () => void libraryThumb(id).then((url) => live && setSrc(url));
    if (typeof IntersectionObserver === 'undefined') {
      load();
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        io.disconnect();
        load();
      },
      { rootMargin: '160px' },
    );
    io.observe(el);
    return () => {
      live = false;
      io.disconnect();
    };
  }, [id]);
  return <img ref={ref} className="sprite-thumb" src={src || BLANK} width={size} height={size} alt="" draggable={false} data-loaded={src ? 'yes' : 'no'} />;
}

/** What the search looks at for each library creature: name, family, group, words, genre packs, temper and how it moves. */
const CREATURE_SEARCH = new Map(
  CREATURE_LIST.map((c) => [
    c.id,
    {
      id: `enemy_${c.id}`,
      name: c.name,
      packs: c.packs,
      tags: [
        ...c.tags,
        ...c.family.toLowerCase().split(/\s+/),
        ...(CREATURE_GROUPS.find((g) => g.id === c.group)
          ?.name.toLowerCase()
          .split(/\s+/) ?? []),
        c.group,
        c.temper,
        c.moves === 'walk' ? 'walks' : c.moves === 'fly' ? 'flies' : c.moves === 'swim' ? 'swims' : 'static',
        'creature',
        ...(c.counts ? ['enemy', 'monster'] : ['harmless']),
        ...(c.boss ? ['boss'] : []),
      ],
    },
  ]),
);

/**
 * Library pictures on the editor's map: creatures and props are drawn from their sheets,
 * loaded only when a map uses one (or it is about to be placed).
 */
function useLibraryPictures(): void {
  const key = useEditor((s) => {
    const ids = new Set<string>();
    const note = (type: string, art: unknown) => {
      if (type.startsWith('enemy_') && getCreature(type.slice(6))) ids.add(type);
      else if (type === 'decoration' && typeof art === 'string' && getProp(art)) ids.add(art);
      else if (type === 'npc' && npcCreature(art)) ids.add(`enemy_${npcCreature(art)!.id}`);
    };
    for (const l of s.project?.levels ?? []) for (const f of l.floors) for (const t of f.things) note(t.type, t.props.art);
    note(s.brush.thing, s.brush.art);
    return [...ids].sort().join(' ');
  });
  useEffect(() => {
    if (!key) return;
    const cache = textureCache() as unknown as { load(id: string, url: string): void };
    for (const id of key.split(' ')) {
      const url = getSprite(id)?.url;
      if (url) cache.load(id, url);
    }
  }, [key]);
}

function CreatureCard({ c, on }: { c: Creature; on: boolean }) {
  const type = `enemy_${c.id}` as ThingType;
  return (
    <button
      className={`thing-card${on ? ' on' : ''}`}
      data-testid={`thing-${type}`}
      data-tip={`${c.name} (${c.family}): click, then click the map. Or drag it onto the map.`}
      data-tip-side="right"
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(TEXTURE_DRAG_TYPE, JSON.stringify({ use: 'thing', id: type }));
        e.dataTransfer.effectAllowed = 'copy';
        setTextureDrag({ use: 'thing', id: type });
      }}
      onDragEnd={() => setTextureDrag(null)}
      onClick={() => {
        store.setBrush({ thing: type as Exclude<ThingType, 'player_start'> });
        store.setTool('thing');
        store.closeOverlays();
      }}
    >
      <span className="thing-card-pic">
        <LibThumb id={type} size={64} />
      </span>
      <span className="thing-card-text">
        <span className="thing-card-name">{c.name}</span>
        <span className="thing-card-hint">{creatureHint(c)}</span>
      </span>
    </button>
  );
}

/** Genre buttons over a long list: All, then each genre pack that has something in it. */
function GenreRow({ packs, value, onChange, testId }: { packs: readonly string[]; value: string; onChange: (v: string) => void; testId: string }) {
  const list = GENRE_PACKS.filter((g) => packs.includes(g.id));
  if (list.length < 2) return null;
  return (
    <div className="lib-packs" role="radiogroup" aria-label="Genre" data-testid={`${testId}-packs`}>
      <button className={`lib-pack${!value ? ' on' : ''}`} aria-pressed={!value} onClick={() => onChange('')} data-testid={`${testId}-pack-all`}>
        All
      </button>
      {list.map((g) => (
        <button
          key={g.id}
          className={`lib-pack${value === g.id ? ' on' : ''}`}
          aria-pressed={value === g.id}
          data-testid={`${testId}-pack-${g.id}`}
          onClick={() => onChange(value === g.id ? '' : g.id)}
        >
          {g.name}
        </button>
      ))}
    </div>
  );
}

/** The Creatures tab: the nine classic enemies, then every library creature under its group's heading. */
function CreaturesPanel() {
  const current = useEditor((s) => s.brush.thing);
  const tool = useEditor((s) => s.tool);
  const [filter, setFilter] = useLibraryFilter();
  const [pack, setPack] = useState('');
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const favs = useFavourites();
  const collections = useCollections();
  const classic = useMemo(() => PLACEABLE.filter((t) => t.tab === 'enemies'), []);
  const pool = useMemo(() => [...classic.map((t) => THING_SEARCH.get(t.type)!), ...CREATURE_SEARCH.values()], [classic]);
  const allPacks = useMemo(() => [...new Set(CREATURE_LIST.flatMap((c) => c.packs))], []);
  const { test, close } = libraryMatcher(filter, favs, collections, pool);
  const classicList = pack ? [] : classic.filter((t) => test(THING_SEARCH.get(t.type)!));
  const creatures = CREATURE_LIST.filter((c) => (!pack || c.packs.includes(pack)) && test(CREATURE_SEARCH.get(c.id)!));
  const searching = !!(filter.q || filter.show);
  const placing = (type: string) => tool === 'thing' && current === type;
  const card = (t: (typeof PLACEABLE)[number]) => (
    <button
      key={t.type}
      className={`thing-card${placing(t.type) ? ' on' : ''}`}
      data-testid={`thing-${t.type}`}
      data-tip={`${t.name}: click, then click the map. Or drag it onto the map.`}
      data-tip-pic={`sprite:${t.sprite}`}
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
        <SpriteThumb id={t.sprite} size={64} />
      </span>
      <span className="thing-card-text">
        <span className="thing-card-name">{t.name}</span>
        <span className="thing-card-hint">{t.hint}</span>
      </span>
    </button>
  );
  return (
    <>
      <p className="panel-note">
        Click a creature, then click open floor to place it, or drag it onto a room. They face the player start at first; turn them in the Properties panel.
        {CREATURE_LIST.length > 0 && ' Animals and people that do not fight are not counted as enemies.'}
      </p>
      <FilterBar value={filter} onChange={setFilter} testId="things-enemies" label="creatures" showChoice={false} />
      <GenreRow packs={allPacks} value={pack} onChange={setPack} testId="creature" />
      {close && <CloseNote testId="things-enemies" />}
      {!classicList.length && !creatures.length && (
        <p className="panel-note side-empty" data-testid="things-enemies-none">
          Nothing here matches.
        </p>
      )}
      {classicList.length > 0 && CREATURE_LIST.length > 0 && <h3 className="sub-head thing-group">Classic enemies</h3>}
      <div className="thing-grid" data-testid="thing-grid-enemies">
        {classicList.map(card)}
      </div>
      {creatures.length > 0 && (
        <div data-testid="creature-grid">
          {CREATURE_GROUPS.map((g) => {
            const list = creatures.filter((c) => c.group === g.id);
            if (!list.length) return null;
            // A genre shows every creature in it (pictures load as their cards scroll into view: LibThumb).
            const all = opened.has(g.id) || !!pack || (searching && list.length <= SEARCH_SHOWS);
            const shown = all ? list : list.slice(0, GROUP_PREVIEW);
            return (
              <section key={g.id} data-testid={`creature-group-${g.id}`}>
                <h3 className="sub-head thing-group">
                  {g.name} <span className="muted">({list.length})</span>
                </h3>
                <div className="thing-grid">
                  {shown.map((c) => (
                    <CreatureCard key={c.id} c={c} on={placing(`enemy_${c.id}`)} />
                  ))}
                </div>
                {shown.length < list.length && (
                  <button className="btn btn-small btn-block" data-testid={`creature-more-${g.id}`} onClick={() => setOpened(new Set([...opened, g.id]))}>
                    Show all {list.length}
                  </button>
                )}
              </section>
            );
          })}
        </div>
      )}
      <p className="panel-note">
        Their health, damage, speed and more are in{' '}
        <button className="link-btn" data-testid="creatures-settings" onClick={() => store.openDialog({ kind: 'game-settings', tab: 'enemies' })}>
          Game settings
        </button>
        . Select a placed creature to give just that one its own numbers.
      </p>
    </>
  );
}

/** What the search looks at for each library prop: name, words, group, genre packs and where it goes. */
const PROP_SEARCH = new Map(
  PROP_LIST.map((p) => [
    p.id,
    { id: p.id, name: p.name, packs: p.packs, tags: [...p.tags, ...p.group.toLowerCase().split(/[\s,]+/), p.mount, ...(p.light ? ['light', 'lamp'] : [])] },
  ]),
);

/** The library's props in the Decorations tab, under their groups' headings. */
function PropsSection({ props, pick, on, searching }: { props: readonly Prop[]; pick: (id: string) => void; on: (id: string) => boolean; searching: boolean }) {
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const groups = [...new Set(props.map((p) => p.group))];
  if (!props.length) return null;
  return (
    <div data-testid="prop-grid">
      {groups.map((g) => {
        const list = props.filter((p) => p.group === g);
        const all = opened.has(g) || (searching && list.length <= SEARCH_SHOWS);
        const shown = all ? list : list.slice(0, GROUP_PREVIEW);
        const slug = g.toLowerCase().replace(/[^a-z0-9]+/g, '-');
        return (
          <section key={g} data-testid={`prop-group-${slug}`}>
            <h3 className="sub-head">
              {g} <span className="muted">({list.length})</span>
            </h3>
            <div className="tex-grid">
              {shown.map((p) => (
                <button
                  key={p.id}
                  className={`tex-card${on(p.id) ? ' on' : ''}`}
                  data-testid={`deco-${p.id}`}
                  data-tip={`${p.name}${p.mount === 'wall' ? ' (goes on a wall)' : p.mount === 'ceiling' ? ' (hangs from the ceiling)' : p.mount === 'ceiling_flat' ? ' (lies flat on the ceiling)' : p.mount === 'floor' ? ' (lies on the floor)' : p.solid ? '' : ' (players walk through it)'}: click, then click the map`}
                  data-tip-side="right"
                  onClick={() => pick(p.id)}
                >
                  <span className="tex-thumb deco-thumb">
                    <LibThumb id={p.id} size={64} />
                  </span>
                  <span className="tex-card-name">{cardName(p.name)}</span>
                </button>
              ))}
            </div>
            {shown.length < list.length && (
              <button className="btn btn-small btn-block" data-testid={`prop-more-${slug}`} onClick={() => setOpened(new Set([...opened, g]))}>
                Show all {list.length}
              </button>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** "Recently used": the last textures or decorations picked, for this list. */
function RecentRow({ ids, kind, onPick }: { ids: readonly string[]; kind: 'texture' | 'sprite'; onPick: (id: string) => void }) {
  if (!ids.length) return null;
  return (
    <div className="lib-recent" data-testid={`recent-${kind}`}>
      <h3 className="sub-head">Recently used</h3>
      <div className="lib-recent-row">
        {ids.slice(0, 8).map((id) => (
          <button key={id} className="lib-recent-item" data-testid={`recent-${id}`} data-tip="Recently used: click to use it again" onClick={() => onPick(id)}>
            {kind === 'texture' ? <TextureThumb id={id} size={36} /> : getProp(id) ? <LibThumb id={id} size={36} /> : <SpriteThumb id={id} size={36} />}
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
  const { test, close } = libraryMatcher<SearchItem & { id: string }>(filter, favs, collections, [...BUILTIN_DECORATIONS, ...PROP_SEARCH.values(), ...own]);
  const sprites = own.filter(test);
  const builtins = favouritesFirst(BUILTIN_DECORATIONS.filter(test), favs);
  const props = PROP_LIST.filter((p) => test(PROP_SEARCH.get(p.id)!));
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
      <FilterBar value={filter} onChange={setFilter} testId="deco" label="decorations" packs={packsOf([...BUILTIN_DECORATIONS, ...PROP_LIST])} />
      {!q && !filter.show && !filter.pack && (
        <RecentRow
          ids={recent.filter((id) => BUILTIN_DECORATIONS.some((d) => d.id === id) || !!getProp(id) || sprites.some((a) => a.id === id))}
          kind="sprite"
          onPick={pick}
        />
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
              <span className="tex-card-name">{cardName(d.name)}</span>
              {favs.has(d.id) && (
                <span className="fav-star" aria-label="Favourite" data-testid={`fav-${d.id}`}>
                  <Star size={11} fill="currentColor" />
                </span>
              )}
            </button>
          ))}
        </div>
      )}
      <PropsSection props={props} pick={pick} on={on} searching={!!(q || filter.show || filter.pack)} />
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
            <span className="tex-card-name">{cardName(a.name)}</span>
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
