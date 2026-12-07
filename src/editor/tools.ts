/** Names, shortcuts and one-line hints for every map tool. */
import type { ToolId } from './types';

export interface ToolInfo {
  id: ToolId;
  name: string;
  key: string;
  hint: string;
}

export const TOOLS: readonly ToolInfo[] = [
  { id: 'select', name: 'Select', key: 'V', hint: 'Click or drag to select. Double-click a room to select all of it. Drag the player start to move it.' },
  {
    id: 'hand',
    name: 'Grab',
    key: 'M',
    hint: 'Drag the map to move around it. Anytime: hold Space and drag, drag with the middle mouse button, use the arrow keys or the scroll bars.',
  },
  { id: 'room', name: 'Room', key: 'R', hint: 'Drag a rectangle to build a room with walls. Rooms that overlap join together.' },
  { id: 'corridor', name: 'Corridor', key: 'H', hint: 'Drag from one room to another. The corridor cuts through walls to connect them.' },
  {
    id: 'stairs',
    name: 'Stairs',
    key: 'S',
    hint: 'Drag from where you are to where you want to get to, and let go: the stairs fit themselves to a room at another height or the floor above there. Right-click stairs to remove them.',
  },
  {
    id: 'door',
    name: 'Door',
    key: 'D',
    hint: 'Click a wall or a corridor gap to put a door there. Click an existing door to give it the chosen key and texture.',
  },
  { id: 'window', name: 'Window', key: 'W', hint: 'Click a wall between two open spaces to cut a window in it. Click a window again to fill it back in.' },
  { id: 'wall', name: 'Wall', key: 'B', hint: 'Click or drag to paint solid walls with the wall texture.' },
  { id: 'floor', name: 'Floor', key: 'F', hint: 'Click or drag to paint floor. On empty space it makes new open floor.' },
  { id: 'ceiling', name: 'Ceiling', key: 'C', hint: 'Click or drag to paint ceilings. The map shows ceilings while this tool is on.' },
  { id: 'fill', name: 'Fill', key: 'G', hint: 'Click to fill a connected area. Click empty space inside walls to make it floor.' },
  {
    id: 'erase',
    name: 'Eraser',
    key: 'E',
    hint: 'Click to take the top layer off a cell: objects, then a wall, door, window or lift, then stairs; bare floor last, to empty space. A drag begun on bare floor erases floor. Right-click erase (the eraser button under the map) lets the right mouse button erase with any tool.',
  },
  { id: 'start', name: 'Player Start', key: 'P', hint: 'Click where the player begins. Drag away from it to choose which way they face.' },
  {
    id: 'exit',
    name: 'Level Exit',
    key: 'X',
    hint: 'Click open floor where the map ends. When the player reaches it, the mission is complete and the game goes on to the next map or chapter, if there is one.',
  },
  {
    id: 'thing',
    name: 'Place Object',
    key: 'O',
    hint: 'Click open floor to place the chosen object. Choose one in the Enemies, Weapons, Objects or Decorations tab, or below. Switches and buttons go beside a wall.',
  },
  { id: 'pick', name: 'Pick Textures', key: 'I', hint: 'Click a cell to copy its textures into your brushes.' },
];

export const TOOL_BY_KEY = new Map(TOOLS.map((t) => [t.key.toLowerCase(), t.id]));

export function toolInfo(id: ToolId): ToolInfo {
  return TOOLS.find((t) => t.id === id)!;
}
