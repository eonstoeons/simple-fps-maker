/**
 * The editor's side of releases (project/release.ts): saving and deleting export presets in the open project (each an
 * undo step), and making the exported game's web page from the project, or from part of it. The Export window and
 * sfm.exportGame share this, so a script exports exactly what the window does.
 */
import { parseTarget, targetKey, type PlayTarget } from '../project/campaign';
import { exportProblems, forGame, type ExportPlatform, type ExportProblem } from '../project/exporting';
import { buildPackage } from '../project/package';
import { newPreset, presetProblems, trimProject, withoutDeleted, type ExportPreset, type ExportSelection } from '../project/release';
import { packMissing } from '../project/pack/validate';
import { isPackExport, stuckMaps, stuckMessage } from './exportPlayable';
import type { Project } from '../project/types';
import { buildGameHtml } from '../export/game';
import { encodePng, makeCanvas, ctx2d } from './art';
import { levelProblems } from './problems';
import { withMapShots } from './mapShots';
import { store } from './store';

export const presetsOf = (p: Project | null | undefined): ExportPreset[] => p?.settings.export.presets ?? [];

/** A preset by id, or by name (any case). */
export function findPreset(p: Project | null | undefined, idOrName: string): ExportPreset | undefined {
  const all = presetsOf(p);
  const low = idOrName.trim().toLowerCase();
  return all.find((x) => x.id === idOrName) ?? all.find((x) => x.name.toLowerCase() === low);
}

/**
 * Save a preset in the project: a new one, or the one with this id (or, without an id, this name) changed, keeping
 * its id. Ids of deleted content are dropped as it is saved. Returns it, or null when nothing changed or no project.
 */
export function savePreset(name: string, sel: ExportSelection, id?: string): ExportPreset | null {
  const p = store.getState().project;
  if (!p) return null;
  const clean = withoutDeleted(p, sel);
  const all = presetsOf(p);
  const old = id ? all.find((x) => x.id === id) : findPreset(p, name);
  const preset: ExportPreset = old
    ? {
        id: old.id,
        name: name.trim() || old.name,
        campaigns: clean.campaigns,
        episodes: clean.episodes,
        maps: clean.maps,
        horde: clean.horde,
        arena: clean.arena,
      }
    : newPreset(name.trim() || `Preset ${all.length + 1}`, clean);
  const list = old ? all.map((x) => (x.id === old.id ? preset : x)) : [...all, preset];
  store.updateGameSettings(old ? `Change the export preset "${preset.name}"` : `Save the export preset "${preset.name}"`, (s) => ({
    ...s,
    export: { ...s.export, presets: list },
  }));
  return findPreset(store.getState().project, preset.id) ?? null;
}

export function deletePreset(id: string): boolean {
  const p = store.getState().project;
  const old = presetsOf(p).find((x) => x.id === id);
  if (!p || !old) return false;
  const rest = presetsOf(p).filter((x) => x.id !== id);
  store.updateGameSettings(`Delete the export preset "${old.name}"`, (s) => {
    const { presets: _presets, ...ex } = s.export;
    return { ...s, export: rest.length ? { ...ex, presets: rest } : ex };
  });
  return !findPreset(store.getState().project, id);
}

/** The chosen icon picture as a 512 × 512 PNG (pixel art stays sharp). */
export async function iconPng(id: string | null): Promise<Uint8Array | null> {
  const img = id ? store.artImage(id) : null;
  if (!img) return null;
  const c = makeCanvas(512, 512);
  const g = ctx2d(c);
  g.imageSmoothingEnabled = Math.max(img.width, img.height) > 128;
  const k = 512 / Math.max(img.width, img.height);
  const w = img.width * k;
  const h = img.height * k;
  g.drawImage(img, (512 - w) / 2, (512 - h) / 2, w, h);
  return encodePng(c);
}

/** What an export makes the game from: the project, or only the chosen part of it, and where that game starts. */
export function exportedProject(project: Project, sel: ExportSelection | null): { project: Project; target: PlayTarget } {
  const t = trimProject(project, sel).project;
  return { project: t, target: parseTarget(t.settings.export.play) };
}

/**
 * The exported game's web page for the project (or the chosen part of it). EXPM: `from` gives the files and icon of an
 * export session's snapshot (so every format of one session is made from the same copy); left out, the open project's.
 */
export async function gameHtmlFor(
  project: Project,
  sel: ExportSelection | null,
  from?: { files: Map<string, Uint8Array>; icon: Uint8Array | null },
): Promise<{ html: Uint8Array; title: string; game: Project }> {
  const { project: part, target } = exportedProject(project, sel);
  const files = from ? from.files : await store.projectFiles();
  // The signing key and the presets stay in the project; they never go inside the game.
  // Each map's automatic picture for the game's map cards (spec 1 §6.7), taken with the game's own renderer.
  const game = await withMapShots(forGame(part));
  // Only the files of the pictures and sounds the game keeps go in (buildPackage takes the project's own).
  const pkg = await buildPackage(game, files);
  const ex = project.settings.export;
  const title = project.settings.title || project.name;
  const icon = from ? from.icon : await iconPng(ex.icon);
  const html = await buildGameHtml(pkg, { title, play: targetKey(target), description: ex.description, iconPng: icon, project: game });
  return { html, title, game };
}

/**
 * The checks before exporting `part` (the project, or the chosen part of it): what would make the game broken (errors)
 * or surprising (warnings). A preset that points at deleted content is an error until it is saved again (it may now
 * include more or less than was meant, such as a whole campaign in a demo).
 */
export function exportChecks(project: Project, part: Project, target: PlayTarget, platform: ExportPlatform, preset?: ExportPreset): ExportProblem[] {
  const hasFile = (key: string) => store.art.has(key) || store.soundFiles.has(key);
  return [
    ...(preset ? presetProblems(project, preset).map((message) => ({ severity: 'error' as const, message })) : []),
    // CMP (DQA-19): a game pack's export ships only maps that pass the strict playability check, as generation does.
    // An ordinary export never refuses for it: it lists stuck maps (stuckMaps, in the window and the API's answer).
    ...(isPackExport(project, preset) ? stuckMaps(project, part, true).map((s) => ({ severity: 'error' as const, message: stuckMessage(s) })) : []),
    // CMP (DQA-19): a game pack in this export that lost maps since it was made. A warning: deleting a map can be meant,
    // and the pack's own presets refuse to export without it.
    ...(project.packs ?? []).flatMap((pk) => {
      const gone = packMissing(project, pk);
      const ids = new Set([...(pk.campaign?.levels ?? []), ...[...pk.horde, ...pk.deathmatch, ...pk.team].map((m) => m.levelId)]);
      if (!gone.length || !part.levels.some((l) => ids.has(l.id))) return [];
      const more = gone.length > 1 ? ` (and ${gone.length - 1} more)` : '';
      return [
        {
          severity: 'warning' as const,
          message: `The game pack "${pk.title}" is not complete any more: ${gone[0].replace(/\.$/, '')}${more}. Generate it again to have every map.`,
        },
      ];
    }),
    ...exportProblems(
      part,
      target,
      platform,
      (id) => {
        // The map as it is in the project (the editor's map check knows its story there).
        const l = project.levels.find((x) => x.id === id);
        return l
          ? levelProblems(l)
              // The playability check's findings ("play-…") never stop an ordinary export (the coordinator's DQA-19
              // rule): they are listed as stuck maps instead; a game pack's preset refuses them above.
              .filter((p) => p.severity === 'error' && !p.id.startsWith('play-'))
              .map((p) => p.message)
          : [];
      },
      hasFile,
    ),
  ];
}
