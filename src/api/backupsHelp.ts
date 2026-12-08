/** RECOV: help for sfm.backups.* (src/api/backupsApi.ts), merged into HELP in help.ts. */
import type { HelpArg, HelpEntry } from './help';

const G = 'Version History (backups)';
const VERSION =
  '{ id, projectId, projectName, createdAt, kind, reason, label, validated, restorable, unsaved, partial, maps, bytes, missingFiles, problem }. kind: auto | generation | ai | destructive | manual | migration | emergency.';
const id = (about = 'A version id from sfm.backups.list().'): HelpArg => ({ name: 'versionId', type: 'string', about });

export const BACKUPS_HELP: Record<string, HelpEntry> = {
  'backups.list': {
    group: G,
    about: 'The versions of the open project (or of a project id) kept in Version History, newest first.',
    args: [{ name: 'projectId', type: 'string', optional: true, about: 'Another project (also a deleted one). Left out: the open project.' }],
    returns: `Promise<Version[] | null>: each ${VERSION}`,
    example: "const [newest] = await sfm.backups.list(); newest.reason   // 'Before Campaign Generation'",
    notes:
      'Versions are made when a project is opened, before risky changes (generating, every-map changes, checkpoint changes, imports, deleting a map, restoring), before sfm.batch (one per 30 seconds of script changes), every few minutes while editing (only when something changed), and by sfm.backups.create. It waits for versions still being written.',
    fails: 'null',
  },
  'backups.create': {
    group: G,
    about: 'Make a manual backup of the open project now, unsaved changes included (Create Backup in the editor).',
    args: [{ name: 'label', type: 'string', optional: true, about: 'Its name in Version History.' }],
    returns: `Promise<Version | null>: ${VERSION}`,
    example: "await sfm.backups.create('Before my big change')",
    notes: 'Manual backups are never cleaned up automatically. It is stored, read back and checked before it is listed as restorable.',
    fails: 'null',
  },
  'backups.auto': {
    group: G,
    about: 'Make the automatic (periodic) backup now, instead of waiting for it.',
    args: [],
    returns: `Promise<Version | null>: ${VERSION} (null when nothing changed since the newest version, or it could not be kept: sfm.lastError() says which)`,
    example: 'await sfm.backups.auto()',
    fails: 'null',
  },
  'backups.restore': {
    group: G,
    about: 'Restore a version into the open project and save it. The current state is kept as a version first.',
    args: [id()],
    returns: 'Promise<boolean>: true when restored; false when nothing changed (sfm.lastError() says why).',
    example: 'await sfm.backups.restore(id)',
    notes:
      'The chosen version is checked and prepared apart first; if anything fails, the project stays exactly as it was. Undo starts again after a restore. Its pictures and sounds come back with it.',
    fails: 'false',
  },
  'backups.compare': {
    group: G,
    about: "Compare two versions, or a version with 'now' (the open project): a readable summary, not raw data.",
    args: [id('The older version id.'), { name: 'other', type: 'string', about: "Another version id, or 'now'." }],
    returns: 'Promise<{ same, sections: { title, lines }[], notCompared } | null>',
    example: "const c = await sfm.backups.compare(id, 'now'); c.sections",
    notes: 'same is true only when every part of both is the same. notCompared names what it cannot judge (how pictures look, whether maps can be finished).',
    fails: 'null',
  },
  'backups.duplicate': {
    group: G,
    about: 'Make a version a project of its own (with its pictures and sounds). The original project is not changed.',
    args: [id(), { name: 'name', type: 'string', optional: true, about: 'The new project name.' }],
    returns: 'Promise<string | null>: the new project id.',
    example: 'const copyId = await sfm.backups.duplicate(id)',
    fails: 'null',
  },
  'backups.rename': {
    group: G,
    about: "Give a version a name of its own ('' takes it away).",
    args: [id(), { name: 'label', type: 'string', about: 'The name.' }],
    returns: 'Promise<boolean>',
    example: "await sfm.backups.rename(id, 'Good boss fight')",
    fails: 'false',
  },
  'backups.remove': {
    group: G,
    about: 'Delete one version. The newest good version of a project is always kept.',
    args: [id()],
    returns: 'Promise<boolean>: false when it may not be deleted (sfm.lastError() says why).',
    example: 'await sfm.backups.remove(id)',
    fails: 'false',
  },
  'backups.usage': {
    group: G,
    about: 'How much browser storage Version History uses, and how many versions of each kind.',
    args: [],
    returns: 'Promise<{ bytes, versions, auto, manual, beforeOps, recovery, failed, projects: { id, name, versions, bytes }[], quota? }>',
    example: 'const u = await sfm.backups.usage(); u.bytes',
  },
  'backups.settings': {
    group: G,
    about: 'The backup settings (how often, how many to keep); give some to change them. Kept in this browser.',
    args: [
      {
        name: 'patch',
        type: '{ … }',
        optional: true,
        about: 'Settings to change.',
        fields: [
          { name: 'every', type: 'integer', optional: true, about: 'Minutes between automatic backups while editing (0: none). Default 10.' },
          { name: 'keepAuto', type: 'integer', optional: true, about: 'Automatic backups kept per project. Default 20.' },
          { name: 'keepBeforeOps', type: 'integer', optional: true, about: 'Backups made before risky changes kept per project. Default 10.' },
          { name: 'keepRecovery', type: 'integer', optional: true, about: 'Recovery copies kept per project. Default 5.' },
        ],
      },
    ],
    returns: '{ every, keepAuto, keepBeforeOps, keepRecovery }',
    example: 'sfm.backups.settings({ every: 5 })',
  },
  'backups.status': {
    group: G,
    about: 'The last version made in this tab, and the last problem making one (null: none).',
    args: [],
    returns: `{ last: Version | null, problem: string | null }`,
    example: 'sfm.backups.status().problem',
  },
};
