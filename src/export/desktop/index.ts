/**
 * Desktop exports: the finished game (one self-contained HTML file) wrapped for
 * Windows, macOS and Linux, in the browser, with no build tools.
 *
 * - Windows: one .exe, a small prebuilt launcher with the game appended. It
 *   opens the game as an app window in Microsoft Edge (on every Windows 10/11).
 * - macOS: a .zip with "<Title>.app" (shell-script launcher), "Make DMG.command"
 *   and "READ ME FIRST.txt". Unsigned: macOS asks before the first launch.
 * - Linux: one self-extracting .sh that installs the game for the user and
 *   opens it in Chromium, Chrome, Brave or Edge, else the default browser.
 *
 * extractGameHtml() gets the game back out of any of them (and out of an APK).
 */

export { safeFileName, sanitizeGameId, type DesktopOptions } from './common';
export { buildWindowsExe } from './windows';
export { buildMacZip } from './mac';
export { buildLinuxSh } from './linux';
export { extractGameHtml } from './extract';
