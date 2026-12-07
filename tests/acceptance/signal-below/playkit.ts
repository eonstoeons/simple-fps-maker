/**
 * What phase B's playtests (09, 10) share, taken from 05: results, reading the screen, quick save and load, reading a
 * document, talking to someone, coming back after a death, the end screen. Keys, clicks and the mouse only; the game is
 * read through sfm.play.state() (read-only).
 */
import { expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { note, shot } from './helpers';
import { meanLuma } from './luma';
import type { Pilot, S } from './play';

export type Result = { what: string; result: 'passed' | 'failed' | 'blocked' | 'not tested'; detail: string };

export class Run {
  results: Result[] = [];
  out: Record<string, unknown> = {};
  deaths = 0;
  f5Marked = false;
  constructor(
    readonly page: Page,
    readonly pilot: Pilot,
    readonly tag: string,
  ) {}

  say(line: string) {
    note(`${this.tag}: ${line}`);
  }

  mark(what: string, ok: boolean | null, detail: string) {
    const result = ok === null ? 'not tested' : ok ? 'passed' : 'failed';
    this.results.push({ what, result, detail });
    note(`${this.tag}: RESULT ${what}: ${result.toUpperCase()} (${detail})`);
  }

  async text(id: string): Promise<string> {
    const el = this.page.getByTestId(id);
    return (await el.count()) ? (await el.first().innerText({ timeout: 300 }).catch(() => '')).replace(/\s+/g, ' ').trim() : '';
  }

  /** Wait for a message at the top of the screen (or one the pilot saw while walking). */
  async message(ms = 4000, like?: RegExp): Promise<string> {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      const t = await this.text('play-message');
      if (t && (!like || like.test(t))) return t;
      if (like) {
        const seen = this.pilot.seen.find((m) => like.test(m));
        if (seen) return seen;
      }
      await this.page.waitForTimeout(100);
    }
    return like ? (this.pilot.seen.find((m) => like.test(m)) ?? '') : '';
  }

  /** F5; if that shows no "Game saved", the pause menu's Quick save. */
  async quickSave(why: string): Promise<boolean> {
    const page = this.page;
    await page.keyboard.press('F5');
    const m = await this.message(1200);
    const byKey = /saved/i.test(m);
    if (!this.f5Marked) {
      this.f5Marked = true;
      this.mark('Quick save with F5', byKey, `message after F5: "${m}"`);
    }
    if (byKey) {
      this.say(`quick save (F5) ${why}: "${m}"`);
      return true;
    }
    await page.keyboard.press('Escape');
    if (!(await page.getByTestId('play-menu').isVisible().catch(() => false))) await page.keyboard.press('Escape');
    await page.getByTestId('play-quicksave').click();
    const ok = await page.getByTestId('play-quickload').isEnabled();
    this.say(`quick save ${why} through the pause menu: ${ok}`);
    await page.getByTestId('play-resume').click();
    await this.pilot.lock();
    return ok;
  }

  /** After a death: F9 (then the death screen's button, then Esc → Load). Returns whether the player is alive again. */
  async comeBack(where: string): Promise<boolean> {
    const page = this.page;
    this.deaths++;
    const s0 = await this.pilot.state();
    await shot(page, `${this.pilot.shotPrefix}-died-${this.deaths}`);
    this.say(`DIED (${this.deaths}) ${where} at ${s0.x.toFixed(1)},${s0.y.toFixed(1)} floor ${s0.floor}; F9 loads the quick save`);
    await page.waitForTimeout(800);
    await page.keyboard.press('F9');
    await page.waitForTimeout(1200);
    let s = await this.pilot.state();
    if (s.dead && (await page.getByTestId('play-dead-load').isVisible().catch(() => false))) {
      await page.getByTestId('play-dead-load').click({ timeout: 4000 }).catch(() => {});
      await page.waitForTimeout(1200);
      s = await this.pilot.state();
      this.say(`F9 did not bring the player back; the death screen's "Load your save": ${s.dead ? 'still dead' : 'alive'}`);
    }
    if (s.dead) {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
      if (await page.getByTestId('play-menu').isVisible().catch(() => false)) {
        await page.getByTestId('play-quickload').click({ timeout: 4000 }).catch(() => {});
        await page.waitForTimeout(1200);
        if (await page.getByTestId('play-resume').isVisible().catch(() => false)) await page.getByTestId('play-resume').click().catch(() => {});
      }
      s = await this.pilot.state();
    }
    this.say(`after loading: ${s.dead ? 'still dead' : `alive at ${s.x.toFixed(1)},${s.y.toFixed(1)} floor ${s.floor}, health ${s.health}`}`);
    await this.pilot.lock();
    return !s.dead;
  }

  /** Do something dangerous; on a death, load the quick save and do it again (up to `tries` times). */
  async survive(where: string, fn: () => Promise<unknown>, tries = 3): Promise<boolean> {
    for (let i = 0; i < tries; i++) {
      const fired0 = (await this.pilot.state()).story.fired.length;
      await fn();
      const s = await this.pilot.state();
      // A restart from the death screen sets the map back to its start (its events again from nothing).
      if (s.story.fired.length < fired0) {
        await shot(this.page, `${this.pilot.shotPrefix}-restarted`);
        throw new Error(`${where}: the map started again from the beginning (events ${fired0} → ${s.story.fired.length}) after a death; the run cannot go on`);
      }
      if (!s.dead) return true;
      if (!(await this.comeBack(where))) return false;
    }
    return !(await this.pilot.state()).dead;
  }

  /** Walk next to a document, wall computer or console and press E: the reader's title, a screenshot, Close. */
  async read(x: number, y: number, from: [number, number], title: string, shotName: string): Promise<{ open: boolean; title: string }> {
    await this.pilot.use(x, y, from, title);
    const reader = this.page.getByTestId('doc-reader');
    const open = await reader.isVisible().catch(() => false);
    const got = open ? await this.text('doc-title') : '';
    if (open) await shot(this.page, shotName);
    if (open) await this.page.getByTestId('doc-close').click();
    await this.page.waitForTimeout(400);
    this.mark(`Document: ${title}`, open && got === title, open ? `title "${got}"` : 'no reader opened');
    return { open, title: got };
  }

  /** Walk up to a friendly person (by creature type), face them, press E, answer with `answers`. Returns what was said.
   * People wander: if E starts no conversation, walk up again (three tries). */
  async talk(type: string, answers: number[]): Promise<string[]> {
    const pilot = this.pilot;
    const before = pilot.log.length;
    for (let attempt = 1; attempt <= 3; attempt++) {
      let s = await pilot.state();
      const who = s.enemies.find((e) => e.type === type && e.health > 0);
      if (!who) return [];
      const g = pilot.grid[s.floor];
      const cands: [number, number][] = [];
      for (const [dx, dy] of [
        [0, 1],
        [0, -1],
        [1, 0],
        [-1, 0],
        [1, 1],
        [-1, 1],
        [1, -1],
        [-1, -1],
      ]) {
        const cx = Math.floor(who.x) + dx;
        const cy = Math.floor(who.y) + dy;
        if (g.cells[cy * g.w + cx]?.walk) cands.push([cx, cy]);
      }
      cands.sort((a, b) => Math.hypot(a[0] - s.x, a[1] - s.y) - Math.hypot(b[0] - s.x, b[1] - s.y));
      if (cands[0]) await pilot.goTo(cands[0][0], cands[0][1], `next to the ${type}`, { fight: false });
      s = await pilot.state();
      const now = s.enemies.find((e) => e.id === who.id)!;
      await pilot.face(now.x, now.y, 4);
      pilot.answers = [...answers];
      await this.page.keyboard.press('KeyE');
      for (let t = 0; t < 20 && !(await pilot.state()).story.dialogue; t++) await this.page.waitForTimeout(100);
      if ((await pilot.state()).story.dialogue) {
        await shot(this.page, `${pilot.shotPrefix}-talk-${type}-${before}`);
        await pilot.story();
        break;
      }
      const n = await pilot.state();
      this.say(`talk try ${attempt}: E started no conversation (the ${type} is ${Math.hypot(now.x - n.x, now.y - n.y).toFixed(2)} away, prompt "${await this.text('play-prompt')}")`);
    }
    return pilot.log.slice(before).filter((l) => l.startsWith('dialogue') || l.startsWith('answer'));
  }

  /** How bright the game view is: a screenshot saved under `name`, measured over its middle (mean luma, 0-255). */
  async brightness(name: string): Promise<number> {
    const file = await shot(this.page, name);
    return meanLuma(readFileSync(file), [0.25, 0.25, 0.75, 0.75]);
  }

  /** The end screen: its title, the next map and anything the game says about it. */
  async endScreen(timeoutMs = 60_000): Promise<{ done: string; next: string; problem: string; captions: string[]; messages: string[] }> {
    const captions: string[] = [];
    const t0 = Date.now();
    const floor0 = (await readOnly(this.page))?.floorName;
    for (;;) {
      const s = await readOnly(this.page);
      if (s?.story.dialogue || s?.story.cutscene) await this.pilot.story().catch((e) => this.say(`story stopped: ${String(e).slice(0, 120)}`));
      const cap = await this.text('cutscene-caption');
      if (cap && !captions.includes(cap)) {
        captions.push(cap);
        await shot(this.page, `${this.pilot.shotPrefix}-end-caption-${captions.length}`);
      }
      if (await this.page.getByTestId('play-done').isVisible().catch(() => false)) break;
      if (await this.page.getByTestId('episode-done').isVisible().catch(() => false)) break;
      if (await this.page.getByTestId('story-sequence').isVisible().catch(() => false)) break;
      if (await this.page.getByTestId('episode-card').isVisible().catch(() => false)) break;
      if (s && floor0 && s.floorName !== floor0 && !s.story.cutscene) break;
      if (Date.now() - t0 > timeoutMs) break;
      await this.page.waitForTimeout(150);
    }
    for (const c of this.pilot.captions) if (!captions.includes(c)) captions.push(c);
    const done = (await this.text('play-done')) || (await this.text('episode-done'));
    return { done, next: (await this.text('play-next')) || (await this.text('episode-done-next')), problem: await this.text('play-next-problem'), captions, messages: [...this.pilot.seen] };
  }
}

