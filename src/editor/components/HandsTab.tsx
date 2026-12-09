/**
 * Game settings → Hands: the player's hands in first person. Skin (people of every
 * skin tone, machines, creatures, or any colour), gloves, sleeves, size on screen and
 * left-handed, with a preview of the weapons as players will see them.
 */
import { RotateCcw } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { WEAPON_FRAMES } from '../../assets/builtin';
import {
  DEFAULT_HANDS,
  GLOVES,
  HAND_FINISHES,
  HAND_MOVE_LIMITS,
  HAND_SIZE_LIMITS,
  HAND_SWAY_LIMITS,
  SKINS,
  SLEEVES,
  handColors,
  paintHands,
  ramp,
  rgbToHex,
  skinOf,
  type HandFinish,
  type HandLook,
  type HandSettings,
  type RGB,
} from '../../project/hands';
import type { GameSettings } from '../../project/types';
import { loadImage } from '../../runtime/textures';
import { store } from '../store';
import { Segmented, Toggle } from './controls';
import { NumBox } from './GameSettingsDialog';

const GROUPS: { id: HandLook['group']; name: string }[] = [
  { id: 'people', name: 'People' },
  { id: 'machines', name: 'Machines' },
  { id: 'creatures', name: 'Creatures' },
];
const FINISH_NAMES: Record<HandFinish, string> = { skin: 'Skin', metal: 'Metal', matte: 'Matte' };
/** Weapons shown in the preview (the first frame each has). */
const PREVIEW: [string, string][] = [
  ['pistol', 'idle'],
  ['shotgun', 'idle'],
  ['rifle', 'idle'],
  ['longbow', 'draw2'],
];

/** A swatch's look: the colour lit from one side, so metal and skin read differently. */
function swatchCss(color: RGB, finish: HandFinish): string {
  const [lo, mid, hi] = ramp(color, finish);
  return `linear-gradient(135deg, ${rgbToHex(hi)} 0%, ${rgbToHex(mid)} 45%, ${rgbToHex(lo)} 100%)`;
}

