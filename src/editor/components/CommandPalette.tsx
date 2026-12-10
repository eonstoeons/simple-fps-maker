/**
 * "Find a command" (Ctrl+K): type what you want to do ("zombie", "hands", "export",
 * "lab room", "undo") and press Enter. Every command is one the editor already has
 * a button or key for; this is just a quicker way to reach it.
 */
import { Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { BUILTIN_DECORATIONS } from '../../assets/builtin';
import { ROOM_PRESETS } from '../../project/presets';
import { PLACEABLE } from '../../project/things';
import type { ThingType } from '../../project/types';
import { matchesSearch, searchScore } from '../search';
import { commands } from '../commands';
import { store } from '../store';
import { TOOLS } from '../tools';
import type { SidebarTab } from '../types';
import { Modal } from './Dialogs';

interface Command {
  name: string;
  group: string;
  /** Other words people might type for it. */
  tags: string[];
  /** Its key, shown on the right. */
  keys?: string;
  run: () => void;
}

type GameTab =
  'difficulty' | 'weapons' | 'enemies' | 'powerups' | 'player' | 'hands' | 'sounds' | 'looks' | 'touch' | 'multiplayer' | 'flashlight' | 'aiming' | 'hud';

const GAME_TABS: [GameTab, string, string[]][] = [
  ['difficulty', 'Difficulty', ['easy', 'hard', 'medium', 'insane', 'levels']],
  ['weapons', 'Weapons', ['damage', 'ammo', 'guns', 'fire rate', 'reload', 'bows']],
  ['enemies', 'Enemies', ['health', 'speed', 'monsters', 'damage', 'aggression']],
  ['powerups', 'Power-ups and hazard floors', ['lava', 'acid', 'damage', 'floors', 'powers']],
  ['player', 'Player', ['speed', 'jump', 'health', 'armor', 'head bob', 'movement']],
  ['hands', 'Hands', ['gloves', 'skin', 'sleeve', 'arms', 'left-handed', 'robot', 'alien']],
  ['sounds', 'Sounds', ['audio', 'replace sounds', 'noises']],
  ['looks', 'Looks', ['sprites', 'pictures', 'enemy looks', 'weapon looks']],
  ['touch', 'Phone controls', ['touch', 'mobile', 'buttons']],
  ['multiplayer', 'Multiplayer', ['online', 'deathmatch', 'co-op', 'bots', 'horde']],
  ['flashlight', 'Flashlight', ['torch', 'light', 'battery']],
  ['aiming', 'Aiming', ['aim down sights', 'scope', 'zoom', 'ads', 'aim assist', 'controller', 'gamepad']],
  ['hud', 'HUD', ['crosshair', 'health bar', 'objectives', 'minimap', 'compass', 'boss bar', 'credits']],
];

const LIBRARY_TABS: [SidebarTab, string, string[]][] = [
  ['maps', 'Maps', ['levels', 'floors']],
  ['walls', 'Textures', ['walls', 'pictures', 'paint']],
  ['floors', 'Floors', ['floor textures', 'ground']],
  ['ceilings', 'Ceilings', ['ceiling textures', 'sky']],
  ['enemies', 'Enemies', ['monsters']],
  ['weapons', 'Weapons', ['guns', 'bows']],
  ['objects', 'Objects', ['pickups', 'keys', 'items', 'ammo', 'health']],
  ['powerups', 'Power-ups', ['powers']],
  ['decorations', 'Decorations', ['props', 'furniture']],
  ['story', 'Story', ['events', 'dialogue', 'documents', 'cutscenes', 'signs']],
  ['multiplayer', 'Multiplayer', ['online']],
  ['campaigns', 'Episodes and campaigns', ['title screen', 'episodes']],
  ['library', 'Files / Creation Studio', ['my files', 'creation studio', 'studio', 'asset library', 'sounds', 'sprites', 'import', 'record']],
];

/** Every command (exported for the check that no two share a name: the list is keyed by name). */
export function allCommands(): Command[] {
  const close = () => store.closeDialog();
  const then = (fn: () => void) => () => {
    close();
    fn();
  };
  const out: Command[] = [
    { name: 'Play-test the map', group: 'Play', tags: ['play', 'test', 'run', 'try'], keys: 'F5', run: then(() => store.startPlay()) },
    {
      name: 'Play this map only',
      group: 'Play',
      tags: ['play', 'test', 'one map', 'alone', 'episode'],
      keys: 'Shift+F5',
      run: then(() => {
        const id = store.getState().levelId;
        if (id) store.startPlay({ kind: 'map', id });
      }),
    },
    { name: 'Save', group: 'Project', tags: ['store'], keys: 'Ctrl+S', run: then(() => void store.save()) },
    {
      name: 'Export the game',
      group: 'Project',
      tags: ['html', 'download', 'share', 'publish', 'exe', 'android', 'windows', 'mac'],
      run: () => store.openDialog({ kind: 'export' }),
    },
    {
      name: 'Export pictures and animations (sprite sheets, GIF, BMP, JSON)',
      group: 'Project',
      tags: ['sprite sheet', 'gif', 'bmp', 'png', 'aseprite', 'json', 'frames', 'download'],
      run: () => store.openDialog({ kind: 'asset-export' }),
    },
    { name: 'Download a backup file (.sfm)', group: 'Project', tags: ['backup', 'save file'], run: then(() => void store.exportPackage()) },
    // RECOV: Version History.
    { name: 'Version History', group: 'Project', tags: ['backup', 'restore', 'undo', 'versions', 'history', 'snapshot'], run: () => store.openDialog({ kind: 'versions' }) },
    {
      name: 'Create backup',
      group: 'Project',
      tags: ['backup', 'snapshot', 'version', 'keep'],
      run: then(() => void store.versions.createManual().catch((e: Error) => store.log('error', `No backup was made: ${e.message}`, true))),
    },
    { name: 'Recover project', group: 'Project', tags: ['recover', 'restore', 'lost', 'crash', 'deleted'], run: () => store.openDialog({ kind: 'versions', tab: 'recover' }) },
    { name: 'Backup and storage settings', group: 'Project', tags: ['backup', 'storage', 'space', 'retention'], run: () => store.openDialog({ kind: 'versions', tab: 'storage' }) },
    {
      name: 'New project',
      group: 'Project',
      tags: ['start', 'template', 'genre'],
      keys: 'Ctrl+N',
      run: then(() => store.guardUnsaved(() => store.openDialog({ kind: 'new-project' }), 'start a new project')),
    },
    { name: 'Open another project', group: 'Project', tags: ['home', 'projects'], keys: 'Ctrl+O', run: then(() => store.closeProject()) },
    { name: 'New map', group: 'Project', tags: ['level', 'add map'], run: () => store.openDialog({ kind: 'new-map' }) },
    { name: 'Change the map size', group: 'Map', tags: ['resize', 'bigger', 'smaller'], run: () => store.openDialog({ kind: 'resize-map' }) },
    { name: 'Undo', group: 'Edit', tags: ['back'], keys: 'Ctrl+Z', run: then(() => store.undo()) },
    { name: 'Redo', group: 'Edit', tags: [], keys: 'Ctrl+Y', run: then(() => store.redo()) },
    { name: 'Add a floor above', group: 'Map', tags: ['storey', 'level up', 'upstairs'], run: then(() => store.addFloor('top')) },
    { name: 'Add a floor below', group: 'Map', tags: ['basement', 'downstairs'], run: then(() => store.addFloor('bottom')) },
    { name: "Fit what's drawn in view", group: 'View', tags: ['zoom', 'fit'], keys: '0', run: then(() => store.fitView('drawn')) },
    { name: 'Show the whole map', group: 'View', tags: ['zoom out', 'fit'], run: then(() => store.fitView('whole')) },
    { name: 'Show or hide the grid', group: 'View', tags: ['lines'], keys: 'Shift+G', run: then(() => store.toggleLayer('grid')) },
    { name: 'Show or hide heights', group: 'View', tags: ['numbers', 'floor height'], keys: 'Shift+H', run: then(() => store.toggleLayer('heights')) },
    { name: 'Show or hide ceilings', group: 'View', tags: ['roof'], keys: 'Shift+C', run: then(() => store.toggleLayer('ceilings')) },
    { name: 'Game settings', group: 'Game', tags: ['rules', 'options'], run: () => store.openDialog({ kind: 'game-settings' }) },
    { name: 'Animation studio', group: 'Art', tags: ['animate', 'sprite', 'frames', 'draw'], run: () => store.openDialog({ kind: 'studio' }) },
    {
      name: '3D model to sprites',
      group: 'Art',
      tags: ['import', 'glb', 'gltf', 'obj', 'stl', 'blender', 'model', 'render', 'directions'],
      run: () => store.openDialog({ kind: 'model-import' }),
    },
    {
      name: 'Weapon Studio',
      group: 'Art',
      tags: ['weapon', 'gun', 'make', 'design', 'full auto', 'semi', 'burst', 'aim', 'scope', 'reload', 'melee', 'bow', 'crossbow'],
      run: () => store.openDialog({ kind: 'weapon-studio' }),
    },
    {
      name: 'Asset Studio',
      group: 'Art',
      tags: ['generate', 'texture', 'sprite', 'effect', 'sky', 'sign', 'hud', 'assets', 'ai'],
      run: () => store.openDialog({ kind: 'asset-studio' }),
    },
    {
      name: 'Music: listen to and make tunes',
      group: 'Sound',
      tags: ['music', 'tune', 'song', 'soundtrack', 'title music', 'map music', 'compose'],
      run: () => store.openDialog({ kind: 'music' }),
    },
    {
      name: 'Draw a texture (pixel art)',
      group: 'Art',
      tags: ['paint', 'pixel', 'wall picture'],
      run: () => store.openDialog({ kind: 'pixel-art', art: 'texture' }),
    },
    {
      name: 'Draw a sprite (pixel art)',
      group: 'Art',
      tags: ['paint', 'pixel', 'decoration'],
      run: () => store.openDialog({ kind: 'pixel-art', art: 'sprite' }),
    },
    { name: 'Keyboard shortcuts', group: 'Help', tags: ['keys', 'hotkeys', 'help'], keys: '?', run: () => store.openDialog({ kind: 'settings', tab: 'keys' }) },
    {
      name: store.getState().settings.basics ? 'Show everything' : 'Show just the basics',
      group: 'View',
      tags: ['beginner', 'advanced', 'simple', 'hide tabs', 'all tabs', 'basics', 'everything'],
      run: then(() => store.updateSettings({ basics: !store.getState().settings.basics })),
    },
    { name: 'Editor settings', group: 'Help', tags: ['recovery', 'autosave', 'preferences'], run: () => store.openDialog({ kind: 'settings' }) },
    {
      name: 'Replace a texture everywhere…',
      group: 'Map',
      tags: ['swap', 'change all', 'texture', 'floor', 'ceiling', 'wall', 'every map', 'find and replace'],
      run: () => store.openDialog({ kind: 'replace-texture' }),
    },
    {
      name: 'Restyle the selected rooms…',
      group: 'Map',
      tags: ['room style', 'look', 'theme', 'floor', 'ceiling', 'walls', 'furniture', 'apply'],
      run: () => store.openDialog({ kind: 'restyle-rooms' }),
    },
    {
      name: "Reset the selected rooms' textures",
      group: 'Map',
      tags: ['default', 'reset', 'floor', 'ceiling', 'walls', 'plain'],
      run: then(() => commands.resetRoomTextures()),
    },
  ];
  for (const [tab, name, tags] of GAME_TABS)
    out.push({ name: `Game settings: ${name}`, group: 'Game', tags, run: () => store.openDialog({ kind: 'game-settings', tab }) });
  for (const [tab, name, tags] of LIBRARY_TABS) out.push({ name: `Show the ${name} tab`, group: 'Library', tags, run: then(() => store.setSidebarTab(tab)) });
  for (const t of TOOLS) out.push({ name: `${t.name} tool`, group: 'Tools', tags: [t.hint], keys: t.key, run: then(() => store.setTool(t.id)) });
  for (const p of ROOM_PRESETS)
    out.push({
      name: p.name,
      group: 'Draw a room',
      tags: ['room', 'style', 'preset', 'furnished', p.description],
      run: then(() => {
        store.setTool('room');
        store.setOptions({ roomPreset: p.id });
        store.setBrush({ wall: p.wall, floor: p.floor, ceiling: p.ceiling });
      }),
    });
  for (const info of PLACEABLE) {
    const type = info.type as Exclude<ThingType, 'player_start'>;
    out.push({
      name: info.name,
      group: 'Place',
      tags: ['put', 'add', type.replace(/_/g, ' '), info.hint],
      run: then(() => {
        store.setBrush({ thing: type });
        store.setTool('thing');
      }),
    });
  }
  for (const d of BUILTIN_DECORATIONS)
    out.push({
      name: d.name,
      group: 'Place',
      tags: ['put', 'add', 'decoration', 'prop', ...(d.tags ?? []), ...(d.packs ?? [])],
      run: then(() => {
        store.setBrush({ thing: 'decoration', art: d.id });
        store.setTool('thing');
      }),
    });
  return out;
}

/** Commands whose name holds every typed word come before those found by their other words. */
function nameFirst(q: string, c: Command): number {
  const name = c.name.toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => name.includes(w))
    ? 1
    : 0;
}

