/** Every dialog the editor can show, driven by store.dialog. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { MAX_MAP_SIZE, MIN_MAP_SIZE } from '../../project/types';
import { mapContentBounds } from '../../project/maps';
import { TEMPLATES, buildTemplateLevel, type TemplateId } from '../../project/templates';
import type { NewMapKind } from '../../project/mapTypes';
import { textureCache } from '../map/textureCache';
import { drawThumbnail } from '../map/render';
import { store, TIMED_SAVE_MINUTES, useEditor } from '../store';
import type { DialogState } from '../types';
import { commitTyping } from '../shortcuts';
import { TOOLS } from '../tools';
import { Segmented, Stepper, Toggle } from './controls';
import { AdjustTextureDialog } from './AdjustTextureDialog';
import { CopyAssetsDialog } from './CopyAssetsDialog';
import { SpriteSheetDialog } from './SpriteSheetDialog';
import { GameSettingsDialog } from './GameSettingsDialog';
import { PixelArtDialog } from './PixelArtDialog';
import { StudioDialog } from './StudioDialog';
import { AssetStudioDialog } from './AssetStudioDialog';
import { WeaponStudioDialog } from './WeaponStudioDialog';
import { ModelImportDialog } from './ModelImportDialog';
import { CutsceneDialog, DocumentDialog, EventDialog, SequenceDialog } from './StoryDialogs';
import { DialogueDialog, SpeakerDialog } from './DialogueDialogs';
import { CampaignDialog, EpisodeDialog } from './CampaignDialogs';
import { ExportDialog } from './ExportDialog';
import { AssetExportDialog } from './AssetExportDialog';
import { ImportPartsDialog, ImportSourceDialog } from './ImportPartsDialog';
import { MusicDialog } from './MusicDialog';
import { GenerateDialog } from './GenerateDialog';
import { CampaignGenDialog } from './CampaignGenDialog';
import { GamePackDialog } from './GamePackDialog';
import { CommandPalette } from './CommandPalette';
import { ReplaceTextureDialog, RestyleRoomsDialog } from './SurfaceTools';
import { About } from './About';
import { VersionHistoryDialog } from './VersionHistory';
import { compareProjects } from '../../project/history/compare';

export function Modal({
  title,
  children,
  footer,
  onClose,
  wide,
  testId,
  keepFocus,
}: {
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  onClose?: () => void;
  wide?: boolean;
  testId?: string;
  /** Leave the keyboard where it is (a notice over a window the owner may be typing in: keys never press its OK). */
  keepFocus?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const keepRef = useRef(keepFocus);
  keepRef.current = keepFocus;
  // Focus the first box once, when the window opens (not after every change in it).
  useEffect(() => {
    if (keepFocus) return;
    const el = ref.current;
    const first = el?.querySelector<HTMLElement>('input, [data-autofocus]');
    (first ?? el)?.focus();
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // A preview over the window (a story, a document, a dialogue) closes itself first.
      const close = closeRef.current;
      // A question shown over a drawing window: Esc is for the question, not the drawing under it.
      const all = document.querySelectorAll('.modal');
      if (all[all.length - 1] !== ref.current) return;
      // TSAVE-3: Tab and Shift+Tab go round the window in front, never out to the editor behind it.
      if (e.key === 'Tab' && !e.altKey && !e.ctrlKey && !e.metaKey) {
        if (ref.current) tabAround(e, ref.current, !keepRef.current);
        return;
      }
      // A number box that puts its number back on Esc gets the first Esc (see NumBox).
      const box = document.activeElement;
      if (e.key === 'Escape' && box instanceof HTMLElement && box.hasAttribute('data-esc-reverts') && ref.current?.contains(box)) return;
      if (e.key === 'Escape' && close && !document.querySelector('.story-preview')) {
        e.stopPropagation();
        // Boxes keep what was typed when they lose focus: let the one being typed in keep it, then close.
        commitTyping();
        close();
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, []);
  return (
    <div
      className="modal-backdrop"
      onPointerDown={(e) => {
        if (e.target !== e.currentTarget || !onClose) return;
        commitTyping();
        onClose();
      }}
    >
      <div className={`modal${wide ? ' wide' : ''}`} role="dialog" aria-modal aria-label={title} ref={ref} tabIndex={-1} data-testid={testId ?? 'dialog'}>
        <div className="modal-head">
          <h2>{title}</h2>
          {onClose && (
            <button className="icon-btn" aria-label="Close" onClick={onClose}>
              <X size={16} />
            </button>
          )}
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

const TABBABLE = 'a[href], button, input, select, textarea, summary, [tabindex], [contenteditable="true"]';

/**
 * TSAVE-3: Tab from a window's last control goes to its first, and Shift+Tab from its first to its last, so the
 * keyboard stays in the window in front (it is modal: the editor behind it cannot be used meanwhile). In between, the
 * browser moves the focus as usual. The keyboard is left alone when it is somewhere else on purpose (a menu or picker
 * over the window); when nothing has it, it is brought into the window, unless the window leaves the keyboard where it
 * is (`claimLost` false: a notice over a window the owner may be typing in).
 */
function tabAround(e: KeyboardEvent, el: HTMLElement, claimLost: boolean): void {
  const at = document.activeElement;
  const inside = !!at && el.contains(at);
  const lost = !at || at === document.body || at === document.documentElement;
  if (!inside && !(lost && claimLost)) return;
  const stops = [...el.querySelectorAll<HTMLElement>(TABBABLE)].filter(
    (x) => x.tabIndex >= 0 && !x.matches(':disabled') && !x.closest('[inert]') && x.getClientRects().length > 0 && getComputedStyle(x).visibility !== 'hidden',
  );
  if (!stops.length) {
    e.preventDefault();
    el.focus();
    return;
  }
  const first = stops[0];
  const last = stops[stops.length - 1];
  let to: HTMLElement | null = null;
  if (!inside || !at) to = e.shiftKey ? last : first;
  else {
    const way = e.shiftKey ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
    if (!stops.some((x) => x !== at && at.compareDocumentPosition(x) & way)) to = e.shiftKey ? last : first;
  }
  if (!to) return;
  e.preventDefault();
  to.focus();
}

/** Is this window the one in front? (A question can open over a drawing window, which waits under it.) */
export function isTopModal(testId: string): boolean {
  const all = document.querySelectorAll('.modal');
  return all[all.length - 1]?.getAttribute('data-testid') === testId;
}

const close = () => store.closeDialog();

/** The same key wherever a window is drawn, so a drawing window keeps its drawing while a question shows over it. */
const dialogKey = (d: DialogState) => (d.kind === 'pixel-art' ? `pixel-art:${d.assetId ?? 'new'}` : d.kind);

export function DialogHost() {
  const behind = useEditor((s) => s.dialogBehind);
  const d = useEditor((s) => s.dialog);
  return <>{[d && behind, d].map((x) => x && <OneDialog key={dialogKey(x)} d={x} />)}</>;
}

function OneDialog({ d }: { d: DialogState }) {
  switch (d.kind) {
    case 'game-settings':
      return <GameSettingsDialog tab={d.tab} />;
    case 'sprite-sheet':
      return <SpriteSheetDialog key={d.assetId ?? 'new'} assetId={d.assetId} source={d.source} name={d.name} sheet={d.sheet} />;
    case 'adjust-texture':
      return <AdjustTextureDialog key={d.assetId ?? d.from ?? 'new'} assetId={d.assetId} from={d.from} />;
    case 'copy-assets':
      return <CopyAssetsDialog />;
    case 'story-doc':
      return <DocumentDialog key={d.id} id={d.id} back={d.back} />;
    case 'story-seq':
      return <SequenceDialog key={d.id} id={d.id} back={d.back} />;
    case 'story-event':
      return <EventDialog key={d.id} id={d.id} episode={d.episode} />;
    case 'story-cutscene':
      return <CutsceneDialog key={d.id} id={d.id} back={d.back} />;
    case 'story-dialogue':
      return <DialogueDialog key={d.id} id={d.id} back={d.back} />;
    case 'story-speaker':
      return <SpeakerDialog key={d.id} id={d.id} />;
    case 'episode':
      return <EpisodeDialog key={d.id} id={d.id} />;
    case 'campaign':
      return <CampaignDialog key={d.id} id={d.id} />;
    case 'export':
      return <ExportDialog />;
    case 'asset-export':
      return <AssetExportDialog assetId={d.assetId} />;
    case 'import-parts':
      return <ImportPartsDialog source={d.source} fileName={d.fileName} />;
    case 'import-source':
      return <ImportSourceDialog />;
    case 'studio':
      return <StudioDialog />;
    case 'asset-studio':
      return <AssetStudioDialog />;
    case 'weapon-studio':
      return <WeaponStudioDialog id={d.id} />;
    case 'model-import':
      return <ModelImportDialog />;
    case 'pixel-art':
      return <PixelArtDialog key={d.assetId ?? 'new'} assetId={d.assetId} art={d.art} size={d.size} source={d.source} name={d.name} category={d.category} />;
    case 'new-project':
      return <NewProjectDialog />;
    case 'new-map':
      return <NewMapDialog mapKind={d.mapKind} episode={d.episode} />;
    case 'generate':
      return <GenerateDialog mode={d.mode} episode={d.episode} />;
    case 'campaign-gen':
      return <CampaignGenDialog record={d.record} />;
    case 'pack-gen':
      return <GamePackDialog />;
    case 'settings':
      return <SettingsDialog tab={d.tab} />;
    case 'commands':
      return <CommandPalette />;
    case 'music':
      return <MusicDialog />;
    case 'resize-map':
      return <ResizeDialog />;
    case 'replace-texture':
      return <ReplaceTextureDialog part={d.part} from={d.from} to={d.to} />;
    case 'restyle-rooms':
      return <RestyleRoomsDialog />;
    case 'confirm':
      return (
        <Modal
          title={d.title}
          onClose={close}
          testId="confirm-dialog"
          wide={!!d.moreLabel}
          footer={
            <>
              <button className="btn" onClick={close}>
                Cancel
              </button>
              {d.altLabel && (
                <button className={`btn${d.altDanger ? ' btn-danger' : ''}`} onClick={d.onAlt} data-testid="confirm-alt">
                  {d.altLabel}
                </button>
              )}
              {d.moreLabel && (
                <button className="btn" onClick={d.onMore} data-testid="confirm-more">
                  {d.moreLabel}
                </button>
              )}
              <button className={`btn ${d.danger ? 'btn-danger' : 'btn-primary'}`} data-autofocus onClick={d.onConfirm} data-testid="confirm-ok">
                {d.confirmLabel}
              </button>
            </>
          }
        >
          <p>{d.message}</p>
        </Modal>
      );
    case 'prompt':
      return <PromptDialog {...d} />;
    case 'notice': {
      // A notice can lead on to another window (the recovery offer after the repairs notice).
      const done = d.next ? () => store.openDialog(d.next!) : close;
      return (
        <Modal
          title={d.title}
          onClose={done}
          testId="notice-dialog"
          keepFocus={d.late}
          footer={
            <button className="btn btn-primary" data-autofocus onClick={done}>
              OK
            </button>
          }
        >
          <p>{d.message}</p>
          {d.items && (
            <ul className="notice-list">
              {d.items.map((it, i) => (
                <li key={i}>{it}</li>
              ))}
            </ul>
          )}
        </Modal>
      );
    }
    case 'recover': {
      // More than one tab can leave unsaved changes: once one set is open here, the others can be kept as projects of their own.
      // RECOV-LOOP: an older copy offered after a newer one was recovered is never recovered over it (each says which of how many it is).
      const busy = store.dirty || !!d.after;
      return (
        <Modal
          title={d.of ? `Recover unsaved changes? (${d.n} of ${d.of})` : 'Recover unsaved changes?'}
          testId="recover-dialog"
          wide
          footer={
            <>
              {/* RECOV: the spec's four choices. Ignore keeps the copy for next time; "the last saved version" keeps it in Version History. */}
              <button className="btn" onClick={() => store.closeDialogIf(d)} data-testid="recover-ignore" data-tip="Decide later: it is offered again next time you open the project">
                Ignore for now
              </button>
              <button className="btn" onClick={() => void store.discardRecovery()} data-testid="recover-discard" data-tip="The unsaved changes are kept in Version History, not deleted">
                Open the last saved version
              </button>
              <RecoverCompare d={d} />
              <button
                className={`btn${busy ? ' btn-primary' : ''}`}
                data-autofocus={busy || undefined}
                onClick={() => void store.keepRecoveryAsCopy()}
                data-testid="recover-copy"
              >
                Keep as a new project
              </button>
              {!busy && (
                <button className="btn btn-primary" data-autofocus onClick={() => store.acceptRecovery(d.recovered)} data-testid="recover-accept">
                  Recover the latest session
                </button>
              )}
            </>
          }
        >
          <p data-testid="recover-headline">
            <strong>
              {d.after
                ? 'Another, older interrupted session was found too.'
                : 'An interrupted session was detected. A recoverable version of this project is available.'}
            </strong>
          </p>
          <p>
            "{d.projectName}" has changes from <strong>{new Date(d.savedAt).toLocaleString()}</strong> that were never saved,{' '}
            {d.here ? 'because another project was opened here before they were saved.' : 'probably because the page was closed or refreshed.'}
          </p>
          {d.during && (
            <p className="vh-bad" data-testid="recover-partial">
              They were copied while "{d.during}" was still running, so they may hold only part of what it changed. The version from before it is in
              Version History.
            </p>
          )}
          <RecoverComparison d={d} />
          {busy ? (
            <p className="muted">
              {d.after ? 'The newer unsaved changes are recovered and open now.' : 'Other unsaved changes are open here already.'} Keep these as a new
              project, so nothing is lost, or discard them.
            </p>
          ) : (
            <p className="muted">
              Recovering opens them and saves them, so the project opens with them next time. The saved version they replace is kept in Version History.
              "Keep as a new project" leaves this project as it is.
            </p>
          )}
        </Modal>
      );
    }
    case 'versions':
      return <VersionHistoryDialog projectId={d.projectId} tab={d.tab} />;
    case 'load-error':
      return (
        <Modal
          title="This project could not be opened"
          onClose={close}
          testId="load-error-dialog"
          footer={
            <>
              <button className="btn" onClick={close}>
                Close
              </button>
              <button className="btn" data-testid="load-error-versions" onClick={() => store.openDialog({ kind: 'versions', projectId: d.projectId, tab: 'recover' })}>
                Version History
              </button>
              {d.hasBackup && (
                <button className="btn btn-primary" onClick={() => void store.openBackup(d.projectId)}>
                  Open the backup copy
                </button>
              )}
            </>
          }
        >
          <p>{d.message}</p>
          {d.hasBackup ? (
            <p className="muted">A backup from the save before last is available.</p>
          ) : (
            <p className="muted">There is no backup copy in this browser. If you exported a backup file, import it from the project screen.</p>
          )}
        </Modal>
      );
    case 'import-conflict':
      return (
        <Modal
          title="This project is already here"
          onClose={close}
          testId="import-conflict-dialog"
          footer={
            <>
              <button className="btn" onClick={close}>
                Cancel
              </button>
              <button className="btn btn-danger" onClick={d.onReplace} data-testid="import-replace">
                Replace it
              </button>
              <button className="btn btn-primary" data-autofocus onClick={d.onCopy} data-testid="import-copy">
                Import as a copy
              </button>
            </>
          }
        >
          <p>
            The file you chose is the same project as <strong>"{d.existingName}"</strong>, which is already in this browser.
          </p>
          <p className="muted">Import as a copy to keep both. If you replace it, the current version is kept as a backup.</p>
        </Modal>
      );
  }
}

function PromptDialog(d: { title: string; label: string; value: string; confirmLabel: string; onConfirm: (v: string) => void }) {
  const [v, setV] = useState(d.value);
  const ok = v.trim().length > 0;
  return (
    <Modal
      title={d.title}
      onClose={close}
      testId="prompt-dialog"
      footer={
        <>
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={!ok} onClick={() => d.onConfirm(v)} data-testid="prompt-ok">
            {d.confirmLabel}
          </button>
        </>
      }
    >
      <label className="field stacked">
        <span className="field-label">{d.label}</span>
        <input
          className="text-input"
          value={v}
          maxLength={80}
          onChange={(e) => setV(e.target.value)}
          onFocus={(e) => e.target.select()}
          onKeyDown={(e) => e.key === 'Enter' && ok && d.onConfirm(v)}
        />
      </label>
    </Modal>
  );
}

function TemplatePicker({ value, onChange }: { value: TemplateId; onChange: (t: TemplateId) => void }) {
  const thumbs = useRef(new Map<TemplateId, string>());
  for (const t of TEMPLATES) if (!thumbs.current.has(t.id)) thumbs.current.set(t.id, drawThumbnail(buildTemplateLevel(t.id), textureCache(), 192, 112) ?? '');
  const card = (t: (typeof TEMPLATES)[number]) => (
    <button
      key={t.id}
      role="radio"
      aria-checked={value === t.id}
      className={`template-card${value === t.id ? ' on' : ''}`}
      onClick={() => onChange(t.id)}
      data-testid={`template-${t.id}`}
    >
      <img src={thumbs.current.get(t.id)} alt="" />
      <span className="template-name">{t.name}</span>
      <span className="template-desc">{t.description}</span>
    </button>
  );
  return (
    <div role="radiogroup" aria-label="Start from">
      <div className="template-grid four">{TEMPLATES.filter((t) => t.group === 'start').map(card)}</div>
      <h4 className="template-group" data-testid="template-games">
        Or start from a small game, ready to play
      </h4>
      <p className="muted template-group-note">Three rooms, enemies, weapons, a key and an exit, in a style. Play it at once, then change anything.</p>
      <div className="template-grid">{TEMPLATES.filter((t) => t.group === 'game').map(card)}</div>
    </div>
  );
}

function NewProjectDialog() {
  const timedSave = useEditor((s) => s.settings.timedSave);
  const [name, setName] = useState('My Game');
  const [template, setTemplate] = useState<TemplateId>('starter-room');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      await store.createProject(name, template);
    } catch (e) {
      store.log('error', `Could not create the project: ${(e as Error).message}`, true);
      setBusy(false);
    }
  };
  return (
    <Modal
      title="New project"
      onClose={close}
      wide
      testId="new-project-dialog"
      footer={
        <>
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={!name.trim() || busy} onClick={() => void go()} data-testid="create-project">
            Create project
          </button>
        </>
      }
    >
      <label className="field stacked">
        <span className="field-label">Project name</span>
        <input
          className="text-input"
          value={name}
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
          onFocus={(e) => e.target.select()}
          onKeyDown={(e) => e.key === 'Enter' && void go()}
          data-testid="project-name-input"
        />
      </label>
      <span className="field-label">Start from</span>
      <TemplatePicker value={template} onChange={setTemplate} />
      {/* TSAVE: the same setting as in Settings, asked here too (someone only trying things out turns it off). */}
      <Toggle
        checked={timedSave}
        onChange={(v) => store.updateSettings({ timedSave: v })}
        label={`Save it by itself every ${TIMED_SAVE_MINUTES} minutes (turn off to just try things out)`}
        testId="new-project-timed-save"
      />
    </Modal>
  );
}

function NewMapDialog({ mapKind = 'map', episode }: { mapKind?: NewMapKind; episode?: string }) {
  const project = useEditor((s) => s.project);
  const [name, setName] = useState(`${NEW_MAP_TITLE[mapKind]} ${(project?.levels.length ?? 0) + 1}`.replace(/^Map Map/, 'Map'));
  const [template, setTemplate] = useState<TemplateId>('starter-room');
  const [size, setSize] = useState(0);
  const epName = episode ? project?.episodes.find((e) => e.id === episode)?.name : undefined;
  const go = () => {
    if (!name.trim()) return;
    close();
    store.addLevel(template, name, size || undefined, mapKind, episode);
  };
  return (
    <Modal
      title={epName ? `Add a map to ${epName}` : mapKind === 'map' || mapKind === 'campaign' ? 'Add a map' : `Add a ${NEW_MAP_TITLE[mapKind]} map`}
      onClose={close}
      wide
      testId="new-map-dialog"
      footer={
        <>
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <button className="btn btn-primary" disabled={!name.trim()} onClick={go} data-testid="create-map">
            Add map
          </button>
        </>
      }
    >
      <label className="field stacked">
        <span className="field-label">Map name</span>
        <input
          className="text-input"
          value={name}
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
          onFocus={(e) => e.target.select()}
          onKeyDown={(e) => e.key === 'Enter' && go()}
        />
      </label>
      <span className="field-label">Start from</span>
      <TemplatePicker value={template} onChange={setTemplate} />
      <span className="field-label">Size</span>
      <Segmented
        value={size}
        options={[0, ...MAP_SIZES].map((n) => ({ value: n, label: n ? `${n} × ${n}` : 'As the template', tip: n ? undefined : 'The size the template has' }))}
        onChange={setSize}
        testId="new-map-size"
      />
      <p className="muted" data-testid="new-map-kind-note">
        {NEW_MAP_NOTE[mapKind]}
      </p>
      <p className="muted">{BIG_MAP_NOTE}</p>
    </Modal>
  );
}

/** What a map made from each section of the Maps panel starts as (spec 1 §5.5). */
const NEW_MAP_TITLE: Record<NewMapKind, string> = { map: 'Map', campaign: 'Map', coop: 'Co-op', horde: 'Horde', arena: 'Arena', none: 'Map' };
const NEW_MAP_NOTE: Record<NewMapKind, string> = {
  map: 'A Campaign and Co-op map, with a player start.',
  campaign: 'A Campaign and Co-op map, with a player start.',
  coop: 'A Co-op map, with a player start. It becomes a Campaign map only if you put it in an episode.',
  horde: 'A Horde map with a player start and two Horde entries (where the waves come in). Move them where you like.',
  arena: 'A Deathmatch and Team map with four Deathmatch starts (Team deathmatch uses them too, until you place red and blue starts).',
  none: 'A map with no type yet: it is not in any menu of the game until you choose what it is for (Map properties).',
};

/** Sizes the New map dialog offers (the template's own size comes first). */
const MAP_SIZES = [64, 128, 256, MAX_MAP_SIZE];
const BIG_MAP_NOTE = `Maps can be ${MIN_MAP_SIZE} to ${MAX_MAP_SIZE} cells on each side. Big maps take longer to save, open and export, and a big map can have fewer floors.`;

const ANCHORS = [0, 0.5, 1];

function ResizeDialog() {
  const level = store.level!;
  const [w, setW] = useState(level.width);
  const [h, setH] = useState(level.height);
  const [anchor, setAnchor] = useState({ x: 0, y: 0 });
  const b = mapContentBounds(level);
  const offX = Math.round((w - level.width) * anchor.x);
  const offY = Math.round((h - level.height) * anchor.y);
  const cuts = !!b && (b.x + offX < 0 || b.y + offY < 0 || b.x + b.w + offX > w || b.y + b.h + offY > h);
  return (
    <Modal
      title="Change map size"
      onClose={close}
      testId="resize-dialog"
      footer={
        <>
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <button
            className={`btn ${cuts ? 'btn-danger' : 'btn-primary'}`}
            onClick={() => {
              close();
              store.resizeCurrentLevel(w, h, anchor);
            }}
          >
            {cuts ? 'Resize and cut' : 'Resize'}
          </button>
        </>
      }
    >
      <div className="resize-grid">
        <div>
          <label className="field">
            <span className="field-label">Width</span>
            <Stepper value={w} min={MIN_MAP_SIZE} max={MAX_MAP_SIZE} step={4} onChange={setW} />
          </label>
          <label className="field">
            <span className="field-label">Height</span>
            <Stepper value={h} min={MIN_MAP_SIZE} max={MAX_MAP_SIZE} step={4} onChange={setH} />
          </label>
        </div>
        <div>
          <span className="field-label">Grow or shrink from</span>
          <div className="anchor-grid">
            {ANCHORS.map((ay) =>
              ANCHORS.map((ax) => (
                <button
                  key={`${ax}-${ay}`}
                  className={anchor.x === ax && anchor.y === ay ? 'on' : ''}
                  onClick={() => setAnchor({ x: ax, y: ay })}
                  aria-label={`Anchor ${ax},${ay}`}
                />
              )),
            )}
          </div>
        </div>
      </div>
      {cuts ? (
        <p className="warn-text">The new size cuts off part of what you have built. You can undo it afterwards.</p>
      ) : (
        <p className="muted">{BIG_MAP_NOTE}</p>
      )}
    </Modal>
  );
}

const SHORTCUTS: [string, string][] = [
  ['F5', 'Play: from this map on through its episode and campaign'],
  ['Shift+F5', 'Play this map only'],
  ['Ctrl+S', 'Save'],
  ['Ctrl+Z', 'Undo'],
  ['Ctrl+Y or Ctrl+Shift+Z', 'Redo'],
  ['Delete', 'Erase the selection'],
  ['Escape', 'Clear the selection / cancel a drag'],
  ['Ctrl+A', 'Select the whole map'],
  ['Page Up / Page Down', 'Raise / lower the selected floors'],
  ['Shift + Page Up / Page Down', 'Go to the floor above / below'],
  ['K', 'Place checkpoints (numbered 1, 2, 3… as placed)'],
  ['[ and ]', 'Smaller / bigger brush'],
  ['Mouse wheel', 'Zoom'],
  ['Space + drag, or middle mouse', 'Move the view'],
  ['Arrow keys', 'Move the view'],
  ['+ / − / 0', "Zoom in / zoom out / fit what's drawn (0 again: the whole map)"],
  ['Ctrl+K', 'Find a command: type what you want to do'],
  ['?', 'This list of keys'],
  ['Shift+G / Shift+H / Shift+C', 'Grid / heights / ceiling view'],
  ['3', 'Switch the view: Map, Map + 3D, 3D'],
  ['W A S D, E or Space, Q, Shift (pointer over the 3D view)', 'Move the 3D camera: forward, left, back, right, up, down, faster. Drag to look; the wheel moves forward and back'],
  ['← → ↑ ↓ (pointer over the 3D view)', 'Turn the 3D camera left and right, look up and down (Shift: faster). Over the map they move the view'],
  ['R (pointer over the 3D view)', 'Reset view: back high over the middle of the map'],
  ['B (pointer over the 3D view)', 'Build mode on or off: use the map tools in the 3D view, and pick up and move objects'],
  ['G, C, Del, [ ], Esc (Build mode, pointer over the 3D view)', 'Snap to the grid or free; copy; delete; turn; put back what you hold'],
  ['P (pointer over the 3D view)', 'Play from here: Playtest from where the 3D camera is'],
  ['Right-click', 'Menu for the cell under the mouse'],
  ['Double-click', 'Select a whole room (Select tool)'],
];

function SettingsDialog({ tab: first }: { tab?: 'editor' | 'keys' }) {
  const settings = useEditor((s) => s.settings);
  const [tab, setTab] = useState<'editor' | 'keys'>(first ?? 'editor');
  return (
    <Modal
      title="Settings"
      onClose={close}
      wide
      testId="settings-dialog"
      footer={
        <button className="btn btn-primary" onClick={close}>
          Done
        </button>
      }
    >
      <Segmented
        value={tab}
        options={[
          { value: 'editor', label: 'Editor' },
          { value: 'keys', label: 'Keyboard shortcuts' },
        ]}
        onChange={setTab}
      />
      {tab === 'editor' ? (
        <div className="settings-list">
          <div className="field">
            <span className="field-label">Show</span>
            <Segmented
              value={settings.basics ? 'basics' : 'all'}
              testId="settings-basics"
              options={[
                { value: 'basics', label: 'Just the basics' },
                { value: 'all', label: 'Everything' },
              ]}
              onChange={(v) => store.updateSettings({ basics: v === 'basics' })}
            />
          </div>
          <p className="muted indent">
            Just the basics hides what a first game rarely needs: the Episodes and Multiplayer tabs, the Debug panel, and the Aiming, Sounds, Looks, Phone
            controls and Multiplayer settings. Nothing in your game changes, and you can switch back any time.
          </p>
          <Toggle
            checked={settings.autosave}
            onChange={(autosave) => store.updateSettings({ autosave })}
            label="Keep a recovery copy of unsaved changes (recommended)"
          />
          <p className="muted indent">
            A few seconds after each change, unsaved work is copied aside. If the page closes before you save, you are offered the copy next time. It never
            replaces your saved project by itself.{' '}
            <button className="link-btn" data-testid="settings-backups" onClick={() => store.openDialog({ kind: 'versions', tab: 'storage' })}>
              Backup and storage settings
            </button>
          </p>
          {/* TSAVE (owner, 2026-12-09): saving by itself, every 15 minutes; off for someone only trying things out. */}
          <Toggle
            checked={settings.timedSave}
            onChange={(timedSave) => store.updateSettings({ timedSave })}
            label={`Save the project by itself every ${TIMED_SAVE_MINUTES} minutes`}
            testId="settings-timed-save"
          />
          <p className="muted indent">
            When there are unsaved changes, the project is saved for you every {TIMED_SAVE_MINUTES} minutes (never during a playtest). Turn it off to try
            things out without them being kept; Save (Ctrl+S) still saves when you want.
          </p>
          <Toggle
            checked={settings.reopenLast}
            onChange={(reopenLast) => store.updateSettings({ reopenLast })}
            label="Open the last project when Simple FPS Maker - Retro starts"
          />
          <Toggle
            checked={settings.confirmDeletes}
            onChange={(confirmDeletes) => store.updateSettings({ confirmDeletes })}
            label="Ask before deleting maps and projects"
          />
          <Toggle
            checked={settings.rightErase}
            onChange={(rightErase) => store.updateSettings({ rightErase })}
            label="Right-click erase: hold the right mouse button and drag on the map to erase cells (Shift + right-click opens the menu)"
          />
          <p className="muted">
            The visual style, rain, difficulty and touch controls are in the game's pause menu (press Esc while playing). Difficulty levels, weapon and enemy
            numbers are in{' '}
            <button className="link-btn" onClick={() => store.openDialog({ kind: 'game-settings' })}>
              Game settings
            </button>
            .
          </p>
          <About />
        </div>
      ) : (
        <div className="shortcut-cols">
          <table className="shortcut-table">
            <tbody>
              {TOOLS.map((t) => (
                <tr key={t.id}>
                  <td>
                    <kbd>{t.key}</kbd>
                  </td>
                  <td>{t.name} tool</td>
                </tr>
              ))}
            </tbody>
          </table>
          <table className="shortcut-table">
            <tbody>
              {SHORTCUTS.map(([k, v]) => (
                <tr key={k}>
                  <td>
                    <kbd>{k}</kbd>
                  </td>
                  <td>{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}

/** RECOV: the recovery question's "Compare" choice: the unsaved changes against the last saved version. */
const recoverCompareOpen = new Set<DialogState>();
const recoverListeners = new Set<() => void>();

function RecoverCompare({ d }: { d: Extract<DialogState, { kind: 'recover' }> }) {
  return (
    <button
      className="btn"
      data-testid="recover-compare"
      onClick={() => {
        if (recoverCompareOpen.has(d)) recoverCompareOpen.delete(d);
        else recoverCompareOpen.add(d);
        for (const f of recoverListeners) f();
      }}
    >
      Compare the versions
    </button>
  );
}

function RecoverComparison({ d }: { d: Extract<DialogState, { kind: 'recover' }> }) {
  const [, setN] = useState(0);
  useEffect(() => {
    const f = () => setN((n) => n + 1);
    recoverListeners.add(f);
    return () => void recoverListeners.delete(f);
  }, []);
  const saved = useEditor((s) => s.savedProject);
  if (!recoverCompareOpen.has(d) || !saved) return null;
  const c = compareProjects(saved, d.recovered);
  return (
    <div className="vh-compare" data-testid="recover-comparison">
      <h4>Last saved version → the unsaved changes</h4>
      {c.same ? (
        <p>No differences.</p>
      ) : (
        c.sections.map((sec) => (
          <div key={sec.title}>
            <strong>{sec.title}</strong>
            <ul className="notice-list">
              {sec.lines.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ul>
          </div>
        ))
      )}
    </div>
  );
}
