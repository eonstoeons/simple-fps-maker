/**
 * CKGEN (owner checkpoint spec Part 8 and Block 7): the checkpoint buttons and the numbering note, shown in the
 * Checkpoint tool's options and a checkpoint's Properties. The buttons are in src/editor/checkpointActions.ts; the live
 * numbering in src/editor/checkpointOrder.ts.
 */
import { ListOrdered, MapPinned, Route, Wrench } from 'lucide-react';
import { useState } from 'react';
import { CHECKPOINT_DENSITIES, DENSITY_INFO, type CheckpointDensity } from '../../project/checkpointgen/density';
import { checkCheckpointsNow, fixCheckpointProblems, placeCheckpointsForMe, renumberCheckpointsByPath } from '../checkpointActions';
import { useOrderStatus } from '../checkpointOrder';
import { store, useEditor } from '../store';
import { COOP_RESPAWN_NOTE, RESPAWN_CHOICES, RESPAWN_INFO, respawnOf, withRespawn, type RespawnChoice } from '../../project/checkpointgen/respawn';
import { Field, Segmented } from './controls';

/** What the map's checkpoint numbers are now: updating, needing a fix, set by hand, or (with warnings) by the path. */
export function CheckpointOrderNote({ compact = false }: { compact?: boolean }) {
  const levelId = useEditor((s) => s.levelId);
  const manual = useEditor((s) => s.project?.levels.find((l) => l.id === s.levelId)?.checkpointNumbers === 'manual');
  const st = useOrderStatus(levelId);
  if (manual)
    return (
      <span className="cp-order-note manual" data-testid="cp-order-manual">
        Numbers as you set them.{' '}
        <button className="link-btn" data-testid="cp-order-by-path" onClick={() => renumberCheckpointsByPath()}>
          Number by the player&apos;s path again
        </button>
      </span>
    );
  if (!st) return null;
  if (st.state === 'pending')
    return (
      <span className="cp-order-note pending" data-testid="cp-order-pending">
        Checkpoint order updating…
      </span>
    );
  if (st.state === 'stuck')
    return (
      <span className="cp-order-note stuck" data-testid="cp-order-stuck" data-tip={st.why}>
        Checkpoint order needs fixing: {compact ? st.why.replace(/\.$/, '') : st.why}
      </span>
    );
  if (st.warnings.length)
    return (
      <span className="cp-order-note warn" data-testid="cp-order-warn" data-tip={st.warnings.join(' ')}>
        {compact ? `${st.warnings.length} checkpoint note${st.warnings.length === 1 ? '' : 's'}` : st.warnings[0]}
      </span>
    );
  return compact ? null : (
    <span className="cp-order-note ok" data-testid="cp-order-ok">
      Numbered in the order the player reaches them.
    </span>
  );
}

