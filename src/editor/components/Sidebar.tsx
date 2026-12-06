/** Left sidebar: maps, the texture library, and the content types still to come. */
import {
  BrickWall,
  Box,
  ChevronLeft,
  Ellipsis,
  Flag,
  Flower,
  Library,
  Map as MapIcon,
  Plus,
  Skull,
  Swords,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { BUILTIN_TEXTURES, OPEN_TEXTURE, SKY_TEXTURE, type TextureInfo } from '../../assets/builtin';
import { setTextureDrag, TEXTURE_DRAG_TYPE } from '../map/MapCanvas';
import { levelProblems } from '../problems';
import { store, useEditor } from '../store';
import type { SidebarTab, ToolId } from '../types';
import { ContextMenu, type MenuItem } from './ContextMenu';
import { CeilingIcon, FloorIcon } from './icons';
import { TextureThumb } from './TexturePicker';

interface TabInfo {
  id: SidebarTab;
  label: string;
  icon: ReactNode;
  phase?: number;
}

const TABS: TabInfo[] = [
  { id: 'maps', label: 'Maps', icon: <MapIcon size={18} /> },
  { id: 'walls', label: 'Textures', icon: <BrickWall size={18} /> },
  { id: 'floors', label: 'Floors', icon: <FloorIcon /> },
  { id: 'ceilings', label: 'Ceilings', icon: <CeilingIcon /> },
  { id: 'enemies', label: 'Enemies', icon: <Skull size={18} />, phase: 5 },
  { id: 'weapons', label: 'Weapons', icon: <Swords size={18} />, phase: 5 },
  { id: 'objects', label: 'Objects', icon: <Box size={18} />, phase: 5 },
  { id: 'decorations', label: 'Decorations', icon: <Flower size={18} />, phase: 4 },
  { id: 'library', label: 'Asset Library', icon: <Library size={18} />, phase: 4 },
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
            className={`rail-btn${tab === t.id && open ? ' on' : ''}${t.phase ? ' later' : ''}`}
            data-tip={t.phase ? `${t.label} (arrives in Phase ${t.phase})` : t.label}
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
              <TextureGrid
                intro="Click a floor to paint with it. Drag one onto a room to repaint its whole floor. Opening cuts a hole down to the floor below."
                items={[...BUILTIN_TEXTURES.filter((t) => t.category === 'floor'), OPEN_TEXTURE]}
                slot="floor"
                tool="floor"
              />
            )}
            {tab === 'ceilings' && (
              <TextureGrid
                intro="Click a ceiling to paint with it. Open Sky shows the level's sky above. Drag one onto a room to repaint its ceiling."
                items={[SKY_TEXTURE, ...BUILTIN_TEXTURES.filter((t) => t.category === 'ceiling')]}
                slot="ceiling"
                tool="ceiling"
              />
            )}
            {info.phase && <LaterPanel tab={info} />}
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
}: {
  intro?: string;
  items: TextureInfo[];
  slot: 'wall' | 'floor' | 'ceiling' | 'door' | 'step';
  tool: ToolId;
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

// ---------------------------------------------------------------- later phases

const LATER: Partial<Record<SidebarTab, string>> = {
  enemies: 'Soldiers, zombies, fire demons and one original monster, each with animations and settings you can change.',
  weapons: 'Knife, pistol, shotgun, assault rifle, minigun and rocket launcher, ready to place as pickups.',
  objects: 'Health, ammo, armor, keys, switches, explosive barrels and the exit.',
  decorations: 'Lamps, furniture, debris and other props to dress your rooms.',
  library: 'Import your own pictures and sounds (PNG, JPG, WebP, WAV, MP3, OGG) and use them anywhere.',
};

function LaterPanel({ tab }: { tab: TabInfo }) {
  return (
    <div className="later" data-testid="later-panel">
      <div className="later-icon">{tab.icon}</div>
      <p className="later-title">Coming in Phase {tab.phase}</p>
      <p className="later-text">{LATER[tab.id]}</p>
      <p className="later-small">This build is the first prototype: maps with up to 64 floors, the editor and playtesting. See PROGRESS.md for the plan.</p>
    </div>
  );
}
