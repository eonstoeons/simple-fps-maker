/** EXPM: help for sfm.exportFormatList and sfm.exportFormats (src/api/exportApi.ts), merged into HELP in help.ts. */
import type { HelpEntry } from './help';

const G = 'Releases (export and import)';

export const EXPORT_HELP: Record<string, HelpEntry> = {
  exportFormatList: {
    group: G,
    about: 'Every format the Export window lists, and whether this app can make it here (a .dmg cannot: it needs a Mac).',
    args: [],
    returns: '{ id, name, file, available, reason? }[]',
    example: "sfm.exportFormatList().filter((f) => f.available).map((f) => f.id)   // ['html', 'windows', 'mac', 'linux', 'android', 'sfm', 'zip', 'itch', 'steam']",
  },
  exportFormats: {
    group: G,
    about:
      'Make several formats in one export session, as Export selected does: one snapshot of the project for every file, each file checked before it counts as made, a failed one never losing the others.',
    args: [
      {
        name: 'opts',
        type: '{ … }',
        about: 'What to make.',
        fields: [
          { name: 'formats', type: 'string[]', about: "Format ids: 'html', 'windows', 'mac', 'linux', 'android', 'sfm' (editable project), 'zip' (package), 'itch' (itch.io upload folders and butler commands), 'steam' (SteamPipe content folders and app build script). Nothing is uploaded." },
          {
            name: 'scope',
            type: "'project' | 'maps' | 'campaigns' | 'packs' | 'projects'",
            about: 'What to export: this project, or each chosen map, campaign, game pack or saved project as its own set of files.',
            default: "'project'",
          },
          { name: 'ids', type: 'string[]', about: 'The maps, campaigns, game packs or projects (by id) for those scopes.', optional: true },
          { name: 'preset', type: 'string', about: "Scope 'project': a saved export preset (name or id) for what the games include.", optional: true },
          { name: 'androidKind', type: "'apk' | 'studio'", about: 'Android: a signed app, or an Android Studio project.', default: "'apk'" },
          {
            name: 'zip',
            type: '{ kind?, parts? }',
            about:
              "The package: kind 'playable' | 'editable' | 'complete' | 'custom'; custom parts from 'project', 'assets', 'builtins', 'html', 'builds', 'docs', 'metadata'.",
            default: "{ kind: 'complete' }",
          },
          { name: 'sfmWithoutKey', type: 'boolean', about: 'The editable project without the Android signing key.', default: 'false' },
          { name: 'data', type: 'boolean', about: "Also return each made file's bytes as base64 (big: the game files are tens of MB).", default: 'false' },
        ],
      },
    ],
    returns:
      "Promise<{ summary, notes, jobs: { id, unit, format, status, step, file, bytes, error, checks, notes, attempts, ms, base64? }[] } | null>: status 'completed', 'failed' (error says why) or 'skipped' (step says why). Null when it cannot start (sfm.lastError()).",
    example:
      "const r = await sfm.exportFormats({ formats: ['html', 'sfm', 'zip'], data: true })   // in Node: for (const j of r.jobs) if (j.base64) fs.writeFileSync(j.file, Buffer.from(j.base64, 'base64'))",
    notes:
      'Formats that cannot be made here (a .dmg) are refused with the reason. The Export window shows the same session: its files can be downloaded there too. Exporting never changes the project, except that the first Android app export keeps a new signing key in it.',
    fails: 'null',
  },
};
