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
import { store } from './editor/store';
import { textureCache } from './editor/map/textureCache';
import { drawThumbnail } from './editor/map/render';

window.sfm = automation;

store.thumbnailer = (project) => {
  const level = project.levels.find((l) => l.id === project.settings.startLevelId) ?? project.levels[0];
  return drawThumbnail(level, textureCache());
};

createRoot(document.getElementById('root')!).render(<App />);
void store.init();