/** The four checkpoint buttons (and how many to place). */
export function CheckpointButtons({ compact = false }: { compact?: boolean }) {
  const [density, setDensity] = useState<CheckpointDensity>('normal');
  return (
    <div className={`cp-buttons${compact ? ' compact' : ''}`} data-testid="cp-buttons">
      <span className="cp-place">
        <button
          className="mini-btn"
          data-testid="cp-place-for-me"
          aria-label="Place checkpoints for me"
          data-tip={`Place checkpoints between the player start and the exit, along the way through: after keys, locked doors, switches and drops, before the boss, never in fights, doorways or hazards. ${DENSITY_INFO[density].hint} One undo step.`}
          onClick={() => placeCheckpointsForMe(density)}
        >
          <MapPinned size={13} /> {compact ? 'Place for me' : 'Place checkpoints for me'}
        </button>
        <select
          className="mini-select"
          aria-label="How many checkpoints"
          data-testid="cp-place-density"
          value={density}
          onChange={(e) => setDensity(e.target.value as CheckpointDensity)}
        >
          {CHECKPOINT_DENSITIES.filter((d) => d !== 'off').map((d) => (
            <option key={d} value={d}>
              {DENSITY_INFO[d].name}
            </option>
          ))}
        </select>
      </span>
      <button
        className="mini-btn"
        data-testid="cp-renumber"
        aria-label="Renumber checkpoints by player progression"
        data-tip="Number the checkpoints 1, 2, 3… in the order the player reaches them on the way to the exit. Nothing moves. One undo step."
        onClick={() => renumberCheckpointsByPath()}
      >
        <ListOrdered size={13} /> {compact ? 'Renumber by path' : 'Renumber checkpoints by player progression'}
      </button>
      <button
        className="mini-btn"
        data-testid="cp-check"
        aria-label="Check checkpoint order"
        data-tip="Check every checkpoint: reachable, in order, safe to come back to after dying, not in a fight, doorway or hazard, facing the way on. It changes nothing."
        onClick={() => checkCheckpointsNow()}
      >
        <Route size={13} /> {compact ? 'Check order' : 'Check checkpoint order'}
      </button>
      <button
        className="mini-btn"
        data-testid="cp-fix"
        aria-label="Fix checkpoint problems"
        data-tip="Fix checkpoint problems: turn ones facing a wall and renumber them. Before moving or removing one it asks. One undo step."
        onClick={() => fixCheckpointProblems()}
      >
        <Wrench size={13} /> {compact ? 'Fix problems' : 'Fix checkpoint problems'}
      </button>
    </div>
  );
}

/**
 * The checkpoint behavior choice (Blocks 5 and 6): Normal Checkpoints or Persistent World Respawn, with the owner's
 * description of the one chosen. `coop`: also say that co-op always keeps the world.
 */
export function CheckpointRespawnChoice({
  value,
  onChange,
  coop = false,
  testId = 'cp-respawn',
}: {
  value: RespawnChoice;
  onChange: (v: RespawnChoice) => void;
  coop?: boolean;
  testId?: string;
}) {
  return (
    <Field label="Checkpoint behavior" hint={RESPAWN_INFO[value].hint} plain>
      <Segmented
        value={value}
        options={RESPAWN_CHOICES.map((r) => ({ value: r, label: RESPAWN_INFO[r].name, tip: RESPAWN_INFO[r].hint }))}
        onChange={onChange}
        testId={testId}
      />
      <span className="cp-respawn-note" data-testid={`${testId}-note`}>
        {RESPAWN_INFO[value].hint}
        {coop ? ` ${COOP_RESPAWN_NOTE}` : ''}
      </span>
    </Field>
  );
}

/**
 * The project's checkpoint behavior, changed in place (Game settings, the Checkpoint tool): one value for every map,
 * one undo step; checkpoints stay where they are with the same numbers, and nothing needs generating again.
 */
export function ProjectRespawnChoice({ testId = 'cp-respawn' }: { testId?: string }) {
  const value = useEditor((s) => respawnOf(s.project));
  return (
    <CheckpointRespawnChoice
      value={value}
      coop
      testId={testId}
      onChange={(v) => store.edit(`Checkpoint behavior: ${RESPAWN_INFO[v].name}`, (p) => withRespawn(p, v))}
    />
  );
}

/** The same choice, small, for the Checkpoint tool's bar above the map. */
export function ProjectRespawnSelect() {
  const value = useEditor((s) => respawnOf(s.project));
  return (
    <select
      className="mini-select"
      aria-label="Checkpoint behavior"
      data-testid="tool-checkpoint-respawn"
      data-tip={`Checkpoint behavior, for every map of this game: ${RESPAWN_INFO[value].hint} ${COOP_RESPAWN_NOTE}`}
      value={value}
      onChange={(e) => {
        const v = e.target.value as RespawnChoice;
        store.edit(`Checkpoint behavior: ${RESPAWN_INFO[v].name}`, (p) => withRespawn(p, v));
      }}
    >
      {RESPAWN_CHOICES.map((r) => (
        <option key={r} value={r}>
          {RESPAWN_INFO[r].name}
        </option>
      ))}
    </select>
  );
}
