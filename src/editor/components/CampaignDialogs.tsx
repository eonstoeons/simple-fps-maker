/**
 * Episodes and campaigns: the Campaigns side panel and the two editors.
 * An episode is maps in order; a campaign is episodes in order, played as one
 * game with a title screen.
 */
import { ArrowDown, ArrowUp, Copy, Download, Flag, Layers, Play, Plus, Trash2, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import {
  copyEpisode,
  episodeUsers,
  newCampaign,
  newEpisode,
  withoutEpisode,
  type Campaign,
  type CarryRules,
  type Episode,
  type PlayTarget,
} from '../../project/campaign';
import { makeId } from '../../project/ids';
import { DIFFICULTIES } from '../../project/rules';
import type { Difficulty } from '../../project/types';
import { store, useEditor } from '../store';
import { setEpisodeMaps } from '../episodeMaps';
import { mapTypesOf } from '../../project/mapTypes';
import { Field, Segmented, Toggle } from './controls';
import { Modal } from './Dialogs';
import { ImportPartsButton } from './ImportPartsDialog';
import { CommitText, PicturePick, SequencePick, SoundPick } from './storyControls';

const close = () => store.closeDialog();
const DIFF_NAMES: Record<Difficulty, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard', insane: 'Insane' };

function uniqueName(base: string, taken: string[]): string {
  if (!taken.includes(base)) return base;
  for (let i = 2; ; i++) if (!taken.includes(`${base} ${i}`)) return `${base} ${i}`;
}

function play(target: PlayTarget) {
  store.closeDialog();
  store.startPlay(target, true);
}

/** An ordered list of names with up, down and remove, and a menu to add more. */
function OrderedPicker({
  ids,
  all,
  onChange,
  testId,
  addLabel,
  empty,
}: {
  ids: string[];
  all: { id: string; name: string }[];
  onChange: (ids: string[], label: string) => void;
  testId: string;
  addLabel: string;
  empty: string;
}) {
  const [adding, setAdding] = useState('');
  const name = (id: string) => all.find((x) => x.id === id)?.name ?? '(missing)';
  const left = all.filter((x) => !ids.includes(x.id));
  const pick = adding && left.some((x) => x.id === adding) ? adding : (left[0]?.id ?? '');
  const move = (i: number, d: number) => {
    const out = [...ids];
    [out[i], out[i + d]] = [out[i + d], out[i]];
    onChange(out, 'Change order');
  };
  return (
    <div className="ordered" data-testid={testId}>
      {ids.length === 0 && <p className="panel-note">{empty}</p>}
      <ol>
        {ids.map((id, i) => (
          <li key={id} data-testid={`${testId}-item-${i}`}>
            <span className="ordered-num">{i + 1}</span>
            <span className="ordered-name">{name(id)}</span>
            <button className="icon-btn" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>
              <ArrowUp size={14} />
            </button>
            <button className="icon-btn" aria-label="Move down" disabled={i === ids.length - 1} onClick={() => move(i, 1)}>
              <ArrowDown size={14} />
            </button>
            <button
              className="icon-btn danger"
              aria-label={`Take out ${name(id)}`}
              onClick={() =>
                onChange(
                  ids.filter((x) => x !== id),
                  'Take out',
                )
              }
            >
              <X size={14} />
            </button>
          </li>
        ))}
      </ol>
      {left.length > 0 && (
        <div className="pick-row">
          <select className="select" value={pick} data-testid={`${testId}-add-choice`} onChange={(e) => setAdding(e.target.value)}>
            {left.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
          <button className="btn btn-small" data-testid={`${testId}-add`} onClick={() => pick && onChange([...ids, pick], addLabel)}>
            <Plus size={13} /> {addLabel}
          </button>
          {left.length > 1 && (
            <button className="btn btn-small" data-testid={`${testId}-add-all`} onClick={() => onChange([...ids, ...left.map((x) => x.id)], 'Add all')}>
              Add all
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function CarryEditor({ value, onChange, testId }: { value: CarryRules; onChange: (v: CarryRules) => void; testId: string }) {
  return (
    <div className="story-row" data-testid={testId}>
      <Toggle checked={value.health} testId={`${testId}-health`} label="Health and armour" onChange={(v) => onChange({ ...value, health: v })} />
      <Toggle checked={value.weapons} testId={`${testId}-weapons`} label="Weapons" onChange={(v) => onChange({ ...value, weapons: v })} />
      <Toggle checked={value.ammo} testId={`${testId}-ammo`} label="Ammunition" onChange={(v) => onChange({ ...value, ammo: v })} />
    </div>
  );
}

// ---------------------------------------------------------------- side panel

function Row({
  name,
  note,
  onOpen,
  onPlay,
  onCopy,
  onDelete,
  testId,
}: {
  name: string;
  note: string;
  onOpen: () => void;
  onPlay: () => void;
  onCopy: () => void;
  onDelete: () => void;
  testId: string;
}) {
  return (
    <li className="story-item">
      <button className="story-item-name" data-testid={`${testId}-open`} onClick={onOpen}>
        <span>{name}</span>
        <small>{note}</small>
      </button>
      <button className="icon-btn" aria-label={`Play ${name}`} data-tip="Play it from its title screen" data-testid={`${testId}-play`} onClick={onPlay}>
        <Play size={13} />
      </button>
      <button className="icon-btn" aria-label={`Copy ${name}`} data-tip="Make a copy" onClick={onCopy}>
        <Copy size={13} />
      </button>
      <button className="icon-btn danger" aria-label={`Delete ${name}`} data-tip="Delete (Ctrl+Z brings it back). Its maps are not deleted." onClick={onDelete}>
        <Trash2 size={13} />
      </button>
    </li>
  );
}

export function CampaignsPanel() {
  const project = useEditor((s) => s.project);
  const levelId = useEditor((s) => s.levelId);
  if (!project) return null;
  const { episodes, campaigns, levels } = project;
  return (
    <div className="story-panel">
      <p className="panel-note">
        An <strong>episode</strong> is some of your maps in order. A <strong>campaign</strong> is episodes in order, played as one game with a title screen. A
        map can be in more than one episode.
      </p>
      <section className="story-list" data-testid="episodes-list">
        <h3 className="sub-head">
          <Layers size={14} /> Episodes
        </h3>
        {episodes.length === 0 && <p className="panel-note">No episodes yet.</p>}
        <ul>
          {episodes.map((e) => (
            <Row
              key={e.id}
              testId={`episode-${e.id}`}
              name={e.name}
              note={`${e.levels.length} map${e.levels.length === 1 ? '' : 's'}`}
              onOpen={() => store.openDialog({ kind: 'episode', id: e.id })}
              onPlay={() => play({ kind: 'episode', id: e.id })}
              // A copy gets copies of the maps (and of the story only for this episode): changing one never changes the other.
              onCopy={() =>
                store.edit(
                  'Copy episode',
                  (p) =>
                    copyEpisode(
                      p,
                      e.id,
                      uniqueName(
                        e.name,
                        p.episodes.map((x) => x.name),
                      ),
                    )?.project ?? p,
                )
              }
              onDelete={() => {
                const users = episodeUsers(project, e.id);
                const del = () => store.edit('Delete episode', (p) => withoutEpisode(p, e.id));
                if (!users.length) del();
                else
                  store.openDialog({
                    kind: 'confirm',
                    title: `Delete ${e.name}?`,
                    message: `It is used by ${users.join(', ')}. Deleting it takes it out of them; story that goes to it then goes to the map it names, if any (Problems lists each one). Its maps stay.`,
                    confirmLabel: 'Delete episode',
                    danger: true,
                    onConfirm: () => {
                      store.closeDialog();
                      del();
                    },
                  });
              }}
            />
          ))}
        </ul>
        <button
          className="btn btn-small"
          data-testid="episode-new"
          onClick={() => {
            const ep = newEpisode(
              uniqueName(
                `Episode ${episodes.length + 1}`,
                episodes.map((x) => x.name),
              ),
              // The map being edited, when it is in no episode yet (add more in the window that opens).
              levelId && levels.some((l) => l.id === levelId && mapTypesOf(l).campaign) && !episodes.some((x) => x.levels.includes(levelId)) ? [levelId] : [],
            );
            // With one campaign, a new episode goes into it (last), so the campaign plays it and a "go to" it follows the
            // campaign's order on; with more, a note says it is in none yet.
            const only = campaigns.length === 1 ? campaigns[0] : null;
            const ok = store.edit('New episode', (p) => ({
              ...p,
              episodes: [...p.episodes, ep],
              campaigns: only ? p.campaigns.map((c) => (c.id === only.id ? { ...c, episodes: [...c.episodes, ep.id] } : c)) : p.campaigns,
            }));
            if (!ok) return;
            if (only)
              store.log(
                'info',
                `${ep.name} is in the campaign "${only.name}" too, after its other episodes. Take it out in the campaign's window if players should get there only by a "go to".`,
                true,
              );
            else if (campaigns.length > 1)
              store.log('info', `${ep.name} is in no campaign yet: add it in a campaign's window. Until then players get there only by a "go to".`, true);
            store.openDialog({ kind: 'episode', id: ep.id });
          }}
        >
          <Plus size={13} /> New episode
        </button>
      </section>
      <section className="story-list" data-testid="campaigns-list">
        <h3 className="sub-head">
          <Flag size={14} /> Campaigns
        </h3>
        {campaigns.length === 0 && <p className="panel-note">No campaigns yet. Without one, the game plays every map in order.</p>}
        <ul>
          {campaigns.map((c) => (
            <Row
              key={c.id}
              testId={`campaign-${c.id}`}
              name={c.name}
              note={`${c.episodes.length} episode${c.episodes.length === 1 ? '' : 's'}`}
              onOpen={() => store.openDialog({ kind: 'campaign', id: c.id })}
              onPlay={() => play({ kind: 'campaign', id: c.id })}
              onCopy={() =>
                store.editCampaigns('Copy campaign', (list) => [
                  ...list,
                  {
                    ...structuredClone(c),
                    id: makeId('cmp'),
                    name: uniqueName(
                      c.name,
                      list.map((x) => x.name),
                    ),
                  },
                ])
              }
              onDelete={() => store.editCampaigns('Delete campaign', (list) => list.filter((x) => x.id !== c.id))}
            />
          ))}
        </ul>
        <button
          className="btn btn-small"
          data-testid="campaign-new"
          onClick={() => {
            const c = newCampaign(
              uniqueName(
                'Campaign',
                campaigns.map((x) => x.name),
              ),
              episodes.map((e) => e.id),
              project.settings.difficulty.default,
            );
            if (store.editCampaigns('New campaign', (list) => [...list, c])) store.openDialog({ kind: 'campaign', id: c.id });
          }}
        >
          <Plus size={13} /> New campaign
        </button>
      </section>
      <div className="btn-row">
        <button className="btn btn-small" data-testid="play-whole-game" onClick={() => play({ kind: 'maps' })}>
          <Play size={13} /> Play every map from the title screen
        </button>
        <button className="btn btn-small btn-primary" data-testid="open-export" onClick={() => store.openDialog({ kind: 'export' })}>
          <Download size={13} /> Export the game…
        </button>
      </div>
      <ImportPartsButton />
    </div>
  );
}

// ---------------------------------------------------------------- editors

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <h3 className="sub-head">{title}</h3>
      {children}
    </>
  );
}

export function EpisodeDialog({ id }: { id: string }) {
  const ep = useEditor((s) => s.project?.episodes.find((e) => e.id === id));
  const levels = useEditor((s) => s.project?.levels ?? []);
  if (!ep) return null;
  const set = (label: string, patch: Partial<Episode>) => store.editEpisodes(label, (list) => list.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  return (
    <Modal
      title={`Episode: ${ep.name}`}
      wide
      onClose={close}
      testId="episode-dialog"
      footer={
        <>
          <button className="btn" data-testid="episode-play" disabled={!ep.levels.length} onClick={() => play({ kind: 'episode', id })}>
            <Play size={14} /> Play it
          </button>
          <button className="btn btn-primary" data-testid="episode-done" onClick={close}>
            Done
          </button>
        </>
      }
    >
      <div className="story-form">
        <div className="story-grid">
          <Field label="Name" stacked>
            <CommitText value={ep.name} maxLength={80} testId="episode-name" onCommit={(v) => set('Rename episode', { name: v || 'Episode' })} />
          </Field>
          <Field label="Starts on" stacked hint="When this episode is played on its own. Campaigns have their own setting.">
            <select
              className="select"
              value={ep.difficulty ?? ''}
              data-testid="episode-difficulty"
              onChange={(e) => set('Change difficulty', { difficulty: (e.target.value || null) as Difficulty | null })}
            >
              <option value="">The game's difficulty</option>
              {DIFFICULTIES.map((d) => (
                <option key={d} value={d}>
                  {DIFF_NAMES[d]}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Description" stacked>
          <CommitText
            multiline
            rows={2}
            maxLength={1000}
            value={ep.description}
            testId="episode-description"
            onCommit={(v) => set('Change description', { description: v })}
          />
        </Field>
        <Section title="Maps, in order">
          <OrderedPicker
            ids={ep.levels}
            all={levels.map((l) => ({ id: l.id, name: l.name }))}
            testId="episode-maps"
            addLabel="Add map"
            empty="No maps yet. Add them below."
            // Only Campaign maps go in an episode: adding another asks first (spec 1 §4.3).
            onChange={(ids, label) => setEpisodeMaps(id, ids, label)}
          />
        </Section>
        <Section title="Pictures and story">
          <div className="story-grid">
            <Field label="Cover (in menus)" stacked>
              <PicturePick value={ep.cover} testId="episode-cover" onChange={(v) => set('Change cover', { cover: v })} />
            </Field>
            <Field label="Title card picture" stacked>
              <PicturePick value={ep.titleImage} testId="episode-title-image" onChange={(v) => set('Change title picture', { titleImage: v })} />
            </Field>
            <Field label="Story before the first map" stacked>
              <SequencePick value={ep.intro} testId="episode-intro" onChange={(v) => set('Change episode introduction', { intro: v })} />
            </Field>
            <Field label="Story after the last map" stacked>
              <SequencePick value={ep.ending} testId="episode-ending" onChange={(v) => set('Change episode ending', { ending: v })} />
            </Field>
          </div>
        </Section>
      </div>
    </Modal>
  );
}

export function CampaignDialog({ id }: { id: string }) {
  const c = useEditor((s) => s.project?.campaigns.find((x) => x.id === id));
  const episodes = useEditor((s) => s.project?.episodes ?? []);
  if (!c) return null;
  const set = (label: string, patch: Partial<Campaign>) => store.editCampaigns(label, (list) => list.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const d = c.difficulty;
  return (
    <Modal
      title={`Campaign: ${c.name}`}
      wide
      onClose={close}
      testId="campaign-dialog"
      footer={
        <>
          <button className="btn" data-testid="campaign-play" disabled={!c.episodes.length} onClick={() => play({ kind: 'campaign', id })}>
            <Play size={14} /> Play from the title screen
          </button>
          <button className="btn btn-primary" data-testid="campaign-done" onClick={close}>
            Done
          </button>
        </>
      }
    >
      <div className="story-form">
        <Field label="Name" stacked>
          <CommitText value={c.name} maxLength={80} testId="campaign-name" onCommit={(v) => set('Rename campaign', { name: v || 'Campaign' })} />
        </Field>
        <Field label="Description" stacked>
          <CommitText
            multiline
            rows={2}
            maxLength={1000}
            value={c.description}
            testId="campaign-description"
            onCommit={(v) => set('Change description', { description: v })}
          />
        </Field>
        <Section title="Episodes, in order">
          <OrderedPicker
            ids={c.episodes}
            all={episodes.map((e) => ({ id: e.id, name: e.name }))}
            testId="campaign-episodes"
            addLabel="Add episode"
            empty={episodes.length ? 'No episodes yet. Add them below.' : 'Make an episode first (Campaigns tab → New episode).'}
            onChange={(ids, label) => set(label, { episodes: ids })}
          />
        </Section>
        <Section title="Difficulty">
          <div className="story-row">
            <Toggle
              checked={d.choose}
              testId="campaign-choose"
              label="Players choose it when they start"
              onChange={(v) => set('Change difficulty', { difficulty: { ...d, choose: v } })}
            />
            <Toggle
              checked={d.changeBetweenEpisodes}
              testId="campaign-change-between"
              label="They can change it before each episode"
              onChange={(v) => set('Change difficulty', { difficulty: { ...d, changeBetweenEpisodes: v } })}
            />
          </div>
          <Field label={d.choose ? 'Picked at first' : 'Everyone plays on'} plain>
            <Segmented<Difficulty>
              value={d.default}
              testId="campaign-difficulty"
              options={DIFFICULTIES.map((x) => ({ value: x, label: DIFF_NAMES[x] }))}
              onChange={(v) => set('Change difficulty', { difficulty: { ...d, default: v } })}
            />
          </Field>
        </Section>
        <Section title="What the player keeps">
          <p className="panel-note">From one map to the next, inside an episode:</p>
          <CarryEditor value={c.carryMaps} testId="campaign-carry-maps" onChange={(v) => set('Change what is kept', { carryMaps: v })} />
          <p className="panel-note">From the end of one episode into the next:</p>
          <CarryEditor value={c.carryEpisodes} testId="campaign-carry-episodes" onChange={(v) => set('Change what is kept', { carryEpisodes: v })} />
        </Section>
        <Section title="Screens">
          <div className="story-row">
            <Toggle
              checked={c.titleCards}
              testId="campaign-title-cards"
              label="Show each episode's title card"
              onChange={(v) => set('Change screens', { titleCards: v })}
            />
            <Toggle checked={c.stats} testId="campaign-stats" label="Show the score after each map" onChange={(v) => set('Change screens', { stats: v })} />
            <Toggle checked={c.preview} testId="campaign-preview" label="Say what comes next" onChange={(v) => set('Change screens', { preview: v })} />
          </div>
        </Section>
        <Section title="Pictures, music and story">
          <div className="story-grid">
            <Field label="Title screen picture" stacked>
              <PicturePick value={c.titleImage} testId="campaign-title-image" onChange={(v) => set('Change title picture', { titleImage: v })} />
            </Field>
            <Field label="Cover (in menus)" stacked>
              <PicturePick value={c.cover} testId="campaign-cover" onChange={(v) => set('Change cover', { cover: v })} />
            </Field>
            <Field label="Title screen music" stacked>
              <SoundPick value={c.titleMusic} testId="campaign-title-music" onChange={(v) => set('Change title music', { titleMusic: v })} />
            </Field>
            <Field label="Music between maps" stacked>
              <SoundPick value={c.transitionMusic} testId="campaign-transition-music" onChange={(v) => set('Change music', { transitionMusic: v })} />
            </Field>
            <Field label="Opening story" stacked>
              <SequencePick value={c.intro} testId="campaign-intro" onChange={(v) => set('Change opening', { intro: v })} />
            </Field>
            <Field label="Ending story" stacked>
              <SequencePick value={c.ending} testId="campaign-ending" onChange={(v) => set('Change ending', { ending: v })} />
            </Field>
          </div>
        </Section>
      </div>
    </Modal>
  );
}
