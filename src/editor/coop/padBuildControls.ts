/**
 * Building with a controller in the editor's 3D view (on your own, or each player on their part of the screen when
 * building together): what each button does, in plain words. Shown in the controller box, the controller menu's
 * "Controller buttons" and Build together's setup. The reading of the buttons is padBuild.ts; it follows the game's
 * own layout (src/player/padControls.ts) where it can: the left stick moves, the right stick looks, the right
 * trigger does the main job, A goes up as jumping does, Start opens the menu.
 */
import type { PadControl } from '../../player/padControls';

/** Build together (each player on their part of the screen): the D-pad steps the tool and the item. */
export const PAD_TOGETHER_CONTROLS: readonly PadControl[] = [
  { button: 'Left stick', does: 'Fly around (click it [L3] to fly fast until you let go)' },
  { button: 'Right stick', does: 'Look around: the crosshair in the middle shows what you work on' },
  { button: 'RT [R2]', does: 'Use the tool at the crosshair. Hold it and move to drag (rooms, painting); let go to finish' },
  { button: 'LT [L2]', does: 'Erase what is at the crosshair (or delete the object you hold)' },
  { button: 'RB [R1] / LB [L1]', does: 'Fly up / fly down (hold)' },
  { button: 'A [Cross]', does: 'Pick up the object at the crosshair; press again to put it down' },
  { button: 'B [Circle]', does: 'Put it back / cancel (also stops a drag)' },
  { button: 'X [Square]', does: 'Copy the object at the crosshair (or the one you hold), then put the copy down' },
  { button: 'Y [Triangle]', does: 'Turn what you hold (or the next object) a step' },
  { button: 'D-pad left / right', does: 'Previous / next tool' },
  { button: 'D-pad up / down', does: 'Next / previous item for the tool (object, texture)' },
  { button: 'Right stick click [R3]', does: 'Snap to the grid on / off' },
  { button: 'View / Back [Share]', does: 'Undo (building together: undoes the last change, whoever made it)' },
  { button: 'View + A', does: 'Redo' },
  { button: 'View + Y', does: 'Build mode on / off' },
  { button: 'View + X', does: 'Play from here (building together: play this map together)' },
  { button: 'Start [Options]', does: 'Controller menu: all of these, the buttons, and Close' },
];

/**
 * Building on your own with a controller (PADC): as building together, but the D-pad brings up a cursor that works the
 * whole editor (tabs, menus, windows, and an on-screen keyboard in a text box: PadCursor.tsx); the tool and item steps
 * are View + D-pad.
 */
export const PAD_BUILD_CONTROLS: readonly PadControl[] = [
  ...PAD_TOGETHER_CONTROLS.filter((c) => !c.button.startsWith('D-pad') && !c.button.startsWith('Start')),
  { button: 'View + D-pad left / right', does: 'Previous / next tool' },
  { button: 'View + D-pad up / down', does: 'Next / previous item for the tool (object, texture)' },
  { button: 'D-pad', does: 'Show the cursor and move it (the left stick moves it faster): tabs, menus, buttons and windows anywhere in the editor' },
  { button: 'With the cursor: A / X', does: 'Click / right-click what it points at (A on a text box brings up the on-screen keyboard)' },
  { button: 'With the cursor: B', does: 'Back: closes the window or menu (as Esc)' },
  { button: 'With the cursor: right stick', does: 'Scroll what it points at' },
  { button: 'With the cursor: Y', does: 'Hide it and build at the crosshair again' },
  { button: 'On-screen keyboard', does: 'D-pad picks a key, A types it, X deletes, Y is a space, LB / RB move along the text, LT is Shift, B or Start is Done' },
  { button: 'Start [Options]', does: 'Controller menu: all of these, the buttons, and Close' },
];
