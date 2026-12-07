/**
 * Story tab: this map's events, the project's dialogues, the story objects
 * to place, then this map's introduction, ending and cutscenes, and the
 * project's speakers, story sequences and documents.
 */
import { BookOpen, Clapperboard, Copy, Ellipsis, Film, MapPin, MessagesSquare, Plus, Radio, Trash2, UserRound, Zap } from 'lucide-react';
import { newDialogue, newLine, newSpeaker } from '../../project/dialogue';
import { useMemo, useState, type ReactNode } from 'react';
import { makeId } from '../../project/ids';
import { newCutscene, newDocument, newEvent, newSequence, type GameEvent } from '../../project/story';
import { eventForMap, storyUse } from '../../project/story-maps';
import { eventWords } from '../../project/story-words';
import type { Episode } from '../../project/campaign';
import type { Level, Project } from '../../project/types';
import { store, useEditor } from '../store';
import { ContextMenu, type MenuItem } from './ContextMenu';
import { Segmented } from './controls';
import { SequencePick } from './storyControls';

/** Where a map is in the game: "The Signal › map 1 of 2" (in each episode it is in, with its campaign), or not in one yet. */
function mapPlace(project: Project, id: string): string {
  const places = project.episodes.flatMap((e) => {
    const i = e.levels.indexOf(id);
    if (i < 0) return [];
    const camp = project.campaigns.find((c) => c.episodes.includes(e.id));
    return [`${camp ? `${camp.name} › ` : ''}${e.name} › map ${i + 1} of ${e.levels.length}`];
  });
  return places.length ? places.join('; ') : 'in no episode yet';
}

/**
 * "Used on: Reception, Lab" (or nowhere yet) under a dialogue, document, speaker or story sequence; a story sequence
 * also by the campaigns and episodes that open or end with it.
 */
const usedOn = (maps: readonly Level[] | undefined, also: readonly string[] = []) => {
  const on = maps?.length ? `Used on: ${maps.map((l) => l.name).join(', ')}` : '';
  const as = also.length ? `${on ? '; ' : 'Used as: '}${also.join(', ')}` : '';
  return on || as ? on + as : 'Not used on a map yet';
};

/** The campaigns and episodes that open or end with a story sequence: 'the campaign "The Game" introduction'. */
function sequenceRoles(project: Project, id: string): string[] {
  const out: string[] = [];
  for (const c of project.campaigns) {
    if (c.intro === id) out.push(`the campaign "${c.name}" introduction`);
    if (c.ending === id) out.push(`the campaign "${c.name}" ending`);
  }
  for (const e of project.episodes) {
    if (e.intro === id) out.push(`the episode "${e.name}" introduction`);
    if (e.ending === id) out.push(`the episode "${e.name}" ending`);
  }
  return out;
}

/** Move or copy an event to another map; when it refers to things that map does not have, say so first. */
function sendEvent(from: Level, ev: GameEvent, to: Level, copy: boolean): void {
  const { event, lost } = eventForMap(ev, from, to, copy);
  const go = () =>
    store.edit(copy ? 'Copy event to map' : 'Move event to map', (p) => ({
      ...p,
      levels: p.levels.map((l) =>
        l.id === to.id
          ? { ...l, story: { ...l.story, events: [...l.story.events, event] } }
          : l.id === from.id && !copy
            ? { ...l, story: { ...l.story, events: l.story.events.filter((e) => e.id !== ev.id) } }
            : l,
      ),
    }));
  if (!lost.length) return void go();
  store.openDialog({
    kind: 'confirm',
    title: `${copy ? 'Copy' : 'Move'} “${ev.name}” to ${to.name}?`,
    message: `It refers to things that are not on ${to.name}: ${lost.join('; ')}. On ${to.name} those parts are left empty: pick them again there.`,
    confirmLabel: copy ? 'Copy it' : 'Move it',
    onConfirm: () => {
      store.closeDialog();
      go();
    },
  });
}

