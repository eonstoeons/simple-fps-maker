// Environmental audio as sound, rendered offline (owner's spatial audio spec, 2026-12-10, section 16): the reverb
// follows the room, reflections come after the sound, echoes decay and never repeat, automatic fire does not build
// up or clip, sounds through walls are duller, and nothing changes when it is all turned off.
import { describe, expect, it, vi } from 'vitest';
import { createLevel } from '../project/defaults';
import { editFloor } from '../project/maps';
import { createRoom } from '../project/ops';
import { buildSpace } from '../project/space';
import type { AudioSettings, Level } from '../project/types';
import { AcousticMap, neutralRoom, type RoomInfo } from './acoustics';
import { EnvChain, GameAudioEnv, IR_SECONDS, QUALITY_TAPS, distanceLaw, limitCurve, makeImpulse, roomPreview } from './envaudio';
import { Sounds, type SoundPlace } from './sound';
import { OfflineRenderer, measure, windowsDb } from './sound-offline';

const SR = 16000;
const CONCRETE = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_concrete' };

function room(size: number, x: number, y: number, w: number, h: number, ch?: number): Level {
  const l = createLevel('t', size, size);
  return editFloor(l, l.floors[0].id, (f) => createRoom(f, { x, y, w, h }, { ...CONCRETE, ceilingHeight: ch }));
}
const roomAt = (l: Level, x: number, y: number): RoomInfo => new AcousticMap(buildSpace(l)).room(x, y, 0, 5.5);
const SMALL = roomAt(room(20, 2, 2, 5, 5), 4.5, 4.5);
const WAREHOUSE = roomAt(room(64, 2, 2, 34, 30, 32), 18.5, 16.5);
const CORRIDOR = roomAt(room(64, 2, 10, 40, 4), 6.5, 11.5);

const energy = (a: Float32Array, from = 0, to = a.length) => {
  let e = 0;
  for (let i = from; i < to; i++) e += a[i] * a[i];
  return e;
};

describe('impulse responses', () => {
  it('have unit energy, decay at the room rate, duller highs, and two uncorrelated sides', () => {
    const [l, r] = makeImpulse({ rt60: 1.5, hfRatio: 0.5, lfRatio: 1, diffusion: 0.7 }, SR, 'medium');
    expect(energy(l)).toBeCloseTo(1, 4);
    expect(energy(r)).toBeCloseTo(1, 4);
    // −60 dB in 1.5 s: about −20 dB from the window at 0.1 s to the one at 0.6 s.
    const w = (t: number) => 10 * Math.log10(energy(l, Math.round(t * SR), Math.round((t + 0.1) * SR)));
    const drop = w(0.1) - w(0.6);
    expect(drop).toBeGreaterThan(14);
    expect(drop).toBeLessThan(28);
    let lr = 0;
    for (let i = 0; i < l.length; i++) lr += l[i] * r[i];
    expect(Math.abs(lr)).toBeLessThan(0.2);
  });

  it('are as long as the room needs, at most what the quality allows', () => {
    expect(makeImpulse({ rt60: 0.4, hfRatio: 0.6, lfRatio: 1, diffusion: 0.7 }, SR)[0].length / SR).toBeLessThan(0.6);
    for (const q of ['low', 'medium', 'high'] as const)
      expect(makeImpulse({ rt60: 6, hfRatio: 0.6, lfRatio: 1, diffusion: 0.7 }, SR, q)[0].length / SR).toBeLessThanOrEqual(IR_SECONDS[q] + 0.01);
  });

  it('the soft limiter is straight when quiet and never passes 1', () => {
    const c = limitCurve(1025);
    expect(c[512]).toBeCloseTo(0, 6);
    expect(c[Math.round(512 + 0.3 * 512)]).toBeCloseTo(0.3, 2);
    for (let i = 1; i < c.length; i++) expect(c[i]).toBeGreaterThanOrEqual(c[i - 1]);
    expect(Math.max(...c)).toBeLessThanOrEqual(1);
  });
});

