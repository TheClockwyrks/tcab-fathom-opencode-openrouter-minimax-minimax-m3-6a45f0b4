// Test the how-to-play screen.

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
page.on('pageerror', (err) => console.log('pageerror:', err.message));

await page.goto('http://localhost:' + PORT + '/sub/path/', { waitUntil: 'networkidle' });
await page.waitForTimeout(1500);
await page.click('canvas');
await page.waitForTimeout(200);

// Select HOW TO PLAY (down arrow + Enter).
await page.keyboard.press('ArrowDown');
await page.waitForTimeout(200);
await page.keyboard.press('Enter');
await page.waitForTimeout(800);
await page.screenshot({ path: 'proof/howto.png' });
console.log('Captured howto.png');

await browser.close();
server.close();
