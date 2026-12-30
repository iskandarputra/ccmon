/**
 * @file main.tsx
 * @brief Renderer entry point.
 * @author Iskandar Putra <www.iskandarputra.com>
 */

import React from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/space-grotesk/400.css';
import '@fontsource/space-grotesk/500.css';
import '@fontsource/space-grotesk/600.css';
import '@fontsource/space-grotesk/700.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/600.css';
import '@fontsource/jetbrains-mono/700.css';
import './theme/global.css';
import App from './App';
import { Mini, type MiniMode } from './mini/Mini';

// The compact windows (island, tray peek) load this same bundle with a hash
// route and mount <Mini/> instead of the full app — docs/v2-spec.md §6.1.
const hash = window.location.hash.slice(1);
const mini: MiniMode | null = hash === 'island' || hash === 'peek' ? hash : null;

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>{mini ? <Mini mode={mini} /> : <App />}</React.StrictMode>,
);
