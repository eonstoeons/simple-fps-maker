/**
 * The Asset Studio: describe assets in plain words (or pick them from the category library), set the look, lock a
 * style, and make them with the built-in generators or an image provider the user set up. Every result is shown
 * first; only approved ones go into the library, under names that never replace an existing asset.
 *
 * The description is read on this computer by a rule-based reader (src/assetgen/read.ts), not an AI service. Without
 * an image provider only the built-in generators draw, and the window says which assets they cannot make.
 */
import { Ban, Check, ChevronDown, ChevronRight, Download, Lock, Pencil, Play, Plus, RefreshCw, Sparkles, Trash2, Unlock, Wand2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import '../../assetgen/builtins';
import { decodeBytes, downloadBytes, fromCanvas, toCanvas, toPng } from '../../assetgen/browser';
import { JobQueue, makeAsset, wayToMake, type Engine, type GenResult, type Job } from '../../assetgen/generate';
import { lookAlikes, saveFor, uniqueName } from '../../assetgen/library';
import {
  generateImages,
  loadProviders,
  PROVIDERS,
  providerInfo,
  saveProviders,
  testProvider,
  type ProviderConfig,
  type ProviderKind,
} from '../../assetgen/providers';
import { planOf, readAssetRequest, refineReading, type AssetReading, type PlannedAsset } from '../../assetgen/read';
import {
  ART_STYLES,
  CONDITIONS,
  defaultSettings,
  ERAS,
  LIGHTINGS,
  normalizeSettings,
  OBJECT_MOTIONS,
  OVERLAYS,
  PALETTES,
  PERSPECTIVES,
  SIZES,
  THEMES,
  type GenSettings,
  type ObjectMotion,
} from '../../assetgen/settings';
import { normalizeLock, styleFromImages, withLock, type StyleLock } from '../../assetgen/style';
import { GENERAL_ITEM_ID, CATEGORIES, ROUTE_NAMES, itemById, loadCustomCategories, searchItems, type AssetItem } from '../../assetgen/taxonomy';
import { editInStudio } from '../../studio/files';
import { store, useEditor } from '../store';
import { CharacterTab } from './CharacterTab';
import { Modal } from './Dialogs';
import { Field, Segmented, Toggle } from './controls';

const LS = {
  desc: 'sfm.assetgen.desc',
  settings: 'sfm.assetgen.settings',
  lock: 'sfm.assetgen.lock',
  history: 'sfm.assetgen.history',
  engine: 'sfm.assetgen.engine',
};
const read = (k: string): string => {
  try {
    return localStorage.getItem(k) ?? '';
  } catch {
    return '';
  }
};
const write = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* storage full or off */
  }
};
const readJson = (k: string): unknown => {
  try {
    return JSON.parse(read(k) || 'null');
  } catch {
    return null;
  }
};

const EXAMPLE =
  'A complete abandoned underground military research facility asset collection with a 1990s retro horror FPS aesthetic. Include damaged concrete walls, industrial flooring, rusted machinery, security doors, warning signs and environmental decorations.';

/** A picked asset and how many. */
interface Pick {
  item: AssetItem;
  count: number;
  words: string;
}

type Tab = 'choose' | 'characters' | 'look' | 'style' | 'providers';

/** Why nothing can be made yet, and what to do (the words were understood; no generator can draw them here). */
function noWayMessage(names: string[]): string {
  const what = [...new Set(names)].slice(0, 3).join(', ') || 'these assets';
  return `Understood: ${what}. No built-in generator on this computer draws that yet, so nothing was made. Set up an image provider (the Image providers tab, or the button below) to have it drawn from your words, or make it from a 3D model (3D model to sprites…) or by hand in the Animation studio. Your words are kept.`;
}

