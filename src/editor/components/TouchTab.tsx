/** Game settings → Phone controls: whether the game has on-screen controls, and their starting layout. */
import { Smartphone } from 'lucide-react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { defaultTouchLayout, type TouchSettings } from '../../project/touch';
import type { GameSettings } from '../../project/types';
import { TouchLayoutEditor } from '../../player/TouchControls';
import { store } from '../store';
import { Segmented, Toggle } from './controls';

export function TouchTab({ settings }: { settings: GameSettings }) {
  const t = settings.touch;
  const [editing, setEditing] = useState(false);
  const update = (label: string, patch: Partial<TouchSettings>) => store.updateGameSettings(label, (s) => ({ ...s, touch: { ...s.touch, ...patch } }));
  const l = t.layout;
  return (
    <div className="gs-body" data-testid="gs-touch">
      <p className="muted">
        On-screen controls let people play your game on a phone or tablet: a stick to move, a side to drag for looking, and buttons to shoot, jump, use, reload
        and change weapons.
      </p>
      <div className="gs-row">
        <span className="gs-label">Show them</span>
        <Segmented<TouchSettings['mode']>
          value={t.mode}
          testId="gs-touch-mode"
          options={[
            { value: 'auto', label: 'On touch screens', tip: 'Phones and tablets get them; computers with a mouse do not.' },
            { value: 'on', label: 'Always' },
            { value: 'off', label: 'Never', tip: 'The game can only be played with a keyboard and mouse.' },
          ]}
          onChange={(v) => update('Change on-screen controls', { mode: v })}
        />
      </div>
      <Toggle
        checked={t.playerCanChange}
        testId="gs-touch-player"
        label="Players can turn them on or off and move them in the game's options"
        onChange={(v) => update('Change on-screen controls', { playerCanChange: v })}
      />
      <div className="touch-summary">
        <Smartphone size={18} />
        <span>
          Size {Math.round(l.size * 100)}% · see-through {Math.round(l.opacity * 100)}% · look speed {l.lookSpeed.toFixed(2)}× ·{' '}
          {l.leftHanded ? 'left-handed' : 'right-handed'}
          {l.autoFire ? ' · auto-fire' : ''}
          {l.aimAssist ? ' · aim help' : ''}
        </span>
      </div>
      <div className="btn-row">
        <button className="btn" data-testid="gs-touch-edit" onClick={() => setEditing(true)}>
          Arrange the controls…
        </button>
        <button className="btn" data-testid="gs-touch-reset" onClick={() => update('Reset on-screen controls', { layout: defaultTouchLayout() })}>
          Reset
        </button>
      </div>
      <p className="muted">Tip: press Play, then pause and switch on Touch controls to try them with the mouse.</p>
      {editing &&
        createPortal(
          <TouchLayoutEditor
            layout={l}
            title="Your game's on-screen controls"
            onChange={(layout) => update('Arrange on-screen controls', { layout })}
            onClose={() => setEditing(false)}
          />,
          document.body,
        )}
    </div>
  );
}
