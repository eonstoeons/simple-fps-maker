/**
 * The Weapon Studio's built-in weapon maker: every kind draws the animations the game plays for it, with the player's
 * hands coded for skin and sleeve colours; drawing one animation again leaves every other frame exactly as it was.
 * With SFM_WEAPON_SHEETS=<folder> it also writes contact sheets of every kind (idle, fire, mid-reload, aim) to look at.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { RGBAImage } from '../assetgen/image';
import { sheetToFrames } from '../assetgen/sheet';
import { ANIMATION_PARTS, animationParts, FRAME_H, FRAME_W, makeWeaponArt, weaponFrames } from './art';
import { CATEGORIES, newDesign } from './def';

const design = (cat: string, words = '') => {
  const d = newDesign(cat, undefined, `ws_test_${cat}`);
  d.look.words = words;
  return d;
};

function opaque(img: RGBAImage): number {
  let n = 0;
  for (let i = 3; i < img.data.length; i += 4) if (img.data[i] > 0) n++;
  return n;
}
function codes(img: RGBAImage): Set<number> {
  const s = new Set<number>();
  for (let i = 3; i < img.data.length; i += 4) if (img.data[i] >= 250 && img.data[i] <= 254) s.add(img.data[i]);
  return s;
}

describe('weapon maker', () => {
  it('draws every animation each kind needs, with coded hands', () => {
    for (const c of CATEGORIES) {
      const d = design(c.id);
      const frames = weaponFrames(d);
      const parts = animationParts(d);
      // Everything it draws is a part of its kind, and nothing else is drawn.
      expect(parts.every((p) => ANIMATION_PARTS[c.family].includes(p)), c.id).toBe(true);
      expect(Object.keys(frames).sort(), c.id).toEqual([...parts].sort());
      for (const part of parts) {
        expect(frames[part]?.length, `${c.id} ${part}`).toBeGreaterThan(0);
        for (const f of frames[part]) {
          expect([f.width, f.height]).toEqual([FRAME_W, FRAME_H]);
          expect(opaque(f), `${c.id} ${part} drew something`).toBeGreaterThan(400);
        }
      }
      expect(codes(frames.idle[0]).has(254), `${c.id}: skin`).toBe(true);
      const all = new Set(Object.values(frames).flat().flatMap((f) => [...codes(f)]));
      expect(all.has(250), `${c.id}: sleeve`).toBe(true);
      // Firearms flash on the first fire frame and are back still at the end of it.
      if (c.family !== 'melee' && c.family !== 'bow') expect(frames.fire.length, c.id).toBeGreaterThanOrEqual(2);
    }
  }, 240_000);

  it('makes a sheet with the game animation names, a pickup, and screen points', () => {
    const art = makeWeaponArt(design('assault-rifle', 'black tactical'));
    expect(art.meta.frameW).toBe(FRAME_W);
    expect(art.meta.animations.map((a) => a.name)).toEqual(['idle', 'fire', 'reload', 'reloadempty', 'aim', 'aimfire']);
    expect(art.meta.animations.find((a) => a.name === 'reload')!.frames.length).toBeGreaterThanOrEqual(6);
    expect(opaque(art.pickup)).toBeGreaterThan(60);
    for (const v of [...art.muzzle, ...art.sight]) expect(v).toBeGreaterThanOrEqual(0), expect(v).toBeLessThanOrEqual(1);
    // The hip-fire muzzle is right of and below the middle; the aim point is the middle.
    expect(art.muzzle[0]).toBeGreaterThan(0.5);
    expect(art.sight).toEqual([0.5, 0.5]);
  }, 60_000);

  it('is the same each time for the same weapon', () => {
    const a = makeWeaponArt(design('pistol'));
    const b = makeWeaponArt(design('pistol'));
    expect(Buffer.from(a.sheet.data).equals(Buffer.from(b.sheet.data))).toBe(true);
  }, 60_000);

  it('draws an empty reload, which chambers a round, only for weapons that have that step', () => {
    // A slide, a bolt or a pump after the shells: the empty reload is the tactical one with the round chambered.
    for (const id of ['pistol', 'assault-rifle', 'smg', 'sniper', 'shotgun']) {
      const f = weaponFrames(design(id));
      expect(animationParts(design(id)), id).toContain('reloadempty');
      expect(f.reloadempty.length, id).toBeGreaterThan(f.reload.length);
      // It starts the same way: the magazine (or the shells) goes in exactly as in the tactical reload.
      const same = f.reload.length - 2;
      for (let i = 0; i < same; i++) expect(Buffer.from(f.reloadempty[i].data).equals(Buffer.from(f.reload[i].data)), `${id} ${i}`).toBe(true);
    }
    // Nothing to chamber separately: a revolver, a break-open shotgun, a rocket, a bow, a knife.
    for (const id of ['revolver', 'double', 'rocket-launcher', 'bow', 'knife']) {
      expect(animationParts(design(id)), id).not.toContain('reloadempty');
      expect(weaponFrames(design(id)).reloadempty, id).toBeUndefined();
    }
  }, 120_000);

  it('drawing one animation again leaves every other frame exactly as it was', () => {
    const d = design('smg');
    const first = makeWeaponArt(d);
    const keep = { image: first.sheet, meta: first.meta };
    d.look.words = 'gold'; // a different look, so the redrawn frames really differ
    const again = makeWeaponArt(d, { only: ['reload'], keep, seed: 'other' });
    const old = sheetToFrames(first.sheet, FRAME_W, FRAME_H);
    const now = sheetToFrames(again.sheet, FRAME_W, FRAME_H);
    const byName = (meta: typeof first.meta, n: string) => meta.animations.find((a) => a.name === n)!.frames;
    for (const n of ['idle', 'fire', 'reloadempty', 'aim', 'aimfire']) {
      const a = byName(first.meta, n);
      const b = byName(again.meta, n);
      expect(b.length, n).toBe(a.length);
      a.forEach((fi, i) => expect(Buffer.from(now[b[i]].data).equals(Buffer.from(old[fi].data)), `${n} ${i}`).toBe(true));
    }
    const ra = byName(first.meta, 'reload');
    const rb = byName(again.meta, 'reload');
    expect(rb.some((fi, i) => !Buffer.from(now[fi].data).equals(Buffer.from(old[ra[i]]?.data ?? [])))).toBe(true);
    expect(again.notes.join(' ')).toMatch(/only reload made again/);
  }, 60_000);

  it.skipIf(!process.env.SFM_WEAPON_SHEETS)('writes contact sheets', () => {
    const dir = process.env.SFM_WEAPON_SHEETS!;
    mkdirSync(dir, { recursive: true });
    const words = process.env.SFM_WEAPON_WORDS ?? '';
    const pick = (f: Record<string, RGBAImage[]>) => {
      const r = f.reload ?? f.heavy ?? [];
      return [f.idle[0], f.fire[0], r[Math.floor(r.length / 2)] ?? f.fire[1], (f.aim ?? f.draw ?? f.fire)[0]];
    };
    const per = 7;
    for (let s = 0; s * per < CATEGORIES.length; s++) {
      const rows = CATEGORIES.slice(s * per, s * per + per);
      const W = FRAME_W * 4;
      const H = FRAME_H * rows.length;
      const out = new Uint8Array(W * H * 4);
      rows.forEach((c, r) => {
        pick(weaponFrames(design(c.id, words))).forEach((img, col) => {
          for (let y = 0; y < FRAME_H; y++)
            for (let x = 0; x < FRAME_W; x++) {
              const i = (y * FRAME_W + x) * 4;
              const o = ((r * FRAME_H + y) * W + col * FRAME_W + x) * 4;
              const a = img ? img.data[i + 3] : 0;
              // A sky-ish backdrop; hand pixels shown in a mid skin tone and sleeve green.
              const bg = [70 + (y / FRAME_H) * 40, 80 + (y / FRAME_H) * 30, 96, 255];
              if (!a) out.set(bg, o);
              else if (a >= 250 && a <= 254) {
                const g = img.data[i] / 255;
                const tint = a === 250 ? [90, 110, 70] : [222, 172, 140];
                out.set([tint[0] * g * 1.2, tint[1] * g * 1.2, tint[2] * g * 1.2, 255].map((v) => Math.min(255, v)), o);
              } else out.set([img.data[i], img.data[i + 1], img.data[i + 2], 255], o);
              if (x === 0 || y === 0) out.set([20, 20, 20, 255], o);
            }
        });
      });
      writeFileSync(join(dir, `weapons-${s + 1}.png`), png(W, H, out));
    }
  }, 600_000);
});

function png(w: number, h: number, rgba: Uint8Array): Buffer {
  const table = new Int32Array(256).map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c;
  });
  const crc = (b: Buffer) => {
    let c = -1;
    for (const x of b) c = table[(c ^ x) & 255] ^ (c >>> 8);
    return (c ^ -1) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(rgba.buffer, y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
