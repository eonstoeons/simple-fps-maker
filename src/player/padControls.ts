/**
 * What each controller button does, in plain words: shown in the controller box, split-screen's setup and pause menu,
 * and the manual. Xbox names first, PlayStation names in brackets. The game's own reading of the buttons is in
 * gamepad.ts (play), padNav.ts (menus) and SplitScreen.tsx (joining and the shared pause menu); building with a
 * controller in the editor lists its own (src/editor/coop).
 */
import { BUTTON_NAMES, buttonsFor, DEFAULT_BUTTONS, type PadAction } from './gamepad';

export interface PadControl {
  /** The button or stick ("RT [R2]"). */
  button: string;
  /** What it does. */
  does: string;
}

/** Playing (on your own, or each player on their part of a split screen). */
export const PAD_GAME_CONTROLS: readonly PadControl[] = [
  { button: 'Left stick', does: 'Move (click it to run)' },
  { button: 'Right stick', does: 'Look around' },
  { button: 'RT [R2]', does: 'Fire (hold a bow to draw it)' },
  { button: 'LT [L2]', does: 'Aim down the sights (when the game has aiming)' },
  { button: 'A [Cross]', does: 'Jump (in deep water: swim up)' },
  { button: 'X [Square]', does: 'Use: doors, switches, people, revive a team-mate' },
  { button: 'B [Circle] or D-pad down', does: 'Reload' },
  { button: 'Y [Triangle], RB [R1] or D-pad right', does: 'Next weapon' },
  { button: 'LB [L1] or D-pad left', does: 'Previous weapon' },
  { button: 'D-pad up', does: 'Flashlight' },
  { button: 'Right stick click [R3]', does: 'In deep water: swim down' },
  { button: 'Start [Options]', does: 'Pause (split-screen: pauses everyone)' },
  { button: 'View / Back [Share]', does: 'Scores in multiplayer, the map on your own' },
];

/** What each action does, for the list with the player's own buttons. */
const ACTION_DOES: Readonly<Record<PadAction, string>> = {
  fire: 'Fire (hold a bow to draw it)',
  aim: 'Aim down the sights (when the game has aiming)',
  jump: 'Jump (in deep water: swim up)',
  use: 'Use: doors, switches, people, revive a team-mate',
  reload: 'Reload',
  next: 'Next weapon',
  prev: 'Previous weapon',
  light: 'Flashlight',
};

/** The playing list with the player's own buttons (Options → More controller settings); the standard buttons give PAD_GAME_CONTROLS. */
export function padGameControls(buttons: Record<PadAction, number>): readonly PadControl[] {
  if ((Object.keys(DEFAULT_BUTTONS) as PadAction[]).every((a) => buttons[a] === DEFAULT_BUTTONS[a])) return PAD_GAME_CONTROLS;
  const order: PadAction[] = ['fire', 'aim', 'jump', 'use', 'reload', 'next', 'prev', 'light'];
  return [
    PAD_GAME_CONTROLS[0],
    PAD_GAME_CONTROLS[1],
    ...order.map((a) => ({ button: buttonsFor(buttons, a).map((b) => BUTTON_NAMES[b]).join(' or '), does: ACTION_DOES[a] })),
    ...PAD_GAME_CONTROLS.slice(-3),
  ];
}

/** Split-screen's setup screen. */
export const PAD_JOIN_CONTROLS: readonly PadControl[] = [
  { button: 'A [Cross]', does: 'Join (on a controller that is not playing yet)' },
  { button: 'B [Circle]', does: 'Leave (your own seat)' },
  { button: 'D-pad left / right', does: 'Change your colour' },
  { button: 'Y [Triangle]', does: 'Next game mode' },
  { button: 'X [Square]', does: 'Next map' },
  { button: 'Start [Options]', does: 'Start the game' },
];

/** Split-screen's shared pause menu. */
export const PAD_PAUSE_CONTROLS: readonly PadControl[] = [
  { button: 'D-pad or left stick', does: 'Choose' },
  { button: 'A [Cross]', does: 'Press' },
  { button: 'B [Circle] or Start', does: 'Back to the game' },
];
