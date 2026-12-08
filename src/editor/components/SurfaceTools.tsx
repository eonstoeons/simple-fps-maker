/**
 * Changing the look of whole rooms and maps from the texture tabs and the map: the Floors and
 * Ceilings tabs' condition and kind filters, "Apply to the selected rooms", "Replace
 * everywhere…" and "Restyle rooms…". The changes themselves are commands (commands.ts), each
 * one undo step, built on project/surfaces.ts like window.sfm's.
 */
import { useMemo, useState } from 'react';
import { getTexture } from '../../assets/builtin';
import { getRoomPreset, ROOM_PRESET_GROUPS, ROOM_PRESETS } from '../../project/presets';
import type { Level } from '../../project/types';
import { OPEN } from '../../project/types';
import { commands, roomsInSelection } from '../commands';
import { store, useEditor } from '../store';
import { CONDITIONS, STRUCTURES, inGroup, kindsOf, type TextureGroup } from '../textureFilters';
import { Field, Toggle } from './controls';
import { Modal } from './Dialogs';
import { TexturePicker, TextureThumb, textureName, type TextureItem } from './TexturePicker';

type Part = 'floor' | 'ceiling' | 'wall';
const PART_NAMES: Record<Part, string> = { floor: 'Floors', ceiling: 'Ceilings', wall: 'Walls' };

// ---------------------------------------------------------------- filters

export interface KindFilter {
  condition: string;
  structure: string;
}

/**
 * Keeps the textures the condition and kind filters let through (none chosen: all): a condition by
 * a word of the name or tags, a kind by what the name says it is made of (textureFilters.ts).
 */
export function kindTest(category: 'floor' | 'ceiling', f: KindFilter): (t: TextureItem) => boolean {
  const c = CONDITIONS.find((g) => g.id === f.condition);
  const k = STRUCTURES[category].find((g) => g.id === f.structure);
  // The Opening is no floor at all: it has no condition or kind (its "hole" is not damage).
  return (t) => (t.id === OPEN ? !c && !k : (!c || inGroup(t, c)) && (!k || kindsOf(t, category).has(k.id)));
}

