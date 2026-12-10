/**
 * The Asset Studio's description reader: plain words in, a generation plan out.
 *
 * Like the campaign generator's reader (src/project/request), this is a rule-based reader that runs on this computer.
 * It is not an AI service and says so in the window. It finds the theme (mode 3), the assets asked for with their
 * numbers, and the look (style, era, size, light, condition, wear, colours), and it says back what it understood. A
 * follow-up ("make them darker", "add 3 more crates", "no blood") changes the plan instead of starting over
 * (refineReading).
 */
import { digits } from '../project/request/interpret';
import { CATEGORIES, GENERAL_ITEM_ID, itemById, type AssetCategory, type AssetItem } from './taxonomy';
import {
  defaultSettings,
  THEMES,
  type Condition,
  type Era,
  type ArtStyle,
  type GenSettings,
  type Lighting,
  type Overlay,
  type Perspective,
  type Theme,
} from './settings';

export interface AssetPick {
  item: AssetItem;
  count: number;
  /** Words for the generator and the provider's prompt ("damaged concrete walls"). */
  words: string;
  /** The words it came from ('' : the theme's own list). */
  source: string;
  /** Asked for outright (a number, or the asset named), rather than coming with the theme. */
  explicit: boolean;
  /** Textures: the surface the words say ("industrial flooring" is a floor), over the item's own. */
  surface?: 'wall' | 'floor' | 'ceiling';
}

export interface SettingNote {
  field: keyof GenSettings;
  value: unknown;
  source: string;
}

