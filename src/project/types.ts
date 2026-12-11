/**
 * The project data model. This is the contract between the editor, the
 * game runtime, the exporter and any future AI tooling.
 *
 * Everything here is plain JSON-compatible data. The editor never stores
 * UI state in a Project, and the runtime only ever reads a Project.
 *
 * Map coordinates: x grows to the right (east), y grows downwards (south).
 * One grid cell is one map unit wide. Cell (x, y) covers [x, x+1) × [y, y+1).
 *
 * Heights are whole numbers of "height steps". HEIGHT_STEPS_PER_WALL (8)
 * steps make one standard wall, which is as tall as a cell is wide.
 */
import type { MultiplayerSettings } from './multiplayer';
import type { MapTypes } from './mapTypes';
import type { FlashlightSettings } from './flashlight';
import type { HandSettings } from './hands';
import type { HudSettings } from './hud';
import type { AimSettings, WeaponAim } from './aiming';
import type { Campaign, Episode } from './campaign';
import type { ExportSettings } from './exporting';
import type { LookId, SoundId, SpriteSheet, StudioLayers, TextureAdjust } from './media';
import type { SkyId } from './skies';
import type { LevelStory, Story } from './story';
import type { TouchSettings } from './touch';
import type { ControllerSettings } from './controller';
import type { FeelOverrides } from './feel';
import type { MusicRecipe } from '../music/types';

export const PROJECT_FORMAT = 'simple-fps-maker/project';
/** 2: maps hold a stack of floors (was one grid per map in version 1). */
export const PROJECT_VERSION = 2;

/** Ceiling texture id that means "open to the sky". */
export const SKY = 'sky';
/** Floor texture id that means "no floor here: an opening down to the floor below". */
export const OPEN = 'open';

/** Height steps in one standard wall (a wall as tall as a cell is wide). */
export const HEIGHT_STEPS_PER_WALL = 8;
/** Default room: floor at 0, ceiling at 8 (one standard wall tall). */
export const DEFAULT_FLOOR_HEIGHT = 0;
export const DEFAULT_CEILING_HEIGHT = 8;
/** The player can walk up a ledge this many steps high (stairs use 1 or 2). */
export const MAX_STEP_UP = 2;
/** The player needs this much room between floor and ceiling to fit. */
export const PLAYER_HEIGHT = 6;
export const MIN_HEIGHT = -64;
export const MAX_HEIGHT = 128;

export const MIN_MAP_SIZE = 8;
/**
 * The biggest map side, in cells. Measured (2026-12): a fully built 512 × 512 floor still saves and
 * opens in about a second, plays smoothly and pans smoothly up close in the editor; at 768 a full floor
 * takes 4 to 10 seconds to save and open and the game and editor slow down. What a map costs follows
 * what is built on it, not its size: empty space is stored as runs and costs little.
 */
export const MAX_MAP_SIZE = 512;

/** A map can stack up to this many floors (storeys). */
export const MAX_FLOORS = 64;
/** Default height between one floor and the next: an 8-step room plus a 2-step slab. */
export const FLOOR_SPACING = 10;
/**
 * Safeguard for memory and speed on phones: width × height × floors may not
 * exceed this. 64 floors fit at 128 × 128; a 256 × 256 map can have 16 floors, a 512 × 512 map 4.
 */
export const MAX_TOTAL_CELLS = 1 << 20;
/** Floors can be placed between these heights (in height steps). */
export const MIN_ELEVATION = -1024;
export const MAX_ELEVATION = 2048;

/**
 * empty: nothing here, outside the level. The runtime treats it as solid.
 * wall:  a solid block painted with `wall`.
 * floor: open space the player can stand in.
 */
export type CellKind = 'empty' | 'wall' | 'floor';

export type KeyColor = 'red' | 'blue' | 'yellow';
export const KEY_COLORS: readonly KeyColor[] = ['red', 'blue', 'yellow'];

/**
 * A door sits in an open cell. In the runtime it is a block whose ceiling
 * drops to the floor when closed and rises to `ceilingHeight` when open
 * (classic raising door), so doors use the same height system as stairs.
 */
export interface Door {
  /** Key the player needs, or null for an ordinary door. */
  key: KeyColor | null;
  /** Texture of the door panel. */
  texture: string;
  /** Opens only from a switch or button linked to it, never by hand. */
  remote?: boolean;
}

/** Floors that hurt whoever stands on them. How much is set in Game settings. */
export type HazardKind = 'slime' | 'acid' | 'lava';
export const HAZARD_KINDS: readonly HazardKind[] = ['slime', 'acid', 'lava'];

/** How water looks. */
export type WaterColor = 'clear' | 'murky' | 'sewer' | 'blood';
export const WATER_COLORS: readonly WaterColor[] = ['clear', 'murky', 'sewer', 'blood'];
/** Water this deep or less (height steps) is waded through; deeper water is swum in. */
export const WADE_DEPTH = 4;
export const MAX_WATER_DEPTH = 64;
/** A swimmer's feet are this far below the surface when they float at the top. */
export const SWIM_FEET = 2;