/** Render the game's own shot (near the listener) in a room; `env` false: dry, as before. */
function shots(r: RoomInfo | null, seconds: number, times: number[], id: 'pistol' | 'shotgun' | 'rifle' | 'minigun' = 'pistol') {
  // The same random numbers for every render (the sounds' noise), so a dry and a wet render can be compared.
  let seed = 12345;
  const spy = vi.spyOn(Math, 'random').mockImplementation(() => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  });
  try {
    return shotsWith(r, seconds, times, id);
  } finally {
    spy.mockRestore();
  }
}

function shotsWith(r: RoomInfo | null, seconds: number, times: number[], id: string) {
  const ren = new OfflineRenderer(SR);
  const ctx = ren.asContext;
  const s = new Sounds(ctx as unknown as AudioContext, ctx.destination);
  let chain: EnvChain | null = null;
  if (r) {
    chain = new EnvChain(ctx, s.out, 'medium');
    s.env = chain;
    chain.update(r, 0);
  }
  for (const t of times)
    ren.at(t, () => {
      const place: SoundPlace | undefined = r ? { vol: 1, pan: 0, env: { category: 'gunshot', near: true, reverb: 1, early: 1, echo: 1 } } : undefined;
      s.play(id as 'pistol', 0, place);
    });
  const out = ren.render(seconds);
  return { out, chain, sounds: s };
}

describe('the shared chain', () => {
  it('scenario 1: a pistol in a small concrete room: the shot is the same, the room rings after it', () => {
    const dry = shots(null, 1.5, [0]).out;
    const wet = shots(SMALL, 1.5, [0]).out;
    const n = Math.round(0.004 * SR);
    // The first few milliseconds (before any reflection) are the dry shot itself.
    expect(energy(wet.left, 0, n)).toBeCloseTo(energy(dry.left, 0, n), 6);
    // Afterwards the room adds to it, and it dies away.
    const late = [0.3, 0.6].map((t) => [Math.round(t * SR), Math.round((t + 0.2) * SR)]);
    expect(energy(wet.left, late[0][0], late[0][1])).toBeGreaterThan(energy(dry.left, late[0][0], late[0][1]) * 1.5);
    const tail = windowsDb(wet.left, wet.right, SR, 0.2, 1.4, 0.3);
    for (let i = 1; i < tail.length; i++) expect(tail[i]).toBeLessThan(tail[i - 1] + 0.5);
    expect(measure(wet.left, wet.right, SR).peak).toBeLessThan(1);
  }, 60_000);

  it('scenario 3: a warehouse rings much longer than a small room', () => {
    const small = shots(SMALL, 2.5, [0]).out;
    const big = shots(WAREHOUSE, 2.5, [0]).out;
    const at = (o: { left: Float32Array }, t: number) => energy(o.left, Math.round(t * SR), Math.round((t + 0.3) * SR));
    expect(at(big, 1.2)).toBeGreaterThan(at(small, 1.2) * 4);
  }, 60_000);

  it('scenario 2: a corridor answers with an echo that comes once and is quieter', () => {
    expect(CORRIDOR.echoes.length).toBeGreaterThan(0);
    const ren = new OfflineRenderer(SR);
    const ctx = ren.asContext;
    const chain = new EnvChain(ctx, ctx.destination as unknown as AudioNode, 'medium');
    chain.update(CORRIDOR, 0);
    // Only the echo send: a click.
    const buf = ctx.createBuffer(1, 64, SR);
    buf.getChannelData(0)[0] = 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(chain.echoIn);
    src.start(0.05);
    const out = ren.render(2.5);
    const e = CORRIDOR.echoes[0];
    const at = Math.round((0.05 + e.delay) * SR);
    const win = (c: number) =>
      energy(out.left, c - Math.round(0.01 * SR), c + Math.round(0.03 * SR)) + energy(out.right, c - Math.round(0.01 * SR), c + Math.round(0.03 * SR));
    expect(win(at)).toBeGreaterThan(1e-6);
    // Quieter than the click, and no echo of the echo at twice the delay.
    expect(Math.sqrt(win(at))).toBeLessThan(1);
    const twice = Math.round((0.05 + 2 * e.delay) * SR);
    if (!CORRIDOR.echoes.some((q) => Math.abs(q.delay - 2 * e.delay) < 0.04)) expect(win(twice)).toBeLessThan(win(at) * 0.01);
  }, 60_000);

  it('scenario 12: rapid fire in a warehouse does not build up or clip, and too many voices fade the oldest', () => {
    // A minigun's rate: twenty a second.
    const times = Array.from({ length: 40 }, (_, i) => i * 0.05);
    const { out, chain } = shots(WAREHOUSE, 3.2, times, 'minigun');
    const w = windowsDb(out.left, out.right, SR, 0.4, 2.4, 0.5);
    // The level settles: the last windows are not much louder than the first.
    expect(Math.max(...w.slice(1)) - w[0]).toBeLessThan(6);
    expect(measure(out.left, out.right, SR).peak).toBeLessThan(1);
    expect(chain!.started).toBe(40);
    expect(chain!.stolen).toBeGreaterThan(0);
  }, 120_000);

  it('switches rooms smoothly: the new room is made once, the switch is rate-limited', () => {
    const ren = new OfflineRenderer(SR);
    const ctx = ren.asContext;
    const chain = new EnvChain(ctx, ctx.destination as unknown as AudioNode, 'low');
    chain.update(SMALL, 0);
    expect(chain.irsMade).toBe(1);
    chain.update(WAREHOUSE, 0);
    // Not yet: the last switch was just now.
    expect(chain.irsMade).toBe(1);
    ren.at(0.7, () => chain.update(WAREHOUSE, 0));
    ren.render(1);
    expect(chain.irsMade).toBe(2);
    expect(chain.switches).toBe(2);
    expect(QUALITY_TAPS.low.early).toBeLessThan(QUALITY_TAPS.high.early);
  }, 60_000);
});