/** A small preview of a result (frames play). */
function Preview({ frames, size = 96, testId }: { frames: GenResult['frames']; size?: number; testId?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [k, setK] = useState(0);
  useEffect(() => {
    if (frames.length < 2) return;
    const t = setInterval(() => setK((x) => (x + 1) % frames.length), 140);
    return () => clearInterval(t);
  }, [frames.length]);
  useEffect(() => {
    const c = ref.current;
    const f = frames[k % frames.length];
    if (!c || !f) return;
    c.width = f.width;
    c.height = f.height;
    c.getContext('2d')!.drawImage(toCanvas(f), 0, 0);
  }, [frames, k]);
  const f0 = frames[0];
  const ratio = f0 ? f0.width / f0.height : 1;
  return (
    <canvas
      ref={ref}
      data-testid={testId}
      style={{
        width: ratio >= 1 ? size : size * ratio,
        height: ratio >= 1 ? size / ratio : size,
        imageRendering: 'pixelated',
        background: 'repeating-conic-gradient(#444 0% 25%, #2a2a2a 0% 50%) 50% / 12px 12px',
        borderRadius: 4,
      }}
    />
  );
}

export function AssetStudioDialog() {
  const project = useEditor((s) => s.project);
  const custom = useMemo(() => loadCustomCategories(), []);
  const [desc, setDesc] = useState(() => read(LS.desc));
  const [refine, setRefine] = useState('');
  const [reading, setReading] = useState<AssetReading | null>(null);
  const [readFor, setReadFor] = useState('');
  const [dropped, setDropped] = useState<Set<string>>(new Set());
  const [manual, setManual] = useState<Pick[]>([]);
  const [settings, setSettings] = useState<GenSettings>(() => normalizeSettings(readJson(LS.settings)));
  const touched = useRef(new Set<string>());
  const [lock, setLock] = useState<StyleLock | null>(() => normalizeLock(readJson(LS.lock)));
  const [providers, setProviders] = useState<ProviderConfig[]>(() => loadProviders());
  const [engine, setEngine] = useState<Engine>(() => read(LS.engine) || 'auto');
  const [tab, setTab] = useState<Tab>('choose');
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [jobs, setJobs] = useState<Job[]>([]);
  const [busy, setBusy] = useState(false);
  const [approved, setApproved] = useState<Set<string>>(new Set());
  const [names, setNames] = useState<Record<string, string>>({});
  const [collection, setCollection] = useState('');
  const [message, setMessage] = useState('');
  /** The library picture each added result became (job id → asset id), to open it in the Animation studio. */
  const [savedIds, setSavedIds] = useState<Record<string, string>>({});
  const [confirmAsk, setConfirmAsk] = useState<number | null>(null);
  /** Add results that look almost the same as a picture already in the project (off: they are left out and named). */
  const [allowAlike, setAllowAlike] = useState(false);
  const [history, setHistory] = useState<string[]>(() => (Array.isArray(readJson(LS.history)) ? (readJson(LS.history) as string[]).slice(0, 20) : []));
  const seedRef = useRef(`${Date.now().toString(36)}`);
  const queue = useRef<JobQueue | null>(null);

  useEffect(() => write(LS.desc, desc), [desc]);
  useEffect(() => write(LS.settings, JSON.stringify(settings)), [settings]);
  useEffect(() => write(LS.lock, lock ? JSON.stringify(lock) : ''), [lock]);
  useEffect(() => write(LS.engine, engine), [engine]);
  useEffect(() => () => queue.current?.cancel(), []);

  const set = (patch: Partial<GenSettings>) => {
    for (const k of Object.keys(patch)) touched.current.add(k);
    setSettings((s) => ({ ...s, ...patch }));
  };

  const doRead = (text = desc): AssetReading | null => {
    if (!text.trim()) return null;
    const r = readAssetRequest(text, { custom });
    setReading(r);
    setReadFor(text);
    setDropped(new Set());
    if (!collection && r.subject) setCollection(r.theme?.name ?? r.subject.slice(0, 60));
    const h = [text.trim(), ...history.filter((x) => x !== text.trim())].slice(0, 20);
    setHistory(h);
    write(LS.history, JSON.stringify(h));
    return r;
  };
  const doRefine = () => {
    const base = reading ?? doRead();
    if (!base || !refine.trim()) return;
    const r = refineReading(base, refine, { ...settings, ...base.settings }, { custom });
    setReading(r);
    setRefine('');
  };
  const toggleDrop = (id: string) =>
    setDropped((d) => {
      const n = new Set(d);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  /** The plan: the description's assets and the ones picked by hand; settings with the description, theme and lock. */
  const plan = useMemo(() => {
    const r: AssetReading = reading ?? {
      text: '',
      mode: 'single',
      theme: null,
      picks: [],
      settings: {},
      settingNotes: [],
      subject: '',
      avoid: [],
      notes: [],
      unsupported: [],
      changes: [],
    };
    const merged: AssetReading = {
      ...r,
      picks: [
        ...r.picks.filter((p) => !manual.some((m) => m.item.id === p.item.id)),
        ...manual.map((m) => ({
          item: m.item,
          count: m.count,
          words: m.words,
          source: '',
          explicit: true,
        })),
      ],
    };
    const p = planOf(merged, settings, { touched: touched.current, dropped });
    return { ...p, settings: withLock(p.settings, lock), subject: r.subject };
  }, [reading, manual, settings, dropped, lock]);

  const ways = useMemo(() => plan.assets.map((a) => wayToMake(a.item, engine, providers)), [plan.assets, engine, providers]);
  const builtInCount = ways.filter((w) => w.route && w.route !== 'provider').length * plan.settings.variations;
  const providerCount = ways.filter((w) => w.route === 'provider').length * plan.settings.variations;
  const cannot = plan.assets.filter((_a, i) => !ways[i].route);

  /** One queue for as long as the window is open: earlier results stay listed (and can be kept) when more are made. */
  const runs = useRef(
    new Map<
      string,
      {
        s: GenSettings;
        subject: string;
        lock: StyleLock | null;
        engine: Engine;
        providers: ProviderConfig[];
        refCanvas?: HTMLCanvasElement;
        reference?: Uint8Array;
      }
    >(),
  );
  const getQueue = (): JobQueue => {
    if (queue.current) return queue.current;
    queue.current = new JobQueue(
      async (job, signal) => {
        const r = runs.current.get(job.id);
        if (!r) throw new Error('This job lost its settings; make it again.');
        if (r.refCanvas && !r.reference) r.reference = await toPng(fromCanvas(r.refCanvas));
        return makeAsset(
          job.asset,
          job.variation,
          r.s,
          {
            providers: r.providers,
            engine: r.engine,
            subject: r.subject,
            lock: r.lock,
            reference: r.reference,
            decode: decodeBytes,
            ask: (cfg, req, sig) => generateImages(cfg, req, fetch, sig),
            seed: seedRef.current,
          },
          signal,
        );
      },
      (qq) => {
        setJobs(qq.jobs.map((j) => ({ ...j })));
        setBusy(qq.busy);
        // A result with no problems is ticked to keep once, when it is made; the owner can untick it.
        setApproved((ap) => {
          const n = new Set(ap);
          for (const j of qq.jobs)
            if (j.status === 'done' && j.result && !j.added && !j.result.problems.length && !n.has(`seen:${j.id}`)) n.add(j.id).add(`seen:${j.id}`);
          return n;
        });
      },
    );
    return queue.current;
  };

  const run = () => {
    setConfirmAsk(null);
    const items: { asset: PlannedAsset; variation: number }[] = [];
    plan.assets.forEach((a, i) => {
      if (!ways[i].route) return;
      for (let v = 0; v < plan.settings.variations; v++) items.push({ asset: a, variation: v });
    });
    if (!items.length) return;
    const refAsset = lock?.refs[0] ? project?.assets.find((x) => x.id === lock.refs[0].id) : undefined;
    const ctx = {
      s: plan.settings,
      subject: plan.subject,
      lock,
      engine,
      providers,
      refCanvas: refAsset ? store.art.get(refAsset.file ?? refAsset.id) : undefined,
    };
    const q = getQueue();
    for (const j of q.add(items)) runs.current.set(j.id, ctx);
    setMessage('');
    void q.start();
  };

  /** Generate pressed with a description typed but not read yet: read it, then go on once the plan has it. */
  const [goAfterRead, setGoAfterRead] = useState(false);
  const go = () => {
    if (!plan.assets.length) {
      setMessage('Describe what you want above (for example "a man", "a rusty barrel", "8 wall textures"), or tick assets in the categories.');
      return;
    }
    if (!builtInCount && !providerCount) {
      setMessage(noWayMessage(cannot.map((a) => (a.item.id === GENERAL_ITEM_ID ? `"${a.words}"` : `"${a.words}" (${a.item.name.toLowerCase()})`))));
      return;
    }
    if (providerCount > 0) setConfirmAsk(providerCount);
    else run();
  };
  const generate = () => {
    if (readFor !== desc && desc.trim()) {
      doRead();
      setGoAfterRead(true);
    } else go();
  };
  useEffect(() => {
    if (!goAfterRead) return;
    setGoAfterRead(false);
    go();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goAfterRead, plan]);

  const regenerate = (j: Job) => {
    setApproved((ap) => new Set([...ap].filter((x) => x !== j.id && x !== `seen:${j.id}`)));
    queue.current?.retry(j.id, j.variation + 100 + Math.floor(Math.random() * 1000));
    void queue.current?.start();
  };

  const addToLibrary = async () => {
    if (!project) return;
    const done = jobs.filter((j) => j.status === 'done' && j.result && !j.added && approved.has(j.id));
    if (!done.length) return;
    const taken = new Set(project.assets.map((a) => a.name.toLowerCase()));
    const saves = done.map((j) => saveFor(j.asset, j.result!, uniqueName(names[j.id] ?? defaultName(j), taken), collection.trim()));
    // Look-alikes of pictures already in the project are flagged, not silently added twice.
    const existing = project.assets
      .filter((a) => (a.kind === 'texture' || a.kind === 'sprite') && !a.sheet)
      .map((a) => ({ name: a.name, c: store.art.get(a.file ?? a.id) }))
      .filter((x): x is { name: string; c: HTMLCanvasElement } => !!x.c)
      .slice(0, 400)
      .map((x) => ({ name: x.name, image: fromCanvas(x.c) }));
    const alike = lookAlikes(
      saves.map((s) => ({ image: s.image, name: s.name })),
      existing,
    );
    let added = 0;
    const skipped: string[] = [];
    const ids: Record<string, string> = {};
    for (let i = 0; i < saves.length; i++) {
      const s = saves[i];
      if (alike.has(i) && !allowAlike) {
        skipped.push(`${s.name} (like ${alike.get(i)})`);
        continue;
      }
      const id = await store.saveArt({
        name: s.name,
        kind: s.kind,
        category: s.category,
        canvas: toCanvas(s.image),
        extra: { ...(s.sheet ? { sheet: s.sheet } : {}), gen: s.gen },
      });
      if (id) {
        added++;
        ids[done[i].id] = id;
      }
    }
    setSavedIds((m) => ({ ...m, ...ids }));
    const addedJobs = done.filter((_j, i) => !alike.has(i) || allowAlike);
    setApproved((ap) => {
      const n = new Set(ap);
      for (const j of addedJobs) n.delete(j.id);
      return n;
    });
    queue.current?.markAdded(addedJobs.map((j) => j.id));
    setMessage(
      `Added ${added} asset${added === 1 ? '' : 's'} to the library.${skipped.length ? ` Left out, as they look almost the same as a picture you have: ${skipped.join(', ')}. Tick "Add look-alikes too" to add them.` : ''}`,
    );
  };

  const defaultName = (j: Job) => `${j.asset.name}${plan.settings.variations > 1 ? ` v${(j.variation % 100) + 1}` : ''}`;

  // ---------------------------------------------------------------- parts

  const understood = reading && (
    <div
      className="ag-box"
      data-testid="as-understood"
      style={{
        border: '1px solid var(--border, #444)',
        borderRadius: 6,
        padding: '8px 10px',
        margin: '6px 0 10px',
      }}
    >
      <b>What I understood</b>{' '}
      <span className="panel-note">
        ({reading.mode === 'pack' ? `a themed pack: ${reading.theme?.name}` : reading.mode === 'batch' ? 'several assets' : 'one asset'})
      </span>
      {reading.changes.length > 0 && (
        <p className="panel-note" data-testid="as-changes">
          Changed: {reading.changes.join('; ')}.
        </p>
      )}
      <ul
        style={{
          listStyle: 'none',
          paddingLeft: 0,
          margin: '6px 0',
          columns: reading.picks.length > 8 ? 2 : 1,
        }}
      >
        {reading.picks.map((p) => (
          <li key={p.item.id}>
            <label style={{ display: 'flex', gap: 6, alignItems: 'baseline' }}>
              <input
                type="checkbox"
                checked={!dropped.has(`item:${p.item.id}`)}
                onChange={() => toggleDrop(`item:${p.item.id}`)}
                data-testid={`as-req-${p.item.id}`}
              />
              <span
                style={{
                  textDecoration: dropped.has(`item:${p.item.id}`) ? 'line-through' : undefined,
                }}
              >
                {p.count} × {p.item.name}
                {p.words && p.words !== p.item.name.toLowerCase() ? <span className="panel-note"> ({p.words})</span> : null}
              </span>
            </label>
          </li>
        ))}
        {reading.settingNotes.map((n) => (
          <li key={n.field}>
            <label style={{ display: 'flex', gap: 6, alignItems: 'baseline' }}>
              <input type="checkbox" checked={!dropped.has(`set:${n.field}`)} onChange={() => toggleDrop(`set:${n.field}`)} data-testid={`as-set-${n.field}`} />
              <span>
                {String(n.field)}: {Array.isArray(n.value) ? (n.value as string[]).join(', ') : String(n.value)}{' '}
                <span className="panel-note">(“{n.source}”)</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      {plan.kept.length > 0 && <p className="panel-note">Kept your own choice for: {plan.kept.join(', ')}.</p>}
      {reading.notes.map((n, i) => (
        <p key={i} className="panel-note" data-testid="as-note">
          {n}
        </p>
      ))}
    </div>
  );

  const items = search.trim() ? searchItems(search, custom) : null;
  const pickItem = (it: AssetItem, on: boolean) =>
    setManual((m) =>
      on ? (m.some((x) => x.item.id === it.id) ? m : [...m, { item: it, count: 1, words: it.name.toLowerCase() }]) : m.filter((x) => x.item.id !== it.id),
    );
  const picked = (id: string) => manual.some((m) => m.item.id === id) || (!!reading?.picks.some((p) => p.item.id === id) && !dropped.has(`item:${id}`));
  const itemRow = (it: AssetItem) => {
    const m = manual.find((x) => x.item.id === it.id);
    const builtIn = it.routes.find((r) => ['material', 'sky', 'effect', 'decal', 'hud', 'sign', 'prop'].includes(r));
    return (
      <li key={it.id} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <input type="checkbox" checked={picked(it.id)} onChange={(e) => pickItem(it, e.target.checked)} data-testid={`as-item-${it.id}`} aria-label={it.name} />
        <span style={{ flex: 1 }}>{it.name}</span>
        <span className="panel-note" title={it.routes.map((r) => ROUTE_NAMES[r]).join(' · ')}>
          {builtIn ? 'built-in' : 'provider, model or studio'}
        </span>
        {m && (
          <input
            className="input"
            type="number"
            min={1}
            max={64}
            value={m.count}
            style={{ width: 52 }}
            aria-label={`How many ${it.name}`}
            data-testid={`as-count-${it.id}`}
            onChange={(e) =>
              setManual((ms) =>
                ms.map((x) =>
                  x.item.id === it.id
                    ? {
                        ...x,
                        count: Math.max(1, Math.min(64, +e.target.value || 1)),
                      }
                    : x,
                ),
              )
            }
          />
        )}
      </li>
    );
  };

  const chooseTab = (
    <div data-testid="as-choose">
      <div className="btn-row" style={{ alignItems: 'center' }}>
        <input
          className="input"
          placeholder="Search the categories (rust, door, crosshair…)"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          data-testid="as-search"
          style={{ flex: 1 }}
        />
        <select
          className="select"
          value=""
          data-testid="as-theme"
          onChange={(e) => {
            const t = THEMES.find((x) => x.id === e.target.value);
            if (!t) return;
            const r = readAssetRequest(`complete ${t.keywords[0]} asset pack`, {
              custom,
            });
            setReading(r);
            setDropped(new Set());
            setCollection(t.name);
          }}
        >
          <option value="">Themed pack…</option>
          {THEMES.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </div>
      {items ? (
        <ul
          style={{
            listStyle: 'none',
            paddingLeft: 0,
            maxHeight: 260,
            overflow: 'auto',
          }}
          data-testid="as-search-results"
        >
          {items.slice(0, 80).map(itemRow)}
          {!items.length && <li className="panel-note">Nothing found.</li>}
        </ul>
      ) : (
        <div style={{ maxHeight: 300, overflow: 'auto' }}>
          {[...CATEGORIES, ...custom].map((c) => {
            const isOpen = open.has(c.id);
            return (
              <div key={c.id}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <button
                    className="btn btn-small btn-ghost"
                    onClick={() => setOpen((o) => (isOpen ? new Set([...o].filter((x) => x !== c.id)) : new Set(o).add(c.id)))}
                    data-testid={`as-cat-${c.id}`}
                  >
                    {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />} {c.letter}. {c.name}
                  </button>
                  {isOpen && (
                    <>
                      <button
                        className="btn btn-small btn-ghost"
                        onClick={() => c.items.forEach((it) => pickItem(it, true))}
                        data-testid={`as-cat-all-${c.id}`}
                      >
                        All
                      </button>
                      <button
                        className="btn btn-small btn-ghost"
                        onClick={() => c.items.forEach((it) => pickItem(it, false))}
                        data-testid={`as-cat-none-${c.id}`}
                      >
                        None
                      </button>
                    </>
                  )}
                </div>
                {isOpen && <ul style={{ listStyle: 'none', paddingLeft: 22 }}>{c.items.map(itemRow)}</ul>}
              </div>
            );
          })}
        </div>
      )}
      {manual.length > 0 && (
        <p className="panel-note" data-testid="as-manual">
          Picked by hand: {manual.map((m) => `${m.count} × ${m.item.name}`).join(', ')}.{' '}
          <button className="btn btn-small btn-ghost" onClick={() => setManual([])}>
            Clear
          </button>
        </p>
      )}
    </div>
  );

  const s = settings;
  const lookTab = (
    <div className="cg-choices" data-testid="as-look">
      <Field label="Art style">
        <select className="select" value={s.style} onChange={(e) => set({ style: e.target.value as GenSettings['style'] })} data-testid="as-style">
          {ART_STYLES.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Game era">
        <Segmented value={s.era} options={ERAS.map((e) => ({ value: e.id, label: e.name }))} onChange={(v) => set({ era: v })} testId="as-era" />
      </Field>
      <Field
        label="Size (pixels)"
        hint="The long side. Textures and sprites of the 1990s were 64 or 128. Skies go all the way round, so they are at least 1024 × 256."
      >
        <div className="btn-row">
          <Segmented
            value={(SIZES as readonly number[]).includes(s.size) ? s.size : null}
            options={SIZES.map((n) => ({ value: n, label: String(n) }))}
            onChange={(v) => set({ size: v })}
            testId="as-size"
          />
          <input
            className="input"
            type="number"
            min={16}
            max={512}
            value={s.size}
            style={{ width: 70 }}
            aria-label="Custom size"
            onChange={(e) => set({ size: Math.max(16, Math.min(512, +e.target.value || 64)) })}
            data-testid="as-size-custom"
          />
        </div>
      </Field>
      <Field label="Variations of each">
        <Segmented
          value={[1, 4, 8, 16].includes(s.variations) ? s.variations : null}
          options={[1, 4, 8, 16].map((n) => ({ value: n, label: String(n) }))}
          onChange={(v) => set({ variations: v })}
          testId="as-variations"
        />
      </Field>
      <Field label="Perspective">
        <select
          className="select"
          value={s.perspective}
          onChange={(e) => set({ perspective: e.target.value as GenSettings['perspective'] })}
          data-testid="as-perspective"
        >
          {PERSPECTIVES.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Lighting">
        <Segmented
          value={s.lighting}
          options={LIGHTINGS.map((o) => ({ value: o.id, label: o.name }))}
          onChange={(v) => set({ lighting: v })}
          testId="as-lighting"
        />
      </Field>
      <Field label="Condition">
        <Segmented
          value={s.condition}
          options={CONDITIONS.map((o) => ({ value: o.id, label: o.name }))}
          onChange={(v) => set({ condition: v })}
          testId="as-condition"
        />
      </Field>
      <Field label="Wear and stains">
        <div className="btn-row" style={{ flexWrap: 'wrap' }}>
          {OVERLAYS.map((o) => (
            <label key={o.id} style={{ display: 'inline-flex', gap: 4, marginRight: 8 }}>
              <input
                type="checkbox"
                checked={s.overlays.includes(o.id)}
                onChange={(e) =>
                  set({
                    overlays: e.target.checked ? [...s.overlays, o.id] : s.overlays.filter((x) => x !== o.id),
                  })
                }
                data-testid={`as-overlay-${o.id}`}
              />
              {o.name}
            </label>
          ))}
        </div>
      </Field>
      <Field label="Colours">
        <div className="btn-row">
          <select
            className="select"
            value={lock ? 'locked' : s.palette}
            disabled={!!lock}
            onChange={(e) => set({ palette: e.target.value, paletteColors: [] })}
            data-testid="as-palette"
          >
            {lock && <option value="locked">Style Lock's colours</option>}
            {PALETTES.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <label className="panel-note" style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
            Tint <input type="color" value={s.tint || '#808080'} onChange={(e) => set({ tint: e.target.value })} data-testid="as-tint" />
          </label>
          {s.tint && (
            <button className="btn btn-small btn-ghost" onClick={() => set({ tint: '' })}>
              No tint
            </button>
          )}
        </div>
      </Field>
      <Field label="Brightness">
        <input
          type="range"
          min={-100}
          max={100}
          value={Math.round(s.brightness * 100)}
          onChange={(e) => set({ brightness: +e.target.value / 100 })}
          data-testid="as-brightness"
          aria-label="Brightness"
        />
      </Field>
      <Field label="Background (sprites)">
        <div className="btn-row">
          <Segmented
            value={s.background}
            options={[
              { value: 'transparent', label: 'See-through' },
              { value: 'solid', label: 'Solid colour' },
            ]}
            onChange={(v) => set({ background: v })}
            testId="as-background"
          />
          {s.background === 'solid' && (
            <input type="color" value={s.backgroundColor} onChange={(e) => set({ backgroundColor: e.target.value })} aria-label="Background colour" />
          )}
        </div>
      </Field>
      <Toggle checked={s.seamless} onChange={(v) => set({ seamless: v })} label="Textures tile with no seam" testId="as-seamless" />
      <Field
        label="Objects: how they move"
        hint="For objects made by the built-in object generator (crates, doors, cabinets, lamps, screens, fans, barrels…). As the words say, or one move whatever the words; it uses the frames below."
      >
        <select
          className="select"
          value={s.motion}
          onChange={(e) => set({ motion: e.target.value as ObjectMotion })}
          data-testid="as-motion"
          aria-label="How objects move"
        >
          {OBJECT_MOTIONS.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Animated effects and objects: frames">
        <input
          className="input"
          type="number"
          min={2}
          max={32}
          value={s.frames}
          style={{ width: 70 }}
          onChange={(e) => set({ frames: Math.max(2, Math.min(32, +e.target.value || 6)) })}
          data-testid="as-frames"
          aria-label="Frames"
        />
      </Field>
      <Field label="Keep out (an image provider's negative prompt)">
        <input
          className="input"
          value={s.negative}
          maxLength={500}
          onChange={(e) => set({ negative: e.target.value })}
          data-testid="as-negative"
          placeholder="text, people, modern cars…"
        />
      </Field>
      <div className="btn-row">
        <button
          className="btn btn-small btn-ghost"
          onClick={() => {
            touched.current.clear();
            setSettings(defaultSettings());
          }}
          data-testid="as-reset"
        >
          Reset the look
        </button>
      </div>
    </div>
  );

  const pictures = (project?.assets ?? []).filter((a) => (a.kind === 'texture' || a.kind === 'sprite') && store.art.has(a.file ?? a.id));
  const [refs, setRefs] = useState<Set<string>>(new Set());
  const styleTab = (
    <div data-testid="as-style-lock">
      <p className="panel-note">
        Pick one or more of your pictures. Style Lock reads their colours, light and outline, and holds the next assets to them: the built-in generators use
        exactly those colours; an image provider gets them as words (and the first picture to start from, where it can). A provider cannot promise the same
        look.
      </p>
      {lock ? (
        <div data-testid="as-lock-on">
          <p>
            <Lock size={14} /> <b>{lock.name}</b> from {lock.refs.map((r) => r.name).join(', ') || 'your pictures'}: {lock.lighting} light
            {lock.outline ? ', outlined' : ''}.
          </p>
          <div style={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
            {lock.palette.map((c) => (
              <span
                key={c}
                title={c}
                style={{
                  width: 18,
                  height: 18,
                  background: c,
                  display: 'inline-block',
                  borderRadius: 3,
                }}
              />
            ))}
          </div>
          <button className="btn btn-small" onClick={() => setLock(null)} data-testid="as-unlock">
            <Unlock size={14} /> Unlock
          </button>
        </div>
      ) : (
        <>
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 6,
              maxHeight: 220,
              overflow: 'auto',
            }}
          >
            {pictures.slice(0, 120).map((a) => (
              <label
                key={a.id}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  width: 76,
                  fontSize: 11,
                }}
                title={a.name}
              >
                <Preview frames={[fromCanvas(store.art.get(a.file ?? a.id)!)]} size={56} />
                <span
                  style={{
                    maxWidth: 74,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={refs.has(a.id)}
                    onChange={(e) => setRefs((r) => (e.target.checked ? new Set(r).add(a.id) : new Set([...r].filter((x) => x !== a.id))))}
                    data-testid={`as-ref-${a.id}`}
                  />
                  {a.name}
                </span>
              </label>
            ))}
            {!pictures.length && <p className="panel-note">This project has no pictures yet: make some, add them to the library, then lock their style.</p>}
          </div>
          <button
            className="btn btn-small"
            disabled={!refs.size}
            data-testid="as-lock"
            onClick={() => {
              const chosen = pictures.filter((a) => refs.has(a.id));
              setLock(
                styleFromImages(
                  chosen.map((a) => fromCanvas(store.art.get(a.file ?? a.id)!)),
                  chosen.map((a) => ({ id: a.id, name: a.name })),
                  `Style of ${chosen[0]?.name ?? 'my pictures'}`,
                ),
              );
            }}
          >
            <Lock size={14} /> Lock this style
          </button>
        </>
      )}
    </div>
  );

  const [newKind, setNewKind] = useState<ProviderKind>('a1111');
  const [draft, setDraft] = useState<Partial<ProviderConfig>>({});
  const [testMsg, setTestMsg] = useState<Record<string, string>>({});
  const saveProv = (list: ProviderConfig[]) => {
    setProviders(list);
    saveProviders(list);
    if (engine !== 'auto' && engine !== 'built-in' && !list.some((p) => p.id === engine)) setEngine('auto');
  };
  const info = providerInfo(newKind);
  const providersTab = (
    <div data-testid="as-providers">
      <p className="panel-note">
        Drawing from a description needs an image generator you set up yourself. None comes with the app, and nothing is sent anywhere until you press Generate.
        Without one, the built-in generators still make textures, skies, effects, decals, HUD graphics and signs on this computer.
      </p>
      {providers.map((p) => (
        <div
          key={p.id}
          className="ag-prov"
          style={{
            border: '1px solid var(--border, #444)',
            borderRadius: 6,
            padding: 6,
            marginBottom: 6,
          }}
          data-testid={`as-prov-${p.id}`}
        >
          <b>{p.name}</b> <span className="panel-note">{p.url}</span>{' '}
          <span className="panel-note">· {providerInfo(p.kind).local ? 'on this computer' : 'online, paid per image'}</span>
          <div className="btn-row">
            <button
              className="btn btn-small"
              data-testid={`as-prov-test-${p.id}`}
              onClick={async () => {
                setTestMsg((m) => ({ ...m, [p.id]: 'Testing…' }));
                const r = await testProvider(p);
                setTestMsg((m) => ({ ...m, [p.id]: r.message }));
              }}
            >
              Test
            </button>
            <button className="btn btn-small btn-ghost" onClick={() => saveProv(providers.filter((x) => x.id !== p.id))} data-testid={`as-prov-del-${p.id}`}>
              <Trash2 size={14} /> Remove
            </button>
            {testMsg[p.id] && (
              <span className="panel-note" role="status">
                {testMsg[p.id]}
              </span>
            )}
          </div>
        </div>
      ))}
      <Field label="Add a provider">
        <select className="select" value={newKind} onChange={(e) => setNewKind(e.target.value as ProviderKind)} data-testid="as-prov-kind">
          {PROVIDERS.map((p) => (
            <option key={p.kind} value={p.kind}>
              {p.name}
            </option>
          ))}
        </select>
      </Field>
      <p className="panel-note">{info.summary}</p>
      <p className="panel-note">
        <b>Costs:</b> {info.costs}
      </p>
      <ol className="panel-note">
        {info.setup.map((x, i) => (
          <li key={i}>{x}</li>
        ))}
      </ol>
      <div className="btn-row" style={{ flexWrap: 'wrap' }}>
        <input
          className="input"
          placeholder={info.defaultUrl}
          value={draft.url ?? ''}
          onChange={(e) => setDraft((d) => ({ ...d, url: e.target.value }))}
          data-testid="as-prov-url"
          aria-label="Address"
        />
        {info.needsKey && (
          <input
            className="input"
            type="password"
            placeholder="Your key (kept in this browser only)"
            value={draft.key ?? ''}
            onChange={(e) => setDraft((d) => ({ ...d, key: e.target.value }))}
            data-testid="as-prov-key"
            aria-label="Key"
          />
        )}
        {info.defaultModel && (
          <input
            className="input"
            placeholder={info.defaultModel}
            value={draft.model ?? ''}
            onChange={(e) => setDraft((d) => ({ ...d, model: e.target.value }))}
            data-testid="as-prov-model"
            aria-label="Model"
          />
        )}
        <button
          className="btn btn-small"
          data-testid="as-prov-add"
          onClick={() => {
            const cfg: ProviderConfig = {
              id: `prov-${Date.now().toString(36)}`,
              kind: newKind,
              name: info.name,
              url: (draft.url || info.defaultUrl).trim(),
              ...(draft.key ? { key: draft.key } : {}),
              ...(draft.model ? { model: draft.model } : {}),
            };
            saveProv([...providers, cfg]);
            setDraft({});
          }}
        >
          <Plus size={14} /> Add
        </button>
      </div>
    </div>
  );

  // ---------------------------------------------------------------- results

  const progress = jobs.length
    ? {
        done: jobs.filter((j) => j.status === 'done').length,
        total: jobs.filter((j) => j.status !== 'cancelled').length,
      }
    : null;
  const results = jobs.length > 0 && (
    <div data-testid="as-results">
      <h3 className="sub-head">Results</h3>
      {progress && (
        <p className="panel-note" role="status" data-testid="as-progress">
          {busy ? `Making ${Math.min(progress.done + 1, progress.total)} of ${progress.total}…` : `${progress.done} made.`}{' '}
          {jobs.filter((j) => j.status === 'failed').length ? `${jobs.filter((j) => j.status === 'failed').length} failed.` : ''}
        </p>
      )}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))',
          gap: 8,
        }}
      >
        {jobs.map((j) => (
          <div
            key={j.id}
            style={{
              border: '1px solid var(--border, #444)',
              borderRadius: 6,
              padding: 6,
              opacity: j.status === 'cancelled' || j.added ? 0.55 : 1,
            }}
            data-testid={`as-job-${j.asset.item.id}`}
            data-status={j.added ? 'added' : j.status}
          >
            {j.result ? (
              <Preview frames={j.result.frames} size={128} testId={`as-preview-${j.id}`} />
            ) : (
              <div style={{ height: 128, display: 'grid', placeItems: 'center' }} className="panel-note">
                {j.status === 'running' ? 'Making…' : j.status === 'waiting' ? 'Waiting' : j.error}
              </div>
            )}
            <input
              className="input"
              value={names[j.id] ?? defaultName(j)}
              onChange={(e) => setNames((n) => ({ ...n, [j.id]: e.target.value }))}
              aria-label="Name"
              style={{ width: '100%', marginTop: 4 }}
              data-testid={`as-name-${j.id}`}
            />
            {j.status === 'failed' && (
              <p className="panel-note" style={{ color: 'var(--danger, #e66)' }}>
                {j.error}
              </p>
            )}
            {j.result && (
              <>
                <p className="panel-note" style={{ margin: '2px 0' }}>
                  {j.result.provider ?? ROUTE_NAMES[j.result.route]}
                  {j.result.frames.length > 1 ? ` · ${j.result.frames.length} frames` : ''} · {j.result.frames[0].width}×{j.result.frames[0].height}
                </p>
                {j.result.problems.map((p, i) => (
                  <p key={i} className="panel-note" style={{ color: 'var(--warn, #db3)' }} data-testid="as-problem">
                    {p}
                  </p>
                ))}
              </>
            )}
            <div className="btn-row">
              {j.added && <span className="panel-note">In the library</span>}
              {j.added && savedIds[j.id] && (
                <button
                  className="btn btn-small btn-ghost"
                  title="Open it in the Animation studio to draw on it by hand (frames, layers, timing)"
                  onClick={() => void editInStudio(savedIds[j.id]).catch((e) => store.log('error', String((e as Error)?.message ?? e), true))}
                  data-testid={`as-edit-${j.id}`}
                >
                  <Pencil size={13} /> Edit
                </button>
              )}
              {j.status === 'done' && !j.added && (
                <label style={{ display: 'inline-flex', gap: 4 }}>
                  <input
                    type="checkbox"
                    checked={approved.has(j.id)}
                    onChange={(e) => setApproved((ap) => (e.target.checked ? new Set(ap).add(j.id) : new Set([...ap].filter((x) => x !== j.id))))}
                    data-testid={`as-approve-${j.id}`}
                  />
                  Keep
                </label>
              )}
              {(j.status === 'done' || j.status === 'failed') && !j.added && (
                <button
                  className="btn btn-small btn-ghost"
                  title="Make this one again (a new variation)"
                  onClick={() => regenerate(j)}
                  data-testid={`as-again-${j.id}`}
                >
                  <RefreshCw size={13} />
                </button>
              )}
              {j.result && (
                <button
                  className="btn btn-small btn-ghost"
                  title="Download as PNG"
                  onClick={async () =>
                    downloadBytes(
                      await toPng(j.result!.frames.length > 1 ? saveFor(j.asset, j.result!, 'x', '').image : j.result!.frames[0]),
                      `${(names[j.id] ?? defaultName(j)).replace(/[^\w -]/g, '')}.png`,
                    )
                  }
                >
                  <Download size={13} />
                </button>
              )}
            </div>
            {j.result?.extras?.length ? (
              <details className="panel-note">
                <summary>Material maps</summary>
                {j.result.extras.map((x) => (
                  <div key={x.name} title={x.note}>
                    <button
                      className="btn btn-small btn-ghost"
                      onClick={async () => downloadBytes(await toPng(x.image), `${(names[j.id] ?? defaultName(j)).replace(/[^\w -]/g, '')}-${x.name}.png`)}
                    >
                      <Download size={12} /> {x.name} ({x.provenance})
                    </button>
                  </div>
                ))}
                <div>The game uses the colour picture only; the maps are for other tools.</div>
              </details>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );

  const characterFooter = (
    <button className="btn" onClick={() => store.closeDialog()} data-testid="as-close">
      Close
    </button>
  );
  const approvedCount = jobs.filter((j) => j.status === 'done' && !j.added && approved.has(j.id)).length;
  const footer = (
    <>
      {busy && (
        <button className="btn" onClick={() => queue.current?.cancel()} data-testid="as-cancel">
          <Ban size={14} /> Stop
        </button>
      )}
      <button className="btn" onClick={() => store.closeDialog()} data-testid="as-close">
        Close
      </button>
      <label className="panel-note" style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
        <input type="checkbox" checked={allowAlike} onChange={(e) => setAllowAlike(e.target.checked)} data-testid="as-allow-alike" /> Add look-alikes too
      </label>
      <button className="btn" disabled={!approvedCount || busy} onClick={() => void addToLibrary()} data-testid="as-add">
        <Check size={14} /> Add {approvedCount || ''} to the library
      </button>
      <button className="btn btn-primary" disabled={busy} onClick={generate} data-testid="as-generate">
        <Sparkles size={14} /> Generate {builtInCount + providerCount || ''}
      </button>
    </>
  );

  return (
    <Modal title="Asset Studio" onClose={() => store.closeDialog()} wide testId="asset-studio" footer={tab === 'characters' ? characterFooter : footer}>
      {/* The Characters tab has its own description, settings and buttons. */}
      {tab !== 'characters' && (
        <>
          <Field
            label="Describe the assets you want"
            hint="Optional: you can also pick them from the categories below. Read on your computer by a rule-based reader (no internet, no AI service), so plain words work best. A follow-up like “make them darker” or “add 3 more crates” changes what was understood."
          >
            <textarea
              className="input"
              rows={3}
              value={desc}
              maxLength={4000}
              placeholder={EXAMPLE}
              onChange={(e) => setDesc(e.target.value)}
              style={{
                width: '100%',
                resize: 'vertical',
                fontFamily: 'inherit',
              }}
              aria-label="Describe the assets you want"
              data-testid="as-describe"
            />
            <div className="btn-row" style={{ marginTop: 6 }}>
              <button className="btn btn-small" onClick={() => doRead()} disabled={!desc.trim()} data-testid="as-read">
                <Wand2 size={14} /> Read it
              </button>
              {history.length > 0 && (
                <select
                  className="select"
                  value=""
                  onChange={(e) => e.target.value && setDesc(e.target.value)}
                  data-testid="as-history"
                  aria-label="Earlier descriptions"
                >
                  <option value="">Earlier descriptions…</option>
                  {history.map((h, i) => (
                    <option key={i} value={h}>
                      {h.slice(0, 80)}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </Field>
          {reading && (
            <div className="btn-row" style={{ alignItems: 'center' }}>
              <input
                className="input"
                style={{ flex: 1 }}
                value={refine}
                placeholder="Change it: make them darker, more rust, cleaner, bigger, add 3 more crates, no blood, 16-bit…"
                onChange={(e) => setRefine(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && doRefine()}
                data-testid="as-refine"
                aria-label="Change what was understood"
              />
              <button className="btn btn-small" onClick={doRefine} disabled={!refine.trim()} data-testid="as-refine-apply">
                Apply
              </button>
            </div>
          )}
          {understood}
        </>
      )}
      <div className="btn-row" role="tablist" style={{ marginTop: 6 }}>
        {(
          [
            ['choose', 'Categories'],
            ['characters', 'Characters'],
            ['look', 'Look'],
            ['style', lock ? 'Style Lock (on)' : 'Style Lock'],
            ['providers', providers.length ? `Image providers (${providers.length})` : 'Image providers'],
          ] as [Tab, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            className={`btn btn-small${tab === id ? ' btn-primary' : ''}`}
            onClick={() => setTab(id)}
            data-testid={`as-tab-${id}`}
          >
            {label}
          </button>
        ))}
      </div>
      <div style={{ marginTop: 8 }}>
        {tab === 'choose' ? chooseTab : tab === 'characters' ? <CharacterTab /> : tab === 'look' ? lookTab : tab === 'style' ? styleTab : providersTab}
      </div>
      {tab !== 'characters' && (
        <div
          style={{
            borderTop: '1px solid var(--border, #444)',
            marginTop: 10,
            paddingTop: 8,
          }}
          data-testid="as-summary"
        >
          <div className="btn-row" style={{ alignItems: 'center' }}>
            <span>Make with:</span>
            <select className="select" value={engine} onChange={(e) => setEngine(e.target.value)} data-testid="as-engine">
              <option value="auto">Built-in where it can, else {providers[0]?.name ?? 'an image provider (none set up)'}</option>
              <option value="built-in">Built-in generators only</option>
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} for everything
                </option>
              ))}
            </select>
            <span>Collection:</span>
            <input
              className="input"
              value={collection}
              maxLength={80}
              onChange={(e) => setCollection(e.target.value)}
              placeholder="Name for this set"
              data-testid="as-collection"
              aria-label="Collection"
            />
          </div>
          <p className="panel-note" data-testid="as-plan">
            {plan.assets.length
              ? `${plan.assets.length} asset${plan.assets.length === 1 ? '' : 's'} × ${plan.settings.variations} variation${plan.settings.variations === 1 ? '' : 's'}: ${builtInCount} by the built-in generators${providerCount ? `, ${providerCount} by an image provider` : ''}${cannot.length ? `; ${cannot.length} cannot be made now` : ''}.`
              : 'Nothing picked yet: describe what you want, or tick assets in the categories.'}
          </p>
          {cannot.length > 0 && (
            <details className="panel-note" data-testid="as-cannot" open={cannot.length < 6}>
              <summary>Cannot be made now ({cannot.length})</summary>
              <ul>
                {[...new Set(cannot.map((a) => a.item.id))].map((id) => (
                  <li key={id}>{wayToMake(itemById(id, custom)!, engine, providers).why}</li>
                ))}
              </ul>
              {!providers.length && (
                <button className="btn btn-small" onClick={() => setTab('providers')} data-testid="as-cannot-providers">
                  Set up an image provider
                </button>
              )}
            </details>
          )}
          {confirmAsk !== null && (
            <div
              className="ag-confirm"
              role="alertdialog"
              data-testid="as-confirm"
              style={{
                border: '1px solid var(--warn, #db3)',
                borderRadius: 6,
                padding: 8,
              }}
            >
              <p>
                This asks {providers.find((p) => p.id === engine)?.name ?? providers[0]?.name} for <b>{confirmAsk}</b> image{confirmAsk === 1 ? '' : 's'}.{' '}
                {providers.some((p) => !providerInfo(p.kind).local) ? 'An online service charges your account for each one.' : ''}
              </p>
              <div className="btn-row">
                <button className="btn btn-primary" onClick={() => run()} data-testid="as-confirm-go">
                  <Play size={14} /> Go ahead
                </button>
                <button className="btn" onClick={() => setConfirmAsk(null)}>
                  Not now
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      {tab !== 'characters' && message && (
        <p className="panel-note" role="status" data-testid="as-message">
          {message}
        </p>
      )}
      {tab !== 'characters' && results}
    </Modal>
  );
}