/**
 * Water filling a floor cell up to `depth` height steps above its floor.
 * WADE_DEPTH or less is shallow (wading); deeper is swimming, with breath.
 * Water deeper than the room is tall fills it to the ceiling (an underwater passage).
 */
export interface Water {
  depth: number;
  color: WaterColor;
  /** A current that pushes whoever is in it: compass angle in degrees (0 east, 90 south) and cells per second. */
  current?: { angle: number; speed: number };
  /** The water hurts like this floor hazard (acid water burns). The hazard suit protects. */
  hazard?: HazardKind;
  /** Bodies and items sink to the bottom (otherwise they float). */
  sink?: boolean;
}

/** Lights that change by themselves. */
export type LightFx = 'flicker' | 'pulse' | 'strobe' | 'fire';
export const LIGHT_FX: readonly LightFx[] = ['flicker', 'pulse', 'strobe', 'fire'];

/**
 * A lift (or elevator): a floor that moves between its own floorHeight, where
 * it rests, and `to`. Neighbouring lift cells with the same heights move as
 * one platform. The player starts it with Use (standing on it or in front of
 * it), by stepping on it when `touch` is on, or with a linked switch or button.
 */
export interface Lift {
  /** The other end of its travel, in height steps (lower for a lift, higher for an elevator). */
  to: number;
  /** Seconds it waits there before it goes back. */
  wait: number;
  /** Height steps per second. */
  speed: number;
  /** Also starts when someone steps onto it. */
  touch?: boolean;
}

export const LIFT_DEFAULTS: Lift = { to: 0, wait: 3, speed: 16 };

export interface Cell {
  kind: CellKind;
  /**
   * Wall texture. For a wall cell this covers the whole block. For a floor
   * cell it paints the faces this cell shows to its neighbours: the riser of
   * a raised floor (stairs, platforms) and the face under a lowered ceiling.
   */
  wall: string;
  floor: string;
  /** Ceiling texture, or SKY. */
  ceiling: string;
  floorHeight: number;
  ceilingHeight: number;
  /** Brightness, 0 (black) to 100 (full). */
  light: number;
  door: Door | null;
  /**
   * A window cut into a wall: an open floor cell whose floor is raised to the
   * sill and whose ceiling is lowered to the top of the window, so it can be
   * seen and shot through but not walked through. Its wall texture is the frame.
   */
  window?: boolean;
  /** A moving floor (floor cells only). */
  lift?: Lift;
  /** A secret area: finding it is counted on the score screen. Joined secret cells count as one. */
  secret?: boolean;
  /**
   * The floor hurts (floor cells only). When absent, a lava, acid or slime floor texture
   * hurts by itself (see floorHazard); 'none' makes such a floor harmless.
   */
  hazard?: HazardKind | 'none';
  /** Water over the floor (floor cells only, not doors, windows or lifts). */
  water?: Water;
  /** The cell's light flickers, pulses, strobes or burns like fire. */
  lightFx?: LightFx;
  /**
   * Which staircase this stair belongs to (floor cells only): the cells one stairs drag built share a
   * number, so two staircases side by side are told apart. Stairs from before it have none.
   */
  stairs?: number;
}

export type WeaponId =
  | 'knife'
  | 'axe'
  | 'pistol'
  | 'magnum'
  | 'shotgun'
  | 'double'
  | 'rifle'
  | 'smg'
  | 'minigun'
  | 'rocket'
  | 'grenade'
  | 'sniper'
  | 'plasma'
  | 'shortbow'
  | 'longbow'
  | 'recurve'
  | 'compound'
  | 'huntbow'
  | 'fantasybow'
  | 'crudebow'
  | 'crossbow'
  | 'heavyxbow'
  | 'repeater'
  | 'handxbow'
  | 'medievalxbow'
  | 'huntxbow'
  | 'fantasyxbow'
  | 'crudexbow';
/** The game's own nine enemies (always there, with their numbers in every project's settings). */
export type ClassicEnemyId = 'soldier' | 'zombie' | 'demon' | 'skitter' | 'boss' | 'alien' | 'gunner' | 'hound' | 'bloater';
/** Any creature: one of the nine, or a creature from the built-in library (src/assets/library.ts). */
export type EnemyId = ClassicEnemyId | (string & {});
/**
 * A weapon: one of the game's own (WeaponId) or a pack weapon from the weapon library
 * (src/assets/weaponPacks.ts; its id, such as "compact_pistol"). In the running game a
 * pack weapon's id is carried as a WeaponId: every weapon table (WEAPONS, WEAPON_AMMO,
 * WEAPON_FRAMES…) also has the pack weapons.
 */
export type WeaponRef = WeaponId | (string & {});
/** What thrown weapons from the weapon library use up. */
export type ThrownAmmoType = 'rocks' | 'javelins' | 'stars' | 'darts' | 'blowdarts' | 'harpoons';
/** Kinds of ammunition: the game's own eight, then what thrown weapons use up (rocks, javelins…). */
export type AmmoType = 'bullets' | 'shells' | 'rockets' | 'heavy' | 'grenades' | 'cells' | 'arrows' | 'bolts' | ThrownAmmoType;

