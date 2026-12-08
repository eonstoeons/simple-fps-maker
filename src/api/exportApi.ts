/**
 * EXPM: sfm.exportFormatList() and sfm.exportFormats(): the Export window's one coordinated session for scripts.
 * The same session, snapshot, checks and file names as the window (src/editor/exportSession.ts).
 */
import { findPreset } from '../editor/releases';
import { activeExport, exportBusy, exportSettled, jobReport, startExport, type ScopeKind } from '../editor/exportSession';
import { store } from '../editor/store';
import { FORMATS, UNAVAILABLE_FORMATS, ZIP_KINDS, ZIP_PART_IDS, cleanZipSettings, isFormat, type FormatId } from '../export/session/formats';
import { bad, didYouMean, failNull, isObject, onlyKeys, shown } from './errors';

const SCOPES: readonly ScopeKind[] = ['project', 'maps', 'campaigns', 'packs', 'projects'];

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export const exportCalls = {
  /** Every format the Export window lists: { id, name, file, available, reason? }. */
  exportFormatList(): { id: string; name: string; file: string; available: boolean; reason?: string }[] {
    return [
      ...FORMATS.map((f) => ({ id: f.id, name: f.name, file: f.file, available: true })),
      ...UNAVAILABLE_FORMATS.map((f) => ({ id: f.id, name: f.name, file: f.file, available: false, reason: f.reason })),
    ];
  },

  /**
   * Make every chosen format in one session, as Export selected does, and wait for it. Each file: its status, name, size,
   * checks and notes (and its bytes as base64 with data: true). Null when it cannot start (sfm.lastError() says why).
   */
  async exportFormats(opts: {
    formats: string[];
    scope?: ScopeKind;
    ids?: string[];
    preset?: string;
    androidKind?: 'apk' | 'studio';
    zip?: { kind?: string; parts?: string[] };
    sfmWithoutKey?: boolean;
    data?: boolean;
  }) {
    if (!isObject(opts)) bad(`exportFormats: give an object like { formats: ['html', 'sfm'] }, not ${shown(opts)}.`);
    onlyKeys(opts, ['formats', 'scope', 'ids', 'preset', 'androidKind', 'zip', 'sfmWithoutKey', 'data'], 'exportFormats');
    if (!Array.isArray(opts.formats) || !opts.formats.length) bad("exportFormats: formats must be a list like ['html', 'sfm', 'zip'].");
    const formats: FormatId[] = [];
    for (const f of opts.formats) {
      const gone = UNAVAILABLE_FORMATS.find((u) => u.id === f);
      if (gone)
        return failNull('unavailable_format', `${gone.name} (${gone.file}) cannot be made here. ${gone.reason}`, 'sfm.exportFormatList() lists what can.');
      if (!isFormat(f))
        bad(
          `exportFormats: ${shown(f)} is not a format.${didYouMean(
            String(f),
            FORMATS.map((x) => x.id),
          )} Formats: ${FORMATS.map((x) => x.id).join(', ')}.`,
        );
      if (!formats.includes(f)) formats.push(f);
    }
    const scope = opts.scope ?? 'project';
    if (!SCOPES.includes(scope)) bad(`exportFormats: scope ${shown(scope)} is not one of ${SCOPES.join(', ')}.`);
    const ids = opts.ids ?? [];
    if (!Array.isArray(ids) || ids.some((x) => typeof x !== 'string'))
      bad('exportFormats: ids must be a list of ids (maps, campaigns, game packs or projects).');
    if (scope !== 'project' && !ids.length) bad(`exportFormats: scope '${scope}' needs ids: which ${scope} to export.`);
    if (opts.androidKind !== undefined && opts.androidKind !== 'apk' && opts.androidKind !== 'studio') bad("exportFormats: androidKind is 'apk' or 'studio'.");
    if (opts.zip !== undefined) {
      if (!isObject(opts.zip)) bad("exportFormats: zip must be an object like { kind: 'complete' }.");
      if (opts.zip.kind !== undefined && !ZIP_KINDS.some((k) => k.id === opts.zip!.kind))
        bad(`exportFormats: zip.kind ${shown(opts.zip.kind)} is not one of ${ZIP_KINDS.map((k) => k.id).join(', ')}.`);
      for (const p of opts.zip.parts ?? [])
        if (!(ZIP_PART_IDS as readonly string[]).includes(p)) bad(`exportFormats: zip part ${shown(p)} is not one of ${ZIP_PART_IDS.join(', ')}.`);
    }
    const p = store.getState().project;
    if (!p) return failNull('no_project', 'No project is open.', 'Open or make one first.');
    const preset = opts.preset === undefined ? undefined : findPreset(p, opts.preset);
    if (opts.preset !== undefined && !preset) return failNull('no_such_preset', `There is no export preset "${opts.preset}".`);
    if (exportBusy()) return failNull('busy', 'An export is already running.', 'Wait for it to finish (or cancel it in the Export window).');
    try {
      await startExport({
        formats,
        scope,
        ids,
        selection: preset ?? null,
        preset,
        androidKind: opts.androidKind ?? 'apk',
        zip: cleanZipSettings({ kind: opts.zip?.kind ?? 'complete', parts: opts.zip?.parts ?? ['project', 'html', 'docs', 'metadata'] }),
        sfmWithoutKey: opts.sfmWithoutKey === true,
        noDownload: true,
      });
    } catch (e) {
      return failNull('cannot_start', (e as Error).message);
    }
    await exportSettled();
    const exp = activeExport();
    if (!exp) return failNull('cancelled', 'The export was closed before it finished.');
    const jobs: (ReturnType<typeof jobReport> & { base64?: string })[] = [];
    for (const j of exp.session.jobs) {
      const r = jobReport(j);
      jobs.push(opts.data && j.blob ? { ...r, base64: toBase64(new Uint8Array(await j.blob.arrayBuffer())) } : r);
    }
    return { summary: exp.summary ?? '', notes: [...exp.notes], jobs };
  },
};
