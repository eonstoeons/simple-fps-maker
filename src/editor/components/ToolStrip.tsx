import { AppWindow, BrickWall, Eraser, Hand, MousePointer2, PaintBucket, Pipette, DoorOpen, PackagePlus } from 'lucide-react';
import type { ReactNode } from 'react';
import { store, useEditor } from '../store';
import { TOOLS } from '../tools';
import type { ToolId } from '../types';
import { CeilingIcon, CorridorIcon, ExitIcon, FloorIcon, RoomIcon, StairsIcon, StartIcon } from './icons';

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
            return (
              <button
                key={id}
                className={`tool-btn${tool === id ? ' on' : ''}`}
                aria-pressed={tool === id}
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
          })}
        </div>
      ))}
    </nav>
  );
}
