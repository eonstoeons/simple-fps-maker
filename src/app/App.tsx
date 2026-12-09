import { useEffect } from 'react';
import { CircleCheck, CircleX, Info, TriangleAlert } from 'lucide-react';
import { BottomPanel } from '../editor/components/BottomPanel';
import { DialogHost } from '../editor/components/Dialogs';
import { FloorBar } from '../editor/components/FloorBar';
import { BoomerBanner } from '../editor/components/BoomerMode';
import { HomeScreen } from '../editor/components/HomeScreen';
import { pixelArtUnsaved } from '../editor/components/PixelArtDialog';
import { windowsUnsaved } from '../editor/unsavedWork';
import { PlayView } from '../editor/components/PlayView';
import { PropertiesPanel } from '../editor/components/PropertiesPanel';
import { Sidebar } from '../editor/components/Sidebar';
import { Toolbar } from '../editor/components/Toolbar';
import { ToolOptionsBar, ViewControls } from '../editor/components/ToolOptions';
import { ToolStrip } from '../editor/components/ToolStrip';
import { TooltipLayer } from '../editor/components/Tooltips';
import { MapCanvas } from '../editor/map/MapCanvas';
import { View3D, ViewModeSwitch } from '../editor/view3d/View3D';
import { EditorPads } from '../editor/coop/EditorPads';
import { installShortcuts } from '../editor/shortcuts';
import { COMPACT_QUERY, store, useEditor } from '../editor/store';
import { studio } from '../studio/session';

const TOAST_ICON = {
  info: <Info size={16} />,
  success: <CircleCheck size={16} />,
  warning: <TriangleAlert size={16} />,
  error: <CircleX size={16} />,
};

function Toasts() {
  const toasts = useEditor((s) => s.toasts);
  return (
    <div className="toasts" aria-live="polite" data-testid="toasts">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.level}`}>
          {TOAST_ICON[t.level]}
          <span>{t.message}</span>
        </div>
      ))}
    </div>
  );
}

/**
 * An AI or script batch is running: editing waits until it ends (the owner chose this, 2026-12-07).
 * Looking around, panning and zooming go on; Stop ends it and takes back everything it changed.
 */
function Working() {
  const working = useEditor((s) => s.working);
  if (!working) return null;
  return (
    <div className="ai-working" role="status" data-testid="ai-working">
      <span className="ai-working-dot" aria-hidden="true" />
      <span>
        AI script working… <span className="ai-working-label">{working}</span>
      </span>
      <button
        className="btn btn-small"
        data-testid="ai-stop"
        data-tip="Stop it now: everything it changed is taken back. You can edit again as soon as it ends."
        onClick={() => store.stopBatch()}
      >
        Stop
      </button>
    </div>
  );
}

function useCompactLayout(): boolean {
  const compact = useEditor((s) => s.compact);
  useEffect(() => {
    const mq = matchMedia(COMPACT_QUERY);
    const update = () => store.setCompact(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  return compact;
}

function Editor() {
  const compact = useCompactLayout();
  const left = useEditor((s) => s.panels.left);
  const right = useEditor((s) => s.panels.right);
  // 3D alone shows the map again while a window waits for a click on it, or a switch's doors are being picked.
  const view = useEditor((s) => (s.viewMode === '3d' && (s.picking || s.linking) ? 'split' : s.viewMode));
  return (
    <div className={`editor${compact ? ' compact' : ''}`} data-testid="editor">
      <Toolbar />
      <div className="editor-main">
        <Sidebar />
        <ToolStrip />
        <div className="workspace">
          <ToolOptionsBar />
          <BoomerBanner />
          <div className={`views views-${view}`} data-testid="views" data-view={view}>
            {view !== '3d' && (
              <div className="map-area">
                <MapCanvas />
                <FloorBar />
                <ViewControls />
              </div>
            )}
            {view !== 'map' && <View3D />}
            <ViewModeSwitch />
          </div>
        </div>
        <PropertiesPanel />
        {compact && (left || right) && <div className="overlay-scrim" data-testid="overlay-scrim" onPointerDown={() => store.closeOverlays()} />}
      </div>
      <BottomPanel />
      <Working />
      {/* Game controllers in the editor: the "Controller detected" box, building with one, Build together. */}
      <EditorPads />
    </div>
  );
}

export function App() {
  const screen = useEditor((s) => s.screen);

  useEffect(() => installShortcuts(), []);

  useEffect(() => {
    // Keep the recovery copy current when the page is hidden or closed, and
    // warn before leaving with unsaved changes.
    const hide = () => {
      if (document.visibilityState === 'hidden') void store.flushAutosave();
    };
    const leave = (e: BeforeUnloadEvent) => {
      // A drawing open in the pixel art maker or the Animation studio is not in the project yet.
      // So is a sprite sheet being set up or a texture being adjusted (unsavedWork.ts).
      const drawing = pixelArtUnsaved() || (!!studio.doc && studio.dirty) || windowsUnsaved();
      if (!store.dirty && !drawing) return;
      if (store.dirty) void store.flushAutosave();
      e.preventDefault();
    };
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('beforeunload', leave);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('beforeunload', leave);
    };
  }, []);

  return (
    <>
      {screen === 'home' ? <HomeScreen /> : <Editor />}
      <PlayView />
      <DialogHost />
      <Toasts />
      <TooltipLayer />
    </>
  );
}
