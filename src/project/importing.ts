/**
 * Importing from another project: a project saved in this browser, a backup file (.sfm) or a game made with
 * Simple FPS Maker - Retro. `planImport` works out everything that would come in without changing anything; the preview
 * the owner confirms (and sfm.importPreview) is made from it, and `applyImport` adds it to the project in one step.
 *
 * The rules (spec 1, §8.6–8.8):
 * - Nothing already in the project is replaced or changed. Every imported part is added; an id already used here
 *   gets a new one, and every reference to it inside what is imported is changed with it.
 * - A name already used here (a map, episode, campaign, story item, picture or sound) becomes "Name (Imported)",
 *   then "Name (Imported 2)", and so on.
 * - A picture or sound is shared with one already here only when its file is the same byte for byte and it is used
 *   the same way (kind, sprite sheet, size on walls, adjustments); a matching name or file name alone never does.
 * - What the parts use comes with them: a campaign brings its episodes, an episode its maps, a map the dialogues,
 *   documents, story sequences, pictures and sounds it refers to, and the other project's own numbers for a
 *   creature or weapon it uses that this project has never used.
 */
import { renameIds, makeId } from './ids';
import type { Campaign, Episode } from './campaign';
import type { Dialogue, Speaker } from './dialogue';
import { usedAssets, usedStory } from './deps';
import { isMadeMusic } from './music';
import { storyActions, type StoryDocument, type StorySequence } from './story';
import type { AssetMeta, EnemySettings, Level, Project, WeaponSettings } from './types';

export interface ImportSource {
  project: Project;
  /** Its stored files (pictures and sounds), by file key (AssetMeta.file, or the asset id). */
  files: Map<string, Uint8Array>;
  /** What had to be fixed or was left out when it was read. */
  repairs: string[];
  /** Content this version cannot use (objects of kinds it does not know…), found when the file was read. */
  unsupported?: string[];
}

/** What to bring in (ids in the other project). Left out: everything. */
export interface ImportPick {
  campaigns?: readonly string[];
  episodes?: readonly string[];
  levels?: readonly string[];
  sequences?: readonly string[];
  documents?: readonly string[];
}

export type ImportKind = 'map' | 'episode' | 'campaign' | 'story sequence' | 'document' | 'dialogue' | 'picture' | 'sound';

/** A name already used here: the imported part's new name. */
export interface ImportRename {
  what: ImportKind;
  from: string;
  to: string;
}

/** What an import would bring in, shown before anything changes. */
export interface ImportPreview {
  /** The other project's name. */
  from: string;
  /** Names as they will be here. */
  maps: string[];
  campaigns: string[];
  episodes: string[];
  story: { sequences: number; documents: number; dialogues: number; speakers: number };
  /** New pictures and sounds (names as they will be). */
  assets: string[];
  /** Pictures and sounds already here, the same file byte for byte: the imported parts use the ones here. */
  sameAssets: string[];
  /** Game settings brought in (the other project's numbers for a creature or weapon this project has never used). */
  settings: string[];
  conflicts: ImportRename[];
  /** What cannot come in as it was. */
  unsupported: string[];
  /** What the imported parts refer to that does not come with them. */
  missing: string[];
  /** Notes about what stays as it is here. */
  notes: string[];
  /** Maps, episodes, campaigns, story sequences and documents brought in (0: nothing to import). */
  count: number;
}

export interface ImportPlan {
  preview: ImportPreview;
  levels: Level[];
  episodes: Episode[];
  campaigns: Campaign[];
  sequences: StorySequence[];
  documents: StoryDocument[];
  dialogues: Dialogue[];
  speakers: Speaker[];
  assets: AssetMeta[];
  /** New stored files for the new pictures and sounds, by their new file key. */
  files: Map<string, Uint8Array>;
  enemies: Record<string, EnemySettings>;
  weapons: Record<string, WeaponSettings>;
}

// ---------------------------------------------------------------- same file, byte for byte

