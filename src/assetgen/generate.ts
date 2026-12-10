/**
 * Making the planned assets: which way each one is made, the built-in generators, the provider's prompt, the
 * processing every result goes through, and a job queue that keeps the editor responsive (one asset at a time with a
 * pause between, as the campaign builder does), with progress, cancelling and making one again.
 */
import type { CharacterSpec } from '../charstudio/spec';
import { addOutline, adjustColour, eraLook, fitInto, hexToRgb, makeSeamless, quantize, removeBackground, resizeArea, resizeNearest, seamRatio, type RGBAImage } from './image';
import type { PlannedAsset } from './read';
import { paletteOf as settingsPalette, type GenSettings } from './settings';
import type { StyleLock } from './style';
import { BUILT_IN_ROUTES, ROUTE_NAMES, type AssetItem, type Route } from './taxonomy';
import { providerInfo, type ImageRequest, type ProviderConfig } from './providers';

// ---------------------------------------------------------------- built-in generators

export interface BuiltInRequest {
  item: AssetItem;
  /** Words for the generator (a material, an effect, a sign's text…). */
  words: string;
  settings: GenSettings;
  seed: string;
  surface?: 'wall' | 'floor' | 'ceiling';
  /** 0, 1, 2… for variations. */
  variation: number;
  lock: StyleLock | null;
}

export interface BuiltInResult {
  /** One picture, or the frames of an animation (all the same size). */
  frames: RGBAImage[];
  /** Animations: their names and frame ranges (default: one 'idle' over all frames). */
  animations?: { name: string; from: number; to: number; fps: number; loop: boolean }[];
  /** Extra pictures that go with it (material maps), with where they came from. */
  extras?: { name: string; image: RGBAImage; provenance: 'generated' | 'derived' | 'approximated'; note: string }[];
  notes: string[];
  /** The built-in character drawer: the character's settings (kept with the picture, to draw it again changed). */
  character?: CharacterSpec;
}

export type BuiltIn = (r: BuiltInRequest) => BuiltInResult;

const BUILT_INS = new Map<Route, BuiltIn>();

/** Add a built-in generator for a route (the generator modules call this when loaded). */
export function registerBuiltIn(route: Route, fn: BuiltIn): void {
  BUILT_INS.set(route, fn);
}

export const hasBuiltIn = (route: Route): boolean => BUILT_INS.has(route);

// ---------------------------------------------------------------- which way

export type Engine = 'auto' | 'built-in' | string; // a provider config id

export interface WayToMake {
  route: Route | null;
  provider: ProviderConfig | null;
  /** Why it cannot be made now, in plain words. */
  why?: string;
}

/** How an asset will be made: a built-in generator that can draw it, else the provider chosen, else why not. */
export function wayToMake(item: AssetItem, engine: Engine, providers: readonly ProviderConfig[]): WayToMake {
  const builtIn = item.routes.find((r) => BUILT_IN_ROUTES.includes(r) && BUILT_INS.has(r)) ?? null;
  const chosen = engine !== 'auto' && engine !== 'built-in' ? (providers.find((p) => p.id === engine) ?? null) : null;
  if (chosen) return { route: 'provider', provider: chosen };
  if (builtIn) return { route: builtIn, provider: null };
  if (engine === 'auto' && providers.length) return { route: 'provider', provider: providers[0] };
  const other = item.routes.filter((r) => r === 'model' || r === 'studio').map((r) => ROUTE_NAMES[r].toLowerCase());
  return {
    route: null,
    provider: null,
    why: `No built-in generator draws ${item.id === 'X/general' ? 'a general request (one that is not in the categories)' : item.name.toLowerCase()}. Set up an image provider${other.length ? `, or make it ${other.join(' or ')}` : ''}.`,
  };
}

// ---------------------------------------------------------------- the provider's prompt

