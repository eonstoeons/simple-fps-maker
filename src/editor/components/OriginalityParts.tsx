/**
 * The originality check's parts of the editor:
 * - OriginalitySummary: what the check found in a generated campaign, map or text, in plain words, with "Make a
 *   different one" (the generator window that embeds it passes onRedo). The check is always on; nothing here turns
 *   it off, and the wording never claims legal clearance.
 * - AssetCreditDialog: the source, creator and license of an imported picture or sound (Library: right-click).
 */
import { useState } from 'react';
import { RefreshCw, ShieldCheck, TriangleAlert } from 'lucide-react';
import { Modal } from './Dialogs';
import { store } from '../store';
import { ORIGINALITY_NOTE, summaryOf, type OriginalityResult } from '../../project/originality';
import { CREDIT_MAX, type AssetCredit } from '../../project/originality/credits';
import type { AssetMeta } from '../../project/types';

const AREA: Record<string, string> = { name: 'Name', text: 'Words', structure: 'Story shape', repeat: 'Like an earlier campaign', review: 'Please look' };

export function OriginalitySummary({ result, onRedo, busy }: { result: OriginalityResult; onRedo?: () => void; busy?: boolean }) {
  const shown = result.findings.filter((f) => f.severity !== 'low' || result.ok);
  return (
    <section className={`originality${result.ok ? ' ok' : ' flagged'}`} data-testid="originality-summary" aria-label="Originality check">
      <p className="originality-head">
        {result.ok ? <ShieldCheck size={15} /> : <TriangleAlert size={15} />} <strong data-testid="originality-summary-text">{summaryOf(result)}</strong>
      </p>
      {shown.length > 0 && (
        <ul className="originality-list">
          {shown.slice(0, 12).map((f, i) => (
            <li key={i} data-testid="originality-finding" data-area={f.area} data-severity={f.severity}>
              <span className="originality-area">
                {AREA[f.area] ?? 'Note'}
                {f.mission !== undefined ? `, mission ${f.mission + 1}` : ''}:
              </span>{' '}
              {f.why} <em>{f.suggestion}</em>
            </li>
          ))}
          {shown.length > 12 && <li>…and {shown.length - 12} more.</li>}
        </ul>
      )}
      {!result.ok && onRedo && (
        <button className="btn" onClick={onRedo} disabled={busy} data-testid="originality-redo">
          <RefreshCw size={14} /> Make a different one
        </button>
      )}
      <p className="originality-note">{ORIGINALITY_NOTE}</p>
    </section>
  );
}

const LABELS: Record<keyof AssetCredit, { label: string; hint: string }> = {
  source: { label: 'Where it came from', hint: 'A website, a pack, a book… (or "made by me")' },
  creator: { label: 'Who made it', hint: 'The artist or musician' },
  license: { label: 'License or terms', hint: 'For example CC BY 4.0, public domain, bought for my games' },
};

export function AssetCreditDialog({ asset, onClose }: { asset: AssetMeta; onClose: () => void }) {
  const [c, setC] = useState<AssetCredit>({ ...(asset.credit ?? {}) });
  const save = () => {
    store.setArtCredit(asset.id, c);
    onClose();
  };
  return (
    <Modal
      title={`Source and license: ${asset.name}`}
      onClose={onClose}
      testId="credit-dialog"
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={save} data-testid="credit-save">
            Save
          </button>
        </>
      }
    >
      <p className="panel-note">
        Write down where this file came from. It is kept with the project and listed in your exported game's credits (title screen, Options). Simple FPS Maker - Retro
        does not check licenses: make sure you may use the file.
      </p>
      {(['source', 'creator', 'license'] as const).map((k) => (
        <label key={k} className="field stacked">
          <span className="field-label">{LABELS[k].label}</span>
          <input
            className="text-input"
            value={c[k] ?? ''}
            maxLength={CREDIT_MAX}
            placeholder={LABELS[k].hint}
            data-testid={`credit-${k}`}
            onChange={(e) => setC({ ...c, [k]: e.target.value })}
            onKeyDown={(e) => e.key === 'Enter' && save()}
          />
        </label>
      ))}
    </Modal>
  );
}
