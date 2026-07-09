// Entry point.

import { Game } from './game';

const canvas = document.getElementById('stage') as HTMLCanvasElement;
const game = new Game(canvas);

// Expose for debugging / automated tests.
(window as any).__game = game;

game.start().catch((err) => {
  console.error('Failed to start game', err);
  const errEl = document.createElement('div');
  errEl.style.position = 'fixed';
  errEl.style.top = '8px';
  errEl.style.left = '8px';
  errEl.style.color = '#ff7a59';
  errEl.style.font = '14px monospace';
  errEl.textContent = 'Failed to start: ' + (err?.message ?? String(err));
  document.body.appendChild(errEl);
});
