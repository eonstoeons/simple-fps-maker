// Takes the user manual's pictures (docs/manual/images) with the built app.
// Run `npm run build` first. Usage: npm run manual:shots
import { spawnSync } from 'node:child_process';

const r = spawnSync('npx', ['playwright', 'test', 'tests/e2e/manual.spec.ts', '--workers=1', '--reporter=line'], {
  stdio: 'inherit',
  shell: true,
  env: { ...process.env, SFM_MANUAL: '1' },
});
process.exit(r.status ?? 1);
