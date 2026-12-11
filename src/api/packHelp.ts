/** Help for the game pack calls (src/api/packApi.ts), merged into HELP in help.ts. */
import type { HelpArg, HelpEntry } from './help';

const G = 'Map generator';
const opt = (name: string, type: string, about: string, def?: string): HelpArg =>
  def === undefined ? { name, type, about, optional: true } : { name, type, about, default: def };

const PACK_REPORT =
  '{ packId, title, campaignId, episodeIds, campaignMapIds, hordeMapIds, deathmatchMapIds, teamMapIds, music: { mapId: musicAssetId }, presets: { id, name }[], theme, modes, ok, summary, problems, leftOut }';

export const PACK_HELP: Record<string, HelpEntry> = {
  generatePack: {
    group: G,
    about:
      'Generate a whole game: a campaign with episodes, horde, deathmatch and team maps in one world, music, the title-screen modes and export presets (one undo step).',
    args: [
      {
        name: 'opts',
        type: '{ … }',
        default: '{}',
        about: 'The options (all optional).',
        fields: [
          opt('title', 'string', 'The game title: the campaign is named after it (a new project takes it as its game title).', "'My Game'"),
          opt('name', 'string', 'The same as title.'),
          opt('description', 'string', 'A line about the game.', "''"),
          opt('cover', 'string | null', "A picture asset id for the campaign's card and title screen.", 'null'),
          opt('seed', 'string', 'The same seed and options make the same pack.', "'PACK'"),
          opt(
            'theme',
            'string',
            "A theme: 'zombie', 'horror', 'military', 'scifi', 'fantasy', 'ancient', 'prehistoric', 'industrial', 'postapoc', 'urban', 'western', 'hell', 'wilderness', or 'random' (Random Everything).",
            "'zombie'",
          ),
          opt('theme2', 'string | null', "A second theme mixed into the campaign's world.", 'null'),
          opt(
            'themeMode',
            "'one' | 'matching' | 'random'",
            "One theme for everything; the campaign's places reused as horde and arena maps, each in its own look; or a random theme per horde and arena map.",
            "'one'",
          ),
          opt(
            'campaign',
            'boolean | { … }',
            "false: no campaign. Or { enabled, count (1-30), layout ('straightforward' | 'exploring' | 'complex'), checkpoints ('off' | 'few' | 'normal' | 'many', default 'normal'), difficulty, coop }. The campaign is gameplay only (no people, dialogue, notes or cutscenes): add your own story afterwards. story (true/false) is still accepted from older scripts and changes nothing.",
            '{ count: 5, layout: straightforward, coop: true }',
          ),
          opt('horde', 'integer | { … }', 'Horde maps (0-10), or { count, difficulty, waves }.', '2'),
          opt('arena', '{ … }', 'Short form: { count, team }: count deathmatch maps, and team maps (true: as many, or a number).'),
          opt('deathmatch', 'integer', 'Deathmatch maps, 0 to 10.', '2'),
          opt('team', 'integer', 'Team maps (red against blue), 0 to 10.', '0'),
          opt('size', "'small' | 'medium' | 'large'", 'How big every map is.', "'small'"),
          opt('hordeDifficulty', "'easy' | 'medium' | 'hard' | 'insane'", 'How hard the horde maps are.', "'medium'"),
          opt('hordeWaves', 'integer', "Waves to survive on a horde map (the game's Horde setting; 0: endless).", '10'),
          opt('music', 'boolean', 'Fitting music on every map.', 'true'),
          opt(
            'export',
            "'full' | 'demo' | 'selected'",
            "Export presets made: the full game and a demo always; 'selected' adds one with the maps in selected.",
            "'full'",
          ),
          opt('selected', 'string[]', "Map ids for the 'selected' preset (default: every map of the pack)."),
          opt(
            'checkpointRespawn',
            "'normal' | 'persistent'",
            "With a campaign: how a player comes back at a checkpoint after dying, for the whole game: 'normal' (Normal Checkpoints) or 'persistent' (Persistent World Respawn: defeated enemies, opened doors, collected items and completed objectives stay so). Left out: the game's setting stays as it is. Co-op always keeps the world.",
          ),
        ],
      },
    ],
    returns: `${PACK_REPORT} (null when it cannot or a check fails: sfm.lastError() says why)`,
    example:
      "sfm.generatePack({ title: 'Dead Harbour', theme: 'zombie', themeMode: 'matching', campaign: { count: 5 }, horde: { count: 2 }, arena: { count: 2, team: true } })",
    notes:
      "Every map is checked (finishable, starts and entries in reach, music there) and the pack as a whole (campaign order, title-screen menus, the full export). Horde and arena maps are standalone maps with their own types. A new project's blank Map 1 makes way. Nothing is added when a check fails, when a campaign map cannot be made to pass, or when nothing is chosen (campaign off and no other maps). The same choices again make a new pack with its own campaign. It can take a few seconds per map.",
    fails: 'null',
  },
  packs: {
    group: G,
    about:
      'The game packs in the project (made with Generate game pack), newest last. ok and problems are as of now: a map deleted since makes ok false and is named ("Campaign map 2 of 2 was deleted from the project.").',
    args: [],
    returns: `${PACK_REPORT}[]`,
    example: 'sfm.packs().map((p) => p.summary)',
    fails: 'null',
  },
  checkPack: {
    group: G,
    about: 'Check a game pack again as it is now: every map and the pack as a whole. Changes nothing.',
    args: [{ name: 'packId', type: 'string', about: 'The pack, from sfm.packs().' }],
    returns: '{ ok, summary, problems: string[], maps: { levelId, name, mode, ok, problems }[] } (null when there is no such pack)',
    example: 'sfm.checkPack(sfm.packs()[0].packId).summary',
    fails: 'null',
  },
};
