// Renders the weapon, hand and pickup models (tools/art/models.py) with Blender,
// then turns them into the game's sprites (tools/art/sprites.py).
// Blender is found at BLENDER, or the usual Windows install folder.
// Usage: npm run art:models            (everything, takes a few minutes)
//        npm run art:models -- pistol  (only the listed models)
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
run(blender, ['--background', '--factory-startup', '--python', 'tools/art/models.py', '--', 'tools/art/out/renders', ...(only ? [only] : [])]);
run('python', ['tools/art/sprites.py']);
