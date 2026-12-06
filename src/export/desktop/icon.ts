/**
 * The default icon for exported desktop games: an amber rounded square with a
 * dark crosshair. Drawn in code (original art, no image files) with signed
 * distance fields, so it is sharp and anti-aliased at every size.
 *
 * This file has no imports on purpose: tools/launchers/build.mjs loads it
 * directly with Node to make the Windows .ico, and the editor uses it in the
 * browser for the macOS and Linux icons.
 */

/** Draw the icon at `size` × `size`. Returns straight (not premultiplied) RGBA. */
export function drawDefaultIcon(size: number): Uint8Array {
  const out = new Uint8Array(size * size * 4);
  const s = size;
  const c = s / 2;
  // Shape sizes as fractions of the icon size. Tiny icons get thicker lines
  // so the crosshair stays readable at 16 × 16.
  const margin = s * 0.06;
  const half = c - margin;
  const radius = s * 0.22;
  const edge = Math.max(1, s * 0.022);
  const line = Math.max(1.6, s * 0.06);
  const ringR = s * 0.235;
  const barIn = s * 0.1;
  const barOut = s * 0.37;
  const dotR = Math.max(1.1, s * 0.045);

  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const px = x + 0.5 - c;
      const py = y + 0.5 - c;

      // Rounded square.
      const qx = Math.abs(px) - (half - radius);
      const qy = Math.abs(py) - (half - radius);
      const box = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
      const squareA = cover(box);
      if (squareA <= 0) continue;

      // Amber fill: lighter at the top, deeper at the bottom, darker rim.
      const t = (y + 0.5) / s;
      let r = mix(255, 226, t);
      let g = mix(196, 132, t);
      let b = mix(72, 18, t);
      const rimA = cover(box + edge);
      r = mix(176, r, rimA);
      g = mix(98, g, rimA);
      b = mix(10, b, rimA);
      // A soft highlight across the upper part.
      const glow = Math.max(0, 1 - Math.hypot(px / (s * 0.5), (py + s * 0.32) / (s * 0.28)));
      r = Math.min(255, r + 18 * glow);
      g = Math.min(255, g + 22 * glow);
      b = Math.min(255, b + 20 * glow);

      // Crosshair: a ring, four bars with a gap in the middle, a centre dot.
      const d = Math.hypot(px, py);
      const ring = Math.abs(d - ringR) - line / 2;
      const ax = Math.abs(px);
      const ay = Math.abs(py);
      const barH = boxSdf(ax - (barIn + barOut) / 2, ay, (barOut - barIn) / 2, line / 2);
      const barV = boxSdf(ay - (barIn + barOut) / 2, ax, (barOut - barIn) / 2, line / 2);
      const dot = d - dotR;
      const crossA = cover(Math.min(ring, barH, barV, dot));

      r = mix(r, 30, crossA);
      g = mix(g, 24, crossA);
      b = mix(b, 20, crossA);

      const i = (y * s + x) * 4;
      out[i] = Math.round(r);
      out[i + 1] = Math.round(g);
      out[i + 2] = Math.round(b);
      out[i + 3] = Math.round(255 * squareA);
    }
  }
  return out;
}

/** Pixel coverage from a signed distance in pixels (negative = inside). */
function cover(d: number): number {
  return Math.min(1, Math.max(0, 0.5 - d));
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function boxSdf(x: number, y: number, hw: number, hh: number): number {
  const qx = Math.abs(x) - hw;
  const qy = Math.abs(y) - hh;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0);
}
