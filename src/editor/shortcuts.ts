/** Keyboard shortcuts for the editor. Ignored while typing in a text box. */
import { clipboard } from './clipboard';
import { commands } from './commands';
import { keyState } from './keys';
import { store } from './store';
import { TOOL_BY_KEY } from './tools';

function typing(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  if (!t) return false;
  return t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName);
}

const SIZES = [1, 2, 3, 5];

export function installShortcuts(): () => void {
  const down = (e: KeyboardEvent) => {
    const s = store.getState();
    const ctrl = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();

    // These work everywhere except text boxes, even on the home screen.
    if (ctrl && key === 's') {
      e.preventDefault();
      if (s.project) void store.save();
      return;
    }
    if (ctrl && key === 'k' && s.project && !s.play) {
      e.preventDefault();
      if (s.dialog?.kind === 'commands') store.closeDialog();
      else if (!s.dialog) store.openDialog({ kind: 'commands' });
      return;
    }
    if (typing(e) || s.dialog || s.play) return;
    if (e.key === '?' && s.project) {
      e.preventDefault();
      store.openDialog({ kind: 'settings', tab: 'keys' });
      return;
    }
    if (e.key === 'F5') {
      e.preventDefault();
      if (s.project) store.startPlay();
      return;
    }

    if (ctrl && key === 'n') {
      e.preventDefault();
      store.guardUnsaved(() => store.openDialog({ kind: 'new-project' }), 'start a new project');
      return;
    }
    if (ctrl && key === 'o') {
      e.preventDefault();
      if (s.project) store.closeProject();
      return;
    }
    if (!s.project || s.screen !== 'editor') return;

    if (ctrl && key === 'z') {
      e.preventDefault();
      if (e.shiftKey) store.redo();
      else store.undo();
      return;
    }
    if (ctrl && key === 'y') {
      e.preventDefault();
      store.redo();
      return;
    }
    if (ctrl && key === 'a') {
      e.preventDefault();
      const l = store.floor;
      if (l) store.setSelection({ cells: l.cells.map((_, i) => i) });
      return;
    }
    if (ctrl && (key === 'c' || key === 'x' || key === 'v')) {
      e.preventDefault();
      if (key === 'c') commands.copySelection();
      else if (key === 'x') commands.cutSelection();
      else commands.startPaste();
      return;
    }
    if (ctrl || e.altKey) return;

    if (e.key === ' ') {
      keyState.space = true;
      if (e.target === document.body || (e.target as HTMLElement).classList?.contains('map-canvas')) e.preventDefault();
      return;
    }
    if (e.shiftKey) {
      if (e.key === 'PageUp' || e.key === 'PageDown') {
        e.preventDefault();
        store.stepFloor(e.key === 'PageUp' ? 1 : -1);
      } else if (key === 'g') store.toggleLayer('grid');
      else if (key === 'h') store.toggleLayer('heights');
      else if (key === 'c') store.toggleLayer('ceilings');
      return;
    }

    const tool = TOOL_BY_KEY.get(key);
    if (tool) {
      store.setTool(tool);
      return;
    }
    switch (e.key) {
      case 'Delete':
      case 'Backspace':
        commands.eraseSelection();
        e.preventDefault();
        return;
      case 'Escape':
        if (clipboard.pasting) clipboard.setPasting(false);
        else if (store.getState().picking) store.finishPick(null);
        else if (store.getState().linking) store.setLinking(null);
        else store.clearSelection();
        return;
      case 'PageUp':
        e.preventDefault();
        commands.shiftSelectionFloors(1);
        return;
      case 'PageDown':
        e.preventDefault();
        commands.shiftSelectionFloors(-1);
        return;
      case '[':
      case ']': {
        const i = SIZES.indexOf(s.brush.size);
        const next = SIZES[Math.max(0, Math.min(SIZES.length - 1, (i < 0 ? 0 : i) + (e.key === ']' ? 1 : -1)))];
        store.setBrush({ size: next });
        return;
      }
      case '+':
      case '=':
        store.zoomAt(1.25);
        return;
      case '-':
      case '_':
        store.zoomAt(1 / 1.25);
        return;
      case '0':
        // Fit what is drawn; pressed again, the whole map.
        store.toggleFit();
        return;
    }
    const pan = 60;
    const v = store.view;
    if (e.key === 'ArrowLeft') store.setView({ ...v, x: v.x + pan });
    else if (e.key === 'ArrowRight') store.setView({ ...v, x: v.x - pan });
    else if (e.key === 'ArrowUp') store.setView({ ...v, y: v.y + pan });
    else if (e.key === 'ArrowDown') store.setView({ ...v, y: v.y - pan });
    else return;
    e.preventDefault();
  };
  const up = (e: KeyboardEvent) => {
    if (e.key === ' ') keyState.space = false;
  };
  const blur = () => {
    keyState.space = false;
  };
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  window.addEventListener('blur', blur);
  return () => {
    window.removeEventListener('keydown', down);
    window.removeEventListener('keyup', up);
    window.removeEventListener('blur', blur);
  };
}
