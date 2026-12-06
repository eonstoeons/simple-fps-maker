/**
 * window.sfm: a stable, documented way for scripts, tests and (later) AI
 * tools to drive the editor without clicking pixels. Every call goes through
 * the same commands and undo history as the mouse.
 *
 * Coordinates are map cells: x to the right, y downwards, from 0.
 */
import { BUILTIN_TEXTURES } from '../assets/builtin';
import { decodeImage } from '../editor/art';
import { LOOKS, normalizeSheet, type LookId, type SpriteSheet } from '../project/media';
import { dataUrlBytes } from '../studio/bytes';
import { commands } from '../editor/commands';
import type { GameState } from '../editor/components/PlayView';
import { getActiveGame, getShell, requestDifficulty } from '../player/active';
import { newCampaign, newEpisode, parseTarget, type Campaign, type Episode } from '../project/campaign';
import {
  newCutscene,
  newDocument,
  newEvent,
  newSequence,
  newSlide,
  type Cutscene,
  type GameEvent,
  type Slide,
  type StoryDocument,
  type StorySequence,
} from '../project/story';
import { placeWindow, type WindowSize } from '../project/ops';
import type { Actions, Controls, QuickSave } from '../runtime/game';
import type { Preset } from '../runtime/renderer';
import { store } from '../editor/store';
import { levelProblems } from '../editor/problems';
import { TEMPLATES, type TemplateId } from '../project/templates';
import { paintCells, cellIndex, updateCells } from '../project/ops';
import type { AmmoType, CellPos, Difficulty, Environment, Floor, GameSettings, HazardKind, Level, Lift, LightFx, Project, ThingType } from '../project/types';
import { copyArea, pasteArea } from '../project/clip';
import { HAZARDS, POWERS } from '../project/powers';
import { clipboard } from '../editor/clipboard';
import { PLACEABLE, type WeaponId } from '../project/things';
import type { ToolId } from '../editor/types';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

function needLevel(): Level {
  const l = store.level;
  if (!l) throw new Error('No map is open. Open or create a project first.');
  return l;
}

function needFloor(): Floor {
  needLevel();
  return store.floor!;
}

