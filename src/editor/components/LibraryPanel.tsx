/**
 * The Files / Creation Studio tab (called My files until 2026-12-10, and the Asset Library before that): the project's own pictures (textures, sprites,
 * sprite sheets, adjusted textures) and sounds. Import, record, listen,
 * rename, download, delete, search, and copy from other projects.
 * Files can also be dropped onto the panel.
 */
import {
  Clapperboard,
  Crosshair,
  Sparkles,
  Box,
  Copy,
  Download,
  Film,
  ImageUp,
  Mic,
  Music,
  Music2,
  Pause,
  Pencil,
  Play,
  Plus,
  Search,
  SlidersHorizontal,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useState, type DragEvent } from 'react';
import { AUDIO_TYPES, normalizeSheet } from '../../project/media';
import { isMadeMusic } from '../../project/music';
import { editInStudio, openStudio } from '../../studio/files';
import type { AssetMeta } from '../../project/types';
import { decodeImage, downloadCanvas, pictureTooBig, tooBigMessage } from '../art';
import { audioMime, formatDuration } from '../media';
import { store, useEditor } from '../store';
import { ArtThumb } from './ArtThumb';
import { ContextMenu, type MenuItem } from './ContextMenu';
import { AssetCreditDialog } from './OriginalityParts';

/** Largest picture file accepted, in bytes. */
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp'];

export const openMaker = (o: {
  art: 'texture' | 'sprite';
  assetId?: string;
  category?: 'wall' | 'floor' | 'ceiling';
  source?: HTMLCanvasElement;
  name?: string;
}) => store.openDialog({ kind: 'pixel-art', ...o });

/**
 * A window for a picture that was read to import opens only when no window is open: a window
 * opened while it was being read (any window: a drawing, a story document, the sprite sheet
 * window, Adjust texture…) is never replaced or closed. The owner is told instead, over that
 * window (see store.noticeOver). Returns whether it may open.
 */
function mayOpenImported(name: string | undefined): boolean {
  const { dialog, dialogBehind } = store.getState();
  if (!dialog && !dialogBehind) return true;
  store.noticeOver(
    'The picture was not opened',
    `"${name ?? 'The picture'}" was not opened, so that the window you opened meanwhile stays as it is, with what you did in it. Close that window, then import the picture again.`,
  );
  return false;
}

/** A picture read to import opens in the pixel art maker (see mayOpenImported). */
function openImported(o: Parameters<typeof openMaker>[0]): void {
  if (mayOpenImported(o.name)) openMaker(o);
}

const baseName = (f: { name: string }) => f.name.replace(/\.[^.]+$/, '').slice(0, 40);

/** Check a picture file and decode it; shows the reason and returns null if it cannot be used. */
export async function readPicture(f: File): Promise<HTMLCanvasElement | null> {
  const refuse = (message: string) => {
    // Over any window opened while it was being read, never in its place.
    store.noticeOver('This picture cannot be used', message);
    return null;
  };
  if (f.type && !IMAGE_TYPES.includes(f.type)) return refuse(`"${f.name}" is not a PNG, JPEG, WebP or GIF picture.`);
  if (f.size > MAX_IMAGE_BYTES) return refuse(`"${f.name}" is ${(f.size / 1048576).toFixed(1)} MB. Pictures can be up to ${MAX_IMAGE_BYTES / 1048576} MB.`);
  const big = await pictureTooBig(f);
  if (big) return refuse(tooBigMessage(f.name, big));
  const img = await decodeImage(f);
  const found = img ? null : await pictureTooBig(f); // too big, found only when decoded
  if (found) return refuse(tooBigMessage(f.name, found));
  if (!img) return refuse(`"${f.name}" could not be read. It may be damaged, or not a picture this browser can open. Try a PNG or JPEG.`);
  if (img.width < 4 || img.height < 4) return refuse(`"${f.name}" is only ${img.width} × ${img.height} pixels. Pictures need to be at least 4 × 4.`);
  if (img.width > 8192 || img.height > 8192) return refuse(`"${f.name}" is ${img.width} × ${img.height} pixels. Pictures can be up to 8192 pixels across.`);
  return img;
}

