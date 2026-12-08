import { AppWindow, BrickWall, Eraser, Hand, MousePointer2, PaintBucket, Pipette, DoorOpen, PackagePlus } from 'lucide-react';
import type { ReactNode } from 'react';
import { store, useEditor } from '../store';
import { TOOLS } from '../tools';
import type { ToolId } from '../types';
import { CeilingIcon, CorridorIcon, ExitIcon, FloorIcon, RoomIcon, StairsIcon, StartIcon } from './icons';
import { CheckpointPic } from './CheckpointPic';

/**
 * CKGEN (the owner: "add a checkpoint … near player spawns and exits"): a Checkpoint button beside Player Start. It is
 * the Place Object tool with Checkpoint chosen (as the K key), shown on the strip so it can be found.
 */
export const CHECKPOINT_TOOL_HINT =
  'Click open floor on the way to the exit to put a checkpoint there. Walking past it saves the game; after dying, the player comes back to the furthest one reached, facing the way its arrow points. Numbered 1, 2, 3… in the order the player reaches them, kept up to date as you edit the map; type a number in Properties to set it yourself.';

function CheckpointToolButton() {
  const on = useEditor((s) => s.tool === 'thing' && s.brush.thing === 'checkpoint');
  return (
    <button
      className={`tool-btn${on ? ' on' : ''}`}
      aria-pressed={on}
      aria-label="Checkpoint"
      data-testid="tool-checkpoint"
      data-tip={`Checkpoint: ${CHECKPOINT_TOOL_HINT}`}
      data-tip-side="right"
      data-key="K"
      onClick={() => {
        store.setBrush({ thing: 'checkpoint' });
        store.setTool('thing');
      }}
    >
      <CheckpointPic size={20} />
    </button>
  );
}

const ICONS: Record<ToolId, ReactNode> = {
  select: <MousePointer2 size={18} />,
  hand: <Hand size={18} />,
  room: <RoomIcon />,
  corridor: <CorridorIcon />,
  stairs: <StairsIcon />,
  door: <DoorOpen size={18} />,
  window: <AppWindow size={18} />,
  wall: <BrickWall size={18} />,
  floor: <FloorIcon />,
  ceiling: <CeilingIcon />,
  fill: <PaintBucket size={18} />,
  erase: <Eraser size={18} />,
  start: <StartIcon />,
  exit: <ExitIcon />,
  thing: <PackagePlus size={18} />,
  pick: <Pipette size={18} />,
};

/** Tools grouped by what they are for. */
const GROUPS: ToolId[][] = [
  ['select', 'hand'],
  ['room', 'corridor', 'stairs', 'door', 'window'],
  ['wall', 'floor', 'ceiling', 'fill', 'erase'],
  ['start', 'exit', 'thing', 'pick'],
];

export function ToolStrip() {
  const tool = useEditor((s) => s.tool);
  return (
    <nav className="tool-strip" aria-label="Map tools" data-testid="tool-strip">
      {GROUPS.map((g, gi) => (
        <div className="tool-group" key={gi}>
          {g.map((id) => {
            const t = TOOLS.find((x) => x.id === id)!;
            const on = tool === id;
            const button = (
              <button
                key={id}
                className={`tool-btn${on ? ' on' : ''}`}
                aria-pressed={on}
                aria-label={t.name}
                data-tool={id}
                data-tip={`${t.name}: ${t.hint}`}
                data-tip-side="right"
                data-key={t.key}
                onClick={() => store.setTool(id)}
              >
                {ICONS[id]}
              </button>
            );
            return id === 'start' ? [button, <CheckpointToolButton key="checkpoint" />] : button;
          })}
        </div>
      ))}
    </nav>
  );
}
