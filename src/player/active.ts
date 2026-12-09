/** The game running now, for the automation API and tests. */
import type { Difficulty } from '../project/types';
import type { Game } from '../runtime/game';

let activeGame: Game | null = null;
let difficultyHook: ((d: Difficulty) => void) | null = null;
let shellHook: ShellHooks | null = null;

export interface ShellHooks {
  /** What the shell shows now: 'title', 'sequence', 'card', 'play', 'episode-done', 'the-end'. */
  screen(): string;
  /** Close a story screen, document or artifact view (as if the player clicked on). */
  skipStory(): boolean;
  /** Where in the game the player is. */
  position(): { episode: number; level: number; levelId: string | null };
  /** Documents read so far (journal). */
  journal(): string[];
}

export function getActiveGame(): Game | null {
  return activeGame;
}

export function setActiveGame(g: Game | null): void {
  activeGame = g;
}

/** Switch the running game to another difficulty (for the automation API). */
export function requestDifficulty(d: Difficulty): boolean {
  if (!difficultyHook) return false;
  difficultyHook(d);
  return true;
}

export function setDifficultyHook(fn: ((d: Difficulty) => void) | null): void {
  difficultyHook = fn;
}

export function getShell(): ShellHooks | null {
  return shellHook;
}

export function setShell(h: ShellHooks | null): void {
  shellHook = h;
}

/** Split-screen: each player's game (player 0 is also the active game), for the automation API and tests. */
const splitGames = new Map<number, Game>();

export function setSplitGame(player: number, g: Game | null): void {
  if (g) splitGames.set(player, g);
  else splitGames.delete(player);
}

/** Split-screen's games by player (0 … 3), or an empty map when no split screen is on. */
export function getSplitGames(): ReadonlyMap<number, Game> {
  return splitGames;
}