function uniqueName(base: string, taken: string[]): string {
  if (!taken.includes(base)) return base;
  for (let i = 2; ; i++) if (!taken.includes(`${base} ${i}`)) return `${base} ${i}`;
}

function StoryList({
  title,
  icon,
  items,
  empty,
  testId,
  onOpen,
  onNew,
  onCopy,
  onDelete,
  newLabel,
  more,
}: {
  title: string;
  icon: ReactNode;
  /** `warn`: an amber line under the item (an event that does nothing yet). */
  items: { id: string; name: string; note?: string; used?: string; warn?: string }[];
  empty: string;
  testId: string;
  onOpen: (id: string) => void;
  onNew: () => void;
  onCopy: (id: string) => void;
  onDelete: (id: string) => void;
  newLabel: string;
  /** More things to do with an item (a menu under its ⋯ button). */
  more?: (id: string) => MenuItem[];
}) {
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  return (
    <section className="story-list" data-testid={testId}>
      <h3 className="sub-head">
        {icon} {title}
      </h3>
      {items.length === 0 && <p className="panel-note">{empty}</p>}
      <ul>
        {items.map((it) => (
          <li key={it.id} className="story-item">
            <button className="story-item-name" data-testid={`${testId}-open-${it.id}`} onClick={() => onOpen(it.id)}>
              <span>{it.name}</span>
              {it.note && <small>{it.note}</small>}
              {it.used && (
                <small className="story-used" data-testid={`${testId}-used-${it.id}`}>
                  {it.used}
                </small>
              )}
              {it.warn && (
                <small className="story-warn" data-testid={`${testId}-warn-${it.id}`}>
                  {it.warn}
                </small>
              )}
            </button>
            {more && (
              <button
                className="icon-btn"
                aria-label={`More for ${it.name}`}
                data-testid={`${testId}-more-${it.id}`}
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  setMenu({ x: r.left, y: r.bottom + 2, items: more(it.id) });
                }}
              >
                <Ellipsis size={13} />
              </button>
            )}
            <button className="icon-btn" aria-label={`Copy ${it.name}`} data-tip="Make a copy" onClick={() => onCopy(it.id)}>
              <Copy size={13} />
            </button>
            <button className="icon-btn danger" aria-label={`Delete ${it.name}`} data-tip="Delete (Ctrl+Z brings it back)" onClick={() => onDelete(it.id)}>
              <Trash2 size={13} />
            </button>
          </li>
        ))}
      </ul>
      <button className="btn btn-small" data-testid={`${testId}-new`} onClick={onNew}>
        <Plus size={13} /> {newLabel}
      </button>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
    </section>
  );
}

/** An event in the Story tab's list: when it happens and what it does, in words; amber when it does nothing yet. */
function eventItem(e: GameEvent, project: Project | null, level?: Level) {
  if (!project) return { id: e.id, name: e.name };
  const w = eventWords(e, project, level);
  return { id: e.id, name: e.name, note: w.empty ? w.when : w.text, warn: w.empty ? 'Does nothing yet: add what happens' : undefined };
}