/** The condition and kind buttons above the Floors and Ceilings tabs' textures. */
export function KindFilters({
  category,
  items,
  value,
  onChange,
}: {
  category: 'floor' | 'ceiling';
  /** The textures they filter, to offer only buttons that find some. */
  items: readonly TextureItem[];
  value: KindFilter;
  onChange: (f: KindFilter) => void;
}) {
  const what = category === 'floor' ? 'floors' : 'ceilings';
  const rows: { key: keyof KindFilter; label: string; groups: readonly TextureGroup[]; has: (t: TextureItem, g: TextureGroup) => boolean }[] = [
    { key: 'condition', label: 'Condition', groups: CONDITIONS, has: inGroup },
    { key: 'structure', label: 'Kind', groups: STRUCTURES[category], has: (t, g) => kindsOf(t, category).has(g.id) },
  ];
  return (
    <div className="lib-kinds">
      {rows.map((r) => (
        <div key={r.key} className="lib-packs" role="group" aria-label={`${r.label} of ${what}`} data-testid={`tex-${r.key}`}>
          <span className="lib-kind-label" aria-hidden>
            {r.label}
          </span>
          {r.groups
            .filter((g) => items.some((t) => r.has(t, g)))
            .map((g) => (
              <button
                key={g.id}
                className={`lib-pack${value[r.key] === g.id ? ' on' : ''}`}
                aria-pressed={value[r.key] === g.id}
                data-testid={`tex-${r.key}-${g.id}`}
                data-tip={r.key === 'condition' ? `Show only ${g.name.toLowerCase()} ${what}` : `Show only ${what} of this kind: ${g.name.toLowerCase()}`}
                onClick={() => onChange({ ...value, [r.key]: value[r.key] === g.id ? '' : g.id })}
              >
                {g.name}
              </button>
            ))}
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- buttons in the texture tabs

/** "Apply to the selected rooms" (the picked texture) and "Replace everywhere…", for one tab's surface. */
export function RoomTextureActions({ part }: { part: Part }) {
  const picked = useEditor((s) => s.brush[part]);
  const selected = useEditor((s) => s.selection.cells.length > 0);
  const where = part === 'wall' ? 'walls' : part === 'floor' ? 'floors' : 'ceilings';
  return (
    <div className="tex-room-actions">
      <button
        className="btn btn-small"
        data-testid="tex-apply-rooms"
        disabled={!selected || picked === OPEN}
        aria-description={`Puts ${textureName(picked)} on the ${where} of the selected rooms`}
        data-tip={
          selected
            ? `Put ${textureName(picked)} on the ${where} of the selected rooms`
            : 'Select rooms first: double-click a room with the Select tool (V); Shift+double-click adds more'
        }
        onClick={() => commands.applyTextureToRooms(part, picked)}
      >
        Apply to selected rooms
      </button>
      <button
        className="btn btn-small"
        data-testid="tex-replace-all"
        data-tip={`Swap one texture for another on all the ${where} of this map, or of every map`}
        onClick={() => store.openDialog({ kind: 'replace-texture', part, to: picked === OPEN ? undefined : picked })}
      >
        Replace everywhere…
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- Replace everywhere…

/** The textures used on a surface of some maps, most used first (a hole in the floor is not a texture). */
function texturesInUse(levels: readonly Level[], part: Part): [string, number][] {
  const n = new Map<string, number>();
  for (const l of levels)
    for (const f of l.floors)
      for (const c of f.cells) {
        const id = part === 'wall' ? (c.kind === 'wall' ? c.wall : null) : c.kind === 'floor' ? c[part] : null;
        if (id && id !== OPEN) n.set(id, (n.get(id) ?? 0) + 1);
      }
  return [...n].sort((a, b) => b[1] - a[1] || textureName(a[0]).localeCompare(textureName(b[0])));
}

export function ReplaceTextureDialog({ part: first, from: firstFrom, to: firstTo }: { part?: Part; from?: string; to?: string }) {
  const project = useEditor((s) => s.project);
  // FXA: "This map" is the map the dialog was opened on (a script may switch map while it is open).
  const [levelId] = useState(() => store.getState().levelId);
  const brush = useEditor((s) => s.brush);
  const [part, setPart] = useState<Part>(first ?? 'floor');
  const [all, setAll] = useState(false);
  const levels = useMemo(() => (project?.levels ?? []).filter((l) => all || l.id === levelId), [project, levelId, all]);
  const used = useMemo(() => texturesInUse(levels, part), [levels, part]);
  const [fromPick, setFrom] = useState(firstFrom ?? '');
  const from = used.some(([id]) => id === fromPick) ? fromPick : (used[0]?.[0] ?? '');
  const [toPick, setTo] = useState<Record<Part, string>>({
    ...{ floor: brush.floor, ceiling: brush.ceiling, wall: brush.wall },
    ...(first && firstTo ? { [first]: firstTo } : {}),
  });
  const to = toPick[part];
  const close = () => store.closeDialog();
  const ok = !!from && !!to && from !== to;
  return (
    <Modal
      title="Replace a texture everywhere"
      onClose={close}
      testId="replace-texture-dialog"
      footer={
        <>
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <button
            className="btn btn-primary"
            data-testid="replace-texture-go"
            disabled={!ok}
            onClick={() => {
              close();
              commands.replaceTextureEverywhere(from, to, [part], all, levelId);
            }}
          >
            Replace
          </button>
        </>
      }
    >
      <p className="muted small">
        Wherever the texture is on {PART_NAMES[part].toLowerCase()}, the one you choose goes in its place. Undo puts it all back in one step.
      </p>
      <Field label="Replace on">
        <select className="select" value={part} data-testid="replace-texture-part" onChange={(e) => setPart(e.target.value as Part)}>
          {(['floor', 'ceiling', 'wall'] as const).map((p) => (
            <option key={p} value={p}>
              {PART_NAMES[p]}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Where">
        <select className="select" value={all ? 'all' : 'map'} data-testid="replace-texture-where" onChange={(e) => setAll(e.target.value === 'all')}>
          <option value="map">This map</option>
          <option value="all">Every map ({project?.levels.length ?? 0})</option>
        </select>
      </Field>
      <Field label="Texture to replace">
        {used.length ? (
          <span className="replace-from">
            <TextureThumb id={from} size={28} />
            <select className="select" value={from} data-testid="replace-texture-from" onChange={(e) => setFrom(e.target.value)}>
              {used.map(([id, n]) => (
                <option key={id} value={id}>
                  {textureName(id)} ({n} {n === 1 ? 'cell' : 'cells'})
                </option>
              ))}
            </select>
          </span>
        ) : (
          <span className="muted small" data-testid="replace-texture-none">
            No {PART_NAMES[part].toLowerCase()} there yet.
          </span>
        )}
      </Field>
      <Field label="Put in its place" plain>
        <TexturePicker use={part} value={to} onChange={(id) => setTo({ ...toPick, [part]: id })} testId="replace-texture-to" />
      </Field>
      {from && from === to && <p className="warn-text">Choose a different texture to put in its place.</p>}
    </Modal>
  );
}

// ---------------------------------------------------------------- Restyle rooms…

export function RestyleRoomsDialog() {
  const floor = useEditor(() => store.floor);
  // FXA: the rooms selected when the dialog opened, on that floor (API-41: a script may select others meanwhile).
  const [opened] = useState(() => ({ floorId: store.floor?.id ?? null, selection: store.getState().selection }));
  const cells = opened.selection.cells;
  const lastStyle = useEditor((s) => s.options.roomPreset);
  const rooms = useMemo(() => (floor ? roomsInSelection(floor, cells).filter((r) => r.area.length) : []), [floor, cells]);
  const [style, setStyle] = useState(getRoomPreset(lastStyle ?? '')?.id ?? ROOM_PRESETS[0].id);
  const [parts, setParts] = useState<Record<Part, boolean>>({ floor: true, ceiling: true, wall: true });
  const [furniture, setFurniture] = useState(false);
  const p = getRoomPreset(style)!;
  const chosen = (['floor', 'ceiling', 'wall'] as const).filter((x) => parts[x]);
  const close = () => store.closeDialog();
  return (
    <Modal
      title="Restyle rooms"
      onClose={close}
      testId="restyle-dialog"
      footer={
        <>
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <button
            className="btn btn-primary"
            data-testid="restyle-go"
            disabled={!rooms.length || (!chosen.length && !furniture)}
            onClick={() => {
              close();
              if (store.floor?.id !== opened.floorId) {
                store.log('info', 'The map changed while Restyle rooms was open, so nothing was restyled.', true);
                return;
              }
              store.setSelection(opened.selection);
              commands.applyRoomStyleToRooms(style, chosen, furniture);
            }}
          >
            Restyle {rooms.length === 1 ? 'the room' : `${rooms.length} rooms`}
          </button>
        </>
      }
    >
      <p className="muted small" data-testid="restyle-count">
        {rooms.length
          ? `${rooms.length === 1 ? 'The selected room gets' : `The ${rooms.length} selected rooms get`} a room style's textures. Light, doors and what is in them stay.`
          : 'Select rooms first: double-click a room with the Select tool (V); Shift+double-click adds more.'}
      </p>
      <Field label="Room style" hint={p.description}>
        <select className="select" value={style} data-testid="restyle-style" onChange={(e) => setStyle(e.target.value)}>
          {ROOM_PRESET_GROUPS.map((g) => (
            <optgroup key={g} label={g}>
              {ROOM_PRESETS.filter((x) => x.group === g)
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </Field>
      <p className="muted small">{p.description}</p>
      {(['floor', 'ceiling', 'wall'] as const).map((x) => (
        <Field key={x} label={PART_NAMES[x]} plain>
          <span className="restyle-part">
            <TextureThumb id={p[x]} size={28} />
            <Toggle
              checked={parts[x]}
              onChange={(on) => setParts({ ...parts, [x]: on })}
              label={getTexture(p[x])?.name ?? textureName(p[x])}
              testId={`restyle-${x}`}
            />
          </span>
        </Field>
      ))}
      <Field label="Furniture" plain>
        <Toggle checked={furniture} onChange={setFurniture} label="Also put in its furniture" testId="restyle-furniture" />
      </Field>
    </Modal>
  );
}
