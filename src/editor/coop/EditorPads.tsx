/**
 * Game controllers in the editor (always there while the editor is open): the "Controller detected" box when one shows
 * up (build with it, build together, or play this map in split-screen), the controller menu of building with one in
 * the 3D view (padView.ts), and Build together (BuildTogether.tsx). A playtest shows its own box over this one.
 */
import { useEffect } from 'react';
import { Box, Gamepad2, Users } from 'lucide-react';
import { ControllerPrompt, PadControlList, type PromptChoice } from '../../player/ControllerPrompt';
import { takeChosenPad, usePadPrompt } from '../../player/padPrompt';
import { testSplitScreen } from '../playModes';
import { useEditor } from '../store';
import { BuildTogether } from './BuildTogether';
import { PadCursor } from './PadCursor';
import { PAD_BUILD_CONTROLS } from './padBuildControls';
import { buildWithController, choosePadMenu, closePadMenu, padMenuItems, padViewLinks, usePadView } from './padView';
import { startTogether } from './session';
import { useTogetherOn } from './togetherState';
import './coop.css';

const CHOICES: PromptChoice[] = [
  {
    id: 'build',
    button: 'A',
    label: 'Build with this controller',
    note: 'Fly round the 3D view and build there, with the keyboard and mouse still working. The D-pad brings up a cursor for the menus and windows, with an on-screen keyboard for typing.',
    icon: <Box size={15} />,
  },
  {
    id: 'together',
    button: 'X',
    label: 'Split-screen: build together',
    note: '2 to 4 people build this map at once: keyboard and mouse plus controllers.',
    icon: <Users size={15} />,
  },
  {
    id: 'play',
    button: 'Y',
    label: 'Split-screen: play this map',
    note: 'Up to 4 players on this computer, in co-op or against each other.',
    icon: <Gamepad2 size={15} />,
  },
];

export function EditorPads() {
  const together = useTogetherOn();
  const pad = usePadPrompt(!together);
  const level = useEditor((s) => s.levelId);
  useEffect(() => {
    padViewLinks.together = () => startTogether();
    return () => {
      padViewLinks.together = null;
    };
  }, []);
  const choose = (id: string) => {
    const chosen = takeChosenPad() ?? pad;
    if (id === 'build') buildWithController();
    else if (id === 'together') startTogether({ pad: chosen ? { index: chosen.index, id: chosen.id } : null });
    else if (id === 'play' && level) void testSplitScreen({ levelId: level });
  };
  return (
    <>
      <BuildTogether />
      {!together && <PadMenu />}
      {/* PADC: the controller's cursor and on-screen keyboard, anywhere in the editor. */}
      <PadCursor />
      {pad && !together && (
        <ControllerPrompt
          pad={pad}
          question="How do you want to use it?"
          choices={CHOICES.map((c) => (c.id !== 'build' && !level ? { ...c, blocked: 'Open a map first.' } : c))}
          controls={PAD_BUILD_CONTROLS}
          onChoose={choose}
        />
      )}
    </>
  );
}

/** Building with a controller in the 3D view: its menu (Start). */
function PadMenu() {
  const ui = usePadView();
  useEditor((s) => s.tool);
  if (!ui.menu) return null;
  const items = padMenuItems();
  return (
    <div className="coop-padmenu-wrap" data-testid="pad-build-menu" onPointerDown={(e) => e.target === e.currentTarget && closePadMenu()}>
      <div className="coop-menu coop-padmenu" role="menu" aria-label="Controller menu">
        <h3>
          <Gamepad2 size={16} /> Controller menu
        </h3>
        {ui.menu.help ? (
          <div className="coop-help">
            <PadControlList controls={PAD_BUILD_CONTROLS} testid="pad-build-help" />
            <button className="coop-item" onClick={() => choosePadMenu('help')}>
              Back to the menu
            </button>
          </div>
        ) : (
          items.map((it, i) => (
            <button
              key={it.id}
              role="menuitem"
              className={`coop-item${i === ui.menu!.index ? ' on' : ''}`}
              data-testid={`pad-item-${it.id}`}
              onClick={() => choosePadMenu(it.id)}
            >
              <span>{it.label}</span>
              {it.keys && <kbd>{it.keys}</kbd>}
            </button>
          ))
        )}
      </div>
    </div>
  );
}