/** The Story tab: events and dialogues first, then `objects` (the story objects to place), then the rest. */
/** An episode's own events: they run on each map of the episode, as the map's own do. */
function EpisodeEvents({ episode }: { episode: Episode }) {
  const project = useEditor((s) => s.project);
  const events = episode.story?.events ?? [];
  const set = (label: string, fn: (list: GameEvent[]) => GameEvent[]) =>
    store.editEpisodes(label, (list) => list.map((x) => (x.id === episode.id ? { ...x, story: { ...x.story, events: fn(x.story?.events ?? []) } } : x)));
  return (
    <StoryList
      title={`Events on every map of ${episode.name}`}
      icon={<Zap size={14} />}
      testId="story-episode-events"
      empty="An episode's events run on each of its maps: a message when any of them starts, a radio call after a while, a flag that carries the story on…"
      items={events.map((e) => eventItem(e, project))}
      newLabel="New episode event"
      onOpen={(id) => store.openDialog({ kind: 'story-event', id, episode: episode.id })}
      onNew={() => {
        const ev = newEvent(
          uniqueName(
            'Episode event',
            events.map((e) => e.name),
          ),
          'start',
        );
        if (set('New episode event', (l) => [...l, ev])) store.openDialog({ kind: 'story-event', id: ev.id, episode: episode.id });
      }}
      onCopy={(id) => {
        const src = events.find((e) => e.id === id);
        if (src)
          set('Copy episode event', (l) => [
            ...l,
            {
              ...structuredClone(src),
              id: makeId('evt'),
              name: uniqueName(
                src.name,
                l.map((e) => e.name),
              ),
            },
          ]);
      }}
      onDelete={(id) => set('Delete episode event', (l) => l.filter((e) => e.id !== id))}
    />
  );
}

