/**
 * The Android shell APK (shell.apk, built by .github/workflows/android-shell.yml
 * from android-shell/), embedded in the app: Vite inlines it as a data: URL,
 * so the single-file app carries it.
 */
import shellUrl from './shell.apk?url&inline';

let shell: Promise<Uint8Array> | null = null;

/** The shell's bytes, read once. */
export function loadShell(): Promise<Uint8Array> {
  shell ??= fetch(shellUrl)
    .then((r) => {
      if (!r.ok) throw new Error(`Could not read the Android app template (${r.status}).`);
      return r.arrayBuffer();
    })
    .then((b) => new Uint8Array(b))
    .catch((e) => {
      shell = null;
      throw e;
    });
  return shell;
}