async function readOnly(page: Page): Promise<{ floorName: string; story: { dialogue: unknown; cutscene: unknown } } | null> {
  return page.evaluate(() => {
    const s = window.sfm.play.state();
    return s ? { floorName: s.floorName, story: { dialogue: s.story.dialogue, cutscene: s.story.cutscene } } : null;
  });
}

/** Watch the opening (cutscene and dialogue) until play starts; its captions and lines. */
export async function watchOpening(page: Page, pilot: Pilot, prefix: string): Promise<{ captions: string[]; lines: string[]; seconds: number }> {
  const captions: string[] = [];
  const lines: string[] = [];
  const t0 = Date.now();
  for (;;) {
    const s: S = await pilot.state();
    if (!s.story.cutscene && !s.story.dialogue && Date.now() - t0 > 1500) break;
    if (Date.now() - t0 > 90_000) break;
    const el = page.getByTestId('cutscene-caption');
    const cap = (await el.count()) ? (await el.first().innerText({ timeout: 300 }).catch(() => '')).replace(/\s+/g, ' ').trim() : '';
    if (cap && !captions.includes(cap)) {
      captions.push(cap);
      await page.waitForTimeout(300);
      await shot(page, `${prefix}-opening-caption-${captions.length}`);
    }
    const d = s.story.dialogue;
    if (d) {
      const l = `${d.speaker?.name ?? 'narrator'}: ${d.line.text}`;
      if (!lines.includes(l)) {
        lines.push(l);
        await page.waitForTimeout(700);
        await shot(page, `${prefix}-opening-line-${lines.length}`);
      }
      if (d.holds) {
        await page.keyboard.press('Space');
        await page.waitForTimeout(150);
        const n = await pilot.state();
        if (n.story.dialogue?.n === d.n) await page.keyboard.press('Space');
      }
    }
    await page.waitForTimeout(200);
  }
  return { captions, lines, seconds: (Date.now() - t0) / 1000 };
}

export function expectNoErrors(errors: string[]) {
  expect(errors).toEqual([]);
}