export function StoryPanel({ objects }: { objects?: ReactNode }) {
  const project = useEditor((s) => s.project);
  const level = useEditor((s) => s.project?.levels.find((l) => l.id === s.levelId));
  /** The project's dialogues, documents, speakers and story sequences: all of them, or those this map uses (and unused ones). */
  const [shown, setShown] = useState<'all' | 'map'>('all');
  /** An episode picked in "Story for" (its own events) instead of the map. */
  const [episodeId, setEpisodeId] = useState<string | null>(null);
  const use = useMemo(() => (project ? storyUse(project.levels, project.story) : new Map<string, Level[]>()), [project]);
  if (!project || !level) return null;
  const episode = episodeId ? (project.episodes.find((e) => e.id === episodeId) ?? null) : null;
  const picker = (
    <section className="story-context" data-testid="story-context">
      <label className="field stacked">
        <span className="field-label">
          <MapPin size={13} /> Story for
        </span>
        <select
          className="select"
          value={episode ? `episode:${episode.id}` : level.id}
          data-testid="story-map-pick"
          onChange={(e) => {
            const v = e.target.value;
            if (v.startsWith('episode:')) return setEpisodeId(v.slice(8));
            setEpisodeId(null);
            if (v !== level.id) store.switchLevel(v);
          }}
        >
          <optgroup label="Maps">
            {project.levels.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </optgroup>
          {project.episodes.length > 0 && (
            <optgroup label="Episodes (events on each of their maps)">
              {project.episodes.map((e) => (
                <option key={e.id} value={`episode:${e.id}`}>
                  Episode: {e.name}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </label>
      <p className="panel-note" data-testid="story-where">
        {episode
          ? `The episode ${episode.name} (${episode.levels.length} map${episode.levels.length === 1 ? '' : 's'}). Its events run on each of its maps, as each map's own do.`
          : `${level.name} (${mapPlace(project, level.id)}). Its events, cutscenes, objectives, intro and ending belong to this map only.`}
      </p>
    </section>
  );
  if (episode)
    return (
      <div className="story-panel">
        {picker}
        <EpisodeEvents episode={episode} />
      </div>
    );
  const ls = level.story;
  const story = project.story;
  const others = project.levels.filter((l) => l.id !== level.id);
  /** Is a project item shown under the filter? With "This map": used here, or used nowhere yet. */
  const here = (id: string) => shown === 'all' || !use.get(id)?.length || use.get(id)!.some((l) => l.id === level.id);
  const withUse = <T extends { id: string }>(list: T[]) => list.filter((x) => here(x.id)).map((x) => ({ ...x, used: usedOn(use.get(x.id)) }));
  return (
    <div className="story-panel">
      {picker}
      <StoryList
        title="Events on this map"
        icon={<Zap size={14} />}
        testId="story-events"
        empty="Events make things happen: when the player walks somewhere, picks something up or kills an enemy, show a message, open a door, play a cutscene…"
        items={ls.events.map((e) => eventItem(e, project, level))}
        newLabel="New event"
        more={(id) => {
          const ev = ls.events.find((e) => e.id === id);
          if (!ev || !others.length) return [{ label: 'There is no other map yet', disabled: true }];
          return [
            ...others.map((to) => ({ label: `Move to map: ${to.name}`, action: () => sendEvent(level, ev, to, false) })),
            { separator: true as const },
            ...others.map((to) => ({ label: `Copy to map: ${to.name}`, action: () => sendEvent(level, ev, to, true) })),
          ];
        }}
        onOpen={(id) => store.openDialog({ kind: 'story-event', id })}
        onNew={() => {
          const ev = newEvent(
            uniqueName(
              'Event',
              ls.events.map((e) => e.name),
            ),
            'enter',
          );
          if (store.editLevelStory('New event', (s) => ({ ...s, events: [...s.events, ev] }))) store.openDialog({ kind: 'story-event', id: ev.id });
        }}
        onCopy={(id) => {
          const src = ls.events.find((e) => e.id === id);
          if (src)
            store.editLevelStory('Copy event', (s) => ({
              ...s,
              events: [
                ...s.events,
                {
                  ...structuredClone(src),
                  id: makeId('evt'),
                  name: uniqueName(
                    src.name,
                    s.events.map((e) => e.name),
                  ),
                },
              ],
            }));
        }}
        onDelete={(id) => store.editLevelStory('Delete event', (s) => ({ ...s, events: s.events.filter((e) => e.id !== id) }))}
      />

      <section className="story-filter" data-testid="story-filter-row">
        <span className="field-label">Dialogues, documents, speakers and story (shared by every map)</span>
        <Segmented<'all' | 'map'>
          value={shown}
          testId="story-filter"
          options={[
            { value: 'all', label: 'All' },
            { value: 'map', label: 'This map' },
          ]}
          onChange={setShown}
        />
      </section>
      <StoryList
        title="Dialogues (all maps)"
        icon={<MessagesSquare size={14} />}
        testId="story-dialogues"
        empty="Conversations: lines with speakers and voices, and choices for the player. Start one from an event, a cutscene, or a Person to talk to."
        items={withUse(
          story.dialogues.map((d) => ({
            id: d.id,
            name: d.name,
            note: `${d.lines.length} line${d.lines.length === 1 ? '' : 's'}${d.lines.some((l) => l.choices.length) ? ' · choices' : ''}${d.pause ? '' : ' · over the action'}`,
          })),
        )}
        newLabel="New dialogue"
        onOpen={(id) => store.openDialog({ kind: 'story-dialogue', id })}
        onNew={() => {
          const d = newDialogue(
            uniqueName(
              'Dialogue',
              story.dialogues.map((x) => x.name),
            ),
            { lines: [newLine({ speaker: story.speakers[0]?.id ?? null })] },
          );
          if (store.editStory('New dialogue', (s) => ({ ...s, dialogues: [...s.dialogues, d] }))) store.openDialog({ kind: 'story-dialogue', id: d.id });
        }}
        onCopy={(id) => {
          const src = story.dialogues.find((d) => d.id === id);
          if (!src) return;
          // New line ids, with the jumps between lines kept.
          const ids = new Map(src.lines.map((l) => [l.id, makeId('lin')]));
          const to = (x: string | null) => (x && ids.has(x) ? ids.get(x)! : x);
          store.editStory('Copy dialogue', (s) => ({
            ...s,
            dialogues: [
              ...s.dialogues,
              {
                ...structuredClone(src),
                id: makeId('dlg'),
                name: uniqueName(
                  src.name,
                  s.dialogues.map((d) => d.name),
                ),
                lines: src.lines.map((l) => ({
                  ...structuredClone(l),
                  id: ids.get(l.id)!,
                  next: to(l.next) ?? 'next',
                  choices: l.choices.map((c) => ({ ...c, id: makeId('chc'), goto: to(c.goto) })),
                })),
              },
            ],
          }));
        }}
        onDelete={(id) => store.editStory('Delete dialogue', (s) => ({ ...s, dialogues: s.dialogues.filter((d) => d.id !== id) }))}
      />

      {objects}

      <section className="story-list">
        <h3 className="sub-head">
          <Film size={14} /> This map: before and after
        </h3>
        <label className="field stacked">
          <span className="field-label">Story before the map</span>
          <SequencePick
            value={ls.intro}
            testId="story-map-intro"
            onChange={(v) => store.editLevelStory('Change map introduction', (s) => ({ ...s, intro: v }))}
          />
        </label>
        <label className="field stacked">
          <span className="field-label">Story when it is finished</span>
          <SequencePick value={ls.outro} testId="story-map-outro" onChange={(v) => store.editLevelStory('Change map ending', (s) => ({ ...s, outro: v }))} />
        </label>
      </section>

      <StoryList
        title="Cutscenes on this map"
        icon={<Clapperboard size={14} />}
        testId="story-cutscenes"
        empty="A cutscene moves the camera through the map and makes things happen while the player watches. Start one from an event."
        items={ls.cutscenes.map((c) => ({ id: c.id, name: c.name, note: `${c.steps.length} step${c.steps.length === 1 ? '' : 's'}` }))}
        newLabel="New cutscene"
        onOpen={(id) => store.openDialog({ kind: 'story-cutscene', id })}
        onNew={() => {
          const c = newCutscene(
            uniqueName(
              'Cutscene',
              ls.cutscenes.map((x) => x.name),
            ),
          );
          if (store.editLevelStory('New cutscene', (s) => ({ ...s, cutscenes: [...s.cutscenes, c] }))) store.openDialog({ kind: 'story-cutscene', id: c.id });
        }}
        onCopy={(id) => {
          const src = ls.cutscenes.find((c) => c.id === id);
          if (src)
            store.editLevelStory('Copy cutscene', (s) => ({
              ...s,
              cutscenes: [
                ...s.cutscenes,
                {
                  ...structuredClone(src),
                  id: makeId('cut'),
                  name: uniqueName(
                    src.name,
                    s.cutscenes.map((c) => c.name),
                  ),
                },
              ],
            }));
        }}
        onDelete={(id) =>
          store.editLevelStory('Delete cutscene', (s) => ({
            ...s,
            cutscenes: s.cutscenes.filter((c) => c.id !== id),
            events: s.events.map((e) => ({ ...e, actions: e.actions.filter((a) => !(a.do === 'cutscene' && a.id === id)) })),
          }))
        }
      />

      <StoryList
        title="Speakers (all maps)"
        icon={<UserRound size={14} />}
        testId="story-speakers"
        empty="Who talks in dialogues: a name, a portrait or an intercom look, and a voice."
        items={withUse(
          story.speakers.map((sp) => ({
            id: sp.id,
            name: sp.name,
            note: `${sp.style === 'radio' ? 'Intercom or radio' : 'Dialogue box'}${sp.speak ? ' · spoken' : ' · text only'}`,
          })),
        )}
        newLabel="New speaker"
        onOpen={(id) => store.openDialog({ kind: 'story-speaker', id })}
        onNew={() => {
          const sp = newSpeaker(
            uniqueName(
              'Speaker',
              story.speakers.map((x) => x.name),
            ),
          );
          if (store.editStory('New speaker', (s) => ({ ...s, speakers: [...s.speakers, sp] }))) store.openDialog({ kind: 'story-speaker', id: sp.id });
        }}
        onCopy={(id) => {
          const src = story.speakers.find((x) => x.id === id);
          if (src)
            store.editStory('Copy speaker', (s) => ({
              ...s,
              speakers: [
                ...s.speakers,
                {
                  ...structuredClone(src),
                  id: makeId('spk'),
                  name: uniqueName(
                    src.name,
                    s.speakers.map((x) => x.name),
                  ),
                },
              ],
            }));
        }}
        onDelete={(id) =>
          // Their lines are said by the narrator from now on.
          store.editStory('Delete speaker', (s) => ({
            ...s,
            speakers: s.speakers.filter((x) => x.id !== id),
            dialogues: s.dialogues.map((d) => ({ ...d, lines: d.lines.map((l) => (l.speaker === id ? { ...l, speaker: null } : l)) })),
          }))
        }
      />
      {!story.speakers.length && (
        <div className="btn-row">
          <button
            className="btn btn-small"
            data-testid="story-speakers-intercom"
            onClick={() => {
              const sp = newSpeaker('Intercom', { style: 'radio', color: '#7dff9a' });
              if (store.editStory('New speaker', (s) => ({ ...s, speakers: [...s.speakers, sp] }))) store.openDialog({ kind: 'story-speaker', id: sp.id });
            }}
          >
            <Radio size={13} /> Add an intercom voice
          </button>
        </div>
      )}

      <StoryList
        title="Story sequences (all maps)"
        icon={<Film size={14} />}
        testId="story-seqs"
        empty="Slides with pictures, text, music and narration: for the opening, between maps, the ending, or from an event."
        items={withUse(story.sequences.map((q) => ({ id: q.id, name: q.name, note: `${q.slides.length} slide${q.slides.length === 1 ? '' : 's'}` }))).map(
          (q) => ({
            ...q,
            used: usedOn(use.get(q.id), sequenceRoles(project, q.id)),
          }),
        )}
        newLabel="New story sequence"
        onOpen={(id) => store.openDialog({ kind: 'story-seq', id })}
        onNew={() => {
          const q = newSequence(
            uniqueName(
              'Story',
              story.sequences.map((x) => x.name),
            ),
          );
          if (store.editStory('New story sequence', (s) => ({ ...s, sequences: [...s.sequences, q] }))) store.openDialog({ kind: 'story-seq', id: q.id });
        }}
        onCopy={(id) => {
          const src = story.sequences.find((q) => q.id === id);
          if (src)
            store.editStory('Copy story sequence', (s) => ({
              ...s,
              sequences: [
                ...s.sequences,
                {
                  ...structuredClone(src),
                  id: makeId('seq'),
                  name: uniqueName(
                    src.name,
                    s.sequences.map((q) => q.name),
                  ),
                  slides: src.slides.map((sl) => ({ ...sl, id: makeId('sld') })),
                },
              ],
            }));
        }}
        onDelete={(id) => store.editStory('Delete story sequence', (s) => ({ ...s, sequences: s.sequences.filter((q) => q.id !== id) }))}
      />

      <StoryList
        title="Documents (all maps)"
        icon={<BookOpen size={14} />}
        testId="story-docs"
        empty="Notes, journals, letters, reports and computer files. Put a Document or a computer on the map and choose which one it shows."
        items={withUse(story.documents.map((d) => ({ id: d.id, name: d.name, note: d.title || undefined })))}
        newLabel="New document"
        onOpen={(id) => store.openDialog({ kind: 'story-doc', id })}
        onNew={() => {
          const d = newDocument(
            uniqueName(
              'Note',
              story.documents.map((x) => x.name),
            ),
            'note',
            '',
          );
          if (store.editStory('New document', (s) => ({ ...s, documents: [...s.documents, d] }))) store.openDialog({ kind: 'story-doc', id: d.id });
        }}
        onCopy={(id) => {
          const src = story.documents.find((d) => d.id === id);
          if (src)
            store.editStory('Copy document', (s) => ({
              ...s,
              documents: [
                ...s.documents,
                {
                  ...structuredClone(src),
                  id: makeId('doc'),
                  name: uniqueName(
                    src.name,
                    s.documents.map((d) => d.name),
                  ),
                },
              ],
            }));
        }}
        onDelete={(id) => store.editStory('Delete document', (s) => ({ ...s, documents: s.documents.filter((d) => d.id !== id) }))}
      />
    </div>
  );
}
