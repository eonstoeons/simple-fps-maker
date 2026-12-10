/**
 * Optional image-generation providers for the Asset Studio.
 *
 * None is set up out of the box, and the studio never claims to draw from a description without one: the built-in
 * generators (textures, skies, effects, decals, HUD, signs, props) are the only things that make images then.
 *
 * A provider is the user's own: a program running on their computer (a Stable Diffusion web UI with its API on), or a
 * service with an OpenAI-style images endpoint and their own key. Settings are kept in this browser only
 * (localStorage), never in a project, a project file or an exported game. Nothing is sent until the user presses
 * Generate, and a batch says first how many images it will ask for.
 */

export type ProviderKind = 'a1111' | 'openai-images';

export interface ProviderConfig {
  id: string;
  kind: ProviderKind;
  /** The user's name for it. */
  name: string;
  /** Base address ('http://127.0.0.1:7860', 'https://api.openai.com'). */
  url: string;
  /** Services: the user's key. Kept in this browser only. */
  key?: string;
  /** Services: the model name. */
  model?: string;
  /** Local programs: drawing steps (more is slower and finer). */
  steps?: number;
}

export interface ProviderInfo {
  kind: ProviderKind;
  name: string;
  summary: string;
  /** Runs on the user's own computer (no costs, nothing leaves it). */
  local: boolean;
  defaultUrl: string;
  needsKey: boolean;
  defaultModel?: string;
  costs: string;
  /** What to do before it works. */
  setup: string[];
  /** Can start from a picture (Style Lock's reference). */
  imageToImage: boolean;
  /** Takes a list of things to keep out. */
  negativePrompt: boolean;
}

export const PROVIDERS: readonly ProviderInfo[] = [
  {
    kind: 'a1111',
    name: 'Stable Diffusion web UI on this computer (AUTOMATIC1111, Forge, SD.Next)',
    summary: 'A free program you install and run yourself; pictures are made on your own graphics card.',
    local: true,
    defaultUrl: 'http://127.0.0.1:7860',
    needsKey: false,
    costs: 'Free: it runs on your computer. A graphics card with 6 GB or more is best; without one it is very slow.',
    setup: [
      'Install the web UI and a model of your choice (models have their own licences: check them).',
      'Start it with its API on and this page allowed: add "--api --cors-allow-origins=*" to its command line arguments.',
      'Put its address here (usually http://127.0.0.1:7860) and press Test.',
    ],
    imageToImage: true,
    negativePrompt: true,
  },
  {
    kind: 'openai-images',
    name: 'Online image service with an OpenAI-style images API',
    summary: 'A service you have an account with. Your description is sent to it, and it charges you per image.',
    local: false,
    defaultUrl: 'https://api.openai.com',
    needsKey: true,
    defaultModel: 'gpt-image-1',
    costs: 'Paid: the service charges your account for every image, at its own prices. Check them before a big batch.',
    setup: [
      'Make an API key in your account with the service.',
      'Put the service address, the key and the model name here, and press Test.',
      'Your key stays in this browser on this computer. It is never saved in projects or exported games.',
    ],
    imageToImage: false,
    negativePrompt: false,
  },
];

export const providerInfo = (kind: ProviderKind): ProviderInfo => PROVIDERS.find((p) => p.kind === kind)!;

// ---------------------------------------------------------------- kept in this browser

const KEY = 'sfm.assetgen.providers';
type Store = Pick<Storage, 'getItem' | 'setItem'>;
const local = (): Store | null => (typeof localStorage === 'undefined' ? null : localStorage);