export function HandsTab({ settings }: { settings: GameSettings }) {
  const h = settings.hands;
  const update = (label: string, patch: Partial<HandSettings>) => store.updateGameSettings(label, (s) => ({ ...s, hands: { ...s.hands, ...patch } }));
  const own = h.skin.startsWith('#');
  const ownSleeve = h.sleeve.startsWith('#');
  const skin = skinOf(h);
  return (
    <div className="gs-body" data-testid="gs-hands">
      <p className="muted">
        How the player's hands look in first person, holding every weapon. Pick a skin for a person, a machine or a creature, or any colour of your own; add
        gloves and choose the sleeves.
      </p>
      <p className="muted">In multiplayer deathmatch and team games, sleeves take your player or team colour.</p>
      <HandsPreview hands={h} />

      <h4 className="gs-sub">Skin</h4>
      {GROUPS.map((g) => (
        <div key={g.id} className="hands-row">
          <span className="hands-row-name">{g.name}</span>
          <span className="swatch-row" data-testid={`gs-hands-skins-${g.id}`}>
            {SKINS.filter((s) => s.group === g.id).map((s) => (
              <button
                key={s.id}
                className={`swatch${h.skin === s.id ? ' on' : ''}`}
                style={{ background: swatchCss(s.color, s.finish) }}
                data-tip={s.name}
                aria-label={s.name}
                aria-pressed={h.skin === s.id}
                data-testid={`gs-hands-skin-${s.id}`}
                onClick={() => update(`Hands: ${s.name.toLowerCase()} skin`, { skin: s.id })}
              />
            ))}
          </span>
        </div>
      ))}
      <div className="hands-row">
        <span className="hands-row-name">Own colour</span>
        <input
          type="color"
          value={rgbToHex(skin.color)}
          aria-label="Own skin colour"
          data-testid="gs-hands-skin-color"
          onChange={(e) => update('Hands: own skin colour', { skin: e.target.value.toLowerCase(), finish: own ? h.finish : skin.finish })}
        />
        {own && (
          <Segmented<HandFinish>
            value={h.finish}
            testId="gs-hands-finish"
            options={HAND_FINISHES.map((f) => ({ value: f, label: FINISH_NAMES[f] }))}
            onChange={(finish) => update('Hands: shading', { finish })}
          />
        )}
      </div>

      <h4 className="gs-sub">Gloves</h4>
      <span className="swatch-row hands-choices" data-testid="gs-hands-gloves">
        {GLOVES.map((g) => (
          <button
            key={g.id}
            className={`hands-choice${h.gloves === g.id ? ' on' : ''}`}
            aria-pressed={h.gloves === g.id}
            data-testid={`gs-hands-glove-${g.id}`}
            onClick={() => update(`Hands: ${g.name.toLowerCase()}`, { gloves: g.id })}
          >
            <span className="swatch" style={{ background: g.id === 'none' ? swatchCss(skin.color, skin.finish) : swatchCss(g.color, g.finish) }} />
            {g.name}
          </button>
        ))}
      </span>

      <h4 className="gs-sub">Sleeves</h4>
      <div className="hands-row">
        <span className="swatch-row" data-testid="gs-hands-sleeves">
          {SLEEVES.map((s) => (
            <button
              key={s.id}
              className={`swatch${h.sleeve === s.id ? ' on' : ''}`}
              style={{ background: s.id === 'bare' ? swatchCss(skin.color, skin.finish) : swatchCss(s.color, s.finish) }}
              data-tip={s.name}
              aria-label={s.name}
              aria-pressed={h.sleeve === s.id}
              data-testid={`gs-hands-sleeve-${s.id}`}
              onClick={() => update(`Hands: ${s.name.toLowerCase()} sleeves`, { sleeve: s.id })}
            />
          ))}
        </span>
        <input
          type="color"
          value={ownSleeve ? h.sleeve : rgbToHex((SLEEVES.find((s) => s.id === h.sleeve) ?? SLEEVES[0]).color)}
          aria-label="Own sleeve colour"
          data-testid="gs-hands-sleeve-color"
          onChange={(e) => update('Hands: own sleeve colour', { sleeve: e.target.value.toLowerCase() })}
        />
      </div>

      <h4 className="gs-sub">On screen</h4>
      <div className="gs-grid">
        <label className="gs-field">
          <span>Size</span>
          <NumBox
            value={h.size}
            min={HAND_SIZE_LIMITS[0]}
            max={HAND_SIZE_LIMITS[1]}
            step={5}
            suffix="%"
            testId="gs-hands-size"
            onChange={(size) => update('Hands: size', { size })}
          />
        </label>
        <label className="gs-field" data-tip="Move the weapon and hands right (more) or left (less than 0).">
          <span>Across</span>
          <NumBox
            value={h.x}
            min={HAND_MOVE_LIMITS[0]}
            max={HAND_MOVE_LIMITS[1]}
            step={4}
            testId="gs-hands-x"
            onChange={(x) => update('Hands: move across', { x })}
          />
        </label>
        <label className="gs-field" data-tip="Move the weapon and hands down (more) or up (less than 0).">
          <span>Down</span>
          <NumBox
            value={h.y}
            min={HAND_MOVE_LIMITS[0]}
            max={HAND_MOVE_LIMITS[1]}
            step={4}
            testId="gs-hands-y"
            onChange={(y) => update('Hands: move down', { y })}
          />
        </label>
        <label className="gs-field" data-tip="How much the hands sway when walking and breathing. 0: steady.">
          <span>Sway</span>
          <NumBox
            value={h.sway}
            min={HAND_SWAY_LIMITS[0]}
            max={HAND_SWAY_LIMITS[1]}
            step={10}
            suffix="%"
            testId="gs-hands-sway"
            onChange={(sway) => update('Hands: sway', { sway })}
          />
        </label>
      </div>
      <div className="gs-toggles">
        <Toggle checked={h.left} onChange={(left) => update(`Left-handed: ${left ? 'on' : 'off'}`, { left })} label="Left-handed" testId="gs-hands-left" />
      </div>
      <p className="muted">
        Size changes how big the weapon and hands are on screen (100%: as drawn). Across and Down move them (0: where they are drawn). Sway is how much they
        move with walking and breathing. Left-handed holds every weapon the other way round.
      </p>
      <button className="mini-btn" data-testid="gs-hands-reset" onClick={() => update('Reset hands', structuredClone(DEFAULT_HANDS))}>
        <RotateCcw size={13} /> Reset
      </button>
    </div>
  );
}

/** The preview: a few weapons with the hands coloured as they will be in the game. */
function HandsPreview({ hands }: { hands: HandSettings }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const key = JSON.stringify(hands);
  useEffect(() => {
    let live = true;
    const canvas = ref.current;
    if (!canvas) return;
    const colors = handColors(hands);
    const frames = PREVIEW.map(([w, f]) => WEAPON_FRAMES[w]?.[f]).filter((f) => !!f);
    Promise.all(frames.map((f) => loadImage(f.url))).then((imgs) => {
      if (!live) return;
      const g = canvas.getContext('2d');
      if (!g) return;
      const cellW = canvas.width / frames.length;
      g.fillStyle = '#20242b';
      g.fillRect(0, 0, canvas.width, canvas.height);
      imgs.forEach((img, i) => {
        if (!img) return;
        const c = document.createElement('canvas');
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        const cg = c.getContext('2d', { willReadFrequently: true })!;
        cg.drawImage(img, 0, 0);
        const data = cg.getImageData(0, 0, c.width, c.height);
        paintHands(data.data, colors);
        cg.putImageData(data, 0, 0);
        const k = Math.min((cellW - 8) / c.width, (canvas.height - 8) / c.height);
        const w = c.width * k;
        const hgt = c.height * k;
        g.save();
        g.imageSmoothingEnabled = false;
        const x = i * cellW + (cellW - w) / 2;
        const y = canvas.height - hgt;
        if (hands.left) {
          g.translate(x + w, y);
          g.scale(-1, 1);
          g.drawImage(c, 0, 0, w, hgt);
        } else g.drawImage(c, x, y, w, hgt);
        g.restore();
      });
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return <canvas ref={ref} className="hands-preview" width={720} height={150} data-testid="gs-hands-preview" />;
}