describe('the game side', () => {
  /** Two rooms side by side, the shared wall at x = 12, the listener in the first. */
  function twoRooms(): Level {
    let l = createLevel('t', 30, 30);
    l = editFloor(l, l.floors[0].id, (f) => createRoom(createRoom(f, { x: 2, y: 2, w: 11, h: 10 }, CONCRETE), { x: 12, y: 2, w: 11, h: 10 }, CONCRETE));
    return l;
  }
  const make = (audio?: AudioSettings, l = twoRooms()) => {
    const ren = new OfflineRenderer(SR);
    const ctx = ren.asContext;
    const out = ctx.createGain();
    out.connect(ctx.destination);
    const env = new GameAudioEnv(ctx, out, buildSpace(l), undefined, audio);
    env.listen(7.5, 6.5, 0, 5.5, 0);
    return env;
  };

  it('with everything off, places sounds exactly as the game always did', () => {
    const env = make({ environment: false, occlusion: false, spatial: false });
    for (const [x, y] of [
      [10.5, 6.5],
      [17.5, 6.5],
      [7.5, 20.5],
    ]) {
      const old = distanceLaw(24)(Math.hypot(x - 7.5, y - 6.5));
      const p = env.place({ x, y }, 'pistol');
      if (old < 0.02) expect(p).toBeNull();
      else expect(p).toEqual({ vol: old, pan: ((y - 6.5) / Math.hypot(x - 7.5, y - 6.5)) * 0.8 });
    }
    expect(env.near('pistol')).toBeUndefined();
    expect(env.sink).toBeNull();
  });

  it('scenario 7/8: a sound in the next room is quieter and duller than one in the same room', () => {
    const env = make();
    const same = env.place({ x: 10.5, y: 6.5 }, 'pistol')!;
    const next = env.place({ x: 15.5, y: 6.5 }, 'pistol')!;
    expect(same.env).toBeTruthy();
    expect(next.env!.lowpass!).toBeLessThan(3000);
    expect(same.env!.lowpass ?? 20000).toBeGreaterThan(next.env!.lowpass!);
    expect(next.vol).toBeLessThan(distanceLaw(24)(8) * 0.5);
    expect(next.vol).toBeGreaterThan(0);
    // Behind walls, relatively more of it is room.
    expect(next.env!.reverb / Math.sqrt(next.vol)).toBeGreaterThan(same.env!.reverb / Math.sqrt(same.vol));
    expect(env.probe().last.at(-1)!.via).toBe('wall');
  });

  it("gives the player's own shot the room, keeps pickups dry, and follows the creator's tweaks", () => {
    const env = make({ sounds: { 'cat:gunshot': { reverb: 50 }, pistol: { volume: 50 }, explosion: { environment: false } } });
    const shot = env.near('pistol')!;
    expect(shot.vol).toBe(0.5);
    expect(shot.env!.near).toBe(true);
    expect(shot.env!.reverb).toBeGreaterThan(0);
    const rifle = env.near('rifle')!;
    expect(rifle.env!.reverb).toBeCloseTo(shot.env!.reverb * 2, 1);
    expect(env.near('pickup')).toBeUndefined();
    expect(env.place({ x: 9.5, y: 6.5 }, 'explosion')!.env!.reverb).toBe(0);
  });

  it('scenario 13: many enemies at once: sends duck under a crowd of the same sound', () => {
    const env = make();
    const first = env.place({ x: 9.5, y: 6.5 }, 'zombie_attack')!.env!.reverb;
    let last = first;
    for (let i = 0; i < 12; i++) last = env.place({ x: 9.5, y: 6.5 }, 'zombie_attack')!.env!.reverb;
    expect(last).toBeLessThan(first * 0.6);
  });

  it('ambience follows the creator and player ambience volume', () => {
    const env = make({ ambience: 50 });
    env.setPrefs({ ambience: 0.5 });
    expect(env.near('rain-loop', 'ambience')!.vol).toBeCloseTo(0.25, 6);
  });

  it('underwater, the listener hears an underwater room', () => {
    const env = make();
    env.listen(7.5, 6.5, 0, 5.5, 0, true);
    expect(env.room.type).toBe('underwater');
    env.listen(7.5, 6.5, 0, 5.5, 0, false);
    expect(env.room.type).not.toBe('underwater');
  });

  it('lets go of everything when disposed', () => {
    const env = make();
    env.dispose();
    expect(env.sink).toBeNull();
    expect(env.near('pistol')).toBeUndefined();
    expect(neutralRoom().type).toBe('room');
  });
});

