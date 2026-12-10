/**
 * Store pictures for the itch.io and Steam packages (Export & Publishing, 2026-12-10): the sizes each store asks for,
 * how one of the person's own pictures is fitted to each (never cropped: whole, centred, with bars where the shapes
 * differ; enlarged by whole steps so pixel art stays sharp), and plain-words checks of what is missing or the wrong
 * size. Pure: the drawing is done by the caller. Nothing is made up: a store picture is only ever made from a picture
 * the person chose, and screenshots are only ever the person's own.
 *
 * Sizes (from itch.io's and Steamworks' documentation, read 2026-12-10): itch.io cover 630 × 500; Steam header capsule
 * 920 × 430, small capsule 462 × 174, main capsule 1232 × 706, vertical capsule 748 × 896, library capsule 600 × 900,
 * library hero 3840 × 1240, library logo 1280 wide or 720 tall, screenshots 1920 × 1080 or larger.
 */
import type { PublishingInfo } from '../../project/publishing';

export interface ArtTarget {
  id: string;
  name: string;
  w: number;
  h: number;
  /** Made from the cover picture, or from the logo. */
  from: 'cover' | 'logo';
  file: string;
  /** The logo keeps a clear background and its own shape (fitted inside w × h, no bars). */
  clear?: boolean;
}

export const ITCH_ART: readonly ArtTarget[] = [{ id: 'itch-cover', name: 'Cover', w: 630, h: 500, from: 'cover', file: 'cover_630x500.png' }];

export const STEAM_ART: readonly ArtTarget[] = [
  { id: 'header', name: 'Header capsule', w: 920, h: 430, from: 'cover', file: 'header_capsule_920x430.png' },
  { id: 'small', name: 'Small capsule', w: 462, h: 174, from: 'cover', file: 'small_capsule_462x174.png' },
  { id: 'main', name: 'Main capsule', w: 1232, h: 706, from: 'cover', file: 'main_capsule_1232x706.png' },
  { id: 'vertical', name: 'Vertical capsule', w: 748, h: 896, from: 'cover', file: 'vertical_capsule_748x896.png' },
  { id: 'library', name: 'Library capsule', w: 600, h: 900, from: 'cover', file: 'library_capsule_600x900.png' },
  { id: 'hero', name: 'Library hero', w: 3840, h: 1240, from: 'cover', file: 'library_hero_3840x1240.png' },
  { id: 'logo', name: 'Library logo', w: 1280, h: 720, from: 'logo', file: 'library_logo.png', clear: true },
];

export const STEAM_SCREENSHOT = { w: 1920, h: 1080 } as const;

export interface FitPlan {
  /** Canvas size to make. */
  w: number;
  h: number;
  /** Where the picture goes, and how big. */
  x: number;
  y: number;
  dw: number;
  dh: number;
  /** Enlarged (whole steps, sharp pixels) or shrunk (smooth). */
  scale: number;
  sharp: boolean;
  bars: 'none' | 'sides' | 'top and bottom' | 'all round';
}

/** How a picture of sw × sh goes into a target: whole, centred; enlarged by whole steps (sharp), shrunk smoothly. */
export function fitPlan(sw: number, sh: number, t: Pick<ArtTarget, 'w' | 'h' | 'clear'>): FitPlan {
  const k = Math.min(t.w / sw, t.h / sh);
  const sharp = k >= 1;
  const scale = sharp ? Math.max(1, Math.floor(k)) : k;
  const dw = Math.max(1, Math.round(sw * scale));
  const dh = Math.max(1, Math.round(sh * scale));
  // A logo is made at its own shape (no bars): the canvas is the picture's size.
  const w = t.clear ? dw : t.w;
  const h = t.clear ? dh : t.h;
  const x = Math.floor((w - dw) / 2);
  const y = Math.floor((h - dh) / 2);
  const side = dw < w;
  const top = dh < h;
  return { w, h, x, y, dw, dh, scale, sharp, bars: side && top ? 'all round' : side ? 'sides' : top ? 'top and bottom' : 'none' };
}

/** What was done to make one store picture, in plain words. */
export function fitWords(t: ArtTarget, source: { name: string; w: number; h: number }, p: FitPlan): string {
  const how = p.sharp ? (p.scale > 1 ? `enlarged ${p.scale}× with sharp pixels` : 'at its own size') : `shrunk to ${Math.round(p.scale * 100)}%`;
  const bars = t.clear ? '' : p.bars === 'none' ? '' : `, black bars ${p.bars === 'all round' ? 'all round' : `at the ${p.bars}`} (its shape differs)`;
  return `${t.file} (${t.name}, ${p.w} × ${p.h}): from "${source.name}" (${source.w} × ${source.h}), ${how}${bars}.`;
}

/** What is missing or worth fixing before a store page goes up (never blocks the export). */
export function publishingChecks(
  info: PublishingInfo | undefined,
  o: { title: string; description: string; store: 'itch' | 'steam'; art: Record<string, { w: number; h: number } | undefined> },
): string[] {
  const out: string[] = [];
  const s = info?.store;
  if (!o.title.trim()) out.push('The game has no title: set it in Game settings.');
  if (!s?.short && !s?.description && !o.description.trim()) out.push('No description yet: write one under Publishing (the package carries a draft from the game until then).');
  const cover = info?.art.cover ? o.art[info.art.cover] : undefined;
  if (!info?.art.cover) out.push(`No cover picture chosen: ${o.store === 'itch' ? 'the itch.io cover is' : 'the Steam capsules are'} not made until one is.`);
  else if (!cover) out.push('The chosen cover picture is no longer in the project.');
  else if (cover.w < 64 || cover.h < 64) out.push(`The cover picture is only ${cover.w} × ${cover.h}: the store pictures are made from it and will be very blocky.`);
  if (o.store === 'steam') {
    if (!info?.art.logo) out.push('No logo chosen: the library logo is not made until one is.');
    const shots = info?.art.screenshots ?? [];
    if (!shots.length) out.push('No screenshots chosen: take them in the game and add them under Publishing. None are made up here.');
    for (const id of shots) {
      const a = o.art[id];
      if (!a) out.push('A chosen screenshot is no longer in the project.');
      else if (a.w < STEAM_SCREENSHOT.w || a.h < STEAM_SCREENSHOT.h)
        out.push(`A screenshot is ${a.w} × ${a.h}: Steam asks for ${STEAM_SCREENSHOT.w} × ${STEAM_SCREENSHOT.h} or larger.`);
    }
  }
  if (!info?.license) out.push('No licence chosen: the store page should say what players may do with the game.');
  return out;
}

/** Licence choices offered (the person picks one or writes their own; nothing is assumed). */
export const LICENSES: readonly { id: string; name: string }[] = [
  { id: 'All rights reserved', name: 'All rights reserved' },
  { id: 'CC BY 4.0', name: 'Creative Commons Attribution 4.0 (CC BY 4.0)' },
  { id: 'CC BY-SA 4.0', name: 'Creative Commons Attribution-ShareAlike 4.0 (CC BY-SA 4.0)' },
  { id: 'CC BY-NC 4.0', name: 'Creative Commons Attribution-NonCommercial 4.0 (CC BY-NC 4.0)' },
  { id: 'CC0 1.0', name: 'Public domain dedication (CC0 1.0)' },
  { id: 'MIT', name: 'MIT' },
];
