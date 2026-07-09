// Screenshot capture: title, gameplay, game-over.

import { chromium } from 'playwright';
import http from 'http';
import fs from 'fs';
import path from 'path';

const DIST = path.join(process.cwd(), 'dist');
const PORT = 8080;

function mime(p) {
  if (p.endsWith('.html')) return 'text/html';
  if (p.endsWith('.js')) return 'application/javascript';
  if (p.endsWith('.css')) return 'text/css';
  if (p.endsWith('.png')) return 'image/png';
  return 'application/octet-stream';
}

function resolveInDist(url) {
  let rel = url.replace(/^\/+/, '');
  if (rel === '') rel = 'index.html';
  while (rel.length > 0) {
    const full = path.normalize(path.join(DIST, rel));
    if (full.startsWith(DIST) && fs.existsSync(full) && fs.statSync(full).isFile()) {
      return full;
    }
    const idx = rel.indexOf('/');
    if (idx < 0) break;
    rel = rel.slice(idx + 1);
  }
  return null;
}

const server = http.createServer((req, res) => {
  const url = req.url || '/';
  const full = resolveInDist(url);
  if (full) {
    res.writeHead(200, { 'Content-Type': mime(full) });
    fs.createReadStream(full).pipe(res);
    return;
  }
  const indexFile = path.join(DIST, 'index.html');
  if (fs.existsSync(indexFile)) {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    fs.createReadStream(indexFile).pipe(res);
    return;
  }
  res.writeHead(404);
  res.end('Not found');
});

await new Promise((resolve) => server.listen(PORT, resolve));

const browser = await chromium.launch({ args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await context.newPage();

page.on('console', (msg) => console.log('console.' + msg.type() + ':', msg.text()));
page.on('pageerror', (err) => console.log('pageerror:', err.message));

// Title.
await page.goto('http://localhost:' + PORT + '/sub/path/', { waitUntil: 'networkidle' });
await page.waitForTimeout(1500);
await page.screenshot({ path: 'proof/title.png' });
console.log('Captured title.png');

// Click on the canvas to give it focus.
await page.click('canvas');
await page.waitForTimeout(200);

// Gameplay: start a game, play for a few seconds.
await page.keyboard.press('Enter');  // DIVE
await page.waitForTimeout(2000);    // countdown

// Move and explore.
await page.keyboard.down('ArrowLeft');
await page.waitForTimeout(1200);
await page.keyboard.up('ArrowLeft');
await page.keyboard.down('ArrowUp');
await page.waitForTimeout(1500);
await page.keyboard.up('ArrowUp');
await page.keyboard.down('ArrowLeft');
await page.waitForTimeout(700);
await page.keyboard.up('ArrowLeft');

// Pre-position a predator in view for the screenshot.
await page.evaluate(() => {
  const g = (window).__game;
  if (!g) return;
  // Place the Lure nearby, in a corridor tile the forager's light can reach.
  const lure = g.predators[0];
  lure.inDen = false;
  // Move it 3 tiles to the right along the same row (still narrow/open).
  lure.col = g.forager.col + 3;
  lure.row = g.forager.row;
  lure.x = 64 + 32 * lure.col + 16;
  lure.y = 80 + 32 * lure.row + 16;
  lure.dir = 'left';
  lure.facing = 'left';
  lure.state = 'hunt';
  lure.fixCol = g.forager.col;
  lure.fixRow = g.forager.row;
  lure.huntTimer = 4;
  // Add its tile to the lit set so the sprite draws.
  g.litSet.add(`${lure.col},${lure.row}`);
  g.vis.reveal(lure.col, lure.row);
  // Place a Listener too.
  const listener = g.predators[1];
  listener.inDen = false;
  listener.col = g.forager.col;
  listener.row = g.forager.row + 4;
  listener.x = 64 + 32 * listener.col + 16;
  listener.y = 80 + 32 * listener.row + 16;
  listener.dir = 'up';
  listener.facing = 'up';
  listener.state = 'hunt';
  listener.fixCol = g.forager.col;
  listener.fixRow = g.forager.row;
  listener.huntTimer = 4;
  g.litSet.add(`${listener.col},${listener.row}`);
  g.vis.reveal(listener.col, listener.row);
  // Also reveal tiles around the predators so the surrounding walls/floor show.
  for (const p of g.predators) {
    for (let dc = -1; dc <= 1; dc++) {
      for (let dr = -1; dr <= 1; dr++) {
        const cc = p.col + dc, rr = p.row + dr;
        if (cc >= 0 && cc < g.maze.cols && rr >= 0 && rr < g.maze.rows) {
          g.vis.reveal(cc, rr);
        }
      }
    }
  }
});

// Sonar to fill in more of the maze.
await page.keyboard.press(' ');
await page.waitForTimeout(900);
await page.screenshot({ path: 'proof/gameplay.png' });
console.log('Captured gameplay.png');

// Force a game over: shrink lives to 1, then teleport a predator onto the forager.
await page.evaluate(() => {
  const g = (window).__game;
  if (!g) return;
  g.lives = 1;
  // Place the Lure exactly on the forager so the next tick catches us.
  const lure = g.predators[0];
  lure.x = g.forager.x;
  lure.y = g.forager.y;
  lure.col = g.forager.col;
  lure.row = g.forager.row;
  lure.inDen = false;
});
await page.waitForTimeout(400);
await page.screenshot({ path: 'proof/game-over.png' });
console.log('Captured game-over.png');

await browser.close();
server.close();
