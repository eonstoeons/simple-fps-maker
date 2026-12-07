# Acceptance test log: THE SIGNAL BELOW

The brief: [docs/catalog/requests/acceptance-signal-below-2026-12-07.md](../../catalog/requests/acceptance-signal-below-2026-12-07.md).
Format: Part 16 of the brief. Severities are the brief's; tests/BUGS.md maps them to tests/BAR.md
(USABILITY counts as LOW there unless it blocks a beginner).

**Phase A** (this log, 2026-12-07): the asset inventory, the project and campaign, all of Mission 01, and its playtest.
Phase B (another tester): Missions 02 and 03, the whole campaign play-through, the export.

## How it was tested

- Everything was built through the visible editor with Playwright (mouse clicks, drags, key presses, typing) in
  headless Chrome, 1600 × 940. The specs are in `tests/acceptance/signal-below/`, run with
  `playwright.acceptance.config.ts`.
- The only `window.sfm` calls are read-only: `sfm.getView()` to aim the mouse at a map cell, and `getCell`,
  `getLevel`, `getProject`, `things`, `problems` and `play.state` to check what happened. Each entry says when it used one.
- Nothing in `src/` was changed. Many builders were changing `src/` during this test, so each entry names the
  build it ran on.

### Builds

| build | made | from | served at |
|---|---|---|---|
| A | 2026-12-07 01:32 (local time) | the working tree at that moment (git f36f727 plus uncommitted builder changes, incl. STY-30's "Play this map only" and STY-31's "Go to another episode or map" action) | `.agents/acceptance/dist`, http://localhost:5267 |

## Result marks

tested manually = done by UI automation (clicks and keys) and seen to work · tested automatically = a check in a spec ·
verified by reading source · not tested · failed · blocked.

---

## Entries

### T-1 · 01:40 · all missions · Part 3, the asset inventory · build A
- **Action:** opened every library tab by clicking it, typed searches into each search box, opened Game settings → Sounds and the Music window (`00-inventory.spec.ts`).
- **Expected:** the library shows what exists, with counts. **Actual:** as expected. Counts and names are in [ASSET_INVENTORY.md](ASSET_INVENTORY.md).
- **Result:** tested manually. No console errors. Shots: `shots/inv-*.png`.

### T-2 · 01:42 · campaign · Part 4, the project, three missions and the campaign · build A
- **Action:** Home → New project "THE SIGNAL BELOW" (Empty) → Save; Maps tab → double-click → rename "M01 THE ARRIVAL"; Add map ×2 ("M02 CONTAINMENT", "M03 THE SOURCE", Empty); Episodes tab → New episode ×3, named "MISSION 01 — THE ARRIVAL" etc., each with only its own map; New campaign "THE SIGNAL BELOW" with the three episodes in order; every "What the player keeps" switch on; Save; Backup (`01-campaign.spec.ts`).
- **Expected:** 3 maps, 3 episodes with one map each, 1 campaign. **Actual:** as expected (read-only check: `sfm.getProject()`). Shots: `shots/p4-*.png`.
- **Result:** tested manually; passed. Backup: `.agents/acceptance/signal-below-01-campaign.sfm`. Bug found on the way: ACC-1.

### ACC-1 · 01:42 · campaign · Episodes tab → New episode · MEDIUM · build A
- **Action:** with three maps in the project, Episodes & campaigns → **New episode**.
- **Expected:** a new, empty episode (or one that asks which maps), so that "MISSION 01" holds only Mission 01's map.
- **Actual:** the first new episode silently takes **every** map in the project (M01, M02 and M03). Nothing says so. Left as it is, the campaign would play M02 and M03 inside Mission 01, then again in Missions 02 and 03 (the STY-38 trap).
- **Repro:** new project → Add map twice → Episodes tab → New episode → the episode window lists 3 maps (`shots/p4-04-episode-1.png` shows it after the two were taken out by hand; the run log records the 3 it listed).
- **Workaround:** press × ("Take out") on each other map. **Console error:** none.
- **Likely cause:** `CampaignDialogs.tsx` ~206: `episodes.length === 0 ? levels.map((l) => l.id) : []`. Same root as STY-38 (no warning for a map in two episodes).
- **Fixed?** No (not this tester's job). **Retest:** `01-campaign.spec.ts` records which maps the first New episode lists.
