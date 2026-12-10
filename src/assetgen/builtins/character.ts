/**
 * The Asset Studio's built-in character drawer (owner, 2026-12-10): "a man", "a zombie nurse", "a giant spider"…
 * read into a character (charstudio/read.ts) and drawn from every side the game shows, with its animations
 * (charstudio/draw.ts), offline. Variations change what the words left open (skin tone, hair, colours). The settings
 * go with the picture, so the Characters tab can open it and draw it again with something changed.
 */
import { drawCharacter, sheetProblem } from '../../charstudio/draw';
import { readCharacter, varySpec } from '../../charstudio/read';
import type { CharacterSpec } from '../../charstudio/spec';
import { registerBuiltIn, type BuiltIn } from '../generate';
import { sheetToFrames } from '../sheet';

/** The character a description and variation give, at the Asset Studio's size (32 to 128 pixels a frame). */
export function characterFor(words: string, itemId: string, variation: number, seed: string, size: number): { spec: CharacterSpec; understood: string[] } {
  const r = readCharacter(words, itemId);
  let spec: CharacterSpec = { ...varySpec(r.spec, r.fixed, variation), seed };
  spec.size = Math.max(32, Math.min(128, Math.round((size || 64) / 8) * 8));
  // Too much for one of the game's sheets: 4 directions (the game shows 3 views), then fewer frames' worth of size.
  if (sheetProblem(spec) && spec.directions === 8) spec = { ...spec, directions: 4 };
  while (sheetProblem(spec) && spec.size > 32) spec = { ...spec, size: spec.size - 16 };
  return { spec, understood: r.understood };
}

export const characterBuiltIn: BuiltIn = (r) => {
  const { spec, understood } = characterFor(r.words || r.item.name, r.item.id, r.variation, r.seed, r.settings.size);
  const art = drawCharacter(spec);
  const frames = sheetToFrames(art.image, art.sheet.frameW, art.sheet.frameH, Math.max(...art.sheet.animations.flatMap((a) => a.frames)) + 1);
  const animations = art.sheet.animations.map((a) => ({
    name: a.name,
    from: a.frames[0],
    to: a.frames[a.frames.length - 1],
    fps: a.fps,
    loop: a.loop,
  }));
  return {
    frames,
    animations,
    character: spec,
    notes: [
      `Read as: ${understood.join(' ')}`,
      ...art.notes,
      ...art.warnings,
      'Open it in the Characters tab to change anything (skin tone, clothes, directions, animations) and draw it again.',
    ],
  };
};

registerBuiltIn('character', characterBuiltIn);
