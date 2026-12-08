/**
 * The player's name and colour for multiplayer (spec 1 §6.8): chosen once, kept on this computer (localStorage),
 * changeable from the title screen and the multiplayer menus. Shared by every game made with Simple FPS Maker - Retro.
 */
import { cleanName } from '../net/lobby';
import { PLAYER_COLORS } from '../project/multiplayer';

const NAME_KEY = 'sfm.play.name';
const COLOR_KEY = 'sfm.play.color';

export interface Identity {
  name: string;
  /** Index into PLAYER_COLORS. */
  color: number;
}

export function savedIdentity(): Identity {
  try {
    const c = Number(localStorage.getItem(COLOR_KEY));
    return {
      name: localStorage.getItem(NAME_KEY) || 'Player',
      color: Number.isInteger(c) && c >= 0 && c < PLAYER_COLORS.length ? c : 0,
    };
  } catch {
    return { name: 'Player', color: 0 };
  }
}

export function saveIdentity(patch: Partial<Identity>): void {
  try {
    if (patch.name !== undefined) localStorage.setItem(NAME_KEY, cleanName(patch.name));
    if (patch.color !== undefined && Number.isInteger(patch.color) && patch.color >= 0 && patch.color < PLAYER_COLORS.length)
      localStorage.setItem(COLOR_KEY, String(patch.color));
  } catch {
    /* storage blocked: kept for this visit only */
  }
}

/** Colours for the bots: every colour but the player's, in order. */
export function botColors(player: number): number[] {
  return PLAYER_COLORS.map((_, i) => i).filter((i) => i !== player);
}