/** What shows before anything is typed. */
const FIRST = ['Play-test the map', 'Save', 'Export the game', 'Game settings', 'Keyboard shortcuts', 'Undo', 'Add a floor above'];

export function CommandPalette() {
  const commands = useMemo(allCommands, []);
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const shown = useMemo(() => {
    if (!q.trim()) return FIRST.map((n) => commands.find((c) => c.name === n)!).filter(Boolean);
    return commands
      .map((c) => ({ c, item: { name: c.name, tags: [c.group, ...c.tags] } }))
      .filter((x) => matchesSearch(q, x.item))
      .sort((a, b) => searchScore(q, b.item) - searchScore(q, a.item) || nameFirst(q, b.c) - nameFirst(q, a.c) || a.c.name.length - b.c.name.length)
      .slice(0, 12)
      .map((x) => x.c);
  }, [q, commands]);
  const pick = Math.min(at, Math.max(0, shown.length - 1));
  return (
    <Modal title="Find a command" onClose={() => store.closeDialog()} testId="command-palette">
      <label className="cmd-search">
        <Search size={15} />
        <input
          className="text-input"
          placeholder="What do you want to do? (zombie, hands, export, lab room…)"
          value={q}
          data-testid="command-input"
          onChange={(e) => {
            setQ(e.target.value);
            setAt(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') setAt(Math.min(shown.length - 1, pick + 1));
            else if (e.key === 'ArrowUp') setAt(Math.max(0, pick - 1));
            else if (e.key === 'Enter' && shown[pick]) shown[pick].run();
            else return;
            e.preventDefault();
          }}
        />
      </label>
      <ul className="cmd-list" role="listbox" data-testid="command-list">
        {shown.map((c, i) => (
          <li key={c.name}>
            <button
              role="option"
              aria-selected={i === pick}
              className={`cmd-item${i === pick ? ' on' : ''}`}
              onMouseEnter={() => setAt(i)}
              onClick={() => c.run()}
              data-testid="command-item"
            >
              <span className="cmd-group">{c.group}</span>
              <span className="cmd-name">{c.name}</span>
              {c.keys && <kbd>{c.keys}</kbd>}
            </button>
          </li>
        ))}
        {!shown.length && <li className="muted cmd-none">Nothing matches. Try another word.</li>}
      </ul>
    </Modal>
  );
}