function pickFiles(accept: string, multiple: boolean, then: (files: File[]) => void): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = accept;
  input.multiple = multiple;
  input.onchange = () => then([...(input.files ?? [])]);
  input.click();
}

/** Choose a picture and open it in the pixel art maker, turned into pixel art. */
export function importPicture(art: 'texture' | 'sprite', category?: 'wall' | 'floor' | 'ceiling'): void {
  pickFiles('image/png,image/jpeg,image/webp,image/gif', false, async ([f]) => {
    if (!f) return;
    const img = await readPicture(f);
    if (img) openImported({ art, category, source: img, name: baseName(f) });
  });
}

/**
 * Choose a sprite sheet picture and open the sprite sheet window. A .json description chosen with
 * it (the frame size and animations, as the Animation studio saves them) fills the window in.
 */
export function importSheet(): void {
  pickFiles('image/png,image/webp,image/gif,.json,application/json', true, async (files) => {
    const f = files.find((x) => !/\.json$/i.test(x.name));
    if (!f) {
      if (files.length)
        store.openDialog({ kind: 'notice', title: 'Choose the picture too', message: 'Choose the sheet picture (PNG) together with its .json description.' });
      return;
    }
    const img = await readPicture(f);
    if (!img) return;
    const json = files.find((x) => /\.json$/i.test(x.name));
    let sheet = undefined;
    if (json) {
      try {
        sheet = normalizeSheet(JSON.parse(await json.text()), img.width, img.height) ?? undefined;
      } catch {
        sheet = undefined;
      }
      if (!sheet) store.log('error', `"${json.name}" is not a sheet description this picture can use, so it was left out.`, true);
    }
    if (mayOpenImported(baseName(f))) store.openDialog({ kind: 'sprite-sheet', source: img, name: baseName(f), sheet });
  });
}

/** Choose one or more sound files and add them to the project. */
export function importSounds(): void {
  const accept =
    [...new Set(Object.values(AUDIO_TYPES))].join(',') +
    ',' +
    Object.keys(AUDIO_TYPES)
      .map((e) => `.${e}`)
      .join(',');
  pickFiles(accept, true, async (files) => {
    for (const f of files) await store.importSound(f, f.name);
  });
}

/** Files dropped on the library: pictures open in the pixel art maker, sounds are added. */
export async function importDropped(files: File[]): Promise<void> {
  for (const f of files) {
    if (audioMime(f, f.name)) await store.importSound(f, f.name);
    else {
      const img = await readPicture(f);
      if (img) openImported({ art: 'sprite', source: img, name: baseName(f) });
      break; // one picture at a time: the maker is a window
    }
  }
}

function SoundButton({ id }: { id: string }) {
  const playing = useEditor((s) => s.previewing === id);
  return (
    <button
      className={`icon-btn${playing ? ' on' : ''}`}
      aria-label={playing ? 'Stop' : 'Listen'}
      data-tip={playing ? 'Stop' : 'Listen'}
      data-testid={`sound-play-${id}`}
      onClick={() => store.previewSound(id)}
    >
      {playing ? <Pause size={14} /> : <Play size={14} />}
    </button>
  );
}

function RecordButton() {
  const since = useEditor((s) => s.recording);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!since) return;
    const t = setInterval(() => tick((n) => n + 1), 250);
    return () => clearInterval(t);
  }, [since]);
  if (since)
    return (
      <button className="btn btn-small btn-danger" data-testid="lib-record-stop" onClick={() => store.stopRecording()}>
        <Square size={13} /> Stop recording {formatDuration((Date.now() - since) / 1000)}
      </button>
    );
  return (
    <button
      className="btn btn-small"
      data-testid="lib-record"
      data-tip="Record a voice line or any sound with your microphone"
      onClick={() => void store.startRecording()}
    >
      <Mic size={14} /> Record
    </button>
  );
}

