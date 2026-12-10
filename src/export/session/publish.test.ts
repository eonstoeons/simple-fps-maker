import { describe, expect, it } from 'vitest';
import { defaultExportSettings, forGame, normalizeExportSettings } from '../../project/exporting';
import { emptyPublishing, type PublishingInfo } from '../../project/publishing';
import type { Project } from '../../project/types';
import { FORMATS, isStoreFormat, outputName } from './formats';
import { butlerCommands, itchHtmlProblems, itchReadme, PLACEHOLDER, steamAppBuild, steamReadme, steamScriptName, storePage } from './publish';

const info = (): PublishingInfo => {
  const p = emptyPublishing();
  p.itch = { user: 'retrodev', game: 'night-lab' };
  p.steam = { appId: '480', depots: { windows: '481', mac: '482', linux: '483' } };
  return p;
};
const files = { windows: 'Night Lab.exe', mac: 'Night Lab (Mac).zip', linux: 'Night Lab.sh' };

describe('itch.io and Steam packages (Export & Publishing)', () => {
  it('are listed as packages with their own file names', () => {
    expect(FORMATS.filter((f) => f.id === 'itch' || f.id === 'steam').map((f) => [f.id, f.kind])).toEqual([
      ['itch', 'package'],
      ['steam', 'package'],
    ]);
    expect(outputName('Night Lab', 'itch')).toBe('Night Lab (itch.io).zip');
    expect(outputName('Night Lab', 'steam')).toBe('Night Lab (Steam).zip');
    // Select all in the Export window still ticks the same seven formats as before; store packages are ticked on purpose.
    expect(FORMATS.map((f) => f.id).filter((id) => !isStoreFormat(id))).toEqual(['html', 'windows', 'mac', 'linux', 'android', 'sfm', 'zip']);
  });

  it('butler commands: the names entered, or clear placeholders; one channel per folder', () => {
    expect(butlerCommands(info(), '1.2', ['windows', 'linux'])).toEqual([
      'butler push "html5" retrodev/night-lab:html5 --userversion "1.2"',
      'butler push "windows" retrodev/night-lab:windows --userversion "1.2"',
      'butler push "linux" retrodev/night-lab:linux --userversion "1.2"',
    ]);
    expect(butlerCommands(undefined, '', [])).toEqual([`butler push "html5" ${PLACEHOLDER.itchUser}/${PLACEHOLDER.itchGame}:html5`]);
  });

  it('the SteamPipe app build script uses the ids entered, one depot per content folder, and never makes one up', () => {
    const vdf = steamAppBuild(info(), ['windows', 'mac'], 'Night Lab 1.2');
    expect(vdf).toContain('"AppBuild"');
    expect(vdf).toContain('"AppID" "480"');
    expect(vdf).toContain('"ContentRoot" "..\\content\\"');
    expect(vdf).toContain('"BuildOutput" "..\\output\\"');
    expect(vdf).toContain('"481" // Windows');
    expect(vdf).toContain('"LocalPath" "windows\\*"');
    expect(vdf).toContain('"482" // macOS');
    expect(vdf).toContain('"LocalPath" "macos\\*"');
    expect(vdf).not.toContain('483');
    expect(vdf.split('{').length).toBe(vdf.split('}').length);
    const blank = steamAppBuild(undefined, ['linux'], 'x');
    expect(blank).toContain(`"AppID" "${PLACEHOLDER.appId}"`);
    expect(blank).toContain(`"${PLACEHOLDER.depot('linux')}" // Linux`);
    // No number that could pass for an id: not as the AppID, not as a depot.
    expect(blank).not.toMatch(/"AppID" "\d/);
    expect(blank).not.toMatch(/^\t\t"\d+"/m);
    expect(steamScriptName(info())).toBe('app_build_480.vdf');
    expect(steamScriptName(undefined)).toBe(`app_build_${PLACEHOLDER.appId}.vdf`);
  });

  it("itch.io's limits for HTML uploads are checked", () => {
    expect(itchHtmlProblems([{ name: 'index.html', bytes: 9e6 }])).toEqual([]);
    expect(itchHtmlProblems([{ name: 'index.html', bytes: 210 * 1024 * 1024 }])[0]).toContain('200 MB a file');
  });

  it('the store page: what was written, or a draft from the game marked as one', () => {
    const draft = storePage('Night Lab', 'Ana', undefined, ['3 maps'], 'A lab at night.');
    expect(draft).toContain('DRAFT');
    expect(draft).toContain('- 3 maps');
    expect(draft).toContain('A lab at night.');
    const p = info();
    p.store.short = 'Survive the night shift.';
    p.store.tags = ['retro', 'horror'];
    const page = storePage('Night Lab', 'Ana', p.store, ['3 maps'], '');
    expect(page).not.toContain('DRAFT');
    expect(page).toContain('Survive the night shift.');
    expect(page).toContain('retro, horror');
  });

  it('the READ MEs say nothing was uploaded and hold no login', () => {
    const made = new Date('2026-12-10T12:00:00Z');
    const itch = itchReadme({ title: 'Night Lab', version: '1.2', info: undefined, platforms: ['windows'], files, htmlBytes: 9e6, made });
    expect(itch).toContain('Nothing has been uploaded');
    expect(itch).toContain(PLACEHOLDER.itchUser);
    expect(itch).toContain('630 × 500');
    const steam = steamReadme({ title: 'Night Lab', info: info(), platforms: ['windows', 'mac'], files, problem: '', made });
    expect(steam).toContain('Nothing has been uploaded');
    expect(steam).toContain('content/windows/  Night Lab.exe  → depot 481');
    expect(steam).toContain('+run_app_build');
    expect(steam).toContain('unzip it there');
    expect(`${itch}${steam}`).not.toMatch(/password\s*[:=]/i);
  });

  it('publishing details are kept with the project only when filled in, repaired, and never put in a game', () => {
    const none = (v: unknown) => (typeof v === 'string' ? v : null);
    expect('publishing' in normalizeExportSettings({ ...defaultExportSettings('x'), publishing: emptyPublishing() }, 'x', none)).toBe(false);
    const kept = normalizeExportSettings(
      { ...defaultExportSettings('x'), publishing: { ...info(), steam: { appId: '48a0', depots: { windows: '481' } } } },
      'x',
      none,
    );
    expect(kept.publishing!.itch).toEqual({ user: 'retrodev', game: 'night-lab' });
    expect(kept.publishing!.steam).toEqual({ appId: '', depots: { windows: '481', mac: '', linux: '' } });
    const project = { settings: { export: { ...defaultExportSettings('x'), publishing: info() } }, assets: [] } as unknown as Project;
    expect('publishing' in forGame(project).settings.export).toBe(false);
    expect(project.settings.export.publishing).toBeDefined();
  });
});