export type ThingType =
  | 'player_start'
  | 'weapon_knife'
  | 'weapon_pistol'
  | 'weapon_shotgun'
  | 'weapon_rifle'
  | 'weapon_minigun'
  | 'weapon_rocket'
  | 'weapon_axe'
  | 'weapon_magnum'
  | 'weapon_double'
  | 'weapon_smg'
  | 'weapon_grenade'
  | 'weapon_sniper'
  | 'weapon_plasma'
  | 'weapon_shortbow'
  | 'weapon_longbow'
  | 'weapon_recurve'
  | 'weapon_compound'
  | 'weapon_huntbow'
  | 'weapon_fantasybow'
  | 'weapon_crudebow'
  | 'weapon_crossbow'
  | 'weapon_heavyxbow'
  | 'weapon_repeater'
  | 'weapon_handxbow'
  | 'weapon_medievalxbow'
  | 'weapon_huntxbow'
  | 'weapon_fantasyxbow'
  | 'weapon_crudexbow'
  /** A pack weapon from the weapon library: weapon_<pack weapon id>. */
  | `weapon_${string}`
  | 'pickup_health'
  | 'pickup_armor'
  | 'pickup_vial'
  | 'pickup_medkit'
  | 'pickup_helmet'
  | 'pickup_battery'
  | 'ammo_bullets'
  | 'ammo_shells'
  | 'ammo_rockets'
  | 'ammo_heavy'
  | 'ammo_grenades'
  | 'ammo_cells'
  | 'ammo_arrows'
  | 'ammo_bolts'
  | 'ammo_all'
  /** AMMOPACK (owner, 2026-12-11): refills half of the ammunition each kind is missing. */
  | 'ammo_pack'
  /** Ammunition from the weapon library (ammo_revolver…), and thrown weapons' own (ammo_rocks…). */
  | `ammo_${string}`
  | 'key_red'
  | 'key_blue'
  | 'key_yellow'
  | `enemy_${ClassicEnemyId}`
  /** A creature from the built-in library: enemy_<creature id>. */
  | `enemy_${string}`
  | 'charger'
  | 'medic_station'
  | 'barrel'
  | 'teleporter'
  | 'teleport_dest'
  | `power_${PowerId}`
  | 'switch'
  | 'button'
  | 'exit'
  | 'checkpoint'
  | 'decoration'
  | 'sign'
  | 'sign_post'
  | 'document'
  | 'artifact'
  | 'npc'
  | 'terminal'
  | 'computer'
  | 'start_dm'
  | 'start_red'
  | 'start_blue'
  | 'start_coop'
  | 'horde_spawn'
  | 'mp_hill'
  | 'mp_point'
  | 'flag_red'
  | 'flag_blue';

/**
 * Things are placed objects. Common `props`:
 * - easy, medium, hard, insane (boolean): appears on that difficulty (absent = yes)
 * - enemies: health, damage, speed, aggression, sight (numbers; absent = the game's
 *   setting for that enemy) and ambush (waits until it sees the player)
 * - switch, button: exit (true = ends the map instead of working doors)
 * - enemies: boss (shows a health bar with its name), name (the bar's name)
 * - enemies: friendly (true: never attacks, counts as no enemy, can be talked to: see isFriendly and isFoe)
 * - teleporter: to (id of a teleport_dest thing on any floor of the map)
 * - checkpoint: order (its number on the map, 1, 2, 3…: kept in placement order across all floors; see checkpoints.ts)
 * - decoration: art (id of a pixel-art sprite, or of a library prop), size (map units), solid
 * - hidden (boolean): not there until an event shows it (enemies appear with a flash)
 * - sign, sign_post: template, text, fg, bg, border, font, icon, size, image (see story.ts signStyle)
 * - document, terminal, computer: doc (a story document id); document: art (its sprite)
 * - artifact: name, text, detail, art, image, collect, key, sequence, sound (see story.ts artifactInfo)
 * - npc (a person to talk to): name, dialogue (a dialogue id), art ('' = the built-in person, an
 *   own sprite id, or "creature:<id>" for a library creature from the People group),
 *   color (0–7: the person's clothes, as the multiplayer colours)
 */
export interface Thing {
  id: string;
  type: ThingType;
  /** Position in map units; the centre of cell (3, 4) is (3.5, 4.5). */
  x: number;
  y: number;
  /** Facing in degrees: 0 = east, 90 = south, 180 = west, 270 = north. On a switch, the wall it is on. */
  angle: number;
  props: Record<string, string | number | boolean>;
  /** Switches and buttons: the door and lift cells they work, on the same floor. */
  links?: CellPos[];
}

/**
 * Power-ups. Each one's numbers are set in Game settings (PowerSettings):
 * what `seconds`, `amount` and `max` mean is listed in POWERS (powers.ts).
 */
export type PowerId = 'invuln' | 'berserk' | 'damage' | 'speed' | 'suit' | 'invis' | 'goggles' | 'map' | 'mega' | 'backpack' | 'health_bonus' | 'armor_bonus';