export const automation = {
  /**
   * 8: the Animation studio (window.studio, docs/STUDIO_API.md); addSheet and setLook; an enemy's own
   *    sprite sheet can have side and back views; a weapon's own sheet can have a reload animation.
   * 7: new weapons, bows and crossbows (archery settings, drawAndRelease), aiming down the sights
   *    (settings.aim, weapons[w].aim), the flashlight (settings.flashlight, play.flashlight), number-key
   *    slots (play.slot), four enemies, wall stations (charger, medic_station), more pickups.
   * 6: multiplayer (Advanced mode), bots, play.match and play.respawn.
   * 5: lifts, secret areas, floors that hurt, light effects, exploding barrels, teleporters,
   *    power-ups (and their settings), the Warlord boss, copy and paste, quick save, the automap.
   * 4: enemies, keys, switches and exits; game settings and difficulty; pixel art.
   * 3: weapons and pickups (placeThing), jumping, shooting. 2: maps have floors.
   */
  version: 8,

  // --- reading
  /** A copy of the open project (changes to it do nothing). */
  getProject(): Project | null {
    const p = store.getState().project;
    return p ? clone(p) : null;
  },
  /** A copy of the map being edited. */
  getLevel(): Level | null {
    return store.level ? clone(store.level) : null;
  },
  getCell(x: number, y: number) {
    const l = needFloor();
    return x >= 0 && y >= 0 && x < l.width && y < l.height ? clone(l.cells[cellIndex(l, x, y)]) : null;
  },
  // --- floors
  /** The floors of the current map, bottom to top, and which one is being edited. */
  floors(): { id: string; name: string; elevation: number; current: boolean }[] {
    const cur = needFloor().id;
    return needLevel().floors.map((f) => ({ id: f.id, name: f.name, elevation: f.elevation, current: f.id === cur }));
  },
  /** Edit another floor, by id or by number from the bottom (0 = lowest). */
  switchFloor(which: string | number): boolean {
    const l = needLevel();
    const f = typeof which === 'number' ? l.floors[which] : l.floors.find((x) => x.id === which);
    if (!f) return false;
    store.switchFloor(f.id);
    return store.floor?.id === f.id;
  },
  /** Add an empty floor on top of the building (or below it) and switch to it. Returns its id. */
  addFloor(where: 'top' | 'bottom' = 'top'): string | null {
    const before = needLevel().floors.length;
    store.addFloor(where);
    return needLevel().floors.length > before ? store.floor!.id : null;
  },
  /** Change the map's atmosphere, e.g. setEnvironment({ rain: true }). */
  setEnvironment(patch: Partial<Environment>): boolean {
    return store.setEnvironment(patch);
  },
  /** Problems on the current map, as shown in the Problems panel. */
  problems() {
    return clone(levelProblems(needLevel()));
  },
  textures() {
    return BUILTIN_TEXTURES.map(({ id, name, category }) => ({ id, name, category }));
  },
  templates() {
    return TEMPLATES.map(({ id, name, description }) => ({ id, name, description }));
  },
  /** The map view: pixels per cell and where the map's corner is on the canvas (for tests and tools that must click). */
  getView() {
    return { ...store.view };
  },
  /** Move or zoom the map view (any of zoom, x, y). */
  setView(view: Partial<{ zoom: number; x: number; y: number }>): void {
    store.setView({ ...store.view, ...view });
  },
  /** Names of the steps Undo and Redo would take, oldest first. */
  history(): { undo: string[]; redo: string[] } {
    const s = store.getState();
    return { undo: s.past.map((e) => e.label), redo: s.future.map((e) => e.label) };
  },
  isDirty(): boolean {
    return store.dirty;
  },
  listProjects() {
    return clone(store.getState().projects);
  },

  // --- projects
  newProject(name: string, template: TemplateId = 'starter-room'): Promise<void> {
    return store.createProject(name, template);
  },
  openProject(id: string): Promise<void> {
    return store.openProject(id);
  },
  save(): Promise<boolean> {
    return store.save();
  },
  /**
   * The open project as a backup file (.sfm, the same as Backup in the editor), for a script to save to disk:
   * `fs.writeFileSync(name, Buffer.from(base64, 'base64'))`. The owner opens it with Open → Import.
   */
  async backupFile(): Promise<{ name: string; base64: string; bytes: number }> {
    const { name, bytes } = await store.packageBytes();
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { name, base64: btoa(bin), bytes: bytes.length };
  },
  /**
   * Add a project from a backup file (.sfm, or an exported game .html) given as base64, and open it.
   * If this browser already has that project, the import is added as a copy. Returns its id, or null.
   */
  async importBackup(base64: string): Promise<string | null> {
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const before = new Set(store.getState().projects.map((p) => p.id));
    await store.importPackage(new Blob([bytes]), 'backup.sfm');
    const d = store.getState().dialog;
    if (d?.kind === 'import-conflict') d.onCopy();
    const newOne = () => store.getState().projects.find((p) => !before.has(p.id));
    for (let i = 0; i < 100 && !newOne(); i++) await new Promise((r) => setTimeout(r, 30));
    const added = newOne();
    if (!added) return null;
    await store.openProject(added.id);
    return added.id;
  },
  addMap(template: TemplateId = 'empty', name?: string): string {
    store.addLevel(template, name);
    return store.getState().levelId!;
  },
  switchMap(id: string): void {
    store.switchLevel(id);
  },

  // --- building (each call is one undo step)
  createRoom(
    x: number,
    y: number,
    w: number,
    h: number,
    opts?: { wall?: string; floor?: string; ceiling?: string; floorHeight?: number; roomHeight?: number },
  ): boolean {
    applyBrush(opts);
    if (opts?.floorHeight !== undefined) store.setOptions({ roomFloorHeight: opts.floorHeight });
    if (opts?.roomHeight !== undefined) store.setOptions({ roomCeilingHeight: opts.roomHeight });
    return commands.room({ x, y, w, h });
  },
  /** Connect two points with a corridor; it cuts through walls on the way. */
  connect(
    from: CellPos,
    to: CellPos,
    opts?: { width?: number; bend?: 'horizontal-first' | 'vertical-first'; wall?: string; floor?: string; ceiling?: string },
  ): boolean {
    applyBrush(opts);
    if (opts?.width) store.setOptions({ corridorWidth: opts.width });
    if (opts?.bend) store.setOptions({ corridorBend: opts.bend });
    return commands.corridor(from, to);
  },
  createStairs(from: CellPos, to: CellPos, opts?: { direction?: 'up' | 'down' | 'next-floor'; stepHeight?: 1 | 2; width?: number; step?: string }): boolean {
    if (opts?.direction) store.setOptions({ stairsDirection: opts.direction });
    if (opts?.stepHeight) store.setOptions({ stairsStep: opts.stepHeight });
    if (opts?.width) store.setOptions({ stairsWidth: opts.width });
    if (opts?.step) store.setBrush({ step: opts.step });
    return commands.stairs(from, to);
  },
  /** A door; remote: true makes it open only with a linked switch or button. */
  placeDoor(x: number, y: number, opts?: { texture?: string; key?: 'red' | 'blue' | 'yellow' | null; remote?: boolean }): boolean {
    if (opts?.texture) store.setBrush({ door: opts.texture });
    if (opts?.key !== undefined) store.setOptions({ doorKey: opts.key ?? 'none' });
    const ok = commands.door({ x, y });
    if (!ok || !opts?.remote) return ok;
    return store.editFloor('Door opens only with a switch', (l) =>
      updateCells(l, [cellIndex(l, x, y)], (c) => (c.door ? { ...c, door: { ...c.door, remote: true } } : c)),
    );
  },
  placePlayerStart(x: number, y: number, angle?: number): boolean {
    return commands.playerStart({ x, y }, angle);
  },
  /**
   * Put an object on an open floor cell of the floor being edited, e.g. placeThing(4, 3, 'weapon_shotgun').
   * Returns its id, or null if it cannot go there. Switches and buttons need a wall beside the cell;
   * angle picks which wall (0 east, 90 south, 180 west, 270 north). Decorations need props.art.
   */
  placeThing(
    x: number,
    y: number,
    type: Exclude<ThingType, 'player_start'>,
    opts?: { angle?: number; props?: Record<string, string | number | boolean> },
  ): string | null {
    if (!commands.placeThing({ x, y }, type, { props: opts?.props })) return null;
    const t = needFloor().things.find((th) => th.type === type && Math.floor(th.x) === x && Math.floor(th.y) === y);
    if (!t) return null;
    if (opts?.angle !== undefined) commands.setThingAngle(t.id, opts.angle);
    return t.id;
  },
  /** Change an object's settings, e.g. setThingProps(id, { health: 200, ambush: true, hard: false }). undefined removes one. */
  setThingProps(id: string, patch: Record<string, string | number | boolean | undefined>): boolean {
    return commands.setThingProps(id, patch);
  },
  /** Link (or unlink, if already linked) the door at x, y to a switch or button. Lift cells can be linked too. */
  linkDoor(switchId: string, x: number, y: number): boolean {
    return commands.toggleLink(switchId, { x, y });
  },
  /** Link (or unlink) a door or lift cell to a switch or button: the same as linkDoor. */
  linkSwitch(switchId: string, x: number, y: number): boolean {
    return commands.toggleLink(switchId, { x, y });
  },

  // --- special cells (version 5). Each works on the given floor cells of the floor being edited.
  /**
   * Make cells a lift (null: stop being one). `to` is the other end of its trip in height steps,
   * like floorHeight (default: one wall, 8 steps, above where it rests). `wait` seconds at the top (3),
   * `speed` steps per second (16), `touch`: goes when stepped on (otherwise E, or a linked switch).
   * Joined lift cells with the same settings move together.
   */
  setLift(cells: CellPos[], lift: Partial<Lift> | null = {}): boolean {
    automation.select(cells);
    return commands.setSelectionLift(lift);
  },
  /** Mark cells as a secret area (counted on the score screen when the player steps in). */
  setSecret(cells: CellPos[], on = true): boolean {
    automation.select(cells);
    return commands.setSelectionSecret(on);
  },
  /** Make floors hurt: 'slime', 'acid' or 'lava' (null: stop). `texture` also paints the matching floor. */
  setHazard(cells: CellPos[], kind: HazardKind | null, texture = true): boolean {
    automation.select(cells);
    return commands.setSelectionHazard(kind, texture);
  },
  /** A light effect: 'flicker', 'pulse', 'strobe' or 'fire' (null: steady light). */
  setLightEffect(cells: CellPos[], fx: LightFx | null): boolean {
    automation.select(cells);
    return commands.setSelectionLightFx(fx);
  },
  /**
   * A teleporter pad at x, y and its destination at destX, destY (on `destFloor`, default the same floor),
   * where the player arrives facing `angle` (0 east, 90 south, 180 west, 270 north).
   * Returns both ids, or null if either cannot go there.
   */
  placeTeleporter(
    x: number,
    y: number,
    destX: number,
    destY: number,
    opts?: { destFloor?: string | number; angle?: number },
  ): { teleporter: string; destination: string } | null {
    const here = needFloor().id;
    if (opts?.destFloor !== undefined && !automation.switchFloor(opts.destFloor)) return null;
    const destination = automation.placeThing(destX, destY, 'teleport_dest', { angle: opts?.angle ?? 0 });
    if (needFloor().id !== here) store.switchFloor(here);
    if (!destination) return null;
    const teleporter = automation.placeThing(x, y, 'teleporter', { props: { to: destination } });
    if (!teleporter) return null;
    return { teleporter, destination };
  },
  /** Copy part of the floor being edited (a rectangle, or a list of cells) with the objects in it. Returns its size, or null. */
  copyArea(area: { x: number; y: number; w: number; h: number } | CellPos[]): { w: number; h: number } | null {
    const l = needFloor();
    const cells: CellPos[] = Array.isArray(area) ? area : [];
    if (!Array.isArray(area)) for (let y = area.y; y < area.y + area.h; y++) for (let x = area.x; x < area.x + area.w; x++) cells.push({ x, y });
    const idx = cells.filter((c) => c.x >= 0 && c.y >= 0 && c.x < l.width && c.y < l.height).map((c) => cellIndex(l, c.x, c.y));
    const clip = copyArea(l, idx);
    clipboard.set(clip);
    return clip ? { w: clip.w, h: clip.h } : null;
  },
  /** Paste what copyArea copied with its top-left corner at x, y (on the floor being edited, which may be another floor or map). */
  pasteArea(x: number, y: number): boolean {
    const clip = clipboard.get();
    if (!clip) return false;
    return store.editFloor('Paste', (l) => pasteArea(l, clip, { x, y }).floor);
  },
  /** Every power-up: its object type, what it does, and the settings it has (change them with setGameSettings({ powerups: … })). */
  powerUps() {
    const s = needProject().settings.powerups;
    return POWERS.map((p) => ({ id: p.id, type: p.thing, name: p.name, hint: p.hint, fields: p.fields.map((f) => ({ ...f })), settings: { ...s[p.id] } }));
  },
  /** Floors that hurt, with their matching texture and damage per second. */
  hazards() {
    const s = needProject().settings.hazards;
    return HAZARDS.map((h) => ({ ...h, damage: s[h.id] }));
  },
  /** The project's game settings: difficulty levels, weapons, enemies, starting ammo. */
  gameSettings(): GameSettings {
    return clone(needProject().settings);
  },
  /** Change game settings, e.g. setGameSettings({ enemies: { zombie: { health: 10 } } }). Missing parts stay as they are. */
  setGameSettings(
    patch: DeepPartial<
      Pick<GameSettings, 'difficulty' | 'weapons' | 'enemies' | 'player' | 'powerups' | 'hazards' | 'barrels' | 'multiplayer' | 'flashlight' | 'aim'>
    >,
  ): void {
    store.updateGameSettings('Change game settings', (s) => merge(s, patch));
  },
  /** The project's own pictures (pixel art). */
  art() {
    return needProject()
      .assets.filter((a) => a.kind === 'texture' || a.kind === 'sprite')
      .map((a) => clone(a));
  },
  /**
   * Add a sprite sheet to the project's sprites: the picture (a PNG data URL) and its description
   * { frameW, frameH, animations: [{ name, frames, fps, loop }] } (docs/SPRITE_SHEETS.md), as
   * studio.exportSheet() gives them. Returns its id.
   */
  async addSheet(name: string, png: string, sheet: SpriteSheet): Promise<string> {
    const img = await decodeImage(dataUrlBytes(png));
    if (!img) throw new Error('The sheet picture could not be read. Give a PNG as a data URL.');
    const s = normalizeSheet(sheet, img.width, img.height);
    if (!s) throw new Error('The sheet description could not be used with this picture: see docs/SPRITE_SHEETS.md.');
    const id = await store.saveSheet({ name, canvas: img, sheet: s });
    if (!id) throw new Error('The sheet could not be added (is a project open?).');
    return id;
  },
  /**
   * Use one of the project's sprites (or sheets) as the look of an enemy, a weapon in hand or an
   * object, e.g. setLook('enemy_zombie', id); null goes back to the built-in look. The ids are in
   * studio.looks().
   */
  setLook(look: LookId, assetId: string | null): void {
    if (!LOOKS.some((l) => l.id === look)) throw new Error(`"${look}" is not something a sprite can be the look of. See studio.looks().`);
    if (assetId && !needProject().assets.some((a) => a.id === assetId && a.kind === 'sprite')) throw new Error(`There is no sprite "${assetId}" in this project.`);
    store.setLook(look, assetId);
  },
  /** Make a picture for the project from rows of colours ('#rrggbb', or '' for see-through), as a texture or sprite. Returns its id. */
  async addArt(name: string, kind: 'texture' | 'sprite', rows: string[][], category?: 'wall' | 'floor' | 'ceiling'): Promise<string | null> {
    const n = rows.length;
    const c = document.createElement('canvas');
    c.width = n;
    c.height = n;
    const g = c.getContext('2d')!;
    rows.forEach((row, y) =>
      row.forEach((col, x) => {
        if (!col) return;
        g.fillStyle = col;
        g.fillRect(x, y, 1, 1);
      }),
    );
    return store.saveArt({ name, kind, category, canvas: c });
  },
  /** Objects on the floor being edited. */
  things(): { id: string; type: ThingType; x: number; y: number; angle: number }[] {
    return needFloor().things.map(({ id, type, x, y, angle }) => ({ id, type, x, y, angle }));
  },
  removeThing(id: string): boolean {
    return commands.deleteThing(id);
  },
  /** Everything the Place Object tool can put down. */
  thingTypes() {
    return PLACEABLE.map(({ type, name, tab }) => ({ type, name, tab }));
  },
  /** The creator's "Players can jump" setting. */
  setAllowJump(on: boolean): void {
    store.setAllowJump(on);
  },
  paint(cells: CellPos[], what: 'wall' | 'floor' | 'ceiling' | 'erase', texture?: string): boolean {
    const b = store.getState().brush;
    const paint =
      what === 'erase'
        ? ({ mode: 'erase' } as const)
        : what === 'wall'
          ? ({ mode: 'wall', texture: texture ?? b.wall } as const)
          : what === 'floor'
            ? ({ mode: 'floor', texture: texture ?? b.floor, ceiling: b.ceiling } as const)
            : ({ mode: 'ceiling', texture: texture ?? b.ceiling } as const);
    return store.editFloor(what === 'erase' ? 'Erase' : `Paint ${what}`, (l) => paintCells(l, cells, paint));
  },
  fill(x: number, y: number, layer: 'floor' | 'wall' | 'ceiling', texture?: string): boolean {
    if (texture) store.setBrush(layer === 'wall' ? { wall: texture } : layer === 'ceiling' ? { ceiling: texture } : { floor: texture });
    return commands.fill({ x, y }, layer);
  },
  /** Select cells, then use setHeights / setLight / setTexture on them. */
  select(cells: CellPos[]): void {
    const l = needFloor();
    store.setSelection({ cells: cells.filter((c) => c.x >= 0 && c.y >= 0 && c.x < l.width && c.y < l.height).map((c) => cellIndex(l, c.x, c.y)) });
  },
  selectRoom(x: number, y: number): number {
    commands.selectRoom({ x, y });
    return store.getState().selection.cells.length;
  },
  setHeights(h: { floorHeight?: number; ceilingHeight?: number }): boolean {
    return commands.setSelectionHeights(h);
  },
  setLight(light: number): boolean {
    return commands.setSelectionLight(light);
  },
  setTexture(slot: 'wall' | 'floor' | 'ceiling', texture: string): boolean {
    return commands.setSelectionTexture(slot, texture);
  },
  undo(): void {
    store.undo();
  },
  redo(): void {
    store.redo();
  },
  setTool(tool: ToolId): void {
    store.setTool(tool);
  },
  /** Cut a window into the wall at x, y. Returns the reason when it cannot go there. */
  placeWindow(x: number, y: number, size: WindowSize = 'small'): true | string {
    const floor = store.floor;
    if (!floor) return 'No map is open.';
    const next = placeWindow(floor, { x, y }, size);
    if (typeof next === 'string') return next;
    store.editFloor('Cut window', () => next);
    return true;
  },
  /** Story, episodes and campaigns: add them in code. Each returns the new id. */
  story: {
    addSequence(name: string, slides: Partial<Slide>[] = [{}], patch: Partial<StorySequence> = {}): string {
      const q = { ...newSequence(name), ...patch, slides: slides.map((sl) => newSlide(sl)) };
      store.editStory('New story sequence', (s) => ({ ...s, sequences: [...s.sequences, q] }));
      return q.id;
    },
    addDocument(name: string, patch: Partial<StoryDocument> = {}): string {
      const d = { ...newDocument(name), ...patch };
      store.editStory('New document', (s) => ({ ...s, documents: [...s.documents, d] }));
      return d.id;
    },
    addEvent(name: string, trigger: GameEvent['trigger'], actions: GameEvent['actions'], once = true): string {
      const e = { ...newEvent(name, trigger.kind), trigger, actions, once };
      store.editLevelStory('New event', (s) => ({ ...s, events: [...s.events, e] }));
      return e.id;
    },
    addCutscene(name: string, steps: Cutscene['steps'], skippable = true): string {
      const c = { ...newCutscene(name), steps, skippable };
      store.editLevelStory('New cutscene', (s) => ({ ...s, cutscenes: [...s.cutscenes, c] }));
      return c.id;
    },
    setMapStory(patch: { intro?: string | null; outro?: string | null }): void {
      store.editLevelStory('Change map story', (s) => ({ ...s, ...patch }));
    },
    addEpisode(name: string, levels: string[], patch: Partial<Episode> = {}): string {
      const e = { ...newEpisode(name, levels), ...patch };
      store.editEpisodes('New episode', (list) => [...list, e]);
      return e.id;
    },
    addCampaign(name: string, episodes: string[], patch: Partial<Campaign> = {}): string {
      const c = { ...newCampaign(name, episodes), ...patch };
      store.editCampaigns('New campaign', (list) => [...list, c]);
      return c.id;
    },
  },
  /** The game's own screens (title, story, episode cards) while playing from the title screen. */
  shell: {
    screen(): string | null {
      return getShell()?.screen() ?? null;
    },
    skipStory(): boolean {
      return getShell()?.skipStory() ?? false;
    },
    position() {
      return getShell()?.position() ?? null;
    },
    journal(): string[] {
      return getShell()?.journal() ?? [];
    },
  },
  /** The playtest: start it, drive it and read it. */
  play: {
    /** Start playing the current map. Resolves once the game is running (false if it cannot start). */
    async start(timeoutMs = 10_000): Promise<boolean> {
      if (!store.startPlay() && !store.getState().play) return false;
      const until = Date.now() + timeoutMs;
      while (Date.now() < until) {
        const g = getActiveGame();
        if (g && g.frames > 0) return true;
        await new Promise((r) => setTimeout(r, 30));
      }
      return false;
    },
    /** Play the whole game ('maps', 'episode:<id>', 'campaign:<id>') from its title screen. Resolves when the title screen shows. */
    async startGame(target = 'maps', timeoutMs = 10_000): Promise<boolean> {
      if (!store.startPlay(parseTarget(target), true)) return false;
      const until = Date.now() + timeoutMs;
      while (Date.now() < until) {
        if (getShell()?.screen() === 'title') return true;
        await new Promise((r) => setTimeout(r, 30));
      }
      return false;
    },
    stop(): void {
      store.stopPlay();
    },
    playCutscene(id: string): boolean {
      return needGame().playCutscene(id);
    },
    skipCutscene(): void {
      needGame().skipCutscene();
    },
    state(): GameState | null {
      return getActiveGame()?.state() ?? null;
    },
    /** A multiplayer game: the mode, the match (scores, clock, wave) and everyone in it. Null when no game is running. */
    match() {
      return getActiveGame()?.matchInfo() ?? null;
    },
    /** Come back after dying in a multiplayer game (when the wait is over). */
    respawn(): boolean {
      const g = needGame();
      if (!g.dead || g.deadTime < g.respawnWait()) return false;
      g.respawnLocal();
      return true;
    },
    /** Hold the given controls for `seconds` of game time (runs instantly), then draw a frame. */
    simulate(controls: Partial<Controls> & Actions, seconds: number): GameState {
      const g = needGame();
      g.simulate(controls, seconds);
      return g.state();
    },
    /** Turn to face a compass angle in degrees (0 east, 90 south, 180 west, 270 north). */
    face(angle: number, pitch = 0): GameState {
      const g = needGame();
      g.player.yaw = (angle * Math.PI) / 180;
      g.player.pitch = pitch;
      g.simulate({}, 0);
      return g.state();
    },
    teleport(x: number, y: number, floor = 0): GameState {
      const g = needGame();
      g.teleport(x, y, floor);
      g.simulate({}, 0);
      return g.state();
    },
    setRain(on: boolean): void {
      needGame().setRain(on);
    },
    setPreset(preset: Preset): void {
      needGame().setPreset(preset);
    },
    addSprite(x: number, y: number, floor = 0): void {
      needGame().addSprite(x, y, floor);
    },
    /** Brightness and coverage of the last picture drawn. */
    sample() {
      return needGame().renderer.sample();
    },
    /**
     * Stop game time from running by itself (true), so that only simulate() and fire()
     * move it on: steps then never depend on how fast the computer is. false lets it run again.
     */
    holdTime(on = true): void {
      const g = needGame();
      g.timeHeld = on;
      g.acc = 0;
    },
    /** Hold fire for `seconds` (with any other controls), then draw a frame. */
    fire(seconds = 0.05, controls: Partial<Controls> & Actions = {}): GameState {
      const g = needGame();
      g.simulate({ ...controls, fire: true }, seconds);
      return g.state();
    },
    /** Turn the flashlight on or off (like F). Does nothing when the game has no flashlight. */
    flashlight(): GameState {
      const g = needGame();
      g.toggleFlashlight();
      g.simulate({}, 0);
      return g.state();
    },
    /** Press a number key: 1 to 9, or 10 for 0. Pressing it again goes to the next weapon in that slot. */
    slot(n: number): GameState {
      const g = needGame();
      g.selectSlot(n);
      g.simulate({}, 0);
      return g.state();
    },
    /** Draw a bow for `seconds`, then let go (it shoots). Other weapons just fire for that long. */
    drawAndRelease(seconds: number, controls: Partial<Controls> & Actions = {}): GameState {
      const g = needGame();
      g.simulate({ ...controls, fire: true }, seconds);
      g.simulate({ ...controls, fire: false }, 1 / 60);
      return g.state();
    },
    give(weapon: WeaponId): GameState {
      const g = needGame();
      g.giveWeapon(weapon);
      g.simulate({}, 0);
      return g.state();
    },
    setCondition(health: number, armor?: number): GameState {
      const g = needGame();
      g.setCondition(health, armor);
      g.simulate({}, 0);
      return g.state();
    },
    damage(amount: number): GameState {
      const g = needGame();
      g.damage(amount);
      g.simulate({}, 0);
      return g.state();
    },
    restart(): GameState {
      const g = needGame();
      g.restart();
      g.simulate({}, 0);
      return g.state();
    },
    /** Restart the playtest on another difficulty. Resolves once the new game is running. */
    async setDifficulty(d: Difficulty, timeoutMs = 10_000): Promise<boolean> {
      const old = getActiveGame();
      if (!requestDifficulty(d)) return false;
      const until = Date.now() + timeoutMs;
      while (Date.now() < until) {
        const g = getActiveGame();
        if (g && g !== old && g.frames > 0) return true;
        await new Promise((r) => setTimeout(r, 30));
      }
      return false;
    },
    setReserve(ammo: AmmoType, n: number): GameState {
      const g = needGame();
      g.setReserve(ammo, n);
      g.simulate({}, 0);
      return g.state();
    },
    /** Every enemy notices the player at once. */
    wakeAll(): GameState {
      const g = needGame();
      g.wakeAll();
      g.simulate({}, 0);
      return g.state();
    },
    moveEnemy(id: string, x: number, y: number, floor = 0): GameState {
      const g = needGame();
      g.moveEnemy(id, x, y, floor);
      g.simulate({}, 0);
      return g.state();
    },
    /** Press E once (doors, switches, buttons) and let `seconds` pass. */
    use(seconds = 0.05): GameState {
      const g = needGame();
      g.simulate({ use: true }, seconds);
      return g.state();
    },
    /** Quick save (like F5 in the game). False when it cannot save now (dead, finished, in a cutscene). */
    quickSave(): boolean {
      const g = needGame();
      const snap = g.snapshot();
      if (!snap) return false;
      quickSaved = snap;
      return true;
    },
    /** Go back to the last quick save (like F9). Returns the state, or null without one. */
    quickLoad(): GameState | null {
      const g = needGame();
      if (!quickSaved || !g.restore(quickSaved)) return null;
      return g.state();
    },
    /** What the automap (Tab) shows: the player's floor, seen cells, doors, lifts, exits, teleporters. */
    automap() {
      const v = needGame().automap();
      return { ...v, seen: Array.from(v.seen) };
    },
    /** Steps an enemy at x, y, z would walk to reach the player (-1: no way there). */
    navDistance(x: number, y: number, z = 0): number {
      return needGame().navDistance(x, y, z);
    },
  },
};

type DeepPartial<T> = { [K in keyof T]?: NonNullable<T[K]> extends object ? DeepPartial<NonNullable<T[K]>> : T[K] };

let quickSaved: QuickSave | null = null;

function merge<T>(base: T, patch: unknown): T {
  if (typeof patch !== 'object' || patch === null || Array.isArray(patch)) return (patch === undefined ? base : patch) as T;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(patch)) out[k] = merge(out[k], v);
  return out as T;
}

function needProject(): Project {
  const p = store.getState().project;
  if (!p) throw new Error('No project is open.');
  return p;
}

function needGame() {
  const g = getActiveGame();
  if (!g) throw new Error('The game is not running. Call sfm.play.start() first.');
  return g;
}

function applyBrush(opts?: { wall?: string; floor?: string; ceiling?: string }): void {
  if (!opts) return;
  const patch: Record<string, string> = {};
  if (opts.wall) patch.wall = opts.wall;
  if (opts.floor) patch.floor = opts.floor;
  if (opts.ceiling) patch.ceiling = opts.ceiling;
  if (Object.keys(patch).length) store.setBrush(patch);
}

export type Automation = typeof automation;

declare global {
  interface Window {
    sfm: Automation;
  }
}
