/**
 * Game settings → Multiplayer: the MULTIPLAYER switch (at the top of Game
 * settings: it adds Co-op, Horde and Deathmatch to the game's title screen and
 * the multiplayer tools to the editor), which modes the game offers, and the
 * rules of each mode. Turning it off hides them; nothing is deleted.
 */
import { RotateCcw } from 'lucide-react';
import { ENEMY_DEFS } from '../../runtime/enemies';
import { BOT_SKILLS, DEFAULT_MULTIPLAYER, MATCH_MODES, MODE_NAMES, MP_LIMITS, isHordeCreature, type BotSkill, type MatchMode, type MultiplayerSettings } from '../../project/multiplayer';
import { PLAYER_CAP, mapsByType, type NewMapKind } from '../../project/mapTypes';
import { CREATURE_GROUPS } from '../../assets/creatures';
import { CREATURE_LIST, getCreature } from '../../assets/library';
import { ENEMY_IDS } from '../../project/rules';
import type { EnemyId, GameSettings } from '../../project/types';
import { store, useEditor } from '../store';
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

  const on = (m: MatchMode) => mp.modes[m] !== false;
  return (
    <div className="gs-body" data-testid="gs-multiplayer">
      {!mp.enabled && (
        <p className="muted" data-testid="gs-mp-off-note">
          Multiplayer is off. Everything below is kept: your multiplayer maps, markers and rules come back when you turn it on again (the switch at the top).
        </p>
      )}
      {mp.enabled && (
        <>
          <GameModes mp={mp} update={update} />
          <p className="muted">
            Online games need no server: players connect with invite codes. Most players in one game: co-op {PLAYER_CAP.coop}, deathmatch{' '}
            {PLAYER_CAP.deathmatch}, team deathmatch {PLAYER_CAP.team}, horde {PLAYER_CAP.horde} (people and bots together).
          </p>
        </>
      )}
      {mp.enabled && on('deathmatch') && (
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

        </>
      )}
      {mp.enabled && on('team') && (
        <>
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

        </>
      )}
      {mp.enabled && on('coop') && (
        <>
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
          {/* NET builder (spec §7.3, §7.5): down-not-out and tougher enemies for more players. */}
          <div className="gs-toggles">
            <Toggle
              checked={mp.coop.revive}
              testId="gs-mp-coop-revive"
              label="Down, not out: a player or bot who falls can be revived by a team mate (15 s; bots revive too), else comes back at the last checkpoint"
              onChange={(v) => update('Change revive', (m) => ({ ...m, coop: { ...m.coop, revive: v } }))}
            />
            <Toggle
              checked={mp.coop.scaleEnemies}
              testId="gs-mp-coop-scale"
              label="Tougher enemies for more players (co-op and horde; bots do not count)"
              onChange={(v) => update('Change enemy scaling', (m) => ({ ...m, coop: { ...m.coop, scaleEnemies: v } }))}
            />
          </div>
          {mp.coop.scaleEnemies && (
            <div className="gs-grid">
              {num(
                'Enemy health, each extra player',
                mp.coop.scaleHealth,
                MP_LIMITS.scaleHealth,
                'gs-mp-coop-scale-health',
                (m, v) => ({ ...m, coop: { ...m.coop, scaleHealth: v } }),
                '%',
              )}
              {num(
                'Horde enemies, each extra player',
                mp.coop.scaleCount,
                MP_LIMITS.scaleCount,
                'gs-mp-coop-scale-count',
                (m, v) => ({ ...m, coop: { ...m.coop, scaleCount: v } }),
                '%',
              )}
            </div>
          )}

        </>
      )}
      {mp.enabled && on('horde') && (
        <>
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
          {/* NET builder (the owner's request): down, not out in horde too. */}
          <div className="gs-toggles">
            <Toggle
              checked={mp.horde.revive}
              testId="gs-mp-horde-revive"
              label="Players can revive each other (down for 15 s; bots revive too), else out until the wave is beaten"
              onChange={(v) => update('Change horde revive', (m) => ({ ...m, horde: { ...m.horde, revive: v } }))}
            />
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

        </>
      )}
      {mp.enabled && (
        <>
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

/** The MULTIPLAYER switch at the top of Game settings. Off hides the multiplayer modes and tools; nothing is deleted. */
export function MultiplayerSwitch({ settings, onOpen }: { settings: GameSettings; onOpen?: () => void }) {
  const mp = settings.multiplayer;
  return (
    <div className="gs-mp-switch" data-testid="gs-mp-switch">
      <div>
        <strong>MULTIPLAYER</strong>
        <span className="muted"> Adds Co-op, Horde and Deathmatch to your game's title screen.</span>
        {mp.enabled && onOpen && (
          <>
            {' '}
            <button className="link-btn" data-testid="gs-mp-open" onClick={onOpen}>
              Multiplayer settings
            </button>
          </>
        )}
      </div>
      <Toggle
        checked={mp.enabled}
        label={mp.enabled ? 'On' : 'Off'}
        testId="gs-mp-advanced"
        onChange={(v) => setMultiplayer(v)}
      />
    </div>
  );
}

/** Turn multiplayer on or off (one undo step). Nothing is deleted: maps, markers and rules stay. */
export function setMultiplayer(on: boolean): void {
  store.updateGameSettings(on ? 'Turn multiplayer on' : 'Turn multiplayer off', (s) => ({ ...s, multiplayer: { ...s.multiplayer, enabled: on } }));
}

const MODE_KIND: Record<MatchMode, NewMapKind> = { coop: 'coop', deathmatch: 'arena', team: 'arena', horde: 'horde' };

/** Which modes the game offers, each with how many maps are for it (and a way to make one). */
function GameModes({ mp, update }: { mp: MultiplayerSettings; update: (label: string, fn: (m: MultiplayerSettings) => MultiplayerSettings) => void }) {
  const project = useEditor((s) => s.project);
  if (!project) return null;
  return (
    <>
      <h4 className="gs-sub">Game modes</h4>
      <div className="gs-toggles" data-testid="gs-mp-modes">
        {MATCH_MODES.map((m) => {
          const n = mapsByType(project, m).length;
          return (
            <span key={m} className="gs-mode">
              <Toggle
                checked={mp.modes[m] !== false}
                label={`${MODE_NAMES[m]} (${n ? `${n} map${n === 1 ? '' : 's'}` : 'no maps yet'})`}
                testId={`gs-mp-mode-${m}`}
                onChange={(v) => update(`${v ? 'Offer' : 'Stop offering'} ${MODE_NAMES[m].toLowerCase()}`, (x) => ({ ...x, modes: { ...x.modes, [m]: v } }))}
              />
              {mp.modes[m] !== false && !n && (
                <button
                  className="link-btn"
                  data-testid={`gs-mp-make-${m}`}
                  onClick={() => store.openDialog({ kind: 'new-map', mapKind: MODE_KIND[m] })}
                >
                  Make a map for it
                </button>
              )}
            </span>
          );
        })}
      </div>
      <p className="muted">A mode with no map for it is not shown on the title screen. Choose what each map is for in its Map properties.</p>
    </>
  );
}

/** The library's Multiplayer tab while multiplayer is off: what it is, and a button to turn it on. */
export function MultiplayerOff() {
  return (
    <div className="mp-off-panel" data-testid="mp-off-panel">
      <p>
        Multiplayer adds <b>Co-op</b>, <b>Horde</b> and <b>Deathmatch</b> to your game's title screen: friends play together over the internet with invite
        codes (no server needed), or against bots on one computer.
      </p>
      <p className="muted">It is off now. Turning it on keeps everything you made; turning it off again deletes nothing.</p>
      <button
        className="btn btn-primary btn-block"
        data-testid="mp-turn-on"
        onClick={() => {
          setMultiplayer(true);
          store.setSidebarTab('multiplayer');
        }}
      >
        Turn on multiplayer
      </button>
    </div>
  );
}
