// Play test: drive the game for ~20s, ensuring no errors, then quit.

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
    if (full.startsWith(DIST) && fs.existsSync(full) && fs.statSync(full).isFile()) return full;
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

const errors = [];
page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
page.on('pageerror', (err) => errors.push('pageerror: ' + err.message));

await page.goto('http://localhost:' + PORT + '/sub/path/', { waitUntil: 'networkidle' });
await page.waitForTimeout(1500);
await page.click('canvas');
await page.waitForTimeout(200);

// DIVE
await page.keyboard.press('Enter');
await page.waitForTimeout(2000);

// Sequence of moves and actions to exercise everything.
const moves = [
  ['ArrowLeft', 600],
  ['ArrowUp', 800],
  ['ArrowLeft', 500],
  ['ArrowDown', 700],
  ['ArrowRight', 800],
  ['ArrowUp', 600],
  ['ArrowLeft', 600],
];
for (const [dir, ms] of moves) {
  await page.keyboard.down(dir);
  await page.waitForTimeout(ms);
  await page.keyboard.up(dir);
  await page.waitForTimeout(40);
}

// Sonar
await page.keyboard.press(' ');
await page.waitForTimeout(800);
// Ink
await page.keyboard.press('Shift');
await page.waitForTimeout(800);
// Another sonar
await page.keyboard.press(' ');
await page.waitForTimeout(800);
// Move more
await page.keyboard.down('ArrowRight');
await page.waitForTimeout(1000);
await page.keyboard.up('ArrowRight');
await page.keyboard.down('ArrowDown');
await page.waitForTimeout(1000);
await page.keyboard.up('ArrowDown');

// Pause
await page.keyboard.press('Escape');
await page.waitForTimeout(500);
await page.keyboard.press('Escape');
await page.waitForTimeout(500);

// Inspect the game's state.
const state = await page.evaluate(() => {
  const g = (window).__game;
  if (!g) return null;
  return {
    score: g.score,
    lives: g.lives,
    depth: g.depth,
    state: g.state,
    planktonRemaining: g.plankton ? g.plankton.size : -1,
    foragerPos: { col: g.forager.col, row: g.forager.row, x: g.forager.x, y: g.forager.y },
    predators: g.predators.map((p) => ({
      kind: p.kind,
      inDen: p.inDen,
      state: p.state,
      col: p.col, row: p.row,
    })),
  };
});
console.log('Final state:', JSON.stringify(state, null, 2));

await browser.close();
server.close();

if (errors.length > 0) {
  console.log('ERRORS:', errors);
  process.exit(1);
}
console.log('No console errors during play test.');
