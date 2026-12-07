#!/usr/bin/env node
/**
 * Runs Blender, but never more than SFM_BLENDER_SLOTS copies at once on this PC
 * (default 2), so several art scripts can be worked on side by side without
 * running out of memory. Waits for a free slot, then runs:
 *
 *   node tools/art/blender-queue.mjs <script.py> [-- script args…]
 *
 * which is `blender --background --factory-startup --python <script.py> -- <args>`.
 * A slot is a lock file in tools/art/out/locks holding the process id; a lock
 * left behind by a process that has gone is taken over.
 *
 * Renders use the NVIDIA card (SFM_GPU=1, see models.py) unless SFM_GPU is set
 * already: `SFM_GPU= node tools/art/blender-queue.mjs …` (empty) renders on the CPU.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, writeSync, closeSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const LOCKS = join(ROOT, 'tools/art/out/locks');
const SLOTS = Math.max(1, Number(process.env.SFM_BLENDER_SLOTS) || 2);

function findBlender() {
  if (process.env.BLENDER) return process.env.BLENDER;
  const base = 'C:/Program Files/Blender Foundation';
  if (existsSync(base)) {
    for (const v of readdirSync(base)
      .filter((d) => d.startsWith('Blender'))
      .sort()
      .reverse()) {
      const exe = join(base, v, 'blender.exe');
      if (existsSync(exe)) return exe;
    }
  }
  return 'blender';
}

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

function tryTake() {
  mkdirSync(LOCKS, { recursive: true });
  for (let i = 0; i < SLOTS; i++) {
    const file = join(LOCKS, `slot-${i}`);
    if (existsSync(file)) {
      const pid = Number(readFileSync(file, 'utf8')) || 0;
      if (pid && alive(pid)) continue;
      rmSync(file, { force: true }); // left behind
    }
    try {
      const fd = openSync(file, 'wx');
      writeSync(fd, String(process.pid));
      closeSync(fd);
      return file;
    } catch {
      /* someone else got it first */
    }
  }
  return null;
}

const [script, ...rest] = process.argv.slice(2);
if (!script) {
  console.error('usage: node tools/art/blender-queue.mjs <script.py> [-- args…]');
  process.exit(2);
}
const args = rest[0] === '--' ? rest.slice(1) : rest;

let lock = tryTake();
if (!lock) console.log(`blender-queue: waiting for a free Blender slot (${SLOTS} at a time)…`);
while (!lock) {
  await new Promise((r) => setTimeout(r, 4000));
  lock = tryTake();
}
const free = () => rmSync(lock, { force: true });
process.on('exit', free);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(130));

const env = { ...process.env, SFM_GPU: process.env.SFM_GPU ?? '1' };
const child = spawn(findBlender(), ['--background', '--factory-startup', '--python', script, '--', ...args], { stdio: 'inherit', cwd: ROOT, env });
child.on('exit', (code) => process.exit(code ?? 1));
