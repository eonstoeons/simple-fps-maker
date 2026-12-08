/**
 * PROG: the real game, run with no screen, for the bot (bot.ts). The game's own Game class (runtime/game.ts) with a
 * renderer that draws nothing: every rule (walking and collision, doors and their timers, keys, switches, lifts,
 * teleporters, the exit, enemies, story events) is the game's own code. Only drawing and sound are left out.
 */
import { Game, type GameOptions } from '../../runtime/game';
import type { Level } from '../types';

/** A renderer that draws nothing and says it has no pictures. */
function nullRenderer(): unknown {
  const fn = () => 0;
  return new Proxy(
    {},
    {
      get(_t, prop) {
        if (prop === 'lost') return false;
        if (prop === 'quads') return 0;
        if (prop === 'preset') return 'dos';
        if (prop === 'then') return undefined;
        return fn;
      },
    },
  );
}

/** A canvas stand-in (the game only hands it to the renderer). */
const nullCanvas = {} as HTMLCanvasElement;

/** Make a game for one map with no screen. */
export function headlessGame(level: Level, options: Partial<GameOptions> = {}): Game {
  const G = Game as unknown as new (canvas: HTMLCanvasElement, level: Level, renderer: unknown, options: GameOptions) => Game;
  return new G(nullCanvas, level, nullRenderer(), { preset: 'dos', rain: false, music: false, ...options } as GameOptions);
}