const hashes = new WeakMap<Uint8Array, Promise<string>>();

/** A SHA-256 of the bytes, as hex (worked out once per file). */
export function contentHash(bytes: Uint8Array): Promise<string> {
  let h = hashes.get(bytes);
  if (!h) {
    h = crypto.subtle.digest('SHA-256', bytes as BufferSource).then((d) => [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join(''));
    hashes.set(bytes, h);
  }
  return h;
}

/** How an asset is used, apart from its file: two with the same file are the same only when this matches too. */
function useKey(a: AssetMeta): string {
  return JSON.stringify([a.kind, a.category ?? null, a.sheet ?? null, a.scale ?? 1, a.adjust ?? null, !!a.pixelArt, a.recipe ?? null]);
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * For each of the source's assets that is already here (same use, same file byte for byte, or the same made tune):
 * the id of the one here.
 */
async function sameAssetsHere(
  src: readonly AssetMeta[],
  srcFile: (a: AssetMeta) => Uint8Array | null,
  here: readonly AssetMeta[],
  hereFile: (a: AssetMeta) => Uint8Array | null,
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const byUse = new Map<string, AssetMeta[]>();
  for (const b of here) {
    const k = useKey(b);
    byUse.set(k, [...(byUse.get(k) ?? []), b]);
  }
  for (const a of src) {
    const like = byUse.get(useKey(a));
    if (!like) continue;
    if (isMadeMusic(a)) {
      // A tune made in the app is its recipe, which is in the use key already.
      out.set(a.id, like[0].id);
      continue;
    }
    const bytes = srcFile(a);
    if (!bytes) continue;
    const hash = await contentHash(bytes);
    for (const b of like) {
      const other = hereFile(b);
      if (!other || other.length !== bytes.length) continue;
      if ((await contentHash(other)) === hash && sameBytes(other, bytes)) {
        out.set(a.id, b.id);
        break;
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------- names

/** "Name (Imported)", "Name (Imported 2)"…: the first not in `taken` (which it is then added to). */
export function importedName(name: string, taken: Set<string>): string {
  let out = name;
  if (taken.has(out)) {
    out = `${name} (Imported)`;
    for (let i = 2; taken.has(out); i++) out = `${name} (Imported ${i})`;
  }
  taken.add(out);
  return out;
}

// ---------------------------------------------------------------- the plan

const inside = (ls: readonly Level[]) => ls.flatMap((l) => l.floors.flatMap((f) => [f, ...f.things]));

/** Every id in the project that an imported part's id must not take. */
function idsHere(p: Project): Set<string> {
  return new Set<string>([
    ...p.levels.map((l) => l.id),
    ...inside(p.levels).map((x) => x.id),
    ...p.episodes.map((e) => e.id),
    ...p.campaigns.map((c) => c.id),
    ...p.story.sequences.map((q) => q.id),
    ...p.story.documents.map((d) => d.id),
    ...p.story.dialogues.map((d) => d.id),
    ...p.story.speakers.map((sp) => sp.id),
    ...p.assets.map((a) => a.id),
  ]);
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Everything that importing `pick` from `source` into `target` would add, without changing either. `hereFile` gives
 * the bytes of one of the target's own files (to find pictures and sounds that are already here).
 */
export async function planImport(
  target: Project,
  source: ImportSource,
  pick?: ImportPick,
  hereFile: (a: AssetMeta) => Uint8Array | null = () => null,
): Promise<ImportPlan> {
  const src = source.project;
  const all = !pick;
  const want = (list: readonly string[] | undefined) => new Set(list ?? []);
  const pickC = want(pick?.campaigns);
  const pickE = want(pick?.episodes);
  const pickL = want(pick?.levels);

  // What comes in: the campaigns, their episodes, the episodes' maps.
  const campaigns = src.campaigns.filter((c) => all || pickC.has(c.id));
  const episodeIds = new Set([...src.episodes.filter((e) => all || pickE.has(e.id)).map((e) => e.id), ...campaigns.flatMap((c) => c.episodes)]);
  const episodes = src.episodes.filter((e) => episodeIds.has(e.id));
  const levelIds = new Set([...src.levels.filter((l) => all || pickL.has(l.id)).map((l) => l.id), ...episodes.flatMap((e) => e.levels)]);
  const levels = src.levels.filter((l) => levelIds.has(l.id));

  // The story they use (or all of it, for everything).
  const roots = JSON.stringify([levels, episodes, campaigns]);
  const story = all ? { ...src.story } : usedStory(src.story, roots, { sequences: pick?.sequences ?? [], documents: pick?.documents ?? [] });
  const partsText = JSON.stringify([levels, episodes, campaigns, story.sequences, story.documents, story.dialogues, story.speakers]);
  const wanted = all ? src.assets.slice() : usedAssets(src.assets, partsText);

  const missing: string[] = [];
  const unsupported = [...(source.unsupported ?? []), ...source.repairs];
  const srcFile = (a: AssetMeta) => source.files.get(a.file ?? a.id) ?? null;
  // A picture or sound without its file cannot come in (it is left out, and what used it shows the standard look).
  const assets = wanted.filter((a) => {
    if (isMadeMusic(a) || srcFile(a)) return true;
    missing.push(`The ${a.kind === 'sound' || a.kind === 'music' ? 'sound' : 'picture'} "${a.name}" has no file in "${src.name}", so it cannot come in.`);
    return false;
  });

  // "Go to" actions that lead to a map or episode that is not coming in.
  const levelName = new Map(src.levels.map((l) => [l.id, l.name]));
  const episodeName = new Map(src.episodes.map((e) => [e.id, e.name]));
  const holders = [...levels, ...episodes.flatMap((e) => (e.story ? [{ story: e.story }] : []))];
  const leadsOut = new Set<string>();
  for (const a of storyActions(holders, { ...src.story, dialogues: story.dialogues })) {
    if (a.do !== 'goto') continue;
    if (a.episode && !episodeIds.has(a.episode) && episodeName.has(a.episode)) leadsOut.add(`the episode "${episodeName.get(a.episode)}"`);
    else if (!a.episode && a.level && !levelIds.has(a.level) && levelName.has(a.level)) leadsOut.add(`the map "${levelName.get(a.level)}"`);
  }
  for (const where of leadsOut)
    missing.push(`A "go to" in what you import leads to ${where}, which is not being imported: it will go nowhere until you choose a new place.`);

  // Pictures and sounds already here, byte for byte.
  const same = await sameAssetsHere(assets, srcFile, target.assets, hereFile);

  // New ids for anything whose id is taken here; the same pictures and sounds become the ones here.
  const taken = idsHere(target);
  const remap = new Map<string, string>();
  for (const [from, to] of same) if (from !== to) remap.set(from, to);
  const fresh = (prefix: string) => {
    let id = makeId(prefix);
    while (taken.has(id)) id = makeId(prefix);
    taken.add(id);
    return id;
  };
  const story2 = story as { sequences: StorySequence[]; documents: StoryDocument[]; dialogues: Dialogue[]; speakers: Speaker[] };
  for (const x of [...levels, ...inside(levels), ...episodes, ...campaigns, ...story2.sequences, ...story2.documents, ...story2.dialogues, ...story2.speakers])
    if (taken.has(x.id)) remap.set(x.id, fresh(x.id.split('_')[0] || 'id'));
  for (const a of assets) if (!same.has(a.id) && taken.has(a.id)) remap.set(a.id, fresh(a.id.split('_')[0] || 'asset'));
  const fix = <T>(v: T): T => renameIds(v, remap);

  // Names: one already used here gets " (Imported)".
  const conflicts: ImportRename[] = [];
  const renamer = (what: ImportKind, names: Iterable<string>) => {
    const set = new Set(names);
    return <T extends { name: string }>(x: T): T => {
      const name = importedName(x.name, set);
      if (name !== x.name) conflicts.push({ what, from: x.name, to: name });
      return { ...x, name };
    };
  };
  const newLevels = levels.map(fix).map(
    renamer(
      'map',
      target.levels.map((l) => l.name),
    ),
  );
  const newEpisodes = episodes
    .map((e) => ({ ...fix(e), levels: e.levels.filter((id) => levelIds.has(id)).map((id) => remap.get(id) ?? id) }))
    .map(
      renamer(
        'episode',
        target.episodes.map((e) => e.name),
      ),
    );
  const newCampaigns = campaigns
    .map((c) => ({ ...fix(c), episodes: c.episodes.filter((id) => episodeIds.has(id)).map((id) => remap.get(id) ?? id) }))
    .map(
      renamer(
        'campaign',
        target.campaigns.map((c) => c.name),
      ),
    );
  const newEpisodeIds = new Set(newEpisodes.map((e) => e.id));
  // A story item for one episode only that is not coming in is shared again.
  const unscope = <T extends { scope?: { episode: string } }>(x: T): T => {
    if (!x.scope || newEpisodeIds.has(x.scope.episode)) return x;
    const { scope: _scope, ...rest } = x;
    return rest as T;
  };
  const newSeqs = story2.sequences
    .map(fix)
    .map(unscope)
    .map(
      renamer(
        'story sequence',
        target.story.sequences.map((q) => q.name),
      ),
    );
  const newDocs = story2.documents
    .map(fix)
    .map(unscope)
    .map(
      renamer(
        'document',
        target.story.documents.map((d) => d.name),
      ),
    );
  const newTalks = story2.dialogues
    .map(fix)
    .map(unscope)
    .map(
      renamer(
        'dialogue',
        target.story.dialogues.map((d) => d.name),
      ),
    );
  // Speakers keep their names: players see them in the game.
  const newSpeakers = story2.speakers.map(fix);

  // The new pictures and sounds, with new files.
  const files = new Map<string, Uint8Array>();
  const assetNames = new Set(target.assets.map((a) => a.name));
  const stamp = Date.now().toString(36);
  const newAssets: AssetMeta[] = [];
  const sameNames: string[] = [];
  for (const a of assets) {
    if (same.has(a.id)) {
      sameNames.push(a.name);
      continue;
    }
    const id = remap.get(a.id) ?? a.id;
    const name = importedName(a.name, assetNames);
    if (name !== a.name) conflicts.push({ what: a.kind === 'sound' || a.kind === 'music' ? 'sound' : 'picture', from: a.name, to: name });
    if (isMadeMusic(a)) {
      newAssets.push({ ...a, id, name });
      continue;
    }
    const file = `${id}.${stamp}`;
    files.set(file, srcFile(a)!);
    newAssets.push({ ...a, id, name, file });
  }

  // Game settings: the other project's numbers for a creature or weapon this project has never used.
  const enemies: Record<string, EnemySettings> = {};
  const weapons: Record<string, WeaponSettings> = {};
  const settings: string[] = [];
  const notes: string[] = [];
  const hereText = JSON.stringify([target.levels, target.story]);
  const usedIn = (text: string, id: string) => text.includes(`${id}"`);
  const bringRules = <T>(mine: Partial<Record<string, T>>, theirs: Partial<Record<string, T>>, into: Record<string, T>, what: string) => {
    for (const [id, v] of Object.entries(theirs)) {
      if (v === undefined || mine[id] !== undefined || !usedIn(partsText, id)) continue;
      if (usedIn(hereText, id)) {
        notes.push(`This project's own numbers for the ${what} "${id}" are kept ("${src.name}" had changed them).`);
        continue;
      }
      into[id] = structuredClone(v);
      settings.push(`The ${what} "${id}": its health, damage and other numbers from "${src.name}".`);
    }
  };
  bringRules(target.settings.enemies, src.settings.enemies, enemies, 'creature');
  bringRules(target.settings.weapons, src.settings.weapons, weapons, 'weapon');
  notes.push(`"${src.name}"'s game settings (title, rules, controls, multiplayer, export presets) are not imported: this project keeps its own.`);

  const count = newLevels.length + newEpisodes.length + newCampaigns.length + newSeqs.length + newDocs.length;
  return {
    preview: {
      from: src.name,
      maps: newLevels.map((l) => l.name),
      campaigns: newCampaigns.map((c) => c.name),
      episodes: newEpisodes.map((e) => e.name),
      story: { sequences: newSeqs.length, documents: newDocs.length, dialogues: newTalks.length, speakers: newSpeakers.length },
      assets: newAssets.map((a) => a.name),
      sameAssets: sameNames,
      settings,
      conflicts,
      unsupported,
      missing,
      notes,
      count,
    },
    levels: newLevels,
    episodes: newEpisodes,
    campaigns: newCampaigns,
    sequences: newSeqs,
    documents: newDocs,
    dialogues: newTalks,
    speakers: newSpeakers,
    assets: newAssets,
    files,
    enemies,
    weapons,
  };
}

/** The project with the plan's parts added after its own (nothing of its own changes). */
export function applyImport(project: Project, plan: ImportPlan): Project {
  const s = project.settings;
  return {
    ...project,
    levels: [...project.levels, ...plan.levels],
    episodes: [...project.episodes, ...plan.episodes],
    campaigns: [...project.campaigns, ...plan.campaigns],
    story: {
      ...project.story,
      sequences: [...project.story.sequences, ...plan.sequences],
      documents: [...project.story.documents, ...plan.documents],
      speakers: [...project.story.speakers, ...plan.speakers],
      dialogues: [...project.story.dialogues, ...plan.dialogues],
    },
    assets: [...project.assets, ...plan.assets],
    settings:
      Object.keys(plan.enemies).length || Object.keys(plan.weapons).length
        ? { ...s, enemies: { ...s.enemies, ...plan.enemies }, weapons: { ...s.weapons, ...plan.weapons } }
        : s,
  };
}

/** One line about an import, e.g. "3 maps, 1 campaign, 2 episodes and 4 pictures and sounds". */
export function importSummary(p: ImportPreview): string {
  const parts = [
    p.maps.length && plural(p.maps.length, 'map'),
    p.campaigns.length && plural(p.campaigns.length, 'campaign'),
    p.episodes.length && plural(p.episodes.length, 'episode'),
    p.story.sequences + p.story.documents + p.story.dialogues && plural(p.story.sequences + p.story.documents + p.story.dialogues, 'story item'),
    p.assets.length && plural(p.assets.length, 'picture or sound', 'pictures and sounds'),
  ].filter((x): x is string => !!x);
  if (!parts.length) return 'nothing';
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/** Objects of kinds this version does not know, in a project file as it was written (before it was read). */
export function unknownContent(raw: unknown, isKnownThing: (type: unknown) => boolean): string[] {
  const out: string[] = [];
  const obj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  if (!obj(raw) || !Array.isArray(raw.levels)) return out;
  for (const l of raw.levels) {
    if (!obj(l)) continue;
    const floors = Array.isArray(l.floors) ? l.floors : [{ things: l.things }];
    const kinds = new Map<string, number>();
    for (const f of floors)
      if (obj(f) && Array.isArray(f.things))
        for (const t of f.things) if (obj(t) && !isKnownThing(t.type)) kinds.set(String(t.type), (kinds.get(String(t.type)) ?? 0) + 1);
    if (kinds.size) {
      const n = [...kinds.values()].reduce((a, b) => a + b, 0);
      out.push(
        `"${typeof l.name === 'string' ? l.name : 'A map'}" has ${plural(n, 'object')} of a kind this version of Simple FPS Maker - Retro does not know (${[...kinds.keys()].slice(0, 4).join(', ')}), probably made with a newer version: ${n === 1 ? 'it is' : 'they are'} left out.`,
      );
    }
  }
  return out;
}
