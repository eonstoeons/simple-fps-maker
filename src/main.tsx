import '@fontsource/barlow/latin-400';
import '@fontsource/barlow/latin-500';
import '@fontsource/barlow/latin-600';
import '@fontsource/barlow/latin-700';
import '@fontsource/big-shoulders-display/latin-700';
import '@fontsource/big-shoulders-display/latin-800';
import '@fontsource/jetbrains-mono/latin-500';
import '@fontsource/jetbrains-mono/latin-600';
import './styles.css';

import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { automation } from './api/automation';
import { studioApi } from './studio/api';
import { store } from './editor/store';
import { textureCache } from './editor/map/textureCache';
import { drawThumbnail } from './editor/map/render';
import { captureAppHtml, embeddedGame } from './export/game';
import { PlayerApp } from './player/PlayerApp';
import { startCheckpointOrdering } from './editor/checkpointOrder';
import { startSpawnWatch } from './editor/spawnWatch';

// The page's own HTML, kept before React changes it: an exported game is a copy of it.
captureAppHtml();

window.sfm = automation;
const root = createRoot(document.getElementById('root')!);
const game = embeddedGame();

if (game) {
  // An exported game: no editor, straight to the title screen.
  document.body.classList.add('sfm-player');
  root.render(<PlayerApp pkg={game.pkg} play={game.play} />);
} else {
  window.studio = studioApi;
  store.thumbnailer = (project) => {
    const level = project.levels.find((l) => l.id === project.settings.startLevelId) ?? project.levels[0];
    return drawThumbnail(level, textureCache());
  };
  // CKGEN (Block 7): checkpoints numbered by the player's path, live, on every campaign-style map.
  startCheckpointOrdering();
  // SPWN-ED: the open map's spawn points checked again shortly after a change that could make one unsafe.
  startSpawnWatch();
  root.render(<App />);
  void store.init();
}
