/**
 * A prop bursting apart (the 'explode' animation): it swells and flashes, a fireball swallows it and throws its
 * pieces out, the fire turns to smoke, and scorched remains are left. Works for any family: the prop is built
 * whole for the first frame and squashed and blackened for the remains.
 */
import type { Rng } from '../../music/rng';
import { chain, dot, Geo, move, norm, rotX, rotY, scale, type V3 } from './prop-geo';
import { mat } from './prop-tex';

const FIRE = mat('fx-fire', { color: [255, 255, 255], grain: 0.12, unlit: true });
const SMOKE = mat('fx-smoke', { color: [86, 82, 78], grain: 0.1 });
const EMBER = mat('fx-ember', { color: [255, 170, 60], unlit: true });

const fireRamp: [number, number, number][] = [
  [0.25, 0.02, 0.0],
  [0.85, 0.12, 0.02],
  [1.0, 0.42, 0.05],
  [1.0, 0.8, 0.3],
  [1.0, 1.0, 0.85],
];
function ramp(t: number): [number, number, number] {
  const x = Math.max(0, Math.min(1, t)) * (fireRamp.length - 1);
  const i = Math.min(fireRamp.length - 2, Math.floor(x));
  const f = x - i;
  return [0, 1, 2].map((c) => fireRamp[i][c] + (fireRamp[i + 1][c] - fireRamp[i][c]) * f) as [number, number, number];
}

/** A lumpy ball's bump function from a few random waves. */
function lumps(rng: Rng, amount: number): (d: V3) => number {
  const waves = Array.from({ length: 5 }, () => ({ d: norm([rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)]), f: rng.range(2.5, 5), p: rng.range(0, 6.28) }));
  return (d) => 1 + (amount * waves.reduce((s, w) => s + Math.sin(dot(d, w.d) * w.f + w.p), 0)) / waves.length;
}

export function explodeFrame(g: Geo, t: number, view: V3, rng: Rng, build: (g: Geo, t: number) => void): void {
  const probe = new Geo();
  build(probe, 0);
  const b = probe.bounds();
  if (!b || t <= 0) {
    build(g, 0);
    return;
  }
  const H = b.max[1] - b.min[1];
  const Wd = Math.max(b.max[0] - b.min[0], b.max[2] - b.min[2]);
  const cx = (b.min[0] + b.max[0]) / 2;
  const cz = (b.min[2] + b.max[2]) / 2;
  const base = b.min[1];
  const R = 0.6 * Math.max(H, Wd);
  const cy = base + Math.min(H * 0.5, R * 0.9);
  const main = probe.mainMaterial() ?? SMOKE;
  // Random parts, drawn the same way in every frame.
  const shards = Array.from({ length: 9 }, () => ({
    d: norm([rng.range(-1, 1), rng.range(0.1, 1.2), rng.range(-1, 1)]),
    s: rng.range(0.07, 0.15) * Wd,
    sp: rng.range(0.7, 1.05),
    rx: rng.range(-400, 400),
    ry: rng.range(-400, 400),
  }));
  const lobes = Array.from({ length: 4 }, () => ({ o: norm([rng.range(-1, 1), rng.range(-0.3, 1), rng.range(-1, 1)]), r: rng.range(0.45, 0.65), bump: lumps(rng, 0.35) }));
  const core = lumps(rng, 0.3);
  const smokes = Array.from({ length: 5 }, () => ({ o: [rng.range(-0.5, 0.5), rng.range(0, 0.6), rng.range(-0.5, 0.5)] as V3, r: rng.range(0.35, 0.55), bump: lumps(rng, 0.3) }));

  if (t < 0.3) {
    // It swells, a flash at its heart.
    const k = 1 + 0.08 * (t / 0.3);
    g.at(chain(move(cx, base, cz), scale(k, k, k), move(-cx, -base, -cz)), () => build(g, 0));
    fireball(g, [cx, cy, cz], R * 0.35, core, view, 1, 0.9);
    return;
  }
  // Scorched remains.
  g.shade = 0.3;
  g.at(chain(move(cx, base, cz), scale(1.04, 0.34, 1.04), move(-cx, -base, -cz)), () => build(g, 0));
  g.shade = 1;
  const life = (t - 0.3) / 0.7; // 0..1 after the burst
  // Fire: grows fast, then fades into smoke.
  const heat = Math.max(0, 1 - life * 1.35);
  const size = Math.min(1, 0.75 + life * 1.2);
  if (heat > 0) {
    fireball(g, [cx, cy + R * 0.15 * life, cz], R * size * 0.72, core, view, heat, 1);
    for (const l of lobes) fireball(g, [cx + l.o[0] * R * 0.45 * size, cy + l.o[1] * R * 0.4 * size + R * 0.2 * life, cz + l.o[2] * R * 0.45 * size], R * l.r * size * (0.7 + 0.3 * heat), l.bump, view, heat * 0.85, 1);
  }
  // Smoke rises as the fire dies.
  if (life > 0.25)
    for (const s of smokes) {
      const k = Math.min(1, (life - 0.25) / 0.5);
      const fade = life > 0.85 ? 1 - (life - 0.85) / 0.3 : 1;
      g.at(move(cx + s.o[0] * R, cy + s.o[1] * R + life * R * 0.5, cz + s.o[2] * R), () => g.blob(SMOKE, R * s.r * k * fade, s.bump, 1));
    }
  // Pieces fly out and fall back.
  for (const sh of shards) {
    const dist = R * 1.05 * sh.sp * Math.min(1, life * 1.6 + 0.25);
    const drop = life * life * R * 0.9;
    const p: V3 = [cx + sh.d[0] * dist, Math.max(base + sh.s / 2, cy + sh.d[1] * dist * 0.8 - drop), cz + sh.d[2] * dist];
    g.at(chain(move(p[0], p[1], p[2]), rotX(sh.rx * life), rotY(sh.ry * life)), () => g.box(main, -sh.s / 2, -sh.s / 4, -sh.s / 2, sh.s / 2, sh.s / 4, sh.s / 2));
    if (heat > 0.2) g.at(move(p[0], p[1] + sh.s * 0.4, p[2]), () => g.blob(EMBER, sh.s * 0.35, () => 1, 0));
  }
}

/** A ball of fire: hottest where it faces the viewer, red at its rim; `heat` cools it. */
function fireball(g: Geo, c: V3, r: number, bump: (d: V3) => number, view: V3, heat: number, bright: number): void {
  const old = g.tint;
  g.tint = (_p, n) => {
    const f = Math.max(0, dot(n, view));
    const col = ramp((0.25 + 0.75 * f) * (0.35 + 0.65 * heat));
    return [col[0] * bright, col[1] * bright, col[2] * bright, 1];
  };
  g.at(move(c[0], c[1], c[2]), () => g.blob(FIRE, r, bump, 1));
  g.tint = old;
}
