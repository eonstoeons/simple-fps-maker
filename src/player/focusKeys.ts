/**
 * Keys and focus in the player. A key pressed on a focused button belongs to
 * that button (Enter on "Restart" restarts); the screen's own keys are for
 * when nothing is focused. A game controller's buttons stand in for keys, sent
 * here so that exactly one thing takes each press.
 */

/**
 * The player's own screens that wait for a choice: the pause menu and its journal and inventory, the score and death
 * screens, story screens, conversations and documents. Only a button on one of these takes Enter and Space for itself.
 */
const MENUS = '.play-menu, .play-dead, .story-seq, .dlg, .doc-wrap, .artifact-wrap';

/**
 * Enter or Space on a focused button or link in one of the player's menus: the browser presses it, so the screen's own
 * keys leave it alone. A button anywhere else (the editor's Play, the pause button over the game) does not take them:
 * in play, Space jumps and Enter restarts after a death.
 */
export function pressesFocused(e: KeyboardEvent): boolean {
  if (e.code !== 'Enter' && e.code !== 'NumpadEnter' && e.code !== 'Space') return false;
  const control = e.target instanceof Element ? e.target.closest('button, a[href], [role="button"]') : null;
  return !!control?.closest(MENUS);
}

/** Starting or going back to play: a button left focused (the editor's Play, a menu's) lets go, so it can't take the game's keys. */
export function blurControl(): void {
  const el = document.activeElement;
  if (el instanceof HTMLElement && el.closest('button, a[href], [role="button"]')) el.blur();
}

type ScreenKeys = (e: KeyboardEvent) => void;

/**
 * The keys of the screens open now (a story screen, a document, an artifact, a conversation): the last opened on top.
 * Split-screen: each is on one player's part of the screen (`owner`); null in a game alone.
 */
const screens: { keys: ScreenKeys; owner: number | null }[] = [];

/** Split-screen: the player with the keyboard (null: no split screen, every screen takes the keyboard's keys). */
let keyboardOwner: number | null = null;

/** Split-screen starts (the player with the keyboard) or ends (null). */
export function setKeyboardOwner(player: number | null): void {
  keyboardOwner = player;
}

/** The top-most screen the keyboard's keys go to (split-screen: one on the keyboard player's part, or the whole screen's). */
function keyboardTop(): ScreenKeys | null {
  for (let i = screens.length - 1; i >= 0; i--) {
    const s = screens[i];
    if (keyboardOwner === null || s.owner === null || s.owner === keyboardOwner) return s.keys;
  }
  return null;
}

/**
 * One listener for every screen's keys, added once when the player loads, so before the game's own key handler whatever
 * order React adds listeners in. Each key goes to the top-most screen first; a screen that takes a key stops it there
 * (stopImmediatePropagation), so the game never also sees it. Android's Back is an Escape the app sends at window
 * itself, where listeners run in the order they were added: going through here, the screen still comes first.
 */
if (typeof window !== 'undefined')
  window.addEventListener(
    'keydown',
    (e) => {
      // A controller's key for one player's screen is handed straight to it (sendPadKey), never sent here.
      const top = keyboardTop();
      if (!top) return;
      // A key held down (repeating) is not a new press: holding Enter doesn't run through story slides that can't be
      // skipped, or on into the next map's. Taken, so the game doesn't see it either (shortcuts with Ctrl, Alt or ⌘ pass).
      if (e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        e.stopImmediatePropagation();
      } else top(e);
    },
    true,
  );

/** A screen's keys, while it is open. Returns what takes them away again (a useEffect's cleanup). */
export function screenKeys(keys: ScreenKeys, owner: number | null = null): () => void {
  const entry = { keys, owner };
  screens.push(entry);
  return () => {
    const i = screens.indexOf(entry);
    if (i >= 0) screens.splice(i, 1);
  };
}

const fromPad = new WeakSet<Event>();

/** Was this key sent for a game controller's button (sendPadKey)? */
export function isPadKey(e: Event): boolean {
  return fromPad.has(e);
}

/**
 * A controller button pressed as a key (down and up) for the screen that waits for one: a story screen, a document or
 * a conversation, even one a cutscene opened. Sent at the page, not at a focused button, so the screen takes it; the
 * game's own key handler leaves it alone, so the press never also pauses the game. Returns whether a screen took it
 * (false with no screen open: then nothing is sent).
 */
export function sendPadKey(code: string, owner: number | null = null): boolean {
  if (!screens.length) return false;
  if (owner !== null) {
    // Split-screen: the top-most screen on this player's part of the screen only, handed the key directly (never the
    // other players' screens, nor the keyboard player's game).
    const mine = [...screens].reverse().find((s) => s.owner === owner);
    if (!mine) return false;
    const e = new KeyboardEvent('keydown', { code, key: code, bubbles: true, cancelable: true });
    fromPad.add(e);
    mine.keys(e);
    return e.defaultPrevented;
  }
  let taken = false;
  for (const type of ['keydown', 'keyup']) {
    const e = new KeyboardEvent(type, { code, key: code, bubbles: true, cancelable: true });
    fromPad.add(e);
    if (!document.body.dispatchEvent(e) && type === 'keydown') taken = true;
  }
  return taken;
}