const STYLE_WORDS: Record<GenSettings['style'], string> = {
  pixel: 'pixel art, crisp hard-edged pixels, limited colour palette, no anti-aliasing',
  'hand-painted': 'hand-painted game texture art, visible brush strokes',
  realistic: 'realistic, detailed, photographic materials',
  'retro-3d': 'low-resolution late-1990s 3D game art, chunky textures',
  'low-poly': 'low-poly 3D render, flat shaded facets',
  cel: 'cel-shaded, bold flat colours, clean outlines',
  illustrated: 'illustrated, comic-book inking',
};
const ERA_WORDS: Record<GenSettings['era'], string> = {
  '8-bit': '8-bit era, very few colours, chunky pixels',
  '16-bit': '16-bit era sprite art',
  '32-bit': '32-bit era game art',
  '1990s': '1990s first-person shooter art style',
  modern: 'modern game art',
};
const OUTPUT_WORDS: Record<AssetItem['output'], string> = {
  texture: 'seamless tileable square texture, flat head-on view, no perspective, evenly lit, fills the whole frame',
  sky: 'wide panoramic sky background, horizon in the lower third, no ground objects in front',
  sprite: 'single game sprite, the whole object in view, centred, on a plain flat background',
  enemy: 'game enemy character sprite, full body, standing, facing the viewer, on a plain flat background',
  weapon: 'first-person view of a weapon held in the hands at the bottom centre of the screen, on a plain flat background',
  hud: 'game HUD graphic, clean shapes, on a plain flat background',
};

/** Prompt and negative prompt for an image provider. */
export function promptFor(a: PlannedAsset, s: GenSettings, subject: string, lock: StyleLock | null): { prompt: string; negative: string } {
  const parts = [
    a.words || a.item.name,
    subject && !a.words.includes(subject) ? `for ${subject}` : '',
    OUTPUT_WORDS[a.item.output],
    STYLE_WORDS[s.style],
    ERA_WORDS[s.era],
    s.perspective !== 'front' && a.item.output !== 'texture' ? `${s.perspective} view` : '',
    s.lighting === 'dark' ? 'dark, moody lighting' : s.lighting === 'dramatic' ? 'dramatic lighting' : s.lighting === 'emissive' ? 'glowing emissive parts' : '',
    s.condition === 'new' ? 'clean, new' : `${s.condition} condition`,
    ...s.overlays.map((o) => (o === 'water-stains' ? 'water stains' : o)),
    s.tint ? `colour tint ${s.tint}` : '',
    lock?.words ?? (settingsPalette(s).length ? `colour palette ${settingsPalette(s).slice(0, 8).join(' ')}` : ''),
  ];
  const negative = [s.negative, 'text, watermark, signature, border, frame, blurry, cropped', a.item.output === 'texture' ? 'perspective, shadows of objects, vignette' : 'busy background, scenery']
    .filter(Boolean)
    .join(', ');
  return { prompt: parts.filter(Boolean).join(', '), negative };
}

// ---------------------------------------------------------------- results

export interface GenResult {
  frames: RGBAImage[];
  animations?: BuiltInResult['animations'];
  extras?: BuiltInResult['extras'];
  route: Route;
  /** The provider's name, when one drew it. */
  provider?: string;
  /** The prompt a provider was given. */
  prompt?: string;
  notes: string[];
  /** Checks done on the result (all fine: []). */
  problems: string[];
  /** Drawn by the built-in character drawer: its settings. */
  character?: CharacterSpec;
}

/** The size an asset is made at (sprites of enemies and weapons have their own shapes). */
export function sizeFor(item: AssetItem, s: GenSettings): { w: number; h: number } {
  if (item.output === 'weapon') return { w: Math.round(s.size * 1.33), h: s.size };
  // A sky goes all the way round the player: 1024 pixels around at least (as the 1990s games had), 4 wide to 1 high.
  if (item.output === 'sky') {
    const h = Math.max(256, s.size);
    return { w: h * 4, h };
  }
  return { w: s.size, h: s.size };
}

