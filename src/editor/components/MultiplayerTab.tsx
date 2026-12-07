/**
 * Game settings → Multiplayer: Advanced mode (the switch that adds the
 * Multiplayer menu to the game and the multiplayer tools to the editor),
 * and the rules of each mode.
 */
import { RotateCcw } from 'lucide-react';
import { ENEMY_DEFS } from '../../runtime/enemies';
import { BOT_SKILLS, DEFAULT_MULTIPLAYER, MP_LIMITS, isHordeCreature, type BotSkill, type MultiplayerSettings } from '../../project/multiplayer';
import { CREATURE_GROUPS } from '../../assets/creatures';
import { CREATURE_LIST, getCreature } from '../../assets/library';
import { ENEMY_IDS } from '../../project/rules';
import type { EnemyId, GameSettings } from '../../project/types';
import { store } from '../store';
import { Segmented, Toggle } from './controls';
import { NumBox } from './GameSettingsDialog';

export function MultiplayerTab({ settings }: { settings: GameSettings }) {
  const mp = settings.multiplayer;
  const update = (label: string, fn: (m: MultiplayerSettings) => MultiplayerSettings) =>
    store.updateGameSettings(label, (s) => ({ ...s, multiplayer: fn(s.multiplayer) }));
  const num = (
    label: string,
    value: number,
    lim: readonly [number, number],
    testId: string,
    set: (m: MultiplayerSettings, v: number) => MultiplayerSettings,
    suffix?: string,
  ) => (
    <label className="gs-field">
      <span>{label}</span>
      <NumBox
        value={value}
        min={lim[0]}
        max={lim[1]}
        suffix={suffix}
        testId={testId}
        onChange={(v) => update(`Change ${label.toLowerCase()}`, (m) => set(m, v))}
      />
    </label>
  );
  const hordeKinds = ENEMY_IDS.filter((e) => e !== 'boss');
  // The classic enemies in their usual order, then library creatures in the order they were added.
  const ordered = (list: EnemyId[]) => [...ENEMY_IDS.filter((x) => list.includes(x)), ...list.filter((x) => !(ENEMY_IDS as readonly string[]).includes(x))];
  const toggleKind = (e: EnemyId, on: boolean) =>
    update('Change horde enemies', (m) => {
      const list = on ? [...m.horde.enemies.filter((x) => x !== e), e] : m.horde.enemies.filter((x) => x !== e);
      return { ...m, horde: { ...m.horde, enemies: ordered(list) } };
    });
  const hordeCreatures = mp.horde.enemies.filter((e) => !(ENEMY_IDS as readonly string[]).includes(e));
  const canAdd = CREATURE_LIST.filter((c) => isHordeCreature(c.id) && !mp.horde.enemies.includes(c.id));

  return (
    <div className="gs-body" data-testid="gs-multiplayer">
      <Toggle
        checked={mp.enabled}
        label="Advanced mode: multiplayer"
        testId="gs-mp-advanced"
        onChange={(v) => update(v ? 'Turn on Advanced mode' : 'Turn off Advanced mode', (m) => ({ ...m, enabled: v }))}
      />
      <p className="muted">
        Adds a <b>Multiplayer</b> menu to your game's title screen: deathmatch, team deathmatch, co-op and horde, against bots or online with up to 8 players.
        Online games need no server: players connect with invite codes. It also adds the multiplayer tools to the editor (the Multiplayer tab of the library,
        and which modes each map and each object appear in).
      </p>
      {mp.enabled && (
        <>
          <h4 className="gs-sub">Deathmatch (everyone for themselves)</h4>
          <div className="gs-grid">
            {num('Kill limit', mp.deathmatch.fragLimit, MP_LIMITS.fragLimit, 'gs-mp-dm-frags', (m, v) => ({
              ...m,
              deathmatch: { ...m.deathmatch, fragLimit: v },
            }))}
            {num(
              'Time limit',
              mp.deathmatch.timeLimit,
              MP_LIMITS.timeLimit,
              'gs-mp-dm-time',
              (m, v) => ({ ...m, deathmatch: { ...m.deathmatch, timeLimit: v } }),
              ' min',
            )}
            {num(
              'Items come back after',
              mp.deathmatch.itemRespawn,
              MP_LIMITS.itemRespawn,
              'gs-mp-dm-items',
              (m, v) => ({ ...m, deathmatch: { ...m.deathmatch, itemRespawn: v } }),
              ' s',
            )}
          </div>
          <div className="gs-toggles">
            <Toggle
              checked={mp.deathmatch.weaponsStay}
              label="Weapons stay (everyone can take each one)"
              onChange={(v) => update('Change weapons stay', (m) => ({ ...m, deathmatch: { ...m.deathmatch, weaponsStay: v } }))}
            />
            <Toggle
              checked={mp.deathmatch.enemies}
              label="The map's enemies are there too"
              onChange={(v) => update('Change deathmatch enemies', (m) => ({ ...m, deathmatch: { ...m.deathmatch, enemies: v } }))}
            />
          </div>

          <h4 className="gs-sub">Team deathmatch (Red against Blue)</h4>
          <div className="gs-grid">
            {num('Team kill limit', mp.team.fragLimit, MP_LIMITS.fragLimit, 'gs-mp-team-frags', (m, v) => ({ ...m, team: { ...m.team, fragLimit: v } }))}
            {num('Time limit', mp.team.timeLimit, MP_LIMITS.timeLimit, 'gs-mp-team-time', (m, v) => ({ ...m, team: { ...m.team, timeLimit: v } }), ' min')}
            {num(
              'Items come back after',
              mp.team.itemRespawn,
              MP_LIMITS.itemRespawn,
              'gs-mp-team-items',
              (m, v) => ({ ...m, team: { ...m.team, itemRespawn: v } }),
              ' s',
            )}
          </div>
          <div className="gs-toggles">
            <Toggle
              checked={mp.team.friendlyFire}
              label="Friendly fire (team mates can hurt each other)"
              onChange={(v) => update('Change friendly fire', (m) => ({ ...m, team: { ...m.team, friendlyFire: v } }))}
            />
            <Toggle
              checked={mp.team.weaponsStay}
              label="Weapons stay"
              onChange={(v) => update('Change weapons stay', (m) => ({ ...m, team: { ...m.team, weaponsStay: v } }))}
            />
            <Toggle
              checked={mp.team.enemies}
              label="The map's enemies are there too"
              onChange={(v) => update('Change team enemies', (m) => ({ ...m, team: { ...m.team, enemies: v } }))}
            />
          </div>

          <h4 className="gs-sub">Co-op (the maps together)</h4>
          <div className="gs-grid">
            {num(
              'Back after dying',
              mp.coop.respawnTime,
              MP_LIMITS.respawnTime,
              'gs-mp-coop-respawn',
              (m, v) => ({ ...m, coop: { ...m.coop, respawnTime: v } }),
              ' s',
            )}
          </div>
          <div className="gs-toggles">
            <Toggle
              checked={mp.coop.keepWeapons}
              label="Keep weapons after dying"
              onChange={(v) => update('Change keep weapons', (m) => ({ ...m, coop: { ...m.coop, keepWeapons: v } }))}
            />
            <Toggle
              checked={mp.coop.friendlyFire}
              label="Friendly fire"
              onChange={(v) => update('Change friendly fire', (m) => ({ ...m, coop: { ...m.coop, friendlyFire: v } }))}
            />
          </div>

          <h4 className="gs-sub">Horde (waves of enemies)</h4>
          <div className="gs-grid">
            {num('Waves (0: endless)', mp.horde.waves, MP_LIMITS.waves, 'gs-mp-horde-waves', (m, v) => ({ ...m, horde: { ...m.horde, waves: v } }))}
            {num('Enemies in wave 1', mp.horde.firstWave, MP_LIMITS.firstWave, 'gs-mp-horde-first', (m, v) => ({ ...m, horde: { ...m.horde, firstWave: v } }))}
            {num('More each wave', mp.horde.growth, MP_LIMITS.growth, 'gs-mp-horde-growth', (m, v) => ({ ...m, horde: { ...m.horde, growth: v } }), '%')}
            {num(
              'Rest between waves',
              mp.horde.breakTime,
              MP_LIMITS.breakTime,
              'gs-mp-horde-break',
              (m, v) => ({ ...m, horde: { ...m.horde, breakTime: v } }),
              ' s',
            )}
            {num(
              'A boss every',
              mp.horde.bossEvery,
              MP_LIMITS.bossEvery,
              'gs-mp-horde-boss',
              (m, v) => ({ ...m, horde: { ...m.horde, bossEvery: v } }),
              ' waves',
            )}
          </div>
          <div className="gs-toggles">
            {hordeKinds.map((e) => (
              <Toggle
                key={e}
                checked={mp.horde.enemies.includes(e)}
                label={ENEMY_DEFS[e].name}
                testId={`gs-mp-horde-${e}`}
                onChange={(v) => (v || mp.horde.enemies.length > 1) && toggleKind(e, v)}
              />
            ))}
            {hordeCreatures.map((e) => (
              <Toggle
                key={e}
                checked
                label={getCreature(e)?.name ?? e}
                testId={`gs-mp-horde-${e}`}
                onChange={(v) => !v && mp.horde.enemies.length > 1 && toggleKind(e, false)}
              />
            ))}
          </div>
          {canAdd.length > 0 && (
            <label className="gs-field">
              <span>Add a creature from the library</span>
              <select className="select" value="" data-testid="gs-mp-horde-add" onChange={(ev) => ev.target.value && toggleKind(ev.target.value, true)}>
                <option value="">Choose one…</option>
                {CREATURE_GROUPS.map((g) => {
                  const list = canAdd.filter((c) => c.group === g.id);
                  return list.length ? (
                    <optgroup key={g.id} label={g.name}>
                      {list.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </optgroup>
                  ) : null;
                })}
              </select>
            </label>
          )}
          <p className="muted">
            Horde enemies come in at the map's Horde entry markers (Multiplayer tab of the library), or where you placed enemies when there are none. Players
            who die are out until the wave is beaten; when everyone is down, it is over. A boss every 0 waves: no boss.
          </p>

          <h4 className="gs-sub">Bots</h4>
          <div className="gs-grid">
            {num('Bots to start with', mp.bots.count, MP_LIMITS.bots, 'gs-mp-bots', (m, v) => ({ ...m, bots: { ...m.bots, count: v } }))}
          </div>
          <Segmented
            value={mp.bots.skill}
            testId="gs-mp-skill"
            options={BOT_SKILLS.map((s: BotSkill) => ({ value: s, label: s[0].toUpperCase() + s.slice(1) }))}
            onChange={(v) => update('Change bot skill', (m) => ({ ...m, bots: { ...m.bots, skill: v } }))}
          />

          <h4 className="gs-sub">Online</h4>
          <Toggle
            checked={mp.internet}
            label="Allow games over the internet"
            testId="gs-mp-internet"
            onChange={(v) => update('Change online setting', (m) => ({ ...m, internet: v }))}
          />
          <p className="muted">
            Over the internet, each player's browser asks a free public address server (Google's STUN server) how it looks from outside, so the two can find
            each other. No game data goes through it. Off: only players on the same network (the same Wi-Fi) can join, and nothing outside is contacted. Players
            can still change this before they connect. Some company and mobile networks block direct connections; those players need to be on the same network.
          </p>
          <button className="mini-btn" onClick={() => update('Reset multiplayer settings', () => ({ ...structuredClone(DEFAULT_MULTIPLAYER), enabled: true }))}>
            <RotateCcw size={13} /> Reset
          </button>
        </>
      )}
    </div>
  );
}
