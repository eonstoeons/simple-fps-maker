/**
 * Endless mode and Random map on the title screen (Game settings → Endless): maps made by the built-in generator one
 * after another (src/project/endless.ts), each while a short card shows, played with the ordinary Session. A run
 * starts from a code shown on the cards, so it can be played again; the best run is kept in this browser.
 */
import { Dices, Play, Undo2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { KEEP_ALL } from '../project/campaign';
import { endlessMap, endlessOf, endlessStep } from '../project/endless';
import { codeFrom, generateMap, nextCode, SIMPLIFIED_NOTE, type GenOptions, type GenResult } from '../project/generator';
import { addGenerated, contextOf } from '../project/generator/project';
import { randomOptions, type LockKey } from '../project/generator/randomize';
import { allThemes } from '../project/generator/catalog';
import { hashString } from '../music/rng';
import type { Difficulty, Level } from '../project/types';
import type { PlayerCarry } from '../runtime/game';
import type { GameBundle } from './bundle';
import { Session, formatTime } from './Session';

interface Totals {
  maps: number;
  kills: number;
  time: number;
}
const bestKey = (projectId: string) => `sfm.endless.best.${projectId}`;
function readBest(projectId: string): (Totals & { code: string }) | null {
  try {
    const v = JSON.parse(localStorage.getItem(bestKey(projectId)) ?? 'null');
    return v && typeof v.maps === 'number' ? v : null;
  } catch {
    return null;
  }
}

/** One random map: any options, but only the allowed themes and their own weapons (what an exported game carries). */
function randomFor(themes: string[], code: string, music: boolean, checkpoints: GenOptions['checkpoints'] = 'normal') {
  const known = themes.filter((t) => allThemes().some((x) => x.id === t));
  const theme = known.length ? known[(hashString(code) >>> 0) % known.length] : 'random';
  // CKGEN: the game's Endless checkpoints setting (Normal unless changed) holds for the Random map too.
  const locks: LockKey[] = ['mode', 'music', 'weapons', 'mixIn', 'checkpoints', ...(known.length ? (['theme'] as const) : [])];
  return randomOptions({ code, mode: 'campaign', music, weapons: 'theme', mixIn: null, theme, checkpoints }, locks, 35);
}

export function EndlessRun({ bundle, once = false, onExit }: { bundle: GameBundle; once?: boolean; onExit: () => void }) {
  const project = bundle.project;
  const e = endlessOf(project.settings);
  const [start, setStart] = useState(() => codeFrom(crypto.getRandomValues(new Uint32Array(1))[0]));
  const [n, setN] = useState(0);
  const [phase, setPhase] = useState<'loading' | 'card' | 'play' | 'over'>('loading');
  const [map, setMap] = useState<{ r: GenResult; bundle: GameBundle; level: Level; difficulty: Difficulty } | null>(null);
  const [carry, setCarry] = useState<PlayerCarry | null>(null);
  const [totals, setTotals] = useState<Totals>({ maps: 0, kills: 0, time: 0 });
  const [tries, setTries] = useState(0);
  const [best, setBest] = useState(() => readBest(project.id));
  // LVL (owner spec 6.4): set when no map that passed its check could be made; the run ends and nothing is played.
  const [held, setHeld] = useState(false);
  const lastTrack = useRef<string | null>(null);

  // Each map is made while the card shows "Making map n…" (well under a second for a Medium map).
  useEffect(() => {
    if (phase !== 'loading') return;
    const t = setTimeout(() => {
      let r = once ? generateMap(randomFor(e.themes, start, e.music, e.checkpoints), contextOf(project)) : endlessMap(project, start, n, lastTrack.current);
      // Fail closed: a map that did not pass its check is never played (Random map: the next codes are tried first).
      for (let k = 1; once && !r.ok && k <= 6; k++) r = generateMap(randomFor(e.themes, nextCode(start, 1000 + k), e.music, e.checkpoints), contextOf(project));
      if (!r.ok) {
        setHeld(true);
        setPhase('over');
        return;
      }
      lastTrack.current = r.music ? (r.music.track ?? r.music.name) : null;
      const added = addGenerated(project, r);
      const level = added.project.levels.find((l) => l.id === added.levelId)!;
      setMap({ r, bundle: { ...bundle, project: added.project }, level, difficulty: once ? r.options.difficulty : endlessStep(e, start, n).difficulty });
      setPhase('card');
    }, 60);
    return () => clearTimeout(t);
  }, [phase, n, start]);

  const finish = (t: Totals) => {
    if (!once && t.maps > (best?.maps ?? 0)) {
      const b = { ...t, code: start };
      try {
        localStorage.setItem(bestKey(project.id), JSON.stringify(b));
      } catch {
        // Private browsing: not kept.
      }
      setBest(b);
    }
    setPhase('over');
  };
  const again = () => {
    setHeld(false);
    setStart(codeFrom(crypto.getRandomValues(new Uint32Array(1))[0]));
    setN(0);
    setCarry(null);
    setTotals({ maps: 0, kills: 0, time: 0 });
    setMap(null);
    setPhase('loading');
  };

  useEffect(() => {
    if (phase !== 'card') return;
    const key = (ev: KeyboardEvent) => {
      if (ev.code === 'Enter' && !ev.repeat) {
        ev.preventDefault();
        setPhase('play');
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [phase]);

  const name = once ? 'Random map' : 'Endless';
  const stats = (t: Totals) => (
    <p className="endless-stats" data-testid="endless-stats">
      Maps cleared <b>{t.maps}</b> · Kills <b>{t.kills}</b> · Time <b>{formatTime(t.time)}</b>
    </p>
  );

  if (phase === 'play' && map)
    return (
      <Session
        key={`${n}-${tries}`}
        bundle={map.bundle}
        level={map.level}
        carry={e.keepWeapons ? carry : carry?.powers?.length ? carry : null}
        // PWR: weapons not kept: only the power-ups that last the entire game come along (the rest starts fresh).
        keep={e.keepWeapons || !carry?.powers?.length ? KEEP_ALL : { health: false, ammo: false, weapons: false }}
        difficulty={map.difficulty}
        runKey={`endless-${start}-${n}-${tries}`}
        test={false}
        next={once ? null : { name: `Map ${n + 2}`, problem: null }}
        showStats
        exitLabel={`Quit ${once ? 'the map' : 'the run'}`}
        canChooseDifficulty={false}
        journal={[]}
        onRead={() => {}}
        onNext={(c, s) => {
          const t = { maps: totals.maps + 1, kills: totals.kills + s.kills, time: totals.time + s.time };
          setTotals(t);
          setCarry(c);
          if (once) finish(t);
          else {
            setN((k) => k + 1);
            setPhase('loading');
          }
        }}
        onFromStart={() => setTries((k) => k + 1)}
        onDifficulty={() => {}}
        onExit={() => finish(totals)}
      />
    );

  return (
    <div className="play-view shell title-screen endless-card" data-testid="endless-card">
      <div className="title-panel">
        <h1 className="title-name">{name}</h1>
        {phase === 'loading' && (
          <p className="title-desc" data-testid="endless-loading">
            {once ? 'Making a map…' : `Making map ${n + 1}…`}
          </p>
        )}
        {phase === 'card' && map && (
          <>
            <p className="title-desc" data-testid="endless-map">
              {once ? '' : `Map ${n + 1}: `}
              {map.r.summary.line}
            </p>
            {map.r.simplified && (
              <p className="muted" data-testid="endless-simplified">
                {SIMPLIFIED_NOTE}
              </p>
            )}
            <p className="muted">
              Run code <span data-testid="endless-code">{start}</span> · {map.r.summary.minutes}
              {map.r.music ? ` · ${map.r.music.name}` : ''}
            </p>
            {!once && stats(totals)}
            <div className="title-actions">
              <button className="btn btn-primary" data-testid="endless-play" onClick={() => setPhase('play')}>
                <Play size={15} /> Play
              </button>
              <button className="btn" data-testid="endless-quit" onClick={() => finish(totals)}>
                <Undo2 size={15} /> Quit
              </button>
            </div>
          </>
        )}
        {phase === 'over' && (
          <>
            <p className="title-desc" data-testid="endless-over">
              {once ? 'The map is over.' : 'The run is over.'}
            </p>
            {held && (
              <p className="muted" data-testid="endless-held">
                No map that can be finished could be made from this code, so none was shown. Try {once ? 'another random map' : 'a new run'}.
              </p>
            )}
            {!once && stats(totals)}
            {!once && best && (
              <p className="muted" data-testid="endless-best">
                Best run: {best.maps} maps, {best.kills} kills, {formatTime(best.time)} (code {best.code})
              </p>
            )}
            <div className="title-actions">
              <button className="btn btn-primary" data-testid="endless-again" onClick={again}>
                <Dices size={15} /> {once ? 'Another random map' : 'A new run'}
              </button>
              <button className="btn" data-testid="endless-back" onClick={onExit}>
                <Undo2 size={15} /> Back to the title screen
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
