/** Keyboard shortcuts for the editor. Ignored while typing in a text box. */
import { flushSync } from 'react-dom';
import { clipboard } from './clipboard';
import { commands } from './commands';
import { keyState } from './keys';
import { store } from './store';
import { TOOL_BY_KEY } from './tools';
import { view3dOwnsKey } from './view3d/state';
import { deleteSelection, selectedIn3d } from './view3d/build';

/** Inputs that are not typed in: tick boxes, sliders, colours, buttons. */
const NOT_TEXT = new Set(['checkbox', 'radio', 'range', 'color', 'button', 'submit', 'reset', 'file', 'image']);
/** Keys such an input uses itself (a slider's arrows, a tick box's Space). */
const OWN_KEYS = new Set([' ', 'Enter', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);

/** A box that text is typed in. */
export function isTextEntry(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t.isContentEditable || t.tagName === 'TEXTAREA') return true;
  return t.tagName === 'INPUT' && !NOT_TEXT.has((t as HTMLInputElement).type);
}

/** Boxes keep what was typed when they lose focus: finish the typing in one (before saving or closing). */
export function commitTyping(): void {
  const el = document.activeElement;
  if (isTextEntry(el)) (el as HTMLElement).blur();
}

/**
 * Ctrl+S while typing: the box keeps what was typed (as on losing focus), and the cursor goes back
 * where it was, so the next keys go on typing rather than working the map.
 */
function commitTypingInPlace(): void {
  const el = document.activeElement;
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) || !isTextEntry(el)) return commitTyping();
  let range: [number, number, 'forward' | 'backward' | 'none'] | null = null;
  try {
    if (el.selectionStart !== null && el.selectionEnd !== null) range = [el.selectionStart, el.selectionEnd, el.selectionDirection ?? 'none'];
  } catch {
    /* a number box has no cursor position */
  }
  const top = el.scrollTop;
  const typed = el.value;
  // The box keeps its text (and shows what it kept) before the cursor goes back; meanwhile it is still
  // being typed in (`data-typing`), so a name box does not tidy away the space just typed (useBoxText).
  el.setAttribute('data-typing', '');
  try {
    flushSync(() => el.blur());
  } finally {
    el.removeAttribute('data-typing');
  }
  if (!el.isConnected) return;
  // A name is kept tidied (without the space just typed after it): the box goes on with exactly what was
  // typed, so "Castle " Ctrl+S "Gate" is "Castle Gate". It is tidied again when the box is left.
  if (el.value !== typed && el.value === typed.trim()) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, typed);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
  el.focus({ preventScroll: true });
  try {
    if (range) el.setSelectionRange(...range);
  } catch {
    /* as above */
  }
  el.scrollTop = top;
}

/** A drop-down showing its list (where the browser supports telling). */
function listOpen(t: HTMLElement): boolean {
  try {
    return t.matches(':open');
  } catch {
    return false;
  }
}

function typing(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  if (!t) return false;
  if (isTextEntry(t)) return true;
  if (e.ctrlKey || e.metaKey) return false;
  // A drop-down showing its list keeps every key; closed, only the keys that change it (arrows) or open it.
  if (t.tagName === 'SELECT' && listOpen(t)) return true;
  // A tick box, slider or drop-down just used keeps only the keys it uses itself: Ctrl+Z and the tool keys work.
  return (t.tagName === 'INPUT' || t.tagName === 'SELECT') && OWN_KEYS.has(e.key);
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
      // Finish typing in a box first (boxes keep their text when they lose focus), so the save has it.
      commitTypingInPlace();
      if (s.project) void store.save();
      return;
    }
    if (ctrl && key === 'k' && s.project && !s.play) {
      e.preventDefault();
      if (s.dialog?.kind === 'commands') store.closeDialog();
      else if (!s.dialog) store.openDialog({ kind: 'commands' });
      return;
    }
    // F5 plays, from a text box too (what was typed is kept): never the browser's reload, which would leave the editor.
    if (e.key === 'F5' && !s.play) {
      e.preventDefault();
      if (s.dialog || !s.project) return;
      // The box keeps what was typed (as on leaving it).
      if (typing(e)) commitTyping();
      // Shift+F5: this map only (F5 goes on through its episode and campaign).
      store.startPlay(e.shiftKey && s.levelId ? { kind: 'map', id: s.levelId } : undefined);
      return;
    }
    if (typing(e) || s.dialog || s.play) return;
    // W A S D, Q and E fly the 3D view's camera while the pointer is over it (or it has focus): not tools then.
    if (view3dOwnsKey(e)) return;
    // Letters on a closed drop-down are editor keys: they never also change it ("n" set Weather to None).
    if ((e.target as HTMLElement | null)?.tagName === 'SELECT' && e.key.length === 1 && !ctrl && !e.altKey) e.preventDefault();
    if (e.key === '?' && s.project) {
      e.preventDefault();
      store.openDialog({ kind: 'settings', tab: 'keys' });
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

    // 3 (the key, on any keyboard layout): the next view, Map, Map + 3D, 3D.
    if (!e.shiftKey && (e.code === 'Digit3' || e.key === '3')) {
      store.cycleViewMode();
      return;
    }
    if (e.key === ' ') {
      keyState.space = true;
      if (e.target === document.body || (e.target as HTMLElement).classList?.contains('map-canvas')) e.preventDefault();
      return;
    }
    // "+" is Shift and = on many keyboards ("_" is Shift and −): zoom, as the key list says.
    if (e.key === '+' || e.key === '_') {
      store.zoomAt(e.key === '+' ? 1.25 : 1 / 1.25);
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
    // K: place checkpoints (the Place Object tool with Checkpoint chosen).
    if (key === 'k') {
      store.setBrush({ thing: 'checkpoint' });
      store.setTool('thing');
      return;
    }
    switch (e.key) {
      case 'Delete':
      case 'Backspace':
        // In the full 3D view, what is selected goes as the 3D view deletes (build.ts), wherever the pointer is.
        // In Map + 3D, what was selected in the 3D half goes the same way (Q3D-1); what was selected on the map, the map's way.
        if (store.getState().viewMode === '3d' || (store.getState().viewMode === 'split' && selectedIn3d())) deleteSelection();
        else commands.eraseSelection();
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
