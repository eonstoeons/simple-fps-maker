/**
 * The Export window's "What to include" part (spec 1, §8.1–8.3): Everything (one click, as always), a saved export
 * preset, or Choose What to Include (campaigns, episodes, maps, every Horde map, every Arena map), saved as a named
 * preset; and the export summary of what the game will hold.
 */
import { AlertTriangle } from 'lucide-react';
import { useState } from 'react';
import { MAP_TYPE_NAMES, mapTypesOf, MAP_TYPES } from '../../project/mapTypes';
import { EMPTY_SELECTION, exportSummary, included, isArenaMap, isHordeMap, presetProblems, type ExportSelection } from '../../project/release';
import type { Episode } from '../../project/campaign';
import type { Level, Project } from '../../project/types';
import { deletePreset, presetsOf, savePreset } from '../releases';

/** 'all' (everything), 'custom' (chosen here, not saved), or a preset's id. */
export type IncludeChoice = string;

const toggled = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

/** The export summary: what the exported game holds. */
export function ExportSummaryTable({ part }: { part: Project }) {
  const s = exportSummary(part);
  const rows: [string, string, number][] = [
    ['campaigns', 'Campaigns', s.campaigns],
    ['episodes', 'Episodes', s.episodes],
    ['campaign-maps', 'Campaign maps', s.campaignMaps],
    ['coop-maps', 'Co-op maps', s.coopMaps],
    ['horde-maps', 'Horde maps', s.hordeMaps],
    ['deathmatch-maps', 'Deathmatch maps', s.deathmatchMaps],
    ['team-maps', 'Team maps', s.teamMaps],
    ['unique-maps', 'Maps in all (each counted once)', s.uniqueMaps],
    ['assets', 'Your own pictures and sounds', s.assets],
  ];
  return (
    <table className="export-summary" data-testid="export-summary">
      <tbody>
        {rows.map(([id, label, n]) => (
          <tr key={id} data-testid={`export-summary-${id}`}>
            <td>{label}</td>
            <td>{n}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function MapRow({ l, sel, kept, onTick }: { l: Level; sel: ExportSelection; kept: Set<string>; onTick: () => void }) {
  const t = mapTypesOf(l);
  return (
    <label className={`check-row export-pick${kept.has(l.id) ? '' : ' muted'}`}>
      <input type="checkbox" checked={sel.maps.includes(l.id)} data-testid={`export-pick-${l.id}`} onChange={onTick} />
      <span>{l.name}</span>
      <small className="muted">
        {MAP_TYPES.filter((x) => t[x])
          .map((x) => MAP_TYPE_NAMES[x])
          .join(' · ')}
      </small>
    </label>
  );
}

/** The tree of what can be ticked. Rows not included (with these ticks) are dimmed. */
function IncludeTree({ project, sel, onChange }: { project: Project; sel: ExportSelection; onChange: (s: ExportSelection) => void }) {
  const kept = included(project, sel).levels;
  const byId = new Map(project.levels.map((l) => [l.id, l]));
  const epById = new Map(project.episodes.map((e) => [e.id, e]));
  const tickMap = (id: string) => onChange({ ...sel, maps: toggled(sel.maps, id) });
  const episodeBlock = (e: Episode) => (
    <div key={e.id} className="export-pick-group">
      <label className="check-row export-pick">
        <input
          type="checkbox"
          checked={sel.episodes.includes(e.id)}
          data-testid={`export-pick-${e.id}`}
          onChange={() => onChange({ ...sel, episodes: toggled(sel.episodes, e.id) })}
        />
        <span>Episode: {e.name}</span>
      </label>
      <div className="export-pick-inner">
        {e.levels
          .map((id) => byId.get(id))
          .filter((l): l is Level => !!l)
          .map((l) => (
            <MapRow key={l.id} l={l} sel={sel} kept={kept} onTick={() => tickMap(l.id)} />
          ))}
      </div>
    </div>
  );
  const inCampaign = new Set(project.campaigns.flatMap((c) => c.episodes));
  const inEpisode = new Set(project.episodes.flatMap((e) => e.levels));
  const horde = project.levels.filter((l) => !inEpisode.has(l.id) && isHordeMap(l));
  const arena = project.levels.filter((l) => !inEpisode.has(l.id) && !isHordeMap(l) && isArenaMap(l));
  const others = project.levels.filter((l) => !inEpisode.has(l.id) && !isHordeMap(l) && !isArenaMap(l));
  return (
    <div className="export-include-tree" data-testid="export-include-tree">
      <p className="panel-note">
        Tick what the game includes. Ticking a map or an episode brings what it belongs to; ticking inside a campaign keeps only what is ticked in it. The
        pictures, sounds and story they use always come with them.
      </p>
      {project.campaigns.map((c) => (
        <div key={c.id} className="export-pick-group">
          <label className="check-row export-pick">
            <input
              type="checkbox"
              checked={sel.campaigns.includes(c.id)}
              data-testid={`export-pick-${c.id}`}
              onChange={() => onChange({ ...sel, campaigns: toggled(sel.campaigns, c.id) })}
            />
            <strong>Campaign: {c.name}</strong>
          </label>
          <div className="export-pick-inner">
            {c.episodes
              .map((id) => epById.get(id))
              .filter((e): e is Episode => !!e)
              .map(episodeBlock)}
          </div>
        </div>
      ))}
      {project.episodes.filter((e) => !inCampaign.has(e.id)).map(episodeBlock)}
      {project.settings.multiplayer.enabled && (
        <>
          <div className="export-pick-group">
            <label className="check-row export-pick">
              <input type="checkbox" checked={sel.horde} data-testid="export-pick-horde" onChange={() => onChange({ ...sel, horde: !sel.horde })} />
              <strong>Every Horde map</strong>
            </label>
            <div className="export-pick-inner">
              {horde.map((l) => (
                <MapRow key={l.id} l={l} sel={sel} kept={kept} onTick={() => tickMap(l.id)} />
              ))}
            </div>
          </div>
          <div className="export-pick-group">
            <label className="check-row export-pick">
              <input type="checkbox" checked={sel.arena} data-testid="export-pick-arena" onChange={() => onChange({ ...sel, arena: !sel.arena })} />
              <strong>Every Arena map (Deathmatch and Team)</strong>
            </label>
            <div className="export-pick-inner">
              {arena.map((l) => (
                <MapRow key={l.id} l={l} sel={sel} kept={kept} onTick={() => tickMap(l.id)} />
              ))}
            </div>
          </div>
        </>
      )}
      {(others.length > 0 || (!project.settings.multiplayer.enabled && horde.length + arena.length > 0)) && (
        <div className="export-pick-group">
          <strong>Other maps</strong>
          <div className="export-pick-inner">
            {[...others, ...(project.settings.multiplayer.enabled ? [] : [...horde, ...arena])].map((l) => (
              <MapRow key={l.id} l={l} sel={sel} kept={kept} onTick={() => tickMap(l.id)} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Everything / a preset / Choose What to Include, with saving presets. */
export function ExportInclude({
  project,
  choice,
  sel,
  onChoice,
}: {
  project: Project;
  choice: IncludeChoice;
  sel: ExportSelection;
  onChoice: (choice: IncludeChoice, sel: ExportSelection) => void;
}) {
  const presets = presetsOf(project);
  const preset = presets.find((p) => p.id === choice);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const showTree = open || choice === 'custom';
  const problems = preset ? presetProblems(project, preset) : [];
  const changed =
    !!preset &&
    (preset.horde !== sel.horde ||
      preset.arena !== sel.arena ||
      (['campaigns', 'episodes', 'maps'] as const).some((k) => [...preset[k]].sort().join() !== [...sel[k]].sort().join()));
  return (
    <section className="export-include" data-testid="export-include">
      <div className="story-row">
        <select
          className="select"
          value={choice}
          data-testid="export-include-choice"
          aria-label="What to include"
          onChange={(e) => {
            const v = e.target.value;
            const p = presets.find((x) => x.id === v);
            setOpen(false);
            onChoice(
              v,
              p ? { campaigns: p.campaigns, episodes: p.episodes, maps: p.maps, horde: p.horde, arena: p.arena } : v === 'custom' ? sel : EMPTY_SELECTION,
            );
          }}
        >
          <option value="all">Everything</option>
          {presets.map((p) => (
            <option key={p.id} value={p.id}>
              Preset: {p.name}
            </option>
          ))}
          <option value="custom">Only what I choose…</option>
        </select>
        <button
          className="btn btn-small"
          data-testid="export-choose"
          onClick={() => {
            if (choice === 'all') onChoice('custom', sel);
            setOpen(!showTree || choice === 'all');
          }}
        >
          Choose What to Include
        </button>
      </div>
      {problems.map((m, i) => (
        <p key={i} className="panel-note warn" data-testid="export-preset-problem">
          <AlertTriangle size={13} /> {m}
        </p>
      ))}
      {choice !== 'all' && showTree && (
        <>
          <IncludeTree project={project} sel={sel} onChange={(s) => onChoice(choice, s)} />
          <div className="story-row">
            {preset ? (
              <>
                <button
                  className="btn btn-small btn-primary"
                  data-testid="export-preset-update"
                  disabled={!changed && !problems.length}
                  onClick={() => {
                    const p = savePreset(preset.name, sel, preset.id);
                    if (p) onChoice(p.id, { campaigns: p.campaigns, episodes: p.episodes, maps: p.maps, horde: p.horde, arena: p.arena });
                  }}
                >
                  Save changes to “{preset.name}”
                </button>
                <button
                  className="btn btn-small"
                  data-testid="export-preset-delete"
                  onClick={() => {
                    if (deletePreset(preset.id)) onChoice('all', EMPTY_SELECTION);
                  }}
                >
                  Delete preset
                </button>
              </>
            ) : (
              <>
                <input
                  className="input"
                  value={name}
                  maxLength={60}
                  placeholder="Preset name, like Itch demo"
                  data-testid="export-preset-name"
                  onChange={(e) => setName(e.target.value)}
                />
                <button
                  className="btn btn-small btn-primary"
                  data-testid="export-preset-save"
                  disabled={!name.trim()}
                  onClick={() => {
                    const p = savePreset(name, sel);
                    if (p) {
                      setName('');
                      onChoice(p.id, { campaigns: p.campaigns, episodes: p.episodes, maps: p.maps, horde: p.horde, arena: p.arena });
                    }
                  }}
                >
                  Save as preset
                </button>
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}