export function normalizeProviders(raw: unknown): ProviderConfig[] {
  if (!Array.isArray(raw)) return [];
  const out: ProviderConfig[] = [];
  for (const r of raw.slice(0, 20)) {
    if (!r || typeof r !== 'object') continue;
    const c = r as Partial<ProviderConfig>;
    if (!PROVIDERS.some((p) => p.kind === c.kind) || typeof c.url !== 'string' || !/^https?:\/\//i.test(c.url.trim())) continue;
    out.push({
      id: typeof c.id === 'string' && c.id ? c.id.slice(0, 40) : `prov-${out.length + 1}`,
      kind: c.kind as ProviderKind,
      name: typeof c.name === 'string' && c.name.trim() ? c.name.trim().slice(0, 60) : providerInfo(c.kind as ProviderKind).name,
      url: c.url.trim().replace(/\/+$/, ''),
      ...(typeof c.key === 'string' && c.key ? { key: c.key } : {}),
      ...(typeof c.model === 'string' && c.model.trim() ? { model: c.model.trim().slice(0, 80) } : {}),
      ...(typeof c.steps === 'number' && c.steps >= 1 && c.steps <= 150 ? { steps: Math.round(c.steps) } : {}),
    });
  }
  return out;
}

export function loadProviders(store: Store | null = local()): ProviderConfig[] {
  try {
    return normalizeProviders(JSON.parse(store?.getItem(KEY) ?? '[]'));
  } catch {
    return [];
  }
}

export function saveProviders(list: ProviderConfig[], store: Store | null = local()): void {
  store?.setItem(KEY, JSON.stringify(normalizeProviders(list)));
}

// ---------------------------------------------------------------- asking

export interface ImageRequest {
  prompt: string;
  negative: string;
  width: number;
  height: number;
  count: number;
  seed?: number;
  /** A reference picture (PNG bytes) to start from, where the provider can. */
  reference?: Uint8Array;
  /** How far from the reference (0 … 1). */
  strength?: number;
}

export class ProviderError extends Error {}

type Fetch = typeof fetch;

const b64 = (bytes: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = (s: string): Uint8Array => {
  const bin = atob(s.replace(/^data:[^,]+,/, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

/** The sizes a provider is asked for: it draws large, the studio shrinks the result to the size wanted. */
function drawSize(kind: ProviderKind, w: number, h: number): { width: number; height: number; size: string } {
  if (kind === 'openai-images') return { width: 1024, height: 1024, size: w > h * 1.3 ? '1536x1024' : h > w * 1.3 ? '1024x1536' : '1024x1024' };
  const scale = 512 / Math.max(w, h);
  const r8 = (v: number) => Math.max(256, Math.round((v * scale) / 8) * 8);
  return { width: r8(w), height: r8(h), size: '' };
}

async function call(f: Fetch, url: string, init: RequestInit, what: string): Promise<unknown> {
  let res: Response;
  try {
    res = await f(url, init);
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ProviderError(
      `${what}: no answer from ${url}. Is it running, and does it allow this page (CORS)? A local web UI needs "--api --cors-allow-origins=*".`,
    );
  }
  if (res.status === 401 || res.status === 403) throw new ProviderError(`${what}: the provider refused the key (${res.status}). Check the key and the account.`);
  if (res.status === 429) throw new ProviderError(`${what}: the provider says too many requests or no credit left (429).`);
  if (res.status === 404) throw new ProviderError(`${what}: ${url} was not found (404). Check the address; a local web UI needs its API on (--api).`);
  if (!res.ok) {
    let msg = '';
    try {
      const j = (await res.json()) as { error?: { message?: string } | string; detail?: string };
      msg = typeof j.error === 'string' ? j.error : (j.error?.message ?? j.detail ?? '');
    } catch {
      /* not JSON */
    }
    throw new ProviderError(`${what}: the provider answered ${res.status}${msg ? `: ${String(msg).slice(0, 200)}` : ''}.`);
  }
  try {
    return await res.json();
  } catch {
    throw new ProviderError(`${what}: the provider's answer was not understood.`);
  }
}

/** Check a provider answers (no image is made, nothing is charged). */
export async function testProvider(cfg: ProviderConfig, f: Fetch = fetch, signal?: AbortSignal): Promise<{ ok: boolean; message: string }> {
  try {
    if (cfg.kind === 'a1111') {
      const models = (await call(f, `${cfg.url}/sdapi/v1/sd-models`, { signal }, 'Test')) as { model_name?: string }[];
      return { ok: true, message: `It answers. ${Array.isArray(models) ? `${models.length} model${models.length === 1 ? '' : 's'} installed.` : ''}`.trim() };
    }
    if (!cfg.key) return { ok: false, message: 'This service needs your key.' };
    await call(f, `${cfg.url}/v1/models`, { headers: { Authorization: `Bearer ${cfg.key}` }, signal }, 'Test');
    return { ok: true, message: 'It answers and accepts the key. Images will be charged to your account.' };
  } catch (e) {
    if ((e as Error).name === 'AbortError') return { ok: false, message: 'Stopped.' };
    return { ok: false, message: (e as Error).message };
  }
}

/** Ask for images; PNG (or other picture) bytes back. */
export async function generateImages(cfg: ProviderConfig, req: ImageRequest, f: Fetch = fetch, signal?: AbortSignal): Promise<Uint8Array[]> {
  const size = drawSize(cfg.kind, req.width, req.height);
  const count = Math.max(1, Math.min(8, Math.round(req.count)));
  if (cfg.kind === 'a1111') {
    const body: Record<string, unknown> = {
      prompt: req.prompt,
      negative_prompt: req.negative,
      width: size.width,
      height: size.height,
      batch_size: count,
      n_iter: 1,
      steps: cfg.steps ?? 24,
      cfg_scale: 7,
      seed: req.seed ?? -1,
    };
    const img2img = !!req.reference;
    if (img2img) {
      body.init_images = [b64(req.reference!)];
      body.denoising_strength = req.strength ?? 0.6;
    }
    const j = (await call(
      f,
      `${cfg.url}/sdapi/v1/${img2img ? 'img2img' : 'txt2img'}`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal },
      'Generate',
    )) as { images?: string[] };
    if (!Array.isArray(j.images) || !j.images.length) throw new ProviderError('Generate: the provider sent no images back.');
    return j.images.slice(0, count).map(unb64);
  }
  if (!cfg.key) throw new ProviderError('This service needs your key.');
  const prompt = req.negative ? `${req.prompt}\nAvoid: ${req.negative}.` : req.prompt;
  const j = (await call(
    f,
    `${cfg.url}/v1/images/generations`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.key}` },
      body: JSON.stringify({ model: cfg.model ?? providerInfo(cfg.kind).defaultModel, prompt, n: count, size: size.size }),
      signal,
    },
    'Generate',
  )) as { data?: { b64_json?: string; url?: string }[] };
  const data = Array.isArray(j.data) ? j.data : [];
  const out: Uint8Array[] = [];
  for (const d of data) {
    if (d.b64_json) out.push(unb64(d.b64_json));
    else if (d.url) {
      const r = await f(d.url, { signal });
      if (r.ok) out.push(new Uint8Array(await r.arrayBuffer()));
    }
  }
  if (!out.length) throw new ProviderError('Generate: the provider sent no images back.');
  return out;
}
