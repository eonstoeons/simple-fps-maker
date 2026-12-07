/** An exported game: read the project inside the page and start at its title screen. */
import { useEffect, useState } from 'react';
import { parseTarget } from '../project/campaign';
import { readPackage } from '../project/package';
import { bundleFromFiles, type GameBundle } from './bundle';
import { GameShell } from './GameShell';

export function PlayerApp({ pkg, play }: { pkg: Uint8Array; play: string }) {
  const [bundle, setBundle] = useState<GameBundle | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const { project, files } = await readPackage(pkg);
        const b = await bundleFromFiles(project, files);
        if (!live) return;
        document.title = project.settings.title || project.name;
        setBundle(b);
      } catch (e) {
        if (live) setError((e as Error).message || 'The game could not be read.');
      }
    })();
    return () => {
      live = false;
    };
  }, [pkg]);
  if (error)
    return (
      <div className="play-view shell">
        <div className="play-center play-error" data-testid="player-error">
          <p>This game could not start: {error}</p>
        </div>
      </div>
    );
  if (!bundle)
    return (
      <div className="play-view shell">
        <div className="play-center">Loading…</div>
      </div>
    );
  return <GameShell bundle={bundle} target={parseTarget(play)} getPackage={() => Promise.resolve(pkg)} campaignSelect />;
}