/** What every picture goes through: era, palette, light and colour, outline; then checks. */
export function finish(frames: RGBAImage[], item: AssetItem, s: GenSettings, lock: StyleLock | null, fromProvider: boolean): { frames: RGBAImage[]; problems: string[]; notes: string[] } {
  const { w, h } = sizeFor(item, s);
  const notes: string[] = [];
  const problems: string[] = [];
  const out = frames.map((f0) => {
    let f = f0;
    if (fromProvider) {
      if (item.output !== 'texture' && item.output !== 'sky' && s.background === 'transparent') {
        const n = removeBackground(f);
        if (!n) notes.push('No plain background was found to take away.');
      }
      f =
        item.output === 'texture' || item.output === 'sky'
          ? s.style === 'pixel'
            ? resizeNearest(resizeArea(f, w, h), w, h)
            : resizeArea(f, w, h)
          : fitInto(f, w, h, item.output === 'enemy' || item.output === 'weapon' ? 'bottom' : 'center', item.output === 'weapon' ? 0 : Math.round(w / 32));
      if (item.output === 'texture' && s.seamless && seamRatio(f) > 1.6) {
        f = makeSeamless(f);
        notes.push('Made seamless (the provider\'s picture did not tile).');
      }
      adjustColour(f, { brightness: s.brightness, tint: s.tint });
      f = eraLook(f, s.era);
      const pal = settingsPalette(s);
      if (pal.length) quantize(f, pal.map(hexToRgb), s.era === '1990s' ? 8 : 0);
    }
    if (lock?.outline && item.output !== 'texture' && item.output !== 'sky') f = addOutline(f);
    if (s.background === 'solid' && item.output !== 'texture' && item.output !== 'sky') {
      const [r, g, b] = hexToRgb(s.backgroundColor);
      for (let i = 0; i < f.data.length; i += 4) {
        const a = f.data[i + 3] / 255;
        f.data[i] = f.data[i] * a + r * (1 - a);
        f.data[i + 1] = f.data[i + 1] * a + g * (1 - a);
        f.data[i + 2] = f.data[i + 2] * a + b * (1 - a);
        f.data[i + 3] = 255;
      }
    }
    return f;
  });
  // Checks.
  const f0 = out[0];
  if (!f0) problems.push('Nothing was made.');
  else {
    if (out.some((f) => f.width !== f0.width || f.height !== f0.height)) problems.push('The frames are not all the same size.');
    if (item.output === 'texture' && s.seamless) {
      const r = seamRatio(f0);
      if (r > 2) problems.push(`The texture shows a seam when tiled (seam ${r.toFixed(1)}× the inside).`);
    }
    if (item.output !== 'texture' && item.output !== 'sky' && s.background === 'transparent') {
      let clear = 0;
      for (let i = 3; i < f0.data.length; i += 4) if (f0.data[i] === 0) clear++;
      const share = clear / (f0.width * f0.height);
      if (share < 0.02) problems.push('There is no see-through background: in the game it will show as a rectangle.');
      if (share > 0.995) problems.push('The picture is empty (all see-through).');
    }
  }
  return { frames: out, problems, notes };
}

/** PNG bytes → RGBA (the browser decodes; tests pass their own). */
export type Decode = (bytes: Uint8Array) => Promise<RGBAImage | null>;
export type AskProvider = (cfg: ProviderConfig, req: ImageRequest, signal?: AbortSignal) => Promise<Uint8Array[]>;

export interface MakeContext {
  providers: readonly ProviderConfig[];
  engine: Engine;
  subject: string;
  lock: StyleLock | null;
  /** The lock's first reference as PNG bytes, for providers that start from a picture. */
  reference?: Uint8Array;
  decode: Decode;
  ask: AskProvider;
  seed: string;
}

/** Make one asset (one variation). */
export async function makeAsset(a: PlannedAsset, variation: number, s: GenSettings, ctx: MakeContext, signal?: AbortSignal): Promise<GenResult> {
  const way = wayToMake(a.item, ctx.engine, ctx.providers);
  if (!way.route) throw new Error(way.why);
  const seed = `${ctx.seed}|${a.item.id}|${a.n}|${variation}`;
  if (way.route !== 'provider') {
    const r = BUILT_INS.get(way.route)!({ item: a.item, words: a.words, settings: s, seed, surface: a.surface, variation, lock: ctx.lock });
    const done = finish(r.frames, a.item, s, ctx.lock, false);
    return { frames: done.frames, animations: r.animations, extras: r.extras, route: way.route, notes: [...r.notes, ...done.notes], problems: done.problems, ...(r.character ? { character: r.character } : {}) };
  }
  const cfg = way.provider!;
  const { prompt, negative } = promptFor(a, s, ctx.subject, ctx.lock);
  const { w, h } = sizeFor(a.item, s);
  const ref = ctx.reference && providerInfo(cfg.kind).imageToImage ? ctx.reference : undefined;
  const bytes = await ctx.ask(cfg, { prompt, negative, width: w, height: h, count: 1, ...(ref ? { reference: ref, strength: 0.65 } : {}) }, signal);
  const img = bytes.length ? await ctx.decode(bytes[0]) : null;
  if (!img) throw new Error('The provider sent a picture that could not be read.');
  const done = finish([img], a.item, s, ctx.lock, true);
  const notes = [...done.notes];
  if (a.item.output === 'enemy' || a.item.output === 'weapon')
    notes.push('One picture (one pose). For walking, attacking or reloading frames, open it in the Animation studio, or make them from a 3D model.');
  if (ctx.lock) notes.push('Style Lock was sent to the provider as words' + (ref ? ' and a starting picture' : '') + '; a provider cannot promise the same look.');
  return { frames: done.frames, route: 'provider', provider: cfg.name, prompt, notes, problems: done.problems };
}

