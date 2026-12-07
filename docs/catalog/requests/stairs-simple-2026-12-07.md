# Stairs made simple (owner request, 2026-12-07)

Owner's words: "the process for something as easy as building stairs seems relatively difficult and if i right click to remove the stair it removes the entire floor. keep things simple but make the layout not broken but similar to doom mapping or easy fps editor. once you fix the campaign thing it should be easy to transverse levels and such"

## What it means
- **Building stairs must be one obvious action, with no settings needed.** Choose Stairs, drag from where you stand to where you want to get to, and let go.
  - The stairs fit themselves: they meet the room or the floor above at the far end.
  - Before letting go, a plain preview says what you'll get, for example "8 steps up to the room above".
  - If it can't work, it says how to fix it, for example "drag 2 cells further".
  - The current choices (Up / Down / To floor above, step height, width) become optional extras, not things you must set first.
- **Removing stairs removes only the stairs,** never the floor under them, the room or a storey. Right-click a stair, choose "Remove stairs", and it goes back to plain walkable floor at the height of the room it starts from. The right-click eraser on stairs does the same. One undo brings the stairs back.
- **The layout is never broken.** Stairs always:
  - have walls along the open sides where needed;
  - have enough headroom;
  - land flush with the floor they reach;
  - can be walked up and down in play, and climbed by enemies;
  - reach the floor above through a real opening.
- **The feel is like Doom mapping or Easy FPS Editor:** simple, grid-based, direct. Click and drag to make things, right-click to take that one thing away.
- **Moving between maps and episodes** in a campaign must be easy and reliable (the campaign fix, STY-30/31).

## Added by the owner, same day
"when building a level you should have a highlighted thing that shows whats below and to be able to right click where the stairs are stacked and remove them if need be"
- **See the floor below:** while you work on an upper storey, a clear tinted outline shows the floor below, with its stairs highlighted and labelled ("stairs up from floor 1"). A "Show floor below" switch is on by default.
- **Remove stacked stairs:** right-click wherever stairs are, on this floor or coming up from the floor below, and choose "Remove stairs (this floor)" or "Remove stairs (from floor 1)". Removing stairs that came up through an opening also closes that opening, or asks first. One undo brings everything back.