export interface PowerSettings {
  /** How long it lasts (0 = until the end of the map), where it lasts. */
  seconds: number;
  /** PWR: timed ones: lasts until the end of the round or for the entire game instead of `seconds` (absent: `seconds`). */
  lasts?: 'round' | 'game';
  /** Its strength: a multiplier, a share, or how much it gives. */
  amount: number;
  /** The most it can take health or armor up to, where it gives them. */
  max: number;
}

/** Exploding barrels. */
export interface BarrelSettings {
  health: number;
  /** Damage at the centre of the blast. */
  damage: number;
  /** How far the blast reaches, in map cells. */
  radius: number;
}

/** Atmosphere settings, used by the game runtime. */
export interface Environment {
  /** The sky shown where ceilings are open: sunny, cloudy, dusk or night (see skies.ts). */
  sky: SkyId;
  fogColor: string;
  /** 0 = no fog, 100 = very thick. */
  fogDensity: number;
  /** Darkest anything can get, 0 to 100. */
  ambientLight: number;
  /** Colour multiplied into all lighting. */
  lightTint: string;
  music: string | null;
  /** Rain falls wherever the ceiling is open to the sky. */
  rain: boolean;
  /** Weather besides the rain (snow, a storm, a sandstorm…); absent: none. Shown where the ceiling is open to the sky. */
  weather?: WeatherKind;
  /** How strong the weather is, 0 to 100 (absent: 50). */
  weatherStrength?: number;
  /**
   * The project's own sky picture (an asset id) shown instead of the drawn sky: a panorama all the way round, its
   * horizon about two thirds of the way down (the Asset Studio's skies). The light under the open sky still comes
   * from `sky`. Absent: the drawn sky.
   */
  skyPicture?: string;
  /**
   * How the map sounds (environmental audio: reverb, reflections, echoes): absent or 'auto' parts are worked out from
   * the map's shape and textures as the game is played (see src/runtime/acoustics.ts). Absent: all automatic.
   */
  acoustics?: MapAcoustics;
}

/** A kind of place, for the environmental audio (src/project/audioSettings.ts ACOUSTIC_ROOMS has their names). */
export type AcousticRoom =
  | 'small-room'
  | 'room'
  | 'hall'
  | 'warehouse'
  | 'hangar'
  | 'industrial'
  | 'corridor'
  | 'long-hallway'
  | 'stairwell'
  | 'tunnel'
  | 'basement'
  | 'container'
  | 'courtyard'
  | 'outdoor';

/** What a surface is made of, for the sound (src/project/audioSettings.ts ACOUSTIC_MATERIALS). */
export type AcousticMaterialId =
  | 'concrete'
  | 'brick'
  | 'stone'
  | 'rock'
  | 'tile'
  | 'plaster'
  | 'metal'
  | 'grate'
  | 'wood'
  | 'glass'
  | 'carpet'
  | 'fabric'
  | 'dirt'
  | 'grass'
  | 'sand'
  | 'snow'
  | 'ice'
  | 'water'
  | 'flesh'
  | 'neutral';

/**
 * A map's acoustic overrides (Map properties → Sound of this map). Every field is optional: absent is automatic.
 * Percentages: 100 is as detected.
 */
export interface MapAcoustics {
  /** The kind of place everywhere on this map, instead of working it out where the player is. Absent: automatic. */
  room?: AcousticRoom;
  /** Room size, percent: bigger rooms have later reflections and a longer decay. */
  size?: number;
  /** Reverb decay time, percent. */
  decay?: number;
  /** Early reflections and echoes, percent (0: none). */
  reflections?: number;
  /** Absorption, percent: more is drier and duller. */
  absorption?: number;
  /** Texture id → what it is made of, for textures the automatic guess gets wrong (the creator's own textures). */
  materials?: Record<string, AcousticMaterialId>;
}

export type AudioQuality = 'low' | 'medium' | 'high';

/**
 * How one sound (a game sound id, a sound preset id or a weapon) or one kind of sound ('cat:gunshot') plays with the
 * environmental audio. Every field is optional: absent is the sound's own behaviour.
 */
export interface SoundTweak {
  /** Volume, percent. */
  volume?: number;
  /** Reverb and echo send, percent of its kind's. */
  reverb?: number;
  /** How far it is heard, in map cells. */
  range?: number;
  /** How much walls, floors and doors muffle it, percent. */
  occlusion?: number;
  /** false: placed as the game always had it: plain distance and side (no muffling, direction round corners or room). */
  spatial?: boolean;
  /** false: dry, with no reverb, reflections or echoes (walls still muffle it, by occlusion). */
  environment?: boolean;
  /** Extra random pitch each time it plays, percent (0 to 20). */
  pitchVar?: number;
  /** Stereo spread, percent (the player's own sounds). */
  width?: number;
}

/**
 * Environmental audio for the whole game (Game settings → Sounds). Absent fields: the defaults (audioOf in
 * src/project/audioSettings.ts); a project saved before it has none and gets them all.
 */
