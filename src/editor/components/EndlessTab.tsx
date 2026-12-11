/** Game settings → Endless: an Endless button on the title screen that plays generated maps one after another. */
import { allThemes } from '../../project/generator/catalog';
import { ENEMY_DENSITIES, ENEMY_DENSITY, RULES } from '../../project/generator/rules';
import { endlessOf } from '../../project/endlessSettings';
import type { EndlessSettings, GameSettings } from '../../project/types';
import { store } from '../store';
import { Segmented, Toggle } from './controls';
import { PowerGenField } from './PowerDuration';

export function EndlessTab({ settings }: { settings: GameSettings }) {
  const e = endlessOf(settings);
  const update = (label: string, patch: Partial<EndlessSettings>) => store.updateGameSettings(label, (s) => ({ ...s, endless: { ...endlessOf(s), ...patch } }));
  const themes = allThemes();
  return (
    <div className="gs-body" data-testid="gs-endless">
      <p className="muted">
        Endless mode adds an Endless button to the title screen. Players get one generated map after another, each made when the one before ends, harder as the
        run goes on. A run starts from a code, so it can be played again or shared. It works offline and in every exported game.
      </p>
      <Toggle
        checked={e.on}
        onChange={(on) => update(on ? 'Endless mode on' : 'Endless mode off', { on })}
        label="Add Endless mode to the title screen"
        testId="gs-endless-on"
      />
      {e.on && (
        <>
          <Toggle
            checked={e.randomMap}
            onChange={(randomMap) => update(randomMap ? 'Random map button on' : 'Random map button off', { randomMap })}
            label="Also a Random map button (one random map, then back)"
            testId="gs-endless-random"
          />
          <h4 className="gs-sub">Themes</h4>
          <p className="muted tiny">None ticked: any theme.</p>
          <div className="gen-locks" data-testid="gs-endless-themes">
            {themes.map((t) => (
              <label key={t.id} className="gen-lock">
                <input
                  type="checkbox"
                  checked={e.themes.includes(t.id)}
                  onChange={(ev) => update('Endless themes', { themes: ev.target.checked ? [...e.themes, t.id] : e.themes.filter((x) => x !== t.id) })}
                  data-testid={`gs-endless-theme-${t.id}`}
                />
                {t.name}
              </label>
            ))}
          </div>
          <h4 className="gs-sub">Starting size</h4>
          <Segmented
            value={e.size}
            options={(['small', 'medium', 'large', 'huge'] as const).map((s) => ({ value: s, label: RULES.sizes[s].name, tip: RULES.sizes[s].minutes }))}
            onChange={(size) => update('Endless size', { size })}
            testId="gs-endless-size"
          />
          <h4 className="gs-sub">Starting complexity</h4>
          <Segmented
            value={e.complexity}
            options={RULES.complexity.map((c, i) => ({ value: i + 1, label: `${i + 1} ${c.name}`, tip: c.hint }))}
            onChange={(complexity) => update('Endless complexity', { complexity })}
            testId="gs-endless-complexity"
          />
          <h4 className="gs-sub">Enemy density</h4>
          <Segmented
            value={e.enemyDensity ?? 'normal'}
            options={ENEMY_DENSITIES.map((d) => ({ value: d, label: ENEMY_DENSITY[d].name, tip: ENEMY_DENSITY[d].hint }))}
            onChange={(d) => update('Endless enemy density', { enemyDensity: d === 'normal' ? undefined : d })}
            testId="gs-endless-enemy-density"
          />
          {/* PWR (owner spec, 2026-12-11): power-ups placed where they help on each map (off by default). */}
          <PowerGenField value={e.powerups} onChange={(v) => update(`Endless power-ups: ${v ? `on, ${v}` : 'off'}`, { powerups: v })} testId="gs-endless-powerups" />
          <h4 className="gs-sub">How fast it gets harder</h4>
          <Segmented
            value={e.climb}
            options={[
              { value: 0, label: 'Slowly', tip: 'A step harder every 5 maps.' },
              { value: 1, label: 'Steadily', tip: 'A step harder every 3 maps.' },
              { value: 2, label: 'Fast', tip: 'A step harder every 2 maps.' },
            ]}
            onChange={(climb) => update('Endless climb', { climb })}
            testId="gs-endless-climb"
          />
          <div className="gs-toggles">
            <Toggle
              checked={e.keepWeapons}
              onChange={(keepWeapons) => update('Endless keeps weapons', { keepWeapons })}
              label="Keep weapons, ammunition and health between maps"
              testId="gs-endless-keep"
            />
            <Toggle checked={e.music} onChange={(music) => update('Endless music', { music })} label="Music that fits each map" testId="gs-endless-music" />
          </div>
        </>
      )}
    </div>
  );
}