// ---------------------------------------------------------------- the queue

export type JobStatus = 'waiting' | 'running' | 'done' | 'failed' | 'cancelled';

export interface Job {
  id: string;
  asset: PlannedAsset;
  variation: number;
  status: JobStatus;
  result?: GenResult;
  error?: string;
  /** Its result was put in the library (it stays listed, and is not made again). */
  added?: boolean;
}

/**
 * Jobs made one at a time with a pause between (the editor keeps answering). `run` makes one; `onChange` is called
 * after every change. Cancelling stops what is waiting and asks a running provider request to stop.
 */
export class JobQueue {
  jobs: Job[] = [];
  private running = false;
  private stop = false;
  private ctrl: AbortController | null = null;
  private n = 0;

  constructor(
    private readonly run: (job: Job, signal: AbortSignal) => Promise<GenResult>,
    private readonly onChange: (q: JobQueue) => void,
    private readonly pause: () => Promise<void> = () => new Promise((r) => setTimeout(r, 0)),
  ) {}

  add(items: { asset: PlannedAsset; variation: number }[]): Job[] {
    const added = items.map((x) => ({ id: `job-${++this.n}`, asset: x.asset, variation: x.variation, status: 'waiting' as JobStatus }));
    this.jobs.push(...added);
    this.onChange(this);
    return added;
  }

  get busy(): boolean {
    return this.running;
  }

  progress(): { done: number; total: number; failed: number } {
    const total = this.jobs.filter((j) => j.status !== 'cancelled').length;
    return { done: this.jobs.filter((j) => j.status === 'done').length, total, failed: this.jobs.filter((j) => j.status === 'failed').length };
  }

  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;
    this.stop = false;
    try {
      for (;;) {
        if (this.stop) break;
        const job = this.jobs.find((j) => j.status === 'waiting');
        if (!job) break;
        job.status = 'running';
        this.onChange(this);
        await this.pause();
        this.ctrl = new AbortController();
        try {
          job.result = await this.run(job, this.ctrl.signal);
          job.status = 'done';
          job.error = undefined;
        } catch (e) {
          job.status = this.stop || (e as Error).name === 'AbortError' ? 'cancelled' : 'failed';
          job.error = job.status === 'cancelled' ? 'Cancelled.' : (e as Error).message || String(e);
        }
        this.ctrl = null;
        this.onChange(this);
      }
    } finally {
      this.running = false;
      this.onChange(this);
    }
  }

  /** Stop: what is waiting is cancelled, a running request is asked to stop. */
  cancel(): void {
    this.stop = true;
    this.ctrl?.abort();
    for (const j of this.jobs) if (j.status === 'waiting') j.status = 'cancelled';
    this.onChange(this);
  }

  /** Their results are in the library now. */
  markAdded(ids: readonly string[]): void {
    for (const j of this.jobs) if (ids.includes(j.id)) j.added = true;
    this.onChange(this);
  }

  /** Make one again (a new seed for a variation). */
  retry(id: string, variation?: number): void {
    const j = this.jobs.find((x) => x.id === id);
    if (!j || j.status === 'running' || j.added) return;
    j.status = 'waiting';
    j.result = undefined;
    j.error = undefined;
    if (variation !== undefined) j.variation = variation;
    this.onChange(this);
  }

  remove(id: string): void {
    this.jobs = this.jobs.filter((j) => j.id !== id || j.status === 'running');
    this.onChange(this);
  }

  clear(): void {
    this.jobs = this.jobs.filter((j) => j.status === 'running');
    this.onChange(this);
  }
}
