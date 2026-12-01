import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { detectSurface } from './shared/lib/surface';
import { applyTheme, loadTheme } from './shared/lib/theme';
import './index.css';

applyTheme(loadTheme());
const surface = detectSurface();
document.documentElement.dataset.surface = surface;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App surface={surface} />
  </StrictMode>,
);
