/**
 * The game's credits list (title screen, Options): imported pictures, sounds and music with the source, creator and
 * license their maker wrote down, and what the Simple FPS Maker - Retro generator made from which seed. Nothing when there is
 * nothing to credit.
 */
import { gameCredits } from '../project/originality/credits';
import type { Project } from '../project/types';

export function GameCredits({ project }: { project: Project }) {
  const lines = gameCredits(project);
  if (!lines.length) return null;
  return (
    <section className="game-credits" data-testid="game-credits" aria-label="Credits">
      <span className="shell-label">Credits</span>
      <ul>
        {lines.map((l, i) => (
          <li key={i} data-testid="game-credit">
            <strong>{l.what}</strong> {l.text}
          </li>
        ))}
      </ul>
    </section>
  );
}