export interface AudioSettings {
  /** Reverb, reflections, echoes and muffling by walls, from each map's shape and textures. Default on. */
  environment?: boolean;
  /** Reverb and echo strength, percent (default 100). */
  reverb?: number;
  /** Sounds come from their direction (default on). */
  spatial?: boolean;
  /** Walls, floors and closed doors muffle sounds behind them (default on). */
  occlusion?: boolean;
  /** The player's footsteps and landings, by what the floor is made of (default on). */
  footsteps?: boolean;
  /** Doors sound as they open and close, by what they are made of (default on). */
  doors?: boolean;
  /** Rain, weather and other ambience, percent (default 100). */
  ambience?: number;
  /** The game's audio quality (players can change it in Options): fewer reflections on 'low'. Default 'medium'. */
  quality?: AudioQuality;
  /** Per kind of sound ('cat:gunshot'), per game sound or sound preset: how it plays. */
  sounds?: Record<string, SoundTweak>;
}

/**
 * Weather a map can have (one per map, with a strength). A storm brings lightning, thunder and
 * wind, and the rain with it; the rest fall, blow or drift wherever the sky is open.
 */
export type WeatherKind =
  'none' | 'storm' | 'snow' | 'blizzard' | 'hail' | 'sandstorm' | 'dust' | 'ash' | 'embers' | 'leaves' | 'pollen' | 'spores' | 'mist' | 'wind' | 'heat';
// prettier-ignore
export const WEATHER_KINDS: readonly WeatherKind[] = ['none', 'storm', 'snow', 'blizzard', 'hail', 'sandstorm', 'dust', 'ash', 'embers', 'leaves', 'pollen', 'spores', 'mist', 'wind', 'heat'];
/** Each kind of weather's name, and what it does, for the editor. */
export const WEATHER_NAMES: Readonly<Record<WeatherKind, { name: string; hint: string }>> = {
  none: { name: 'None', hint: 'No weather (rain is its own switch above).' },
  storm: { name: 'Storm', hint: 'Lightning lights up the sky now and then, thunder follows, and the wind blows the rain sideways.' },
  snow: { name: 'Snow', hint: 'Snowflakes drift down and the sky turns grey.' },
  blizzard: { name: 'Blizzard', hint: 'Thick snow driven by a howling wind, and a white fog.' },
  hail: { name: 'Hail', hint: 'Hailstones streak down under a grey sky.' },
  sandstorm: { name: 'Sandstorm', hint: 'Sand blows past on a strong wind and the air turns yellow-brown.' },
  dust: { name: 'Dust storm', hint: 'Grey-brown dust blows through, and the distance fades.' },
  ash: { name: 'Falling ash', hint: 'Grey ash drifts down from a dark sky, as near a volcano or a fire.' },
  embers: { name: 'Drifting embers', hint: 'Glowing embers float up and drift on the wind.' },
  leaves: { name: 'Blowing leaves', hint: 'Autumn leaves blow past and settle on the ground.' },
  pollen: { name: 'Pollen', hint: 'Specks of pollen float in the sunlight.' },
  spores: { name: 'Spores', hint: 'Glowing green and violet spores drift in the air, as on an alien world.' },
  mist: { name: 'Mist', hint: 'Low mist drifts over the ground and the distance fades.' },
  wind: { name: 'Wind', hint: 'Gusts of wind, with dust and bits of debris blowing past.' },
  heat: { name: 'Heat haze', hint: 'The air shimmers above the horizon, as on a hot day.' },
};

/**
 * One storey of a map. Every floor has the same width and height as its map.
 * Cell heights are measured from the floor's `elevation`, so moving a floor up
 * or down moves everything on it. Level editing operations (ops.ts) work on
 * one Floor at a time.
 */
export interface Floor {
  id: string;
  name: string;
  /** Height of this floor's 0 above the map's ground level, in height steps. */
  elevation: number;
  width: number;
  height: number;
  /** Row-major: cells[y * width + x]. Length is always width * height. */
  cells: Cell[];
  things: Thing[];
}

/**
 * A map (called a level in the game): one place the player plays through,
 * made of 1 to MAX_FLOORS floors stacked bottom to top (elevations strictly
 * increasing). Where floors overlap, the game joins them into one space; see
 * space.ts for the exact rules.
 */
