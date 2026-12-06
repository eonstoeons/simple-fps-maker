// Renders the weapon, hand and pickup models (tools/art/models.py) and the
// enemies (tools/art/enemies.py) with Blender, then turns them into the game's
// sprites and enemy sheets (tools/art/sprites.py).
// Blender is found at BLENDER, or the usual Windows install folder.
// Usage: npm run art:models               (everything, takes several minutes)
//        npm run art:models -- pistol     (only the listed weapon or pickup models)
//        npm run art:models -- pistol_aim (only a weapon's aim-down-sights pictures; aim: every weapon's)
//        npm run art:models -- enemies    (only the enemies)
//        npm run art:models -- players    (only the multiplayer player characters)
//        npm run art:models -- bows       (only the bows; also crossbows, arrows, or one id like longbow)
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

function findBlender() {
  if (process.env.BLENDER) return process.env.BLENDER;
  const base = 'C:/Program Files/Blender Foundation';
  if (existsSync(base)) {
    const versions = readdirSync(base).filter((d) => d.startsWith('Blender')).sort().reverse();
    for (const v of versions) {
      const exe = join(base, v, 'blender.exe');
      if (existsSync(exe)) return exe;
    }
  }
  return 'blender';
}

const only = process.argv.slice(2).join(',');
const blender = findBlender();
const run = (cmd, args) => {
  console.log(`> ${cmd} ${args.join(' ')}`);
  const r = spawnSync(cmd, args, { stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
};
if (only !== 'enemies' && only !== 'players')
  run(blender, ['--background', '--factory-startup', '--python', 'tools/art/models.py', '--', 'tools/art/out/renders', ...(only ? [only] : [])]);
if (only !== 'enemies' && only !== 'players')
  run(blender, ['--background', '--factory-startup', '--python', 'tools/art/bows.py', '--', 'tools/art/out/renders', ...(only ? [only] : [])]);
if (!only || only === 'enemies' || only === 'players')
  run(blender, ['--background', '--factory-startup', '--python', 'tools/art/enemies.py', '--', 'tools/art/out/enemies', ...(only ? [only] : [])]);
run('python', ['tools/art/sprites.py', 'tools/art/out/renders', 'tools/art/out/enemies']);
run('python', ['tools/art/bow_sprites.py', 'tools/art/out/renders']); // bows and crossbows (tools/art/bows.py), added after
