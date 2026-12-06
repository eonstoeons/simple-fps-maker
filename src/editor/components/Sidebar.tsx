/** Left sidebar: maps, textures, enemies, weapons, objects, decorations and the project's own pixel art. */
import {
  BrickWall,
  Box,
  ChevronLeft,
  Download,
  Ellipsis,
  Flag,
  Flower,
  ImageUp,
  Library,
  Map as MapIcon,
  Paintbrush,
  Pencil,
  Plus,
  Skull,
  Swords,
  Trash2,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { BUILTIN_TEXTURES, OPEN_TEXTURE, SKY_TEXTURE } from '../../assets/builtin';
import { decodeImage, downloadCanvas } from '../art';
import { ArtThumb } from './ArtThumb';
import { setTextureDrag, TEXTURE_DRAG_TYPE } from '../map/MapCanvas';
import { levelProblems } from '../problems';
import { store, useEditor } from '../store';
import type { SidebarTab, ToolId } from '../types';
import { ContextMenu, type MenuItem } from './ContextMenu';
import { CeilingIcon, FloorIcon } from './icons';
import { TextureThumb, useProjectTextures, type TextureItem } from './TexturePicker';
import { SpriteThumb } from './SpriteThumb';
import { PLACEABLE } from '../../project/things';
import type { AssetMeta, ThingType } from '../../project/types';

interface TabInfo {
  id: SidebarTab;
  label: string;
  icon: ReactNode;
}

const TABS: TabInfo[] = [
  { id: 'maps', label: 'Maps', icon: <MapIcon size={18} /> },
  { id: 'walls', label: 'Textures', icon: <BrickWall size={18} /> },
  { id: 'floors', label: 'Floors', icon: <FloorIcon /> },
  { id: 'ceilings', label: 'Ceilings', icon: <CeilingIcon /> },
  { id: 'enemies', label: 'Enemies', icon: <Skull size={18} /> },
  { id: 'weapons', label: 'Weapons', icon: <Swords size={18} /> },
  { id: 'objects', label: 'Objects', icon: <Box size={18} /> },
  { id: 'decorations', label: 'Decorations', icon: <Flower size={18} /> },
  { id: 'library', label: 'Asset Library', icon: <Library size={18} /> },
];

export function Sidebar() {
  const tab = useEditor((s) => s.panels.sidebarTab);
  const open = useEditor((s) => s.panels.left);
  const info = TABS.find((t) => t.id === tab)!;
  return (
    <aside className={`sidebar${open ? '' : ' collapsed'}`} data-testid="sidebar">
      <div className="side-rail" role="tablist" aria-label="Library">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id && open}
            className={`rail-btn${tab === t.id && open ? ' on' : ''}`}
            data-tip={t.label}
            data-tip-side="right"
            data-testid={`tab-${t.id}`}
            onClick={() => (tab === t.id && open ? store.setPanels({ left: false }) : store.setSidebarTab(t.id))}
          >
            {t.icon}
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
            {tab === 'walls' && <WallsPanel />}
            {tab === 'floors' && (
              <>
                <TextureGrid
                  intro="Click a floor to paint with it. Drag one onto a room to repaint its whole floor. Opening cuts a hole down to the floor below."
                  items={[...BUILTIN_TEXTURES.filter((t) => t.category === 'floor'), OPEN_TEXTURE]}
                  slot="floor"
                  tool="floor"
                />
                <MyTextures category="floor" />
              </>
            )}
            {tab === 'ceilings' && (
              <>
                <TextureGrid
                  intro="Click a ceiling to paint with it. Open Sky shows the level's sky above. Drag one onto a room to repaint its ceiling."
                  items={[SKY_TEXTURE, ...BUILTIN_TEXTURES.filter((t) => t.category === 'ceiling')]}
                  slot="ceiling"
                  tool="ceiling"
                />
                <MyTextures category="ceiling" />
              </>
            )}
            {tab === 'enemies' && (
              <ThingGrid tab="enemies" intro="Click an enemy, then click open floor to place it, or drag it onto a room. Enemies face the player start at first; turn them in the Properties panel.">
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
            {tab === 'objects' && (
              <ThingGrid tab="objects" intro="Click an object, then click the map to place it, or drag it onto a room. Switches and buttons go beside a wall; select one to link it to doors." />
            )}
            {tab === 'decorations' && <DecorationsPanel />}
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
      <p className="panel-note">Double-click a map to rename it. Right-click for more.</p>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
    </div>
  );
}

// ---------------------------------------------------------------- textures

function WallsPanel() {
  return (
    <>
      <TextureGrid
        intro="Click a wall to paint with it. Drag one onto a room to repaint all of its walls."
        items={BUILTIN_TEXTURES.filter((t) => t.category === 'wall')}
        slot="wall"
        tool="wall"
      />
      <MyTextures category="wall" />
      <h3 className="sub-head">Doors</h3>
      <TextureGrid items={BUILTIN_TEXTURES.filter((t) => t.category === 'door')} slot="door" tool="door" />
      <h3 className="sub-head">Stair steps</h3>
      <TextureGrid items={BUILTIN_TEXTURES.filter((t) => t.category === 'trim')} slot="step" tool="stairs" />
    </>
  );
}

function TextureGrid({
  intro,
  items,
  slot,
  tool,
  mine,
}: {
  intro?: string;
  items: TextureItem[];
  slot: 'wall' | 'floor' | 'ceiling' | 'door' | 'step';
  tool: ToolId;
  /** The project's own textures: right-click edits them. */
  mine?: boolean;
}) {
  const current = useEditor((s) => s.brush[slot]);
  const dragUse = slot === 'wall' || slot === 'floor' || slot === 'ceiling' ? slot : null;
  return (
    <>
      {intro && <p className="panel-note">{intro}</p>}
      <div className="tex-grid" data-testid={`tex-grid-${slot}`}>
        {items.map((t) => (
          <button
            key={t.id}
            className={`tex-card${current === t.id ? ' on' : ''}`}
            data-testid={`tex-${t.id}`}
            data-tip={dragUse ? `${t.name}: click to paint, or drag onto the map` : t.name}
            draggable={!!dragUse}
            onDragStart={(e) => {
              if (!dragUse) return;
              e.dataTransfer.setData(TEXTURE_DRAG_TYPE, JSON.stringify({ use: dragUse, id: t.id }));
              e.dataTransfer.effectAllowed = 'copy';
              setTextureDrag({ use: dragUse, id: t.id });
            }}
            onDragEnd={() => setTextureDrag(null)}
            onDoubleClick={mine ? () => openMaker({ art: 'texture', assetId: t.id }) : undefined}
            onClick={() => {
              store.setBrush({ [slot]: t.id });
              store.setTool(tool);
              store.closeOverlays();
            }}
          >
            <TextureThumb id={t.id} size={64} />
            <span className="tex-card-name">{t.name}</span>
          </button>
        ))}
      </div>
    </>
  );
}

// ---------------------------------------------------------------- weapons and objects

function ThingGrid({ tab, intro, children }: { tab: 'weapons' | 'objects' | 'enemies'; intro: string; children?: ReactNode }) {
  const current = useEditor((s) => s.brush.thing);
  const tool = useEditor((s) => s.tool);
  return (
    <>
      <p className="panel-note">{intro}</p>
      <div className="thing-grid" data-testid={`thing-grid-${tab}`}>
        {PLACEABLE.filter((t) => t.tab === tab).map((t) => (
          <button
            key={t.type}
            className={`thing-card${current === t.type && tool === 'thing' ? ' on' : ''}`}
            data-testid={`thing-${t.type}`}
            data-tip={`${t.name}: click, then click the map. Or drag it onto the map.`}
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
        ))}
      </div>
      {children}
    </>
  );
}

// ---------------------------------------------------------------- the project's own pixel art

const openMaker = (o: { art: 'texture' | 'sprite'; assetId?: string; category?: 'wall' | 'floor' | 'ceiling'; source?: HTMLCanvasElement; name?: string }) =>
  store.openDialog({ kind: 'pixel-art', ...o });

/** Pick a picture file and open it in the pixel art maker, already turned into pixel art. */
function importPicture(art: 'texture' | 'sprite', category?: 'wall' | 'floor' | 'ceiling') {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.onchange = async () => {
    const f = input.files?.[0];
    if (!f) return;
    const img = await decodeImage(f);
    if (!img) {
      store.log('error', `"${f.name}" is not a picture this browser can read. Try a PNG or JPEG.`, true);
      return;
    }
    openMaker({ art, category, source: img, name: f.name.replace(/\.[^.]+$/, '').slice(0, 40) });
  };
  input.click();
}

/** The project's textures for one use, under the built-in ones. */
function MyTextures({ category }: { category: 'wall' | 'floor' | 'ceiling' }) {
  const items = useProjectTextures(category);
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
    </>
  );
}

function DecorationsPanel() {
  const assets = useEditor((s) => s.project?.assets);
  const brush = useEditor((s) => s.brush);
  const tool = useEditor((s) => s.tool);
  const sprites = (assets ?? []).filter((a) => a.kind === 'sprite');
  return (
    <>
      <p className="panel-note">
        Decorations are your own pixel-art sprites: lamps, plants, crates, anything you draw. Click one, then click open floor to place it. Select a placed one to change its size or make it solid.
      </p>
      {sprites.length === 0 && <p className="panel-note side-empty" data-testid="deco-empty">You have no sprites yet. Draw one, or turn a picture from your computer into one.</p>}
      <div className="tex-grid" data-testid="deco-grid">
        {sprites.map((a) => (
          <button
            key={a.id}
            className={`tex-card${tool === 'thing' && brush.thing === 'decoration' && brush.art === a.id ? ' on' : ''}`}
            data-testid={`deco-${a.id}`}
            data-tip={`${a.name}: click, then click the map`}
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

function LibraryPanel() {
  // The whole project, so "used N×" stays right after map edits.
  const project = useEditor((s) => s.project);
  const assets = project?.assets;
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const art = (assets ?? []).filter((a) => a.kind === 'texture' || a.kind === 'sprite');
  const rename = (a: AssetMeta) =>
    store.openDialog({
      kind: 'prompt',
      title: 'Rename picture',
      label: 'Name',
      value: a.name,
      confirmLabel: 'Rename',
      onConfirm: (v) => {
        store.closeDialog();
        store.renameArt(a.id, v);
      },
    });
  const download = (a: AssetMeta, scale: number) => {
    const img = store.artImage(a.id);
    if (img) downloadCanvas(img, a.name, scale);
  };
  const itemsFor = (a: AssetMeta): MenuItem[] => [
    { label: 'Edit…', action: () => openMaker({ art: a.kind as 'texture' | 'sprite', assetId: a.id }) },
    { label: 'Rename…', action: () => rename(a) },
    { label: 'Download PNG', action: () => download(a, 1) },
    { label: 'Download PNG, 8 times bigger', action: () => download(a, 8) },
    { separator: true },
    { label: 'Delete…', danger: true, action: () => store.deleteArt(a.id) },
  ];
  const group = (title: string, list: AssetMeta[]) =>
    list.length > 0 && (
      <>
        <h3 className="sub-head">{title}</h3>
        <ul className="art-list">
          {list.map((a) => {
            const used = store.artUsage(a.id);
            return (
              <li
                key={a.id}
                className="art-row"
                data-testid={`art-${a.id}`}
                onDoubleClick={() => openMaker({ art: a.kind as 'texture' | 'sprite', assetId: a.id })}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setMenu({ x: e.clientX, y: e.clientY, items: itemsFor(a) });
                }}
              >
                <span className="tex-thumb deco-thumb">
                  <ArtThumb id={a.id} size={40} tile={a.kind === 'texture'} />
                </span>
                <span className="art-row-text">
                  <span className="art-name">{a.name}</span>
                  <span className="art-meta">
                    {a.width} × {a.height}
                    {a.kind === 'texture' ? ` · ${a.category ?? 'wall'}` : ''} · {used ? `used ${used}×` : 'not used yet'}
                  </span>
                </span>
                <button className="icon-btn" aria-label="Edit" data-tip="Edit in the pixel art maker" data-testid={`art-edit-${a.id}`} onClick={() => openMaker({ art: a.kind as 'texture' | 'sprite', assetId: a.id })}>
                  <Pencil size={14} />
                </button>
                <button className="icon-btn" aria-label="Download PNG" data-tip="Download as a PNG file" data-testid={`art-download-${a.id}`} onClick={() => download(a, 1)}>
                  <Download size={14} />
                </button>
                <button className="icon-btn" aria-label="Delete" data-tip="Delete" data-testid={`art-delete-${a.id}`} onClick={() => store.deleteArt(a.id)}>
                  <Trash2 size={14} />
                </button>
              </li>
            );
          })}
        </ul>
      </>
    );
  return (
    <div className="library-panel" data-testid="library">
      <p className="panel-note">Your own pictures, made in the pixel art maker. Textures paint walls, floors and ceilings; sprites become decorations. Everything here is saved inside the project.</p>
      <div className="btn-row">
        <button className="btn btn-small" data-testid="lib-new-texture" onClick={() => openMaker({ art: 'texture' })}>
          <Plus size={14} /> New texture
        </button>
        <button className="btn btn-small" data-testid="lib-new-sprite" onClick={() => openMaker({ art: 'sprite' })}>
          <Plus size={14} /> New sprite
        </button>
      </div>
      <button className="btn btn-block" data-testid="lib-import" onClick={() => importPicture('sprite')}>
        <ImageUp size={14} /> Import a picture (PNG, JPEG…)
      </button>
      {art.length === 0 && <p className="panel-note side-empty">Nothing here yet.</p>}
      {group('Textures', art.filter((a) => a.kind === 'texture'))}
      {group('Sprites', art.filter((a) => a.kind === 'sprite'))}
      <p className="panel-note">Double-click to edit, right-click for more. Importing your own sounds arrives in a later version.</p>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
    </div>
  );
}