export interface Level {
  id: string;
  name: string;
  width: number;
  height: number;
  floors: Floor[];
  environment: Environment;
  /** Intro and outro sequences, events and cutscenes of this map. */
  story: LevelStory;
  /** What this map is for (mapTypes.ts): Campaign, Co-op, Deathmatch, Team, Horde. Absent (maps saved before map types): every type. */
  modes?: MapTypes;
  /** The map's card picture in the game's menus (own picture asset id); absent: the automatic picture. */
  picture?: string | null;
  /** A short description on the map's card in the game's menus. */
  description?: string;
  /** The automatic picture of the map (a small JPEG data URL), made with the game's renderer for exported games and playtests only. */
  shot?: string;
  /**
   * The weapons a player starts this map with when starting it fresh (not carrying weapons from the map before): the map
   * generator's theme weapons, e.g. a sword and a bow on an ancient map. Absent: the game's start weapons.
   */
  startWeapons?: WeaponId[];
  /** PBS: a Pure Boomer Shooter map's settings and content lock (src/project/boomer/record.ts). Absent: an ordinary map. */
  generated?: import('./boomer/record').GeneratedMap;
  /**
   * CKGEN (owner checkpoint spec Block 7): 'manual': the creator typed a checkpoint's number, so the editor keeps the
   * numbers as set ("Numbers as I set them"). Absent: the editor numbers checkpoints by the player's path
   * (checkpointOrder in src/project/checkpointgen/order.ts), old projects included.
   */
  checkpointNumbers?: 'manual';
}

export type AssetKind = 'texture' | 'sky' | 'sprite' | 'sound' | 'music';

/** Metadata for an imported asset. The file itself is stored separately. */
export interface AssetMeta {
  id: string;
  name: string;
  kind: AssetKind;
  mime: string;
  size: number;
  width?: number;
  height?: number;
  /** Key of the stored file (defaults to the id). Editing a picture stores a new file, so undo can go back. */
  file?: string;
  /** Textures: which library list it appears in. Any texture can be painted anywhere. */
  category?: 'wall' | 'floor' | 'ceiling';
  /** Made in the pixel art maker (rather than imported as it is). */
  pixelArt?: boolean;
  /** Sounds: length in seconds. */
  duration?: number;
  /** Sprites cut into frames: frame size and animations. */
  sheet?: SpriteSheet;
  /** Sprites drawn in the Animation studio: their layers, so they open again with them. */
  studio?: StudioLayers;
  /** Textures made in the Adjust texture window: what they were made from and how. */
  adjust?: TextureAdjust;
  /** Textures: how many cells one repeat covers in the game (default 1). */
  scale?: number;
  /** Music made in the app: the generator's recipe. Such music has no file (see project/music.ts). */
  recipe?: MusicRecipe;
  /** ORIG: where an imported file came from (source, creator, license), listed in the exported game's credits. Absent: not given. */
  credit?: import('./originality/credits').AssetCredit;
  /** Made in the Asset Studio: how, and the collection it belongs to (absent: not made there). */
  gen?: AssetGenInfo;
}

/** How an asset was made in the Asset Studio. */
export interface AssetGenInfo {
  /** The collection (a themed pack, or the user's own name) it was made in. */
  collection?: string;
  /** The built-in generator ('material', 'effect'…) or 'provider'. */
  route: string;
  /** The image provider's name, when one drew it. */
  provider?: string;
  /** The words it was made from (the provider's prompt, or the generator's words). */
  prompt?: string;
  /** The category library item ('E/concrete'). */
  item?: string;
  /** When it was made (ms since 1970). */
  at?: number;
  /** Drawn by the built-in character drawer: its settings, to draw it again with something changed (absent otherwise). */
  character?: import('../charstudio/spec').CharacterSpec;
}

export type Difficulty = 'easy' | 'medium' | 'hard' | 'insane';

/**
 * How one difficulty level changes the game. Percentages are of the normal
 * value (100 = unchanged).
 */
export interface DifficultyRules {
  name: string;
  description: string;
  enemyHealth: number;
  enemyDamage: number;
  enemySpeed: number;
  enemyAggression: number;
  enemySight: number;
  /** Share of the enemies placed on a map that appear. */
  enemyCount: number;
  /** Damage the player takes, from everything. */
  playerDamage: number;
  /** Health at the start of the game (not a percentage). */
  startHealth: number;
  startAmmo: number;
  /** What each health pack and ammo pickup gives. */
  healthPickups: number;
  ammoPickups: number;
  /** Share of the health, armor and ammo pickups placed on a map that appear. */
  pickupCount: number;
  /** ADROP (owner, 2026-12-11): share of enemies (those with no drop of their own) that leave a small ammo pack when they die. */
  enemyAmmoDrops: number;
}

export interface DifficultySettings {
  /** The difficulty the game starts on. */
  default: Difficulty;
  /** Players choose at the start; when off, every player gets `default`. */
  playerChooses: boolean;
  levels: Record<Difficulty, DifficultyRules>;
}

/** A weapon's numbers, set by the creator. */
/** How a bow or crossbow shoots (Game settings → Weapons). */
export interface ArcherySettings {
  /** Seconds to draw a bow fully (0: no drawing, it shoots at once at full strength, like a crossbow). */
  draw: number;
  /** How strong a shot is with no draw at all, in percent of full strength. */
  minPower: number;
  /** How fast arrows or bolts fly, in map cells a second. */
  speed: number;
  /** How much they drop in flight, in percent of normal gravity (0: straight lines). */
  drop: number;
  /** How far shots wander from the crosshair, in degrees (a full draw halves it). */
  spread: number;
  /** Damage times this for a hit on the head. */
  headshot: number;
  /** Chance of a critical hit, in percent. */
  crit: number;
  /** Damage times this for a critical hit. */
  critMult: number;
  /** How many enemies one arrow or bolt can pass through. */
  pierce: number;
  /** Chance that an arrow or bolt that hits a wall or floor can be picked up again, in percent. */
  recover: number;
}

