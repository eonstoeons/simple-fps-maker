import { useEffect } from 'react';
import { CircleCheck, CircleX, Info, TriangleAlert } from 'lucide-react';
import { BottomPanel } from '../editor/components/BottomPanel';
import { DialogHost } from '../editor/components/Dialogs';
import { HomeScreen } from '../editor/components/HomeScreen';
import { PropertiesPanel } from '../editor/components/PropertiesPanel';
import { Sidebar } from '../editor/components/Sidebar';
import { Toolbar } from '../editor/components/Toolbar';
import { ToolOptionsBar, ViewControls } from '../editor/components/ToolOptions';
import { ToolStrip } from '../editor/components/ToolStrip';
import { TooltipLayer } from '../editor/components/Tooltips';
import { MapCanvas } from '../editor/map/MapCanvas';
import { installShortcuts } from '../editor/shortcuts';
import { store, useEditor } from '../editor/store';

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

function Editor() {
  return (
    <div className="editor" data-testid="editor">
      <Toolbar />
      <div className="editor-main">
        <Sidebar />
        <ToolStrip />
        <div className="workspace">
          <ToolOptionsBar />
          <div className="map-area">
            <MapCanvas />
            <ViewControls />
          </div>
        </div>
        <PropertiesPanel />
      </div>
      <BottomPanel />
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
      if (!store.dirty) return;
      void store.flushAutosave();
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
      <DialogHost />
      <Toasts />
      <TooltipLayer />
    </>
  );
}
