/**
 * The shell scripts the macOS and Linux exports contain. They live as real .sh
 * files in ./scripts (so they can be read and syntax-checked as they are) with
 * @NAME@ placeholders, filled in here. Vite inlines them with "?raw".
 */

import linuxGame from './scripts/linux-game.sh?raw';
import macLauncher from './scripts/mac-launcher.sh?raw';
import macMakeDmg from './scripts/mac-make-dmg.sh?raw';

export const TEMPLATES = { linuxGame, macLauncher, macMakeDmg };

/**
 * Replace every @NAME@ placeholder with its value. Values go in as they are:
 * shell-quote them first where the script expects a quoted word.
 */
export function fillTemplate(template: string, values: Record<string, string>): string {
  // One pass, so a value that happens to look like a placeholder stays as it is.
  return template.replace(/\r\n?/g, '\n').replace(/@([A-Z][A-Z_]*)@/g, (_, key: string) => {
    if (!Object.hasOwn(values, key)) throw new Error(`Script placeholder @${key}@ was not filled in.`);
    return values[key];
  });
}

/** Text for a one-line "# ..." comment. */
export function commentText(text: string): string {
  return text.replace(/[\r\n]+/g, ' ');
}