export interface WeaponSettings {
  /** Damage per bullet, pellet or rocket. */
  damage: number;
  shotsPerSecond: number;
  /** Rounds per magazine (ignored for the knife). */
  magazine: number;
  /** Seconds to reload. */
  reload: number;
  /** How far a shot reaches, in map cells. */
  range: number;
  /** The player has it from the start of the game. */
  start: boolean;
  /** Bows and crossbows only: how their arrows and bolts fly and hit. */
  archery?: ArcherySettings;
  /** Aiming down the sights with this weapon (when aiming is on: Game settings → Aiming). */
  aim?: WeaponAim;
  /**
   * How it kicks, what it throws out and how it moves in the hands: only what the creator changed from its category's
   * (src/project/feel.ts). Absent: as it comes.
   */
  feel?: FeelOverrides;
  /** How its shots sound in the environmental audio: volume, reverb, range, pitch variation… Absent: as it comes. */
  sound?: SoundTweak;
}

/** An enemy's normal numbers, set by the creator. Placed enemies can override them. */
export interface EnemySettings {
  health: number;
  /** Damage per hit (per bullet for the soldier). */
  damage: number;
  /** Map cells per second. */
  speed: number;
  /** 0–100: how quickly and how often it attacks. */
  aggression: number;
  /** How far it can see the player, in map cells. */
  sight: number;
}

export interface PlayerSettings {
  /** Spare ammunition at the start, before difficulty. */
  startAmmo: Record<AmmoType, number>;
  /** Map cells per second, walking and running. */
  walkSpeed: number;
  runSpeed: number;
  /** How much the view bobs while walking, 0 (none) to 100. */
  viewBob: number;
  /**
   * STARTW (owner, 2026-12-11): the weapon the player holds at the start (Game settings → Weapons → Starting weapon),
   * always carried. Absent (older projects, "Automatic"): the pistol, else the first gun the game starts with.
   */
  startWeapon?: WeaponId;
}

export interface GameSettings {
  /** Shown on the exported game's title screen and window. */
  title: string;
  /** Music on the title screen (a sound or music asset id), when no campaign sets its own. */
  titleMusic?: string | null;
  /** The map the game starts on. */
  startLevelId: string;
  /** Players can jump (Space or V). The map checker still assumes walking only. */
  allowJump: boolean;
  difficulty: DifficultySettings;
  /**
   * Weapon numbers: always the game's own weapons, plus only the pack weapons whose numbers or
   * start the creator changed (the others use their pack's numbers: see weaponSettingsOf in rules.ts).
   */
  weapons: Record<WeaponId, WeaponSettings> & Partial<Record<string, WeaponSettings>>;
  /**
   * Enemy numbers: always the nine classic enemies, plus only the library creatures whose
   * numbers the creator changed (the others use their pack's numbers: see enemySettingsOf in rules.ts).
   */
  enemies: Record<ClassicEnemyId, EnemySettings> & Partial<Record<string, EnemySettings>>;
  player: PlayerSettings;
  /** The creator's own sounds in place of the game's (sound asset ids). */
  sounds: Partial<Record<SoundId, string>>;
  /** The creator's own pictures or sprite sheets for enemies, weapons and objects (sprite asset ids). */
  looks: Partial<Record<LookId, string>>;
  /** Power-ups: how long each lasts and how strong it is. */
  powerups: Record<PowerId, PowerSettings>;
  /** Damage per second from each kind of floor that hurts. */
  hazards: Record<HazardKind, number>;
  /** Floors (and water) that hurt hurt enemies standing in them too. */
  hazardEnemies: boolean;
  /** The player's hands in first person: skin, gloves, sleeves, size, left-handed. */
  hands: HandSettings;
  barrels: BarrelSettings;
  /** Advanced mode: multiplayer (deathmatch, team deathmatch, co-op, horde, bots, online play). */
  multiplayer: MultiplayerSettings;
  /** The player's flashlight (F). */
  flashlight: FlashlightSettings;
  /** Aiming down the sights (on for new games: hold the right mouse button or Q; 'off' is hip-fire only). */
  aim: AimSettings;
  /** On-screen controls for players on phones and tablets. */
  touch: TouchSettings;
  /** Controller aim assist as the creator sets it (Game settings → Aiming). Missing in older projects: controllerOf() gives the defaults. */
  controller?: ControllerSettings;
  /** What the last export used (what to play, version, app id, icon…). */
  export: ExportSettings;
  /** The HUD: its style, crosshair and helpers, and the end credits (Game settings → HUD). Missing in older projects: hudOf() gives the defaults. */
  hud?: HudSettings;
  /** Endless mode on the title screen: generated maps one after another (Game settings → Endless). Missing: off (endlessOf). */
  endless?: EndlessSettings;
  /**
   * Help for a player who is stuck (owner spec Stage 4.5): after a long time with no progress the way to the next key,
   * door or exit shows, and the pause menu has "I'm stuck". Missing: on; false: off (Game settings → Help when stuck).
   */
  stuckHelp?: boolean;
  /**
   * CKRT: "Prevent resource softlocks" (owner checkpoint spec 4.3): coming back after dying, at a checkpoint or at the
   * start of the map, the player has at least half health, some ammo for the weapons they started the map with, and a
   * melee weapon (src/runtime/respawnSafety.ts). On for new projects and generated games; missing (projects saved before
   * it): off, as they played before. Campaign play alone only.
   */
  preventResourceSoftlocks?: boolean;
  /**
   * CKRT (owner checkpoint spec, blocks 5 and 6): what dying alone does, for the whole game (every map of every
   * campaign). Missing or 'normal': Normal Checkpoints, back to the latest checkpoint with the game as it was then.
   * 'persistent': Persistent World Respawn, back to the latest checkpoint with the world as it is now (enemies defeated
   * stay defeated, doors opened stay open, items taken stay taken, objectives done stay done). Co-op always keeps the
   * world; deathmatch, team and horde have no checkpoints. Players can switch it for their own game in the pause menu.
   */
  checkpointRespawn?: CheckpointRespawn;
  /**
   * Shots kick the view (recoil): the view and the aim jump with each shot and settle back (src/project/feel.ts).
   * Missing (and every project made before it): on. false: the view stays still for the whole game (the weapon picture
   * still kicks). Players can calm it further for themselves (the player's "calm" and view-bob choices).
   */
  viewKick?: boolean;
  /** Environmental audio (Game settings → Sounds): reverb, echoes, muffling by walls, footsteps. Missing: all automatic. */
  audio?: AudioSettings;
}

