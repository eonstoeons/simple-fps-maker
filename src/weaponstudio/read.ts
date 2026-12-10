/**
 * The Weapon Studio's reader: a weapon described in plain words, and changes to one asked for in plain words. Rule
 * based and on this computer (no AI service): it reads the kind of weapon, what it should look like (kept apart: an
 * alien-looking shotgun still works as a shotgun), and words about its numbers ("high damage", "slow", "large
 * magazine", "increase damage by 20%"). Every change is listed with its old and new value before anything is applied,
 * so the creator can accept or untick each one.
 */
import { digits } from '../project/request/interpret';
import { CATEGORIES, categoryOf, LIMITS, newDesign, type CategoryInfo, type WeaponDesign, type WeaponStats } from './def';

export interface WeaponChange {
  /** "stats.damage", "look.words", "name", "category", "art.reload"… */
  path: string;
  label: string;
  from: unknown;
  to: unknown;
  /** The words that asked for it. */
  because: string;
}

export interface WeaponReading {
  design: WeaponDesign;
  changes: WeaponChange[];
  /** Pictures to make again (look, idle, fire, reload, aim, draw, pickup…): only these, the rest is kept. */
  art: string[];
  notes: string[];
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const has = (s: string, w: string) => new RegExp(`(^|[^a-z0-9])${esc(w)}($|[^a-z0-9])`).test(s);
const round = (v: number, step = 0.01) => Math.round(v / step) * step;

/** Phrases that start what it should look like (not what it is). */
const LOOK_START = /\b(?:that |which |it )?(?:looks?|looking|styled|style|designed|made to look|resembl\w*|appearance|disguised|skinned|themed|shaped)\b(?:\s+(?:like|as|of|after))?\s+(?:an?\s+|the\s+)?/;

/** The kind of weapon named in a phrase (the longest name wins: "assault rifle" over "rifle"). */
function categoryIn(text: string): { cat: CategoryInfo; word: string } | null {
  let best: { cat: CategoryInfo; word: string } | null = null;
  for (const c of CATEGORIES)
    for (const w of c.words) {
      const ww = w.trim();
      if (ww && has(text, ww) && (!best || ww.length > best.word.length)) best = { cat: c, word: ww };
    }
  return best;
}

/** Split a description into what the weapon is and what it should look like. */
export function splitLook(text: string): { what: string; look: string } {
  const t = text.toLowerCase();
  const m = LOOK_START.exec(t);
  if (!m) return { what: t, look: '' };
  const rest = t.slice(m.index + m[0].length);
  const end = rest.search(/[.;]|,\s*(?:with|and|but|that|which|it)\b|\b(?:with|but)\b/);
  const look = (end < 0 ? rest : rest.slice(0, end)).trim();
  return { what: `${t.slice(0, m.index)} ${end < 0 ? '' : rest.slice(end)}`.replace(/\s+/g, ' ').trim(), look };
}

type Rule = { re: RegExp; field: keyof WeaponStats; mult?: number; set?: unknown; label: string };
/** Words about numbers, from the strongest form to the plainest (the first that matches a field wins). */
// prettier-ignore
const RULES: Rule[] = [
  { re: /\b(?:extremely|insanely|massively|very|super) (?:high|heavy|big)[- ]damage\b|\bdevastating\b|\bone[- ]shot\b/, field: 'damage', mult: 2.2, label: 'much more damage' },
  { re: /\b(?:high|heavy|big|huge|massive|strong|powerful)[- ]damage\b|\bhits? (?:very )?hard\b|\bpowerful\b|\bdeadly\b|\blethal\b/, field: 'damage', mult: 1.5, label: 'more damage' },
  { re: /\b(?:low|light|weak|small)[- ]damage\b|\bweak\b/, field: 'damage', mult: 0.65, label: 'less damage' },
  { re: /\b(?:extremely|very) slow (?:attack|fire|firing|swing|rate)|\bvery slow\b/, field: 'shotsPerSecond', mult: 0.5, label: 'much slower' },
  { re: /\bslow (?:attack|fire|firing|swing|rate|attack speed|rate of fire)\b|\bslow[- ]firing\b|\bslow\b/, field: 'shotsPerSecond', mult: 0.7, label: 'slower' },
  { re: /\b(?:rapid|fast|quick|high)[- ](?:fire|firing|attack|rate of fire|fire rate|swing)s?\b|\brapid\b|\bfast\b|\bquick\b/, field: 'shotsPerSecond', mult: 1.4, label: 'faster' },
  { re: /\bsemi[- ]?auto(?:matic)?\b|\bsingle[- ]shot\b|\bone shot (?:a|per) (?:press|pull|click)\b/, field: 'fireMode', set: 'semi', label: 'semi-automatic' },
  { re: /(?<!semi[- ]?)\b(?:full[- ]?|fully[- ])?auto(?:matic)?\b(?:[- ]fire)?|\bfull[- ]auto\b|\bhold (?:the )?(?:trigger|fire) to keep (?:firing|shooting)\b/, field: 'fireMode', set: 'auto', label: 'full auto (holding fire keeps shooting)' },
  { re: /\bburst\b/, field: 'fireMode', set: 'burst', label: 'burst fire' },
  { re: /\b(?:no|zero|without) recoil\b|\brecoilless\b/, field: 'recoil', set: 0, label: 'no recoil' },
  { re: /\b(?:heavy|high|big|strong|lots of|a lot of|massive) recoil\b|\bkicks? (?:hard|like a mule)\b/, field: 'recoil', mult: 1.8, label: 'more recoil' },
  { re: /\b(?:low|light|little|minimal|soft) recoil\b/, field: 'recoil', mult: 0.5, label: 'less recoil' },
  { re: /\bmoderate recoil\b|\bsome recoil\b/, field: 'recoil', mult: 1, label: 'moderate recoil' },
  { re: /\b(?:large|big|huge|extended|high[- ]capacity|drum) (?:magazine|mag|clip|drum)s?\b|\bdrum[- ]fed\b|\bbelt[- ]fed\b/, field: 'magazine', mult: 2, label: 'bigger magazine' },
  { re: /\b(?:small|tiny|low[- ]capacity) (?:magazine|mag|clip)s?\b/, field: 'magazine', mult: 0.5, label: 'smaller magazine' },
  { re: /\b(?:fast|quick|rapid|speedy) reload(?:s|ing)?\b|\breloads? (?:fast|quickly)\b/, field: 'reload', mult: 0.65, label: 'faster reload' },
  { re: /\b(?:slow|long) reload(?:s|ing)?\b|\breloads? slowly\b/, field: 'reload', mult: 1.5, label: 'slower reload' },
  { re: /\b(?:long|far|extreme)[- ]range\b|\blong[- ]distance\b/, field: 'range', mult: 1.6, label: 'longer range' },
  { re: /\bshort[- ]range\b|\bclose[- ]quarters?\b|\bcqb\b/, field: 'range', mult: 0.6, label: 'shorter range' },
  { re: /\b(?:very |extremely |pin[- ]point )accurate\b|\blaser[- ]accurate\b/, field: 'spread', mult: 0.3, label: 'much more accurate' },
  { re: /\baccurate\b|\bprecise\b|\btight spread\b/, field: 'spread', mult: 0.55, label: 'more accurate' },
  { re: /\binaccurate\b|\bwide spread\b|\bspray\b|\bwild\b/, field: 'spread', mult: 1.7, label: 'less accurate' },
  { re: /\binfinite (?:ammo|ammunition)\b|\bunlimited (?:ammo|ammunition)\b|\bnever runs? out\b|\bno reload(?:ing)?\b/, field: 'infiniteAmmo', set: true, label: 'infinite ammunition' },
  { re: /\b(?:heavy|bulky|cumbersome)\b/, field: 'moveSpeed', mult: 0.85, label: 'heavier to carry' },
  { re: /\b(?:light|lightweight|nimble|compact)\b(?! damage| recoil)/, field: 'switchTime', mult: 0.6, label: 'quicker to draw' },
  { re: /\b(?:poison|poisonous|toxic|venom\w*|acid)\b/, field: 'dotKind', set: 'poison', label: 'poisons' },
  { re: /\b(?:incendiary|flaming|burning|fire|flame|napalm|dragon'?s breath)\b(?! rate)/, field: 'dotKind', set: 'fire', label: 'sets on fire' },
  { re: /\b(?:electric|shock|tesla|lightning|stun)\b/, field: 'dotKind', set: 'shock', label: 'shocks' },
  { re: /\b(?:armou?r[- ]piercing|piercing|penetrating|goes through)\b/, field: 'pierce', set: 1, label: 'goes through one enemy' },
  { re: /\b(?:knock\w*|staggering|concussive)\b/, field: 'knockback', set: 1, label: 'knocks back' },
  { re: /\bscoped?\b|\bwith a scope\b|\boptics?\b/, field: 'ads', set: 'scope', label: 'a scope' },
  { re: /\bcritical\b|\bcrits?\b/, field: 'critChance', set: 15, label: 'critical hits' },
  { re: /\bheadshots?\b/, field: 'headshot', set: 2.5, label: 'strong headshots' },
];

/** Numbers said outright: "30-round magazine", "8 pellets", "damage of 50", "fires 12 shots a second"… */
// prettier-ignore
const EXACT: { re: RegExp; field: keyof WeaponStats; label: string; scale?: number }[] = [
  { re: /\b(\d+)[- ](?:round|shot|bullet|shell)s? (?:magazine|mag|clip|drum|tube|capacity)\b|\b(?:magazine|mag|clip|capacity)(?: of| size| to| holds?)? (\d+)\b/, field: 'magazine', label: 'magazine' },
  { re: /\b(\d+) pellets?\b|\bpellets?(?: to| of)? (\d+)\b/, field: 'pellets', label: 'pellets' },
  { re: /\b(\d+(?:\.\d+)?) damage\b|\bdamage(?: of| to| at)? (\d+(?:\.\d+)?)\b/, field: 'damage', label: 'damage' },
  { re: /\b(\d+(?:\.\d+)?) (?:shots?|rounds?|swings?|attacks?) (?:a|per) second\b|\bfire rate(?: of| to)? (\d+(?:\.\d+)?)\b/, field: 'shotsPerSecond', label: 'shots a second' },
  { re: /\b(\d+)[- ](?:round|shot) bursts?\b|\bbursts? of (\d+)\b/, field: 'burst', label: 'shots in a burst' },
  { re: /(?<!empty )\breload(?:s|ing)?(?: time)?(?: of| to| in| takes?)? (\d+(?:\.\d+)?) ?s(?:ec(?:ond)?s?)?\b/, field: 'reload', label: 'reload seconds' },
  { re: /\b(?:empty reload|reload(?:s|ing)? (?:when|from) (?:an? )?empty(?: magazine| mag)?)(?: time)?(?: of| to| in| takes?)? (\d+(?:\.\d+)?) ?s(?:ec(?:ond)?s?)?\b/, field: 'reloadEmpty', label: 'reload-from-empty seconds' },
  { re: /\brange(?: of| to)? (\d+(?:\.\d+)?)\b|\b(\d+(?:\.\d+)?) cells? (?:of )?range\b/, field: 'range', label: 'range' },
];

function limit(field: keyof WeaponStats, v: number): number {
  const l = LIMITS[field];
  return l ? Math.min(l[1], Math.max(l[0], v)) : v;
}

/** The changes number words ask for, applied to `stats` (the result) and listed. */
/**
 * The reload from empty goes with the reload: when only the reload was changed, the empty one changes by the same share
 * (so "faster reload" makes both faster, and the gap between them stays).
 */
function inStep(base: WeaponStats, changes: readonly WeaponChange[], put: (to: number, because: string) => void): void {
  const r = changes.find((c) => c.path === 'stats.reload');
  if (!r || changes.some((c) => c.path === 'stats.reloadEmpty') || !(base.reload > 0) || !(base.reloadEmpty > 0)) return;
  put(round(limit('reloadEmpty', (base.reloadEmpty * (r.to as number)) / base.reload), 0.01), r.because);
}

function numberWords(text: string, stats: WeaponStats, base: WeaponStats, changes: WeaponChange[], notes: string[]): void {
  const t = digits(text.toLowerCase());
  const done = new Set<string>();
  const put = (field: keyof WeaponStats, to: unknown, label: string, because: string) => {
    const from = base[field];
    if (JSON.stringify(from) === JSON.stringify(to)) return;
    (stats as unknown as Record<string, unknown>)[field] = to;
    changes.push({ path: `stats.${field}`, label, from, to, because });
    done.add(field);
  };
  for (const e of EXACT) {
    const m = e.re.exec(t);
    if (!m) continue;
    const v = Number(m[1] ?? m[2]);
    if (!Number.isFinite(v)) continue;
    put(e.field, round(limit(e.field, v), e.field === 'magazine' || e.field === 'pellets' || e.field === 'burst' ? 1 : 0.01), e.label, m[0]);
  }
  for (const r of RULES) {
    if (done.has(r.field)) continue;
    const m = r.re.exec(t);
    if (!m) continue;
    if (r.field === 'ads' && r.set === 'scope') {
      put('ads', { ...stats.ads, on: true, style: 'scope', zoom: Math.max(stats.ads.zoom, 4) }, 'aims through a scope (4×)', m[0]);
      continue;
    }
    if (r.field === 'dotKind') {
      put('dotKind', r.set, r.label, m[0]);
      if (!stats.dotDamage) put('dotDamage', Math.max(2, Math.round(stats.damage * 0.15)), 'damage over time a second', m[0]);
      if (!stats.dotSeconds) put('dotSeconds', 3, 'seconds of damage over time', m[0]);
      continue;
    }
    if (r.field === 'fireMode' && r.set === 'burst' && stats.burst < 2) put('burst', 3, 'shots in a burst', m[0]);
    if (r.mult !== undefined) {
      const cur = stats[r.field] as number;
      const step = r.field === 'magazine' ? 1 : 0.01;
      put(r.field, round(limit(r.field, (r.field === 'magazine' ? Math.max(1, cur) : cur) * r.mult), step), r.label, m[0]);
    } else put(r.field, r.set, r.label, m[0]);
  }
  inStep(base, changes, (to, because) => put('reloadEmpty', to, 'reload when empty (in step)', because));
  if (/\bbayonet|grenade attachment|underbarrel|silenc|suppress/.test(t)) notes.push('Attachments and silencers are part of how it looks: the game has no separate attachment rules.');
}

/** A new weapon from a description. */
export function readWeapon(text: string, id?: string): WeaponReading {
  const notes: string[] = [];
  const raw = text.trim();
  const { what, look } = splitLook(raw);
  const found = categoryIn(what) ?? categoryIn(look);
  const cat = found?.cat ?? categoryOf('pistol');
  if (!found) notes.push('No kind of weapon was named, so it starts as a pistol: name one (shotgun, sword, crossbow…) to change it.');
  else if (!categoryIn(what) && look) notes.push(`"${found.word}" was only in how it looks, so it works as a ${cat.name.toLowerCase()}.`);
  const named = /["“]([^"”]{2,40})["”]|\b(?:called|named)\s+([A-Z][\w'-]*(?:\s+[A-Z0-9][\w'-]*){0,3})/.exec(raw);
  const design = newDesign(cat.id, named ? (named[1] ?? named[2]).trim() : undefined, id);
  const base = { ...design.stats, ads: { ...design.stats.ads } };
  const changes: WeaponChange[] = [];
  numberWords(what, design.stats, base, changes, notes);
  // The look: the "looks like" words, else what describes it besides its kind ("futuristic military").
  const lookWords = (look || what.replace(found ? new RegExp(esc(found.word), 'g') : /$^/, ' '))
    .replace(/\b(?:generate|create|make|build|give me|i want|a|an|the|with|and|that|it|weapon|gun)\b/g, ' ')
    .replace(/[^\w' -]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  design.look.words = `${lookWords ? `${lookWords} ` : ''}${cat.name.toLowerCase()}`.slice(0, 400);
  design.notes = `Described as: ${raw.slice(0, 500)}`;
  if (!named) design.name = titleOf(lookWords, cat);
  return { design, changes, art: ['look', 'pickup'], notes };
}

function titleOf(look: string, cat: CategoryInfo): string {
  const w = look.split(' ').filter((x) => x.length > 2 && !/^(high|low|damage|fast|slow|moderate|recoil|large|small|magazine|reload|range|automatic|fire|heavy|light)$/.test(x));
  const adj = w.slice(0, 2).map((x) => x.charAt(0).toUpperCase() + x.slice(1));
  return [...adj, cat.name].join(' ').slice(0, 60);
}

/** Relative changes: "increase damage by 20%", "+10% fire rate", "double the magazine", "halve the reload". */
// prettier-ignore
const FIELD_WORDS: [RegExp, keyof WeaponStats][] = [
  [/empty reload|reload(?:s|ing)? (?:when|from) (?:an? )?empty/, 'reloadEmpty'], [/damage|power/, 'damage'], [/fire rate|rate of fire|attack speed|firing speed|swing speed|shots? (?:a|per) second|speed/, 'shotsPerSecond'],
  [/magazine|mag|clip|capacity/, 'magazine'], [/reload(?:ing)?(?: time)?/, 'reload'], [/range|reach/, 'range'], [/recoil|kick/, 'recoil'],
  [/spread|accuracy|precision/, 'spread'], [/pellets?/, 'pellets'], [/headshots?/, 'headshot'], [/crit(?:ical)?s?(?: chance)?/, 'critChance'],
  [/knockback/, 'knockback'], [/switch(?:ing)?(?: time)?|draw(?:ing)? time/, 'switchTime'], [/heavy attack|heavy damage/, 'heavyDamage'],
];

/**
 * Changes to an existing weapon, asked for in plain words: only what was asked changes; the list says what (from and
 * to). The design given is not touched: apply the changes the creator keeps with applyChanges.
 */
export function readEdit(current: WeaponDesign, text: string): WeaponReading {
  const notes: string[] = [];
  const t = digits(text.toLowerCase());
  const design: WeaponDesign = structuredClone(current);
  const changes: WeaponChange[] = [];
  const art = new Set<string>();
  const put = (path: string, label: string, to: unknown, because: string) => {
    const from = path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], current);
    if (JSON.stringify(from) === JSON.stringify(to)) return;
    changes.push({ path, label, from, to, because });
  };
  // Relative: by a percentage, double, halve.
  // Sentences and clauses (a decimal point, as in "1.2", is not a full stop).
  const clauses = t.split(/(?<!\d)\.|\.(?!\d)|;|,|\band\b/).map((c) => c.trim()).filter(Boolean);
  const touched = new Set<string>();
  for (const c of clauses) {
    const field = FIELD_WORDS.find(([re]) => re.test(c))?.[1];
    if (!field) continue;
    const cur = current.stats[field] as number;
    if (typeof cur !== 'number') continue;
    const pct = /(\d+(?:\.\d+)?)\s*(?:%|percent)/.exec(c);
    const up = /\b(increase|raise|boost|more|higher|up|add|bigger|larger|longer|\+)/.test(c);
    const down = /\b(decrease|reduce|lower|less|cut|smaller|shorter|down|drop|-)/.test(c);
    let to: number | null = null;
    if (pct && (up || down)) to = cur * (1 + ((up && !down ? 1 : -1) * Number(pct[1])) / 100);
    else if (/\bdouble\b|\btwice\b/.test(c)) to = cur * 2;
    else if (/\bhalve\b|\bhalf\b/.test(c)) to = cur / 2;
    else {
      // "to 2"; for a reload, "2 seconds" too.
      const set = /\b(?:to|=|at)\s*(\d+(?:\.\d+)?)\b/.exec(c) ?? (field === 'reload' || field === 'reloadEmpty' ? /\b(\d+(?:\.\d+)?)\s*s(?:ec(?:ond)?s?)?\b/.exec(c) : null);
      if (set) to = Number(set[1]);
    }
    // "faster reload" means less time; "faster fire" more shots.
    const reloading = field === 'reload' || field === 'reloadEmpty';
    if (to === null && reloading && /\b(faster|quicker|speed up|shorter)\b/.test(c)) to = cur * 0.75;
    if (to === null && reloading && /\b(slower|longer)\b/.test(c)) to = cur * 1.3;
    if (to === null && field === 'spread' && /\bmore accurate|tighter|better accuracy\b/.test(c)) to = cur * 0.7;
    if (to === null && field === 'spread' && /\bless accurate|wider\b/.test(c)) to = cur * 1.4;
    if (to === null && (up || down) && !/\bappearance|look\b/.test(c)) to = cur * (up && !down ? 1.25 : 0.8);
    if (to === null) continue;
    const step = ['magazine', 'pellets', 'burst'].includes(field) ? 1 : 0.01;
    const v = round(limit(field, to), step);
    put(`stats.${field}`, field, v, c);
    touched.add(field);
  }
  // Words like "make it automatic", "give it a scope", "poison" (absolute ones).
  const tmp = structuredClone(current.stats);
  const extra: WeaponChange[] = [];
  numberWords(clauses.filter((c) => !FIELD_WORDS.some(([re]) => re.test(c)) || /\bautomatic|burst|scope|infinite\b/.test(c)).join('. '), tmp, current.stats, extra, notes);
  for (const x of extra) if (!touched.has(x.path.slice(6))) changes.push(x);
  inStep(current.stats, changes, (to, because) => put('stats.reloadEmpty', 'reloadEmpty', to, because));
  // Name and kind.
  const rename = /\b(?:rename(?: it)?|call it|name it)\s+(?:to\s+)?["“]?([^"”.,;]{2,40})/.exec(text);
  if (rename) put('name', 'name', rename[1].trim(), rename[0]);
  const kind = /\b(?:make it|turn it into|change it to|into)\s+(?:an?\s+)?([a-z -]+)/.exec(t);
  const cat = kind ? categoryIn(kind[1]) : null;
  if (cat && cat.cat.id !== current.category && !/\blook|appearance\b/.test(kind![0])) put('category', 'kind of weapon', cat.cat.id, kind![0]);
  // Pictures: the look, or one animation only.
  const lookOnly = /\b(?:appearance|look|looks|design|skin|art(?:work)?)\b/.test(t) && /\b(?:change|new|different|make it look|redo|regenerate|restyle)\b/.test(t);
  const anim = /\b(?:regenerate|redo|remake|redraw|make again|new)\b[^.]*\b(reload|firing|fire|idle|aim(?:ing)?|ads|draw|switch(?:ing)?|inspect(?:ion)?|swing|attack|pickup)\b/.exec(t);
  if (anim) {
    const name = { firing: 'fire', aiming: 'aim', ads: 'aim', switching: 'draw', switch: 'draw', inspection: 'inspect', swing: 'fire', attack: 'fire' }[anim[1]] ?? anim[1];
    art.add(name);
    notes.push(`Only the ${name} pictures are made again; the others, the numbers and the sounds stay as they are.`);
  } else if (lookOnly) {
    const words = /\b(?:look|looks|appearance)\s+(?:like|as|of)\s+(?:an?\s+)?([^.;,]+)/.exec(t)?.[1]?.trim();
    if (words) put('look.words', 'what it looks like', words.slice(0, 400), words);
    art.add('look');
    if (/\b(?:keep|preserve|same|leave|without changing)\b[^.]*\b(?:stats|numbers|statistics)\b/.test(t) || !changes.some((c) => c.path.startsWith('stats.')))
      notes.push('Only how it looks changes: its numbers stay as they are.');
  }
  if (/\bskin(?:[- ]tone)?|hands?\b/.test(t) && !anim) notes.push("Hands and skin tone are the game's (Game settings → Hands): changing them redraws only the hands, not the weapon.");
  if (!changes.length && !art.size) notes.push('Nothing to change was understood. Try: "increase damage by 20%", "make the reload faster", "more recoil", "make it automatic", "regenerate the reload animation".');
  for (const c of changes) applyOne(design, c);
  return { design, changes, art: [...art], notes };
}

function applyOne(d: WeaponDesign, c: WeaponChange): void {
  const keys = c.path.split('.');
  let o = d as unknown as Record<string, unknown>;
  for (const k of keys.slice(0, -1)) o = o[k] as Record<string, unknown>;
  o[keys[keys.length - 1]] = structuredClone(c.to);
  if (c.path === 'category') {
    const cat = categoryOf(String(c.to));
    d.base = cat.base;
  }
}

/** The weapon with only the kept changes applied (the rest stays as it was). */
export function applyChanges(current: WeaponDesign, keep: readonly WeaponChange[]): WeaponDesign {
  const d = structuredClone(current);
  for (const c of keep) applyOne(d, c);
  return d;
}