export interface AssetReading {
  text: string;
  mode: 'single' | 'batch' | 'pack';
  theme: Theme | null;
  picks: AssetPick[];
  settings: Partial<GenSettings>;
  settingNotes: SettingNote[];
  /** The scene in a few words, for prompts and names ("abandoned underground military research facility"). */
  subject: string;
  /** Things to keep out. */
  avoid: string[];
  notes: string[];
  unsupported: string[];
  /** What the last follow-up changed, in plain words. */
  changes: string[];
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const has = (s: string, phrase: string) => new RegExp(`(^|[^a-z0-9])${esc(phrase)}($|[^a-z0-9])`).test(s);
const plural = (w: string) => (w.endsWith('s') ? w : /(x|ch|sh)$/.test(w) ? `${w}es` : w.endsWith('y') && !/[aeiou]y$/.test(w) ? `${w.slice(0, -1)}ies` : `${w}s`);
/** "door" also finds "doors", "doorway" does not find "door". */
const singular = (w: string) => (/[^s]s$/.test(w) ? w.slice(0, -1) : w);
const hasWord = (s: string, w: string) =>
  has(s, w) || has(s, w.replace(/([a-z]+)$/, (m) => plural(m))) || (w.length > 4 && w !== singular(w) && has(s, w.replace(/([a-z]+)$/, (m) => singular(m))));

// ---------------------------------------------------------------- look words

const STYLE_WORDS: [RegExp, ArtStyle][] = [
  [/\bpixel[- ]?art\b|\bpixelated\b|\bsprites? style\b/, 'pixel'],
  [/\bhand[- ]painted\b|\bpainterly\b/, 'hand-painted'],
  [/\b(photo[- ]?)?realistic\b|\bphotoreal/, 'realistic'],
  [/\bretro 3d\b|\bps1\b|\bpsx\b|\bplaystation[- ]era\b/, 'retro-3d'],
  [/\blow[- ]poly\b/, 'low-poly'],
  [/\bcel[- ]shaded\b|\btoon\b|\bcartoon/, 'cel'],
  [/\billustrated\b|\bcomic[- ]book\b|\bdrawn\b/, 'illustrated'],
];
const ERA_WORDS: [RegExp, Era][] = [
  [/\b8[- ]?bit\b|\bnes[- ]era\b/, '8-bit'],
  [/\b16[- ]?bit\b|\bsnes[- ]era\b/, '16-bit'],
  [/\b32[- ]?bit\b/, '32-bit'],
  [/\b(19)?90s\b|\bnineties\b|\bretro fps\b|\bold[- ]school\b|\bboomer shooter\b|\bclassic fps\b/, '1990s'],
  [/\bmodern\b|\bhigh[- ]detail\b|\bhd\b/, 'modern'],
];
const LIGHT_WORDS: [RegExp, Lighting][] = [
  [/\b(glowing|neon|emissive|luminous|bioluminescent|lit up)\b/, 'emissive'],
  [/\b(dramatic|high[- ]contrast|harsh light)\b/, 'dramatic'],
  [/\b(dark|gloomy|moody|shadowy|dim|pitch black|grim)\b/, 'dark'],
  [/\b(ambient|soft light|evenly lit)\b/, 'ambient'],
  [/\b(neutral light|flat light)\b/, 'neutral'],
];
const CONDITION_WORDS: [RegExp, Condition][] = [
  [/\b(destroyed|ruined|wrecked|devastated|blown apart|obliterated)\b/, 'destroyed'],
  [/\b(damaged|broken|cracked|battle[- ]damaged|shattered|smashed)\b/, 'damaged'],
  [/\b(weathered|abandoned|old|ancient|aged|decaying|derelict|rotting|crumbling|neglected)\b/, 'weathered'],
  [/\b(worn|used|scuffed|grimy)\b/, 'worn'],
  [/\b(new|clean|pristine|shiny|spotless|brand new)\b/, 'new'],
];
const OVERLAY_WORDS: [RegExp, Overlay][] = [
  [/\b(rust|rusty|rusted|corroded|corrosion)\b/, 'rust'],
  [/\b(dirt|dirty|grime|grimy|filthy|muddy|soot)\b/, 'dirt'],
  [/\b(blood|bloody|bloodied|blood[- ]stained|gore|gory)\b/, 'blood'],
  [/\b(moss|mossy|overgrown|lichen)\b/, 'moss'],
  [/\b(cracks|cracked|fractured)\b/, 'cracks'],
  [/\b(scorch|scorched|burnt|burned|charred|soot[- ]stained)\b/, 'scorch'],
  [/\b(slime|slimy|toxic|ooze|contaminat\w*|biological)\b/, 'slime'],
  [/\b(water[- ]stain\w*|damp|leaking|leaky|wet|mouldy|moldy)\b/, 'water-stains'],
];
const PERSPECTIVE_WORDS: [RegExp, Perspective][] = [
  [/\bfirst[- ]person\b|\bviewmodel/, 'first-person'],
  [/\btop[- ]down\b|\boverhead\b|\bbird'?s[- ]eye\b/, 'top-down'],
  [/\bisometric\b/, 'isometric'],
  [/\bside view\b|\bside[- ]on\b|\bprofile\b/, 'side'],
  [/\bfront view\b|\bfront[- ]facing\b/, 'front'],
];
export const COLOUR_WORDS: Record<string, string> = {
  red: '#b0302a', crimson: '#8e1b22', orange: '#c8691e', amber: '#d08a1e', yellow: '#cfb13a', gold: '#c9a23a', green: '#3f8a3a', olive: '#6b6b2f',
  teal: '#2f8a86', cyan: '#3aa7c0', blue: '#3460b0', navy: '#1f2f63', purple: '#6c3a9a', violet: '#7a4ac0', pink: '#c0608a', brown: '#6e4a2c',
  grey: '#777777', gray: '#777777', black: '#151515', white: '#e8e8e8', beige: '#bba98a', khaki: '#8f875a', silver: '#a9adb3', bronze: '#8c5a2c',
};

function lookOf(low: string, out: AssetReading): void {
  const note = (field: keyof GenSettings, value: unknown, source: string) => {
    (out.settings as Record<string, unknown>)[field] = value;
    out.settingNotes = out.settingNotes.filter((n) => n.field !== field);
    out.settingNotes.push({ field, value, source });
  };
  const first = <T>(list: [RegExp, T][]): [T, string] | null => {
    for (const [re, v] of list) {
      const m = re.exec(low);
      if (m) return [v, m[0]];
    }
    return null;
  };
  const style = first(STYLE_WORDS);
  if (style) note('style', style[0], style[1]);
  const era = first(ERA_WORDS);
  if (era) note('era', era[0], era[1]);
  const light = first(LIGHT_WORDS);
  if (light) note('lighting', light[0], light[1]);
  const cond = first(CONDITION_WORDS);
  if (cond) note('condition', cond[0], cond[1]);
  const persp = first(PERSPECTIVE_WORDS);
  if (persp) note('perspective', persp[0], persp[1]);
  const overlays: Overlay[] = [];
  const oSrc: string[] = [];
  for (const [re, o] of OVERLAY_WORDS) {
    const m = re.exec(low);
    if (m && !out.avoid.some((a) => m[0].includes(a) || a.includes(m[0]))) {
      overlays.push(o);
      oSrc.push(m[0]);
    }
  }
  if (overlays.length) note('overlays', overlays, oSrc.join(', '));
  // Size: "64x64", "128 px", "256 pixels", "high resolution".
  const size = /\b(\d{2,3})\s*(?:x\s*\d{2,3}|px\b|pixels?\b)/.exec(low);
  if (size && +size[1] >= 16 && +size[1] <= 512) note('size', +size[1], size[0]);
  else if (/\b(high[- ]res(olution)?|detailed|large)\b/.test(low)) note('size', 256, /\b(high[- ]res(olution)?|detailed|large)\b/.exec(low)![0]);
  else if (/\b(low[- ]res(olution)?|tiny|small sprites?)\b/.test(low)) note('size', 32, /\b(low[- ]res(olution)?|tiny|small sprites?)\b/.exec(low)![0]);
  const vars = /\b(\d+) (?:variations?|variants?|versions?)\b/.exec(low);
  if (vars) note('variations', Math.min(32, +vars[1]), vars[0]);
  else if (/\b(several|multiple|a few|some) (variations?|variants?|versions?)\b/.test(low)) note('variations', 4, /\b(several|multiple|a few|some) (variations?|variants?|versions?)\b/.exec(low)![0]);
  const dirs = /\b(1|4|8|16)[- ]?(?:directions?|directional|angles?|views?)\b/.exec(low);
  if (dirs) note('directions', +dirs[1], dirs[0]);
  if (/\btransparent\b|\bno background\b|\bcut[- ]?out\b/.test(low)) note('background', 'transparent', 'transparent');
  const bg = /\bon (?:a )?(black|white|grey|gray|blue|green) background\b/.exec(low);
  if (bg) {
    note('background', 'solid', bg[0]);
    note('backgroundColor', COLOUR_WORDS[bg[1]] ?? '#000000', bg[0]);
  }
  if (/\bsprite ?sheets?\b/.test(low)) note('output', 'sheet', 'sprite sheet');
  else if (/\batlas\b/.test(low)) note('output', 'atlas', 'atlas');
  else if (/\bseparate frames\b|\bindividual frames\b/.test(low)) note('output', 'frames', 'frames');
  // "in green and grey", "red tint": the first colour named as a colour of the whole.
  const tint = /\b(?:in|with|tinted|mostly|shades of)\s+(?:a\s+)?(red|crimson|orange|amber|yellow|gold|green|olive|teal|cyan|blue|navy|purple|violet|pink|brown|grey|gray|black|white|beige|khaki|silver|bronze)\b/.exec(low);
  if (tint) note('tint', COLOUR_WORDS[tint[1]], tint[0]);
}

// ---------------------------------------------------------------- assets

/** A generic word for a whole category, and what it means (a list of items to spread the number over). */
const GROUPS: { re: RegExp; items: string[]; label: string }[] = [
  { re: /\bwall textures?\b|\bwalls\b/, items: ['E/interior-wall', 'E/concrete', 'E/brick', 'E/wall-panels', 'E/metal', 'I/rust'], label: 'wall textures' },
  { re: /\bfloor(?:ing)? textures?\b|\bfloors?\b|\bflooring\b/, items: ['E/floor-tiles', 'E/industrial', 'I/tiles', 'I/wood', 'E/platform', 'E/ramp'], label: 'floor textures' },
  { re: /\bceiling textures?\b|\bceilings?\b/, items: ['E/ceiling-tiles', 'O/glow-panel', 'E/metal'], label: 'ceiling textures' },
  { re: /\btextures?\b|\bmaterials?\b|\bsurfaces?\b/, items: ['E/concrete', 'E/floor-tiles', 'E/metal', 'E/brick', 'E/ceiling-tiles'], label: 'textures' },
  { re: /\b(environmental |environment )?objects?\b|\bprops?\b|\bfurniture\b/, items: ['F/crate', 'F/barrel', 'F/locker', 'F/table', 'F/pipe', 'F/electrical', 'F/computer', 'F/machine'], label: 'objects' },
  { re: /\b(environmental )?decorations?\b|\bdecals?\b|\bclutter\b|\bdetails\b/, items: ['G/blood', 'G/crack', 'G/debris', 'G/cobweb', 'G/bullet-hole', 'G/scorch'], label: 'decorations' },
  { re: /\b(visual )?effects?\b|\bvfx\b|\bparticles?\b/, items: ['K/fire', 'K/smoke', 'K/explosion', 'K/sparks', 'K/impact'], label: 'effects' },
  { re: /\bpickups?\b|\bitems\b|\bsupplies\b|\bloot\b/, items: ['D/medkit', 'D/ammo-box', 'D/armor', 'D/keycard', 'D/battery'], label: 'pickups' },
  { re: /\bhud\b|\bui\b|\binterface\b/, items: ['L/crosshair', 'L/health-bar', 'L/ammo', 'L/panel'], label: 'HUD graphics' },
  { re: /\bsigns?\b|\bsignage\b/, items: ['M/warning', 'M/direction', 'M/facility', 'M/room-number'], label: 'signs' },
  { re: /\bskies\b|\bskybox(es)?\b|\bsky\b|\bbackgrounds?\b/, items: ['O/skybox', 'O/night', 'O/sunset'], label: 'skies' },
  { re: /\benem(y|ies)\b|\bmonsters?\b|\bcreatures?\b|\bfoes?\b/, items: ['A/mutant', 'A/zombie', 'A/soldier'], label: 'enemies' },
  { re: /\bweapons?\b|\bguns?\b|\bfirearms?\b/, items: ['C/pistol', 'C/shotgun', 'C/rifle'], label: 'weapons' },
  { re: /\bweapon pickups?\b/, items: ['D/weapon-pickup'], label: 'weapon pickups' },
  { re: /\bdoors?\b/, items: ['H/door', 'H/security', 'H/sliding'], label: 'doors' },
];

/** Words that say which way a texture faces. */
const SURFACE = /\b(walls?|floors?|flooring|ceilings?|ground|roof)\b/;

/** The surface a texture's words name, if any. */
export function surfaceOf(words: string): 'wall' | 'floor' | 'ceiling' | undefined {
  const m = SURFACE.exec(words)?.[1];
  if (!m) return undefined;
  return m.startsWith('ceil') || m === 'roof' ? 'ceiling' : m.startsWith('wall') ? 'wall' : 'floor';
}

/** Avoided things: "no blood", "without gore", "avoid neon", "not cartoony". */
function avoidedOf(low: string): { avoid: string[]; rest: string } {
  const avoid: string[] = [];
  const rest = low.replace(/\b(?:no|without|avoid(?:ing)?|not|never|nothing|exclude|excluding|minus|except)\s+(?:any\s+)?([a-z][a-z -]{1,30}?)(?=[,.;]|\band\b|$)/g, (_m, w: string) => {
    avoid.push(w.trim());
    return ' ';
  });
  return { avoid, rest };
}

/** Score how well a phrase names an item (0: not at all). */
function itemScore(phrase: string, it: AssetItem): number {
  // Every word of the item the phrase has counts ("mutated … creature" beats one long word like "laboratory");
  // a keyword inside a longer one that matched ("security" in "security doors") is not counted twice.
  const hit = it.keywords.filter((k) => k.length >= 3 && hasWord(phrase, k));
  let score = 0;
  for (const k of hit) if (!hit.some((o) => o !== k && o.includes(k))) score += k.length + (k.includes(' ') ? 4 : 0);
  return score;
}

/** The single best item a phrase names, with a texture's surface taken from the phrase ("concrete walls" → a wall). */
function bestItem(phrase: string, items: readonly AssetItem[], theme: Theme | null): AssetItem | null {
  let best: AssetItem | null = null;
  let score = 0;
  const surf = SURFACE.exec(phrase)?.[1];
  for (const it of items) {
    let s = itemScore(phrase, it);
    if (!s) continue;
    // A texture asked for on a wall, a floor or a ceiling: the item with that surface wins.
    if (surf && it.output === 'texture' && it.surface && surf.startsWith(it.surface.slice(0, 4))) s += 3;
    if (surf && it.output === 'texture' && (surf === 'ground' || surf.startsWith('floor')) && it.surface === 'floor') s += 3;
    // "doors" in a room of textures still means a door; objects stay objects ("crates", not a crate texture).
    if (theme?.picks.some((p) => p.item === it.id)) s += 1;
    if (s > score) {
      score = s;
      best = it;
    }
  }
  return best;
}

function clauses(low: string): string[] {
  return low
    .replace(/\b(including|include|includes|with|such as|like|plus|featuring|containing|also)\b/g, ',')
    .split(/[,;:.\n]|\band\b|\bas well as\b|&/)
    .map((c) => c.trim())
    .filter((c) => c.length > 1);
}

function themeOf(low: string): Theme | null {
  let best: Theme | null = null;
  let len = 0;
  for (const t of THEMES)
    for (const k of t.keywords)
      if (has(low, k) && k.length > len) {
        best = t;
        len = k.length;
      }
  return best;
}

/** The scene in a few words: the description's first phrase, cut at the asset list. */
function subjectOf(text: string): string {
  const first = text.split(/[.\n]/)[0] ?? '';
  const cut = first.split(/\b(?:with|including|include|containing|featuring)\b|:/i)[0];
  return cut
    .replace(/^\s*(please\s+)?(create|make|generate|give me|build|design|draw|i want|i need)\s+(me\s+)?(an?\s+|the\s+|some\s+)?/i, '')
    .replace(/\b(complete|full|whole|entire)\s+/gi, '')
    .replace(/\s+(asset\s+)?(collection|pack|set|kit|library)\b.*$/i, '')
    .trim()
    .slice(0, 120);
}

/**
 * The words with every item name that has "pack" or "kit" in it ("a health pack", "a first aid kit") taken out: those
 * name an asset, not a pack of assets (AUD-14).
 */
function withoutItemPacks(s: string, items: readonly AssetItem[]): string {
  let out = s;
  for (const it of items)
    for (const k of it.keywords)
      if (k.includes(' ') && /\b(pack|kit)s?$/.test(k))
        for (const form of new Set([k, k.replace(/([a-z]+)$/, (m) => plural(m)), singular(k)]))
          out = out.replace(new RegExp(`(^|[^a-z0-9])${esc(form)}(?=$|[^a-z0-9])`, 'g'), '$1 ');
  return out;
}

/** Read a description. `custom`: the user's own categories, searched too. */
export function readAssetRequest(text: string, o: { custom?: readonly AssetCategory[] } = {}): AssetReading {
  const out: AssetReading = { text, mode: 'single', theme: null, picks: [], settings: {}, settingNotes: [], subject: subjectOf(text), avoid: [], notes: [], unsupported: [], changes: [] };
  const low0 = digits(text.toLowerCase().replace(/[“”]/g, '"'));
  const { avoid, rest } = avoidedOf(low0);
  out.avoid = avoid;
  const low = rest;
  lookOf(low, out);
  if (avoid.length) {
    out.settings.negative = avoid.join(', ');
    out.settingNotes.push({ field: 'negative', value: out.settings.negative, source: avoid.map((a) => `no ${a}`).join(', ') });
  }
  out.theme = themeOf(low);
  const items = [...CATEGORIES.flatMap((c) => c.items), ...(o.custom ?? []).flatMap((c) => c.items)].filter((it) => it.id !== GENERAL_ITEM_ID);
  const add = (it: AssetItem, count: number, words: string, source: string, explicit: boolean) => {
    if (avoid.some((a) => hasWord(it.name.toLowerCase(), a) || it.keywords.includes(a))) return;
    const had = out.picks.find((p) => p.item.id === it.id);
    if (had) {
      if (explicit && count > had.count) had.count = count;
      return;
    }
    const surf = it.output === 'texture' ? surfaceOf(words) : undefined;
    out.picks.push({ item: it, count, words, source, explicit, ...(surf && surf !== it.surface ? { surface: surf } : {}) });
  };
  for (const c of clauses(low)) {
    // The opening ("a complete … asset collection", "a 1990s horror aesthetic") names the scene, not an asset.
    if (/\b(collection|pack|kit|aesthetic|style|look|vibe|feel|theme)\b/.test(withoutItemPacks(c, items)) ||/^(?:please )?(?:create|make|generate|build|design|give me|i want|i need)\b/.test(c)) continue;
    const n = /^(?:about |around |roughly |some )?(\d{1,3})\s+(.*)$/.exec(c);
    const count = n ? Math.min(64, Math.max(1, +n[1])) : 0;
    const phrase = n ? n[2] : c;
    const it = bestItem(phrase, items, out.theme);
    const group = GROUPS.find((g) => g.re.test(phrase));
    // A specific item ("security doors", "rusted machinery") wins over a group word, unless the group says more
    // ("8 wall textures" is a group of 8; "concrete walls" is the concrete item).
    const groupFirst = group && (!it || (/\btextures?\b|\bobjects?\b|\bdecorations?\b|\beffects?\b|\bpickups?\b|\bvariations?\b/.test(phrase) && itemScore(phrase, it) < 6));
    if (it && !groupFirst) {
      add(it, count || 1, phrase, c, true);
      continue;
    }
    // "2 rusted metal floor textures": a texture group with a material named is that material, on that surface.
    if (group && group.items.every((id) => itemById(id)?.output === 'texture')) {
      const rest = phrase.replace(group.re, ' ').replace(SURFACE, ' ').replace(/\b(textures?|materials?|surfaces?|tiles?)\b/g, ' ').trim();
      const mat = rest ? bestItem(rest, items.filter((x) => x.output === 'texture' && x.category !== 'H'), out.theme) : null;
      if (mat && itemScore(rest, mat) >= 4) {
        add(mat, count || 1, phrase, c, true);
        continue;
      }
    }
    if (group) {
      // Spread the number over the theme's items of the group, else the group's own list.
      const pool = (out.theme?.picks.map((p) => p.item).filter((id) => groupItemsMatch(group.items, id)) ?? []).concat(group.items);
      const uniq = [...new Set(pool)].map((id) => itemById(id)).filter((x): x is AssetItem => !!x);
      const total = count || uniq.length;
      const per = new Map<string, number>();
      for (let i = 0; i < total; i++) {
        const t = uniq[i % uniq.length];
        per.set(t.id, (per.get(t.id) ?? 0) + 1);
      }
      // Words of the phrase that describe the look ("rusted", "industrial") go with every item of the group.
      for (const [id, k] of per) add(itemById(id)!, k, `${phrase.replace(group.re, '').replace(/\b(variations?|variants?|kinds?|types?)\b/g, '').trim()} ${itemById(id)!.name.toLowerCase()}`.trim(), c, !!count);
    }
  }
  const wantsPack = /\b(complete|full|whole|entire|every|all the)\b.*\b(collection|pack|set|kit|assets?|library)\b|\b(asset )?(collection|pack|kit)\b/.test(withoutItemPacks(low, items));
  if (out.theme && (wantsPack || !out.picks.length)) {
    out.mode = 'pack';
    for (const p of out.theme.picks) {
      const it = itemById(p.item);
      if (it) add(it, p.count, p.words ?? it.name.toLowerCase(), '', false);
    }
    out.notes.push(`Read as a themed pack: ${out.theme.name}, with its shared style guide.`);
  } else if (out.picks.length > 1 || out.picks.some((p) => p.count > 1)) out.mode = 'batch';
  if (!out.picks.length) {
    // The general-purpose fallback (owner, 2026-12-10): words that describe something, but name nothing in the library,
    // are still a request ("a hovercar", "a giant snail"), with the words as its description. Small talk is not.
    const words = generalWords(out.subject || low);
    const general = itemById(GENERAL_ITEM_ID);
    if (general && words) {
      add(general, 1, words, low, true);
      out.notes.push(`Read as a general request: "${words}" (not a kind of asset I have a list for). Pick a category below to change that; your words are kept.`);
    } else out.notes.push('No asset named that I know: pick categories below, or name things like "rusty barrels", "8 wall textures", "a security door".');
  }
  return out;
}

/** Words that are only small talk or asking, never a thing to draw. */
const CHAT = new Set(
  'hello hi hey there please thanks thank you ok okay yes no maybe help test testing something anything thing stuff it this that me my i we us can could would will do make create generate draw give want need some a an the of for to in on'.split(' '),
);

/** The description for a general request, or '' when the words are only small talk ("hello there"). */
function generalWords(text: string): string {
  const words = text.toLowerCase().replace(/[^a-z0-9' -]+/g, ' ').trim().replace(/\s+/g, ' ');
  return words.split(' ').some((w) => w.length > 1 && !CHAT.has(w)) ? words.slice(0, 120) : '';
}

/** A theme's item belongs to a group when it is of the same categories, the same output and (textures) a surface the group has. */
function groupItemsMatch(groupItems: string[], id: string): boolean {
  const it = itemById(id);
  if (!it) return false;
  const g = groupItems.map((x) => itemById(x)).filter((x): x is AssetItem => !!x);
  return g.some((x) => x.category === it.category) && g.some((x) => x.output === it.output) && (!it.surface || g.some((x) => x.surface === it.surface));
}

// ---------------------------------------------------------------- follow-ups

const CONDITION_STEPS: Condition[] = ['new', 'worn', 'weathered', 'damaged', 'destroyed'];

/**
 * A follow-up on the last reading: "make them darker", "more rust", "cleaner", "bigger", "add 3 more crates",
 * "no blood", "16-bit", "for a haunted mansion instead". Everything not mentioned stays as it was.
 */
export function refineReading(prev: AssetReading, text: string, current: GenSettings = { ...defaultSettings(), ...prev.settings }, o: { custom?: readonly AssetCategory[] } = {}): AssetReading {
  const low = digits(text.toLowerCase());
  const out: AssetReading = { ...prev, settings: { ...prev.settings }, settingNotes: [...prev.settingNotes], picks: prev.picks.map((p) => ({ ...p })), avoid: [...prev.avoid], notes: [], changes: [], text: `${prev.text}\n${text}` };
  const set = <K extends keyof GenSettings>(field: K, value: GenSettings[K], change: string) => {
    out.settings[field] = value;
    out.settingNotes = out.settingNotes.filter((n) => n.field !== field);
    out.settingNotes.push({ field, value, source: text.trim() });
    out.changes.push(change);
  };
  const cur = { ...current, ...out.settings } as GenSettings;
  const much = /\b(much|a lot|way|far|very)\b/.test(low) ? 2 : /\b(slightly|a bit|a little|bit|subtly)\b/.test(low) ? 0.5 : 1;
  if (/\b(darker|dimmer|gloomier|less bright|more shadow\w*|darken)\b/.test(low)) set('brightness', Math.max(-1, +(cur.brightness - 0.25 * much).toFixed(2)), 'Darker');
  if (/\b(lighter|brighter|less dark|lighten|brighten)\b/.test(low)) set('brightness', Math.min(1, +(cur.brightness + 0.25 * much).toFixed(2)), 'Brighter');
  if (/\b(cleaner|newer|less (dirty|worn|damaged|rusty|grimy)|clean (them|it) up|pristine)\b/.test(low)) {
    const i = Math.max(0, CONDITION_STEPS.indexOf(cur.condition) - Math.ceil(much));
    set('condition', CONDITION_STEPS[i], `Condition: ${CONDITION_STEPS[i]}`);
    if (/\bless (dirty|grimy)|cleaner|pristine\b/.test(low)) set('overlays', cur.overlays.filter((x) => x !== 'dirt' && x !== 'water-stains'), 'Less dirt');
    if (/\bless rusty\b/.test(low)) set('overlays', cur.overlays.filter((x) => x !== 'rust'), 'No rust');
  }
  if (/\b(more (damaged|broken|beaten|wrecked|destroyed|worn)|older|dirtier|grittier|more battered)\b/.test(low)) {
    const i = Math.min(CONDITION_STEPS.length - 1, CONDITION_STEPS.indexOf(cur.condition) + Math.ceil(much));
    set('condition', CONDITION_STEPS[i], `Condition: ${CONDITION_STEPS[i]}`);
    if (/\bdirtier\b/.test(low)) set('overlays', [...new Set<Overlay>([...cur.overlays, 'dirt'])], 'More dirt');
  }
  const moreOverlay = /\b(?:more|add|extra|with)\s+(rust|dirt|blood|moss|cracks|scorch marks?|slime|water stains?)\b|\b(rustier|bloodier|mossier|slimier)\b/.exec(low);
  if (moreOverlay) {
    const w = moreOverlay[1] ?? moreOverlay[2];
    const o: Overlay = /rust/.test(w) ? 'rust' : /blood/.test(w) ? 'blood' : /moss/.test(w) ? 'moss' : /crack/.test(w) ? 'cracks' : /scorch/.test(w) ? 'scorch' : /slim/.test(w) ? 'slime' : /water/.test(w) ? 'water-stains' : 'dirt';
    set('overlays', [...new Set<Overlay>([...((out.settings.overlays as Overlay[]) ?? cur.overlays), o])], `More ${o}`);
  }
  const lessOverlay = /\b(?:less|no|without|remove(?: the)?)\s+(rust|dirt|blood|gore|moss|cracks|scorch marks?|slime|water stains?)\b/.exec(low);
  if (lessOverlay) {
    const w = lessOverlay[1];
    const o: Overlay = /rust/.test(w) ? 'rust' : /blood|gore/.test(w) ? 'blood' : /moss/.test(w) ? 'moss' : /crack/.test(w) ? 'cracks' : /scorch/.test(w) ? 'scorch' : /slim/.test(w) ? 'slime' : /water/.test(w) ? 'water-stains' : 'dirt';
    set('overlays', ((out.settings.overlays as Overlay[]) ?? cur.overlays).filter((x) => x !== o), `No ${o}`);
  }
  if (/\b(bigger|larger|higher[- ]res(olution)?|more detail(ed)?|sharper)\b/.test(low)) set('size', Math.min(512, cur.size * 2), `Size ${Math.min(512, cur.size * 2)} px`);
  if (/\b(smaller|lower[- ]res(olution)?|less detail(ed)?|chunkier)\b/.test(low)) set('size', Math.max(16, Math.round(cur.size / 2)), `Size ${Math.max(16, Math.round(cur.size / 2))} px`);
  const colour = /\b(?:more|make (?:them|it)|tint(?: them| it)?(?: in)?|in)\s+(red|crimson|orange|amber|yellow|gold|green|olive|teal|cyan|blue|navy|purple|violet|pink|brown|grey|gray)(?:der|er)?\b|\b(redder|greener|bluer|yellower)\b/.exec(low);
  if (colour) {
    const w = colour[1] ?? { redder: 'red', greener: 'green', bluer: 'blue', yellower: 'yellow' }[colour[2]!]!;
    set('tint', COLOUR_WORDS[w], `Tinted ${w}`);
  }
  if (/\b(no tint|natural colou?rs?|original colou?rs?)\b/.test(low)) set('tint', '', 'No tint');
  if (/\bmore variations?\b|\bmore versions?\b/.test(low)) set('variations', Math.min(32, Math.max(2, cur.variations * 2)), `${Math.min(32, Math.max(2, cur.variations * 2))} variations each`);
  // Absolute look words in the follow-up ("16-bit", "glowing", "pixel art", "8 directions").
  const look: AssetReading = { ...out, settings: {}, settingNotes: [] };
  lookOf(low.replace(/\b(darker|lighter|brighter|cleaner|newer|older|dirtier)\b/g, ' '), look);
  for (const n of look.settingNotes) {
    if (n.field === 'overlays' && out.changes.some((c) => /^(More|No|Less) /.test(c))) continue;
    if (n.field === 'condition' && out.changes.some((c) => c.startsWith('Condition'))) continue;
    set(n.field, n.value as never, `${String(n.field)}: ${Array.isArray(n.value) ? (n.value as string[]).join(', ') : String(n.value)}`);
  }
  // Assets: "add 3 more crates", "add security cameras", "remove the doors", "no barrels", "only textures".
  const items = [...CATEGORIES.flatMap((c) => c.items), ...(o.custom ?? []).flatMap((c) => c.items)];
  for (const m of low.matchAll(/\b(?:remove|drop|no|without|skip|forget)(?: the| any)?\s+([a-z][a-z -]{2,40}?)(?=[,.;]|\band\b|$)/g)) {
    const phrase = m[1].trim();
    if (/^(rust|dirt|blood|gore|moss|cracks|scorch|slime|water|tint)/.test(phrase)) continue;
    const before = out.picks.length;
    out.picks = out.picks.filter((p) => !itemScore(phrase, p.item) && !hasWord(p.item.name.toLowerCase(), phrase));
    if (out.picks.length < before) {
      out.changes.push(`Removed ${phrase}`);
      out.avoid.push(phrase);
    }
  }
  const only = /\bonly (?:the )?(textures?|sprites?|objects?|effects?|enemies|weapons|signs?|skies|hud)\b/.exec(low);
  if (only) {
    const want = /texture/.test(only[1]) ? ['texture'] : /sk/.test(only[1]) ? ['sky'] : /hud/.test(only[1]) ? ['hud'] : /enem/.test(only[1]) ? ['enemy'] : /weapon/.test(only[1]) ? ['weapon'] : ['sprite'];
    out.picks = out.picks.filter((p) => want.includes(p.item.output));
    out.changes.push(`Only ${only[1]}`);
  }
  for (const m of low.matchAll(/\b(?:add|also|plus|and|include|more)\s+(?:(\d{1,2})\s+)?(?:more\s+)?([a-z][a-z -]{2,40}?)(?=[,.;]|\band\b|$)/g)) {
    const phrase = m[2].trim();
    if (/^(rust|dirt|blood|moss|cracks|scorch|slime|water stains?|variations?|versions?|detail|emotion|contrast)\b/.test(phrase)) continue;
    const it = bestItem(phrase, items, out.theme);
    if (!it) continue;
    const k = m[1] ? +m[1] : 1;
    const had = out.picks.find((p) => p.item.id === it.id);
    if (had) {
      had.count = Math.min(64, had.count + k);
      out.changes.push(`${had.count} × ${it.name}`);
    } else {
      out.picks.push({ item: it, count: k, words: phrase, source: text.trim(), explicit: true });
      out.changes.push(`Added ${k} × ${it.name}`);
    }
  }
  // "for a haunted mansion instead", "same but medieval dungeon": a new theme keeps the asset list and takes its style.
  const t = /\b(instead|same but|now for|switch to|change (?:it|the theme) to)\b/.test(low) ? themeOf(low) : null;
  if (t && t !== out.theme) {
    out.theme = t;
    out.changes.push(`Theme: ${t.name}`);
  }
  if (!out.changes.length) out.notes.push('I did not find anything to change in that. Try "darker", "more rust", "cleaner", "bigger", "add 3 more crates", "no blood" or "16-bit".');
  out.mode = out.picks.length > 1 || out.picks.some((p) => p.count > 1) ? (prev.mode === 'pack' ? 'pack' : 'batch') : out.picks.length ? 'single' : prev.mode;
  return out;
}

// ---------------------------------------------------------------- what to make

export interface PlannedAsset {
  item: AssetItem;
  /** Textures: the library list it goes in. */
  surface?: 'wall' | 'floor' | 'ceiling';
  /** 1-based number among this item's. */
  n: number;
  words: string;
  /** For names: "Concrete 2". */
  name: string;
}

/**
 * The settings and the assets to make. The window's own choices (`touched`) win over the description; the theme's
 * style guide fills in what neither says. Unticked lines (`dropped`: 'item:<id>' or 'set:<field>') are left out.
 */
export function planOf(r: AssetReading, base: GenSettings, o: { touched?: ReadonlySet<string>; dropped?: ReadonlySet<string> } = {}): { settings: GenSettings; assets: PlannedAsset[]; kept: string[] } {
  const touched = o.touched ?? new Set<string>();
  const dropped = o.dropped ?? new Set<string>();
  const settings: GenSettings = { ...base };
  const kept: string[] = [];
  const put = (field: keyof GenSettings, value: unknown, why: 'theme' | 'said') => {
    if (dropped.has(`set:${field}`)) return;
    if (touched.has(field)) {
      if (why === 'said') kept.push(field);
      return;
    }
    (settings as unknown as Record<string, unknown>)[field] = value;
  };
  if (r.theme) for (const [k, v] of Object.entries(r.theme.settings)) put(k as keyof GenSettings, v, 'theme');
  for (const [k, v] of Object.entries(r.settings)) put(k as keyof GenSettings, v, 'said');
  const assets: PlannedAsset[] = [];
  for (const p of r.picks) {
    if (dropped.has(`item:${p.item.id}`)) continue;
    for (let i = 1; i <= p.count; i++) assets.push({ item: p.item, ...((p.surface ?? p.item.surface) ? { surface: p.surface ?? p.item.surface } : {}), n: i, words: p.words, name: p.count > 1 ? `${p.item.name.replace(/s$/, '')} ${i}` : p.item.name.replace(/s$/, '') });
  }
  return { settings, assets, kept };
}
