// "Find a command" (Ctrl+K): every command has its own name, so none shows twice or hides another.
import { describe, expect, it, vi } from 'vitest';

// The window and the map's pictures need a browser; only the list of commands matters here.
vi.mock('./components/Dialogs', () => ({ Modal: () => null }));
vi.mock('./map/textureCache', () => ({ textureCache: () => ({ setCustom() {}, retainCustom() {} }) }));
import { allCommands } from './components/CommandPalette';

describe('Find a command', () => {
  it('lists every command once, each with its own name', () => {
    const names = allCommands().map((c) => c.name.trim().toLowerCase());
    expect(names.length).toBeGreaterThan(100);
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
    expect(names.filter((n) => !n)).toEqual([]);
  });
});
