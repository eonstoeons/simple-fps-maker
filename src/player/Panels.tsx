import { BookOpen, Check, Circle, Gem, KeyRound, Package, ScrollText, Sparkles, Swords, Undo2 } from 'lucide-react';
import { AMMO_NAMES, WEAPON_AMMO } from '../project/rules';
import { artifactInfo, CODEX_DOC_KINDS, DOC_KINDS, type StoryDocument } from '../project/story';
import type { Level } from '../project/types';
import type { GameState, Hud } from '../runtime/game';
import { WEAPONS } from '../runtime/weapons';
import type { HudProbe } from './hudProbe';

/**
 * The journal: the map's objectives, the documents read, and the codex (lore
 * entries: codex and lore-fragment documents) in a list of their own.
 */
export function JournalPanel({
  journal,
  docOf,
  probe,
  onOpen,
  onClose,
}: {
  journal: readonly string[];
  docOf: (id: string) => StoryDocument | undefined;
  probe: HudProbe | null;
  onOpen: (id: string) => void;
  onClose: () => void;
}) {
  const docs = journal.map((id) => docOf(id)).filter((d): d is StoryDocument => !!d);
  const codex = docs.filter((d) => CODEX_DOC_KINDS.includes(d.kind));
  const read = docs.filter((d) => !CODEX_DOC_KINDS.includes(d.kind));
  const goals = probe?.view.objectives ?? [];
  const item = (d: StoryDocument) => (
    <li key={d.id}>
      <button className="journal-item" data-testid={`journal-item-${d.id}`} onClick={() => onOpen(d.id)}>
        <span className="journal-title">{d.title || d.name}</span>
        <span className="journal-meta">
          {DOC_KINDS.find((k) => k.id === d.kind)?.name}
          {d.author && ` · ${d.author}`}
        </span>
      </button>
    </li>
  );
  return (
    <div className="play-menu-wrap">
      <div className="play-menu journal" role="dialog" aria-label="Journal" data-testid="journal">
        <h2>
          <BookOpen size={20} /> Journal
        </h2>
        {goals.length > 0 && (
          <section className="journal-section" data-testid="journal-objectives">
            <h3>
              <Swords size={14} /> Objectives
            </h3>
            <ul className="journal-goals">
              {goals.map(({ o, done }) => (
                <li key={o.id} className={done ? 'done' : ''} data-testid={`journal-objective-${o.id}`} data-done={done}>
                  {done ? <Check size={14} /> : <Circle size={12} />}
                  <span>{o.text}</span>
                  {o.optional && <em>optional</em>}
                </li>
              ))}
            </ul>
          </section>
        )}
        <section className="journal-section" data-testid="journal-documents">
          <h3>
            <ScrollText size={14} /> Documents
          </h3>
          {read.length ? <ul className="journal-list">{read.map(item)}</ul> : <p className="play-option-note">Nothing read yet.</p>}
        </section>
        {codex.length > 0 && (
          <section className="journal-section" data-testid="journal-codex">
            <h3>
              <Sparkles size={14} /> Codex
            </h3>
            <ul className="journal-list">{codex.map(item)}</ul>
          </section>
        )}
        <button className="btn" data-testid="journal-close" onClick={onClose}>
          <Undo2 size={15} /> Back
        </button>
      </div>
    </div>
  );
}

const KEY_NAMES: Record<string, string> = { red: 'Red key', blue: 'Blue key', yellow: 'Yellow key' };

/** What the player carries: weapons and their ammunition, keys, power-ups working now, and the collectibles found. */
export function InventoryPanel({
  state,
  hud,
  level,
  probe,
  onClose,
}: {
  state: GameState;
  hud: Hud;
  level: Level;
  probe: HudProbe | null;
  onClose: () => void;
}) {
  const view = probe?.view;
  const artifacts = new Map(level.floors.flatMap((f) => f.things.filter((t) => t.type === 'artifact').map((t) => [t.id, artifactInfo(t.props)] as const)));
  const found = [...(state.story?.collected ?? [])].map((id) => artifacts.get(id)).filter((a) => !!a);
  return (
    <div className="play-menu-wrap">
      <div className="play-menu inventory" role="dialog" aria-label="Inventory" data-testid="play-inventory">
        <h2>
          <Package size={20} /> Inventory
        </h2>
        <section className="journal-section">
          <h3>
            <Swords size={14} /> Weapons
          </h3>
          <ul className="inv-list">
            {state.owned.map((w) => {
              const ammo = WEAPON_AMMO[w];
              return (
                <li key={w} className={w === state.weapon ? 'on' : ''} data-testid={`inv-weapon-${w}`}>
                  <span className="inv-slot">{WEAPONS[w].slot % 10}</span>
                  <span>{w === state.weapon ? hud.weaponName : WEAPONS[w].name}</span>
                  <span className="inv-count">{ammo ? `${state.reserve[ammo]} ${AMMO_NAMES[ammo].toLowerCase()}` : '—'}</span>
                </li>
              );
            })}
          </ul>
        </section>
        <section className="journal-section">
          <h3>
            <KeyRound size={14} /> Keys
          </h3>
          {state.keys.length ? (
            <ul className="inv-list">
              {state.keys.map((k) => (
                <li key={k} data-testid={`inv-key-${k}`}>
                  <span className={`inv-key ${k}`} />
                  <span>{KEY_NAMES[k]}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="play-option-note">No keys yet.</p>
          )}
        </section>
        {hud.powers.length > 0 && (
          <section className="journal-section">
            <h3>
              <Sparkles size={14} /> Power-ups
            </h3>
            <ul className="inv-list">
              {hud.powers.map((p) => (
                <li key={p.id} data-testid={`inv-power-${p.id}`}>
                  <span>{p.name}</span>
                  <span className="inv-count">{p.left === null ? (p.until === 'game' ? 'whole game' : `this ${p.until ?? 'map'}`) : `${Math.ceil(p.left)} s`}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {view && view.collectTotal > 0 && (
          <section className="journal-section" data-testid="inv-collectibles">
            <h3>
              <Gem size={14} /> Collectibles {view.collected} / {view.collectTotal}
            </h3>
            {found.length ? (
              <ul className="inv-list">
                {found.map((a, i) => (
                  <li key={i}>
                    <span>{a!.name}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="play-option-note">None found yet.</p>
            )}
          </section>
        )}
        <button className="btn" data-testid="inventory-close" onClick={onClose}>
          <Undo2 size={15} /> Back
        </button>
      </div>
    </div>
  );
}

/** The credits, rolling up the screen at the end of the game. */
export function CreditsRoll({ text, title }: { text: string; title: string }) {
  const lines = text.split('\n');
  return (
    <div className="play-credits" data-testid="play-credits" aria-label="Credits">
      <div className="play-credits-roll" style={{ animationDuration: `${Math.max(12, lines.length * 1.6)}s` }}>
        <h3>{title}</h3>
        {lines.map((l, i) => (l.trim() ? <p key={i}>{l}</p> : <br key={i} />))}
      </div>
    </div>
  );
}
