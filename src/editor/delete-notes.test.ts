// NOTES (owner, 2026-12-11): "if notes that are autopopulated by the map generator are deleted it needs to delete the
// notes on the map as well". Deleting a document deletes the notes on the maps that showed it, in one undo step.
import 'fake-indexeddb/auto';
import { describe, expect, test, vi } from 'vitest';

vi.mock('./map/textureCache', () => ({ textureCache: () => ({ setCustom() {}, retainCustom() {} }) }));
import { EditorStore, type EditorState } from './store';
import { generateMap } from '../project/generator';
import { addGenerated } from '../project/generator/project';
import { createProjectFromTemplate } from '../project/templates';
import { placeThing } from '../project/ops';
import type { Project } from '../project/types';

function put(s: EditorStore, p: Project) {
  const inner = s as unknown as { state: EditorState };
  inner.state = { ...inner.state, screen: 'editor', project: p, savedProject: p, levelId: p.levels[0].id, floorId: p.levels[0].floors[0].id };
}
const project = (s: EditorStore) => s.getState().project!;
const notesOf = (p: Project) => p.levels.flatMap((l) => l.floors.flatMap((f) => f.things)).filter((t) => t.type === 'document');

/** A project with a generated map that has notes (the seed is searched for one with two or more). */
function withGeneratedNotes(): Project {
  const base = createProjectFromTemplate('Notes', 'empty');
  for (let k = 0; k < 40; k++) {
    const r = generateMap({ code: `NOTES${k}`, theme: 'horror', size: 'small', mode: 'campaign' });
    if (!r.ok) continue;
    const p = addGenerated(base, r).project;
    if (notesOf(p).length >= 2) return p;
  }
  throw new Error('no generated map with two notes in 40 codes');
}

describe('deleting a document deletes the notes that showed it', () => {
  test("a generated map's note goes with its document; the others stay; one Undo brings both back", () => {
    const s = new EditorStore();
    const p0 = withGeneratedNotes();
    put(s, p0);
    const notes = notesOf(p0);
    const target = String(notes[0].props.doc);
    expect(p0.story.documents.some((d) => d.id === target)).toBe(true);
    const showing = notes.filter((t) => t.props.doc === target).map((t) => t.id);
    expect(s.editStory('Delete document', (st) => ({ ...st, documents: st.documents.filter((d) => d.id !== target) }))).toBe(true);
    const p1 = project(s);
    expect(p1.story.documents.some((d) => d.id === target)).toBe(false);
    const left = notesOf(p1);
    for (const id of showing) expect(left.some((t) => t.id === id)).toBe(false);
    expect(left.length).toBe(notes.length - showing.length);
    expect(left.every((t) => p1.story.documents.some((d) => d.id === t.props.doc))).toBe(true);
    // Everything else on the map is as it was.
    const others = (p: Project) => p.levels.flatMap((l) => l.floors.flatMap((f) => f.things)).filter((t) => t.type !== 'document');
    expect(others(p1)).toEqual(others(p0));
    expect(s.getState().log.some((e) => /Also deleted the note/.test(e.message))).toBe(true);
    s.undo();
    expect(project(s).story.documents.some((d) => d.id === target)).toBe(true);
    expect(notesOf(project(s)).map((t) => t.id)).toEqual(notes.map((t) => t.id));
  });

  test('a hand-placed note goes too; a computer showing the document stays; other story edits remove no notes', () => {
    const s = new EditorStore();
    const p0 = withGeneratedNotes();
    const doc = String(notesOf(p0)[0].props.doc);
    const lvl = p0.levels[p0.levels.length - 1];
    const f0 = lvl.floors[0];
    const free = f0.cells.findIndex((c, i) => c.kind === 'floor' && !f0.things.some((t) => Math.floor(t.y) * f0.width + Math.floor(t.x) === i));
    const at = { x: free % f0.width, y: Math.floor(free / f0.width) };
    const f1 = placeThing(f0, 'document', at, 0, 'thg_hand');
    const hand = { ...f1, things: f1.things.map((t) => (t.id === 'thg_hand' ? { ...t, props: { ...t.props, doc } } : t)) };
    // A computer pointing at the same document (a machine, not a note).
    const comp = { ...hand, things: [...hand.things, { id: 'thg_comp', type: 'computer' as const, x: at.x + 0.5, y: at.y + 0.5, angle: 0, props: { doc } }] };
    const p1: Project = { ...p0, levels: p0.levels.map((l) => (l.id === lvl.id ? { ...l, floors: [comp, ...l.floors.slice(1)] } : l)) };
    put(s, p1);
    const before = notesOf(p1).length;
    // A story edit that deletes no document deletes no note.
    s.editStory('Rename', (st) => ({ ...st, documents: st.documents.map((d) => (d.id === doc ? { ...d, name: 'Renamed' } : d)) }));
    expect(notesOf(project(s)).length).toBe(before);
    s.editStory('Delete document', (st) => ({ ...st, documents: st.documents.filter((d) => d.id !== doc) }));
    const things = project(s).levels.flatMap((l) => l.floors.flatMap((f) => f.things));
    expect(notesOf(p1).find((t) => t.id === 'thg_hand')?.props.doc).toBe(doc);
    expect(things.some((t) => t.id === 'thg_hand')).toBe(false);
    expect(things.some((t) => t.id === 'thg_comp')).toBe(true);
  });
});
