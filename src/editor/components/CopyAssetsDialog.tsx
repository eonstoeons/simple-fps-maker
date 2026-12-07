/** Copy pictures and sounds from another saved project into this one. */
import { Film, Image, Music2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AssetMeta } from '../../project/types';
import { formatDuration } from '../media';
import { store } from '../store';
import { Modal } from './Dialogs';
import { Field } from './controls';

type Source = { id: string; name: string; assets: AssetMeta[] };

const describe = (a: AssetMeta) => {
  if (a.kind === 'sound' || a.kind === 'music') return `Sound · ${formatDuration(a.duration)}`;
  if (a.sheet) return `Sprite sheet · ${a.sheet.animations.length} animation${a.sheet.animations.length === 1 ? '' : 's'}`;
  return `${a.kind === 'texture' ? `Texture · ${a.category ?? 'wall'}` : 'Sprite'} · ${a.width} × ${a.height}`;
};

export function CopyAssetsDialog() {
  const [sources, setSources] = useState<Source[] | null>(null);
  const [from, setFrom] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    void store.otherProjectAssets().then((s) => {
      if (!live) return;
      setSources(s);
      if (s[0]) setFrom(s[0].id);
    });
    return () => {
      live = false;
    };
  }, []);
  const source = sources?.find((s) => s.id === from);
  const toggle = (id: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const copy = async () => {
    if (!source || !picked.size) return;
    const mine = store.getState().dialog;
    setBusy(true);
    await store.copyAssetsFrom(source.id, [...picked]);
    setBusy(false);
    // Only this window, if it is still open: never one opened while the work was going on.
    store.closeDialogIf(mine);
  };
  return (
    <Modal
      title="Copy from another project"
      onClose={() => store.closeDialog()}
      testId="copy-assets"
      footer={
        <>
          <button className="btn" onClick={() => store.closeDialog()}>
            Cancel
          </button>
          <button className="btn btn-primary" data-testid="copy-assets-go" disabled={!picked.size || busy} onClick={() => void copy()}>
            Copy {picked.size || ''} into this project
          </button>
        </>
      }
    >
      {sources === null && <p className="muted">Looking through your projects…</p>}
      {sources?.length === 0 && <p className="muted">None of your other projects has pictures or sounds of its own yet.</p>}
      {sources && sources.length > 0 && (
        <>
          <Field label="Project">
            <select
              className="select"
              value={from}
              data-testid="copy-assets-from"
              onChange={(e) => {
                setFrom(e.target.value);
                setPicked(new Set());
              }}
            >
              {sources.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.assets.length})
                </option>
              ))}
            </select>
          </Field>
          <div className="btn-row">
            <button className="mini-btn" onClick={() => setPicked(new Set(source?.assets.map((a) => a.id)))}>
              Choose all
            </button>
            <button className="mini-btn" onClick={() => setPicked(new Set())}>
              Choose none
            </button>
          </div>
          <ul className="copy-list">
            {source?.assets.map((a) => (
              <li key={a.id}>
                <label>
                  <input type="checkbox" checked={picked.has(a.id)} onChange={() => toggle(a.id)} data-testid={`copy-asset-${a.id}`} />
                  {a.kind === 'sound' || a.kind === 'music' ? <Music2 size={15} /> : a.sheet ? <Film size={15} /> : <Image size={15} />}
                  <span className="art-name">{a.name}</span>
                  <span className="art-meta">{describe(a)}</span>
                </label>
              </li>
            ))}
          </ul>
          <p className="muted">Copies are separate: changing one later does not change the other.</p>
        </>
      )}
    </Modal>
  );
}