describe('Sounds with an environment', () => {
  it('routes a placed sound through the chain and lets its nodes go', async () => {
    const ren = new OfflineRenderer(SR);
    const ctx = ren.asContext;
    const s = new Sounds(ctx as unknown as AudioContext, ctx.destination);
    const chain = new EnvChain(ctx, s.out, 'medium');
    s.env = chain;
    chain.update(SMALL, 0);
    s.preset('door-open', {
      place: {
        vol: 0.5,
        pan: 0.3,
        env: { category: 'door', reverb: 0.3, early: 0.2, echo: 0, lowpass: 3000, taps: [{ delay: 0.01, gain: 0.2, pan: -0.5, hz: 6000 }] },
      },
    });
    s.play('pistol');
    expect(s.envRouted).toBe(1);
    const out = ren.render(1);
    expect(measure(out.left, out.right, SR).peak).toBeGreaterThan(0.01);
  }, 60_000);
});

describe("the editor's listen in a room", () => {
  it('gives a sound the kind of place it is heard in, with the game settings and its own tweak', () => {
    const ren = new OfflineRenderer(SR);
    const ctx = ren.asContext;
    const pv = roomPreview(ctx, ctx.destination, 'warehouse', undefined);
    expect(pv.sink).not.toBeNull();
    expect(pv.sink!.room?.type).toBe('warehouse');
    const shot = pv.place('pistol');
    expect(shot?.env?.reverb).toBeGreaterThan(0);
    // A pickup stays dry; a weapon's own tweak turns its room off.
    expect(pv.place('pickup')?.env).toBeUndefined();
    expect(pv.place('pistol', undefined, { environment: false, volume: 50 })).toEqual({ vol: 0.5, pan: 0 });
    // The creator's reverb for gunshots doubles the send.
    const more = roomPreview(ctx, ctx.destination, 'warehouse', { sounds: { 'cat:gunshot': { reverb: 200 } } });
    expect(more.place('pistol')!.env!.reverb).toBeCloseTo(shot!.env!.reverb * 2, 6);
    pv.dispose();
    more.dispose();
  });

  it('with the environment off, plays the sound dry with no chain', () => {
    const ren = new OfflineRenderer(SR);
    const ctx = ren.asContext;
    const pv = roomPreview(ctx, ctx.destination, 'hangar', { environment: false });
    expect(pv.sink).toBeNull();
    expect(pv.place('pistol')).toBeUndefined();
    pv.dispose();
  });
});
