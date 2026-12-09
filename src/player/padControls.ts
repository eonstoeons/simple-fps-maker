/**
 * What each controller button does, in plain words: shown in the controller box, split-screen's setup and pause menu,
 * and the manual. Xbox names first, PlayStation names in brackets. The game's own reading of the buttons is in
 * gamepad.ts (play), padNav.ts (menus) and SplitScreen.tsx (joining and the shared pause menu); building with a
 * controller in the editor lists its own (src/editor/coop).
 */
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
