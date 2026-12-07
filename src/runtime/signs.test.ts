import { describe, expect, it } from 'vitest';
import { SIGN_TEMPLATES, signStyle, signTemplateOf } from '../project/story';
import { fitSignText } from './signs';

const EXIT = SIGN_TEMPLATES[0].style;

describe('a new wall sign (no kind picked) and its words', () => {
  it('stays the EXIT sign while its words say exit', () => {
    for (const text of [undefined, 'EXIT', 'EMERGENCY EXIT', 'Exit\nthis way', 'WAY OUT', 'SALIDA']) {
      const st = signStyle(text === undefined ? {} : { text });
      expect([st.bg, st.icon], String(text)).toEqual([EXIT.bg, 'exit']);
    }
  });

  it('becomes a plain board, with no running figure, once its words say something else', () => {
    for (const text of ['STORAGE', 'SECURITY OFFICE', 'RESTRICTED ACCESS', 'EXITS ARE CLOSED? NO', 'TEXIT']) {
      const st = signStyle({ text });
      expect(signTemplateOf({ text }).id, text).toBe('room');
      expect(st.bg, text).not.toBe(EXIT.bg);
      expect(st.icon, text).toBe('none');
      expect(st.text).toBe(text);
    }
  });

  it('keeps a kind that was picked, and colours or a symbol that were set', () => {
    expect(signStyle({ template: 'exit', text: 'STORAGE' }).icon).toBe('exit');
    const warn = signStyle({ template: 'warning', text: 'WET FLOOR' });
    expect([warn.bg, warn.icon]).toEqual([SIGN_TEMPLATES.find((t) => t.id === 'warning')!.style.bg, 'warning']);
    const own = signStyle({ text: 'STORAGE', bg: '#123456', icon: 'arrow_left' });
    expect([own.bg, own.icon]).toEqual(['#123456', 'arrow_left']);
  });
});

describe('fitSignText', () => {
  // Every letter (and space) half as wide as the letter size is tall.
  const measure = (line: string, px: number) => line.length * px * 0.5;

  it('breaks a long line between words before making the letters small', () => {
    const one = fitSignText('RESTRICTED ACCESS', measure, 118, 48);
    expect(one.lines).toEqual(['RESTRICTED', 'ACCESS']);
    // On one line it would be 13 (17 letters in 118); on two, 22 (two lines in 48).
    expect(one.px).toBe(22);
    const three = fitSignText('AUTHORIZED PERSONNEL ONLY', measure, 118, 48);
    expect(three.lines.length).toBeGreaterThanOrEqual(2);
    expect(three.lines.length).toBeLessThanOrEqual(3);
    expect(three.px).toBeGreaterThanOrEqual(15);
  });

  it('keeps short words on one big line, and the lines typed with Enter', () => {
    expect(fitSignText('STORAGE', measure, 118, 48)).toEqual({ lines: ['STORAGE'], px: 33 });
    expect(fitSignText('RADIATION\nAREA', measure, 118, 48).lines).toEqual(['RADIATION', 'AREA']);
    expect(fitSignText('', measure, 118, 48)).toEqual({ lines: [''], px: 34 });
  });

  it('every line fits the board at the size chosen', () => {
    const text = 'THE SIGNAL IS GETTING LOUDER AND SOMETHING IS ANSWERING FROM BELOW THE FLOOR';
    const { lines, px } = fitSignText(text, measure, 118, 48);
    expect(lines.join(' ')).toBe(text);
    for (const l of lines) expect(measure(l, px)).toBeLessThanOrEqual(118);
    expect(px * lines.length * 1.05).toBeLessThanOrEqual(48);
  });
});