/** How the player comes back to a checkpoint after dying alone (GameSettings.checkpointRespawn). */
export type CheckpointRespawn = 'normal' | 'persistent';

/** Endless mode (src/project/endless.ts): a never-ending run of generated maps, from a code. */
export interface EndlessSettings {
  /** The title screen has an Endless button. */
  on: boolean;
  /** The title screen also has a Random map button: one random map (randomizer), then back. */
  randomMap: boolean;
  /** The themes its maps may have (generator theme ids); empty: any. */
  themes: string[];
  /** The size of the first maps (they grow as the run goes on). */
  size: 'small' | 'medium' | 'large' | 'huge';
  /** Complexity of the first map, 1 to 5. */
  complexity: number;
  /** How fast it gets harder: 0 slowly, 1 steadily, 2 fast. */
  climb: number;
  /** Weapons, ammunition and health go on from map to map. */
  keepWeapons: boolean;
  /** Music that fits each map. */
  music: boolean;
  /** LVL: how easy the way round each map is (generator GenOptions.route); absent: straightforward. */
  route?: 'exploring' | 'complex';
  /** CKGEN: checkpoints on each map (generator GenOptions.checkpoints); absent: normal. */
  checkpoints?: 'off' | 'few' | 'many';
  /** DENS: enemy density on each map (generator GenOptions.enemyDensity); absent: normal. */
  enemyDensity?: 'sparse' | 'increased' | 'heavy';
  /** PWR: power-ups on each map, each lasting this long (generator GenOptions.powerups); absent: off. */
  powerups?: '15' | '30' | '60' | 'round' | 'game';
}

/** The parts of the game settings edited in the Game settings window. */
export type GameRules = Pick<
  GameSettings,
  | 'difficulty'
  | 'weapons'
  | 'enemies'
  | 'player'
  | 'sounds'
  | 'looks'
  | 'powerups'
  | 'hazards'
  | 'hazardEnemies'
  | 'hands'
  | 'barrels'
  | 'multiplayer'
  | 'flashlight'
  | 'aim'
>;

export interface Project {
  format: typeof PROJECT_FORMAT;
  version: number;
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  settings: GameSettings;
  levels: Level[];
  assets: AssetMeta[];
  /** Story sequences and documents, usable on any map. */
  story: Story;
  episodes: Episode[];
  campaigns: Campaign[];
  /** PBS: Pure Boomer Shooter maps made in this project, newest last, to keep new seeds from repeating them. */
  generationHistory?: import('./boomer/record').GenerationHistoryEntry[];
  /** ORIG: the originality memory (earlier generated campaigns, so a new one is not an old one with new names). Absent: none yet. */
  originality?: import('./originality/memory').OriginalityMemory;
  /** CMP: campaigns made by the campaign generator: their bible (world, story, outline, locks) and what was built. Absent: none. */
  campaignPlans?: import('./campaigngen/types').CampaignPlanRecord[];
  /** CMP: game packs made with Generate a game pack: what belongs to each game (campaign, horde and arena maps, music, checks). Absent: none. */
  packs?: import('./pack/types').GamePack[];
  /** Weapons made in the Weapon Studio (src/weaponstudio), placed and played as weapon_<id> (ids "ws_…"). Absent: none. */
  weapons?: import('../weaponstudio/def').WeaponDesign[];
}

export interface CellPos {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
