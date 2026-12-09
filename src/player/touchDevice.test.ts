import { afterEach, describe, expect, it, vi } from 'vitest';
import { touchDevice } from './prefs';

function stub(o: { ua?: string; points?: number; coarse?: boolean; fine?: boolean; mobile?: boolean }) {
  vi.stubGlobal('navigator', {
    userAgent: o.ua ?? '',
    maxTouchPoints: o.points ?? 0,
    userAgentData: o.mobile === undefined ? undefined : { mobile: o.mobile },
  });
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('coarse') ? !!o.coarse : q.includes('any-pointer: fine') ? (o.fine ?? true) : false }));
}
afterEach(() => vi.unstubAllGlobals());

describe('touchDevice', () => {
  it('finds a phone', () => {
    stub({ ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148', points: 5, coarse: true, fine: false });
    expect(touchDevice()).toBe(true);
    stub({ ua: 'Mozilla/5.0 (Linux; Android 14) Mobile', mobile: true });
    expect(touchDevice()).toBe(true);
  });
  it('finds a tablet, even one asking for the desktop site', () => {
    stub({ ua: 'Mozilla/5.0 (Linux; Android 13; SM-X700)' });
    expect(touchDevice()).toBe(true);
    stub({ ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', points: 5, fine: true });
    expect(touchDevice()).toBe(true);
    stub({ ua: 'Mozilla/5.0 (Windows NT 10.0)', points: 10, fine: false });
    expect(touchDevice()).toBe(true);
  });
  it('leaves a desktop and a touch laptop off', () => {
    stub({ ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', fine: true });
    expect(touchDevice()).toBe(false);
    stub({ ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', points: 0, fine: true });
    expect(touchDevice()).toBe(false);
    stub({ ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', points: 10, fine: true });
    expect(touchDevice()).toBe(false);
  });
});