export function LibraryPanel() {
  // The whole project, so "used N×" stays right after map edits.
  const project = useEditor((s) => s.project);
  const assets = project?.assets;
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  // ORIG: the Source and license window for one picture or sound.
  const [credit, setCredit] = useState<AssetMeta | null>(null);
  const [query, setQuery] = useState('');
  const [dropping, setDropping] = useState(false);
  const q = query.trim().toLowerCase();
  const all = (assets ?? []).filter((a) => !q || a.name.toLowerCase().includes(q));
  const pictures = all.filter((a) => a.kind === 'texture' || a.kind === 'sprite' || a.kind === 'sky');
  const sounds = all.filter((a) => a.kind === 'sound' || a.kind === 'music');

  const rename = (a: AssetMeta) =>
    store.openDialog({
      kind: 'prompt',
      title: a.kind === 'sound' || a.kind === 'music' ? 'Rename sound' : 'Rename picture',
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
  const downloadSound = (a: AssetMeta) => {
    const bytes = store.soundData(a.id);
    if (!bytes) return;
    const ext = Object.entries(AUDIO_TYPES).find(([, m]) => m === a.mime)?.[0] ?? 'webm';
    const url = URL.createObjectURL(new Blob([bytes.slice()], { type: a.mime }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${a.name}.${ext}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const edit = (a: AssetMeta) => {
    // A sky picture is not drawn in the pixel art maker: it is put up as the map's sky.
    if (a.kind === 'sky') store.setEnvironment({ skyPicture: a.id });
    else if (a.studio) void editInStudio(a.id).catch((e) => store.log('error', String(e?.message ?? e), true));
    else if (a.sheet) store.openDialog({ kind: 'sprite-sheet', assetId: a.id });
    else if (a.adjust) store.openDialog({ kind: 'adjust-texture', assetId: a.id });
    else openMaker({ art: a.kind as 'texture' | 'sprite', assetId: a.id });
  };
  const editTip = (a: AssetMeta) =>
    a.kind === 'sky'
      ? "Use as this map's sky"
      : a.studio ? 'Edit in the Animation studio' : a.sheet ? 'Edit frames and animations' : a.adjust ? 'Change the adjustments' : 'Edit in the pixel art maker';
  const pictureItems = (a: AssetMeta): MenuItem[] => [
    a.kind === 'sky' ? { label: "Use as this map's sky", action: () => edit(a) } : { label: 'Edit…', action: () => edit(a) },
    ...(a.kind === 'sprite' && !a.studio
      ? [{ label: 'Open in the Animation studio…', action: () => void editInStudio(a.id).catch((e) => store.log('error', String(e?.message ?? e), true)) }]
      : []),
    ...(a.kind === 'texture' ? [{ label: 'Make an adjusted copy…', action: () => store.openDialog({ kind: 'adjust-texture', from: a.id }) }] : []),
    { label: 'Rename…', action: () => rename(a) },
    { label: 'Source and license…', action: () => setCredit(a) },
    { label: 'Download PNG', action: () => download(a, 1) },
    { label: 'Download PNG, 8 times bigger', action: () => download(a, 8) },
    { separator: true },
    { label: 'Delete…', danger: true, action: () => store.deleteArt(a.id) },
  ];
  const soundItems = (a: AssetMeta): MenuItem[] => [
    { label: 'Listen', action: () => store.previewSound(a.id) },
    { label: 'Rename…', action: () => rename(a) },
    { label: 'Source and license…', action: () => setCredit(a) },
    // A tune made in the app has no file to download.
    ...(isMadeMusic(a) ? [] : [{ label: 'Download', action: () => downloadSound(a) }]),
    { separator: true },
    { label: 'Delete…', danger: true, action: () => store.deleteArt(a.id) },
  ];
  const usedText = (a: AssetMeta) => {
    const used = store.artUsage(a.id);
    return used ? `used ${used}×` : 'not used yet';
  };
  const pictureMeta = (a: AssetMeta) => {
    if (a.sheet) {
      const frames = new Set(a.sheet.animations.flatMap((x) => x.frames)).size;
      return `sprite sheet · ${a.sheet.animations.length} animation${a.sheet.animations.length === 1 ? '' : 's'}, ${frames} frame${frames === 1 ? '' : 's'}`;
    }
    const size = `${a.width} × ${a.height}`;
    if (a.kind === 'sky') return `${size} · sky picture`;
    if (a.kind !== 'texture') return size;
    return `${size} · ${a.category ?? 'wall'}${a.adjust ? ' · adjusted' : ''}${a.scale && a.scale !== 1 ? ` · ${a.scale}×` : ''}`;
  };

  const pictureGroup = (title: string, list: AssetMeta[]) =>
    list.length > 0 && (
      <>
        <h3 className="sub-head">{title}</h3>
        <ul className="art-list">
          {list.map((a) => (
            <li
              key={a.id}
              className="art-row"
              data-testid={`art-${a.id}`}
              onDoubleClick={() => edit(a)}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu({ x: e.clientX, y: e.clientY, items: pictureItems(a) });
              }}
            >
              <span className="tex-thumb deco-thumb">
                <ArtThumb id={a.id} size={40} tile={a.kind === 'texture'} />
              </span>
              <span className="art-row-text">
                <span className="art-name">{a.name}</span>
                <span className="art-meta">
                  {pictureMeta(a)} · {usedText(a)}
                </span>
              </span>
              <button className="icon-btn" aria-label="Edit" data-tip={editTip(a)} data-testid={`art-edit-${a.id}`} onClick={() => edit(a)}>
                <Pencil size={14} />
              </button>
              <button
                className="icon-btn"
                aria-label="Download PNG"
                data-tip="Download as a PNG file"
                data-testid={`art-download-${a.id}`}
                onClick={() => download(a, 1)}
              >
                <Download size={14} />
              </button>
              <button className="icon-btn" aria-label="Delete" data-tip="Delete" data-testid={`art-delete-${a.id}`} onClick={() => store.deleteArt(a.id)}>
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ul>
      </>
    );

  const onDrop = (e: DragEvent) => {
    setDropping(false);
    if (!e.dataTransfer.files.length) return;
    e.preventDefault();
    void importDropped([...e.dataTransfer.files]);
  };

  return (
    <div
      className={`library-panel${dropping ? ' dropping' : ''}`}
      data-testid="library"
      onDragOver={(e) => {
        if (![...e.dataTransfer.types].includes('Files')) return;
        e.preventDefault();
        setDropping(true);
      }}
      onDragLeave={() => setDropping(false)}
      onDrop={onDrop}
    >
      <p className="panel-note">
        Your own pictures and sounds. Everything here is saved inside the project and its backup file. You can also drop files from your computer here.
      </p>
      <label className="lib-search">
        <Search size={14} />
        <input
          type="search"
          placeholder="Search by name"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          data-testid="lib-search"
          aria-label="Search your pictures and sounds"
        />
      </label>

      <h3 className="sub-head">Pictures</h3>
      <div className="btn-row">
        <button className="btn btn-small" data-testid="lib-new-texture" onClick={() => openMaker({ art: 'texture' })}>
          <Plus size={14} /> New texture
        </button>
        <button className="btn btn-small" data-testid="lib-new-sprite" onClick={() => openMaker({ art: 'sprite' })}>
          <Plus size={14} /> New sprite
        </button>
      </div>
      <button
        className="btn btn-small btn-block"
        data-testid="lib-new-animation"
        data-tip="Draw an enemy, a weapon in hand or an object frame by frame, with layers"
        onClick={() => openStudio()}
      >
        <Clapperboard size={14} /> Animation studio…
      </button>
      <button
        className="btn btn-small btn-block"
        data-testid="lib-asset-studio"
        data-tip="Describe or pick textures, skies, effects, signs and more; make them, check them, add the ones you keep"
        onClick={() => store.openDialog({ kind: 'asset-studio' })}
      >
        <Sparkles size={14} /> Asset Studio…
      </button>
      <button
        className="btn btn-small btn-block"
        data-testid="lib-weapon-studio"
        data-tip="Describe or build a weapon of your own: its numbers, firing (full auto, semi-automatic, bursts), aiming, look and sound"
        onClick={() => store.openDialog({ kind: 'weapon-studio' })}
      >
        <Crosshair size={14} /> Weapon Studio…
      </button>
      <button
        className="btn btn-small btn-block"
        data-testid="lib-import-model"
        data-tip="A 3D model (GLB, glTF, OBJ, STL) drawn into sprite frames: enemies, people, decorations"
        onClick={() => store.openDialog({ kind: 'model-import' })}
      >
        <Box size={14} /> 3D model to sprites…
      </button>
      <div className="btn-row">
        <button
          className="btn btn-small"
          data-testid="lib-import"
          data-tip="PNG, JPEG, WebP or GIF: turned into pixel art you can still draw on"
          onClick={() => importPicture('sprite')}
        >
          <ImageUp size={14} /> Import a picture
        </button>
        <button
          className="btn btn-small"
          data-testid="lib-import-sheet"
          data-tip="A picture holding several frames of an animation in a grid"
          onClick={importSheet}
        >
          <Film size={14} /> Import a sprite sheet
        </button>
      </div>
      <button
        className="btn btn-small btn-block"
        data-testid="lib-adjust"
        data-tip="Change a texture's colours, turn, shift or scale it"
        onClick={() => store.openDialog({ kind: 'adjust-texture' })}
      >
        <SlidersHorizontal size={14} /> Adjust a texture…
      </button>
      {pictures.length === 0 && <p className="panel-note side-empty">{q ? 'No pictures with that name.' : 'No pictures yet.'}</p>}
      {pictureGroup(
        'Textures',
        pictures.filter((a) => a.kind === 'texture'),
      )}
      {pictureGroup(
        'Sprites',
        pictures.filter((a) => a.kind === 'sprite' && !a.sheet),
      )}
      {pictureGroup(
        'Sprite sheets',
        pictures.filter((a) => a.kind === 'sprite' && a.sheet),
      )}
      {pictureGroup(
        'Skies',
        pictures.filter((a) => a.kind === 'sky'),
      )}

      <h3 className="sub-head">Sounds</h3>
      <div className="btn-row">
        <button className="btn btn-small" data-testid="lib-import-sound" data-tip="WAV, MP3 or OGG: music, sound effects, voices" onClick={importSounds}>
          <Upload size={14} /> Import sounds
        </button>
        <RecordButton />
        <button
          className="btn btn-small"
          data-testid="lib-make-music"
          data-tip="Listen to the built-in tunes, or make your own: no files needed"
          onClick={() => store.openDialog({ kind: 'music' })}
        >
          <Music size={14} /> Make music
        </button>
      </div>
      {sounds.length === 0 && (
        <p className="panel-note side-empty">
          {q ? 'No sounds with that name.' : 'No sounds yet. Use them as map music (Atmosphere) or in place of the game’s sounds (Game settings, Sounds).'}
        </p>
      )}
      {sounds.length > 0 && (
        <ul className="art-list">
          {sounds.map((a) => (
            <li
              key={a.id}
              className="art-row"
              data-testid={`sound-${a.id}`}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu({ x: e.clientX, y: e.clientY, items: soundItems(a) });
              }}
            >
              <span className="sound-icon" aria-hidden>
                <Music2 size={18} />
              </span>
              <span className="art-row-text">
                <span className="art-name">{a.name}</span>
                <span className="art-meta">
                  {isMadeMusic(a) ? 'Made in the app' : formatDuration(a.duration)} · {usedText(a)}
                </span>
              </span>
              <SoundButton id={a.id} />
              {isMadeMusic(a) ? (
                <span className="icon-btn-space" />
              ) : (
                <button
                  className="icon-btn"
                  aria-label="Download"
                  data-tip="Download the sound file"
                  data-testid={`sound-download-${a.id}`}
                  onClick={() => downloadSound(a)}
                >
                  <Download size={14} />
                </button>
              )}
              <button className="icon-btn" aria-label="Delete" data-tip="Delete" data-testid={`sound-delete-${a.id}`} onClick={() => store.deleteArt(a.id)}>
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}

      <button className="btn btn-small btn-block lib-copy" data-testid="lib-copy-from" onClick={() => store.openDialog({ kind: 'copy-assets' })}>
        <Copy size={14} /> Copy from another project…
      </button>
      <p className="panel-note">Double-click a picture to edit it, right-click anything for more.</p>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
      {credit && <AssetCreditDialog asset={credit} onClose={() => setCredit(null)} />}
    </div>
  );
}
