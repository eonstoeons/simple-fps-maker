/**
 * The playtest: the game shell (src/player) running full-screen over the
 * editor. Play starts on the current map; playing an episode or campaign
 * starts at its title screen. "Back to the editor" leaves.
 */
import { GameShell } from '../../player/GameShell';
import type { Level } from '../../project/types';
import { levelProblems } from '../problems';
import { store, useEditor } from '../store';

export { getActiveGame, requestDifficulty } from '../../player/active';
export type { GameState } from '../../runtime/game';
export type { ControlScheme } from '../../player/prefs';

/** Why a map cannot be played yet (its first error), or null. */
function notReady(level: Level): string | null {
  const err = levelProblems(level).find((p) => p.severity === 'error');
  return err ? err.message : null;
}

export function PlayView() {
  const play = useEditor((s) => s.play);
  if (!play) return null;
  return (
    <GameShell
      bundle={play.bundle}
      target={play.target}
      startLevel={play.fromTitle ? null : play.level.id}
      intros={play.intros}
      onExit={() => store.stopPlay()}
      notReady={notReady}
      getPackage={async () => (await store.packageBytes()).bytes}
      multiplayer={play.mp}
      split={play.split}
      campaignSelect={!!play.asGame}
      difficulty={play.difficulty}
    />
  );
}
