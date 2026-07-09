// WebM clips: sonar pulse, predator hunt.
//
// Records short .webm clips using Playwright's recordVideo. The build is
// served at a non-root sub-path; the game is driven via keyboard + the
// exposed window.__game object.

import { chromium } from 'playwright';
import http from 'http';
import fs from 'fs';
import path from 'path';

const DIST = path.join(process.cwd(), 'dist');
const PORT = 8080;
const OUT = 'proof';

function mime(p) {
  if (p.endsWith('.html')) return 'text/html';
  if (p.endsWith('.js')) return 'application/javascript';
  if (p.endsWith('.css')) return 'text/css';
  if (p.endsWith('.png')) return 'image/png';
  if (p.endsWith('.webm')) return 'video/webm';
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

// ---------- sonar.webm ----------
{
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    recordVideo: { dir: OUT, size: { width: 1280, height: 720 } },
  });
  const page = await context.newPage();
  page.on('pageerror', (err) => console.log('pageerror:', err.message));

  await page.goto('http://localhost:' + PORT + '/sub/path/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  await page.click('canvas');
  await page.waitForTimeout(200);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(2000);

  // Position forager at the start of the corridor; pre-place a predator
  // around a corner so the sonar marks it.
  await page.evaluate(() => {
    const g = (window).__game;
    if (!g) return;
    g.forager.col = 4;
    g.forager.row = 4;
    g.forager.x = 64 + 32 * 4 + 16;
    g.forager.y = 80 + 32 * 4 + 16;
    g.forager.dir = null;
    const lure = g.predators[0];
    lure.inDen = false;
    lure.col = 8;
    lure.row = 7;
    lure.x = 64 + 32 * 8 + 16;
    lure.y = 80 + 32 * 7 + 16;
    lure.dir = 'left';
    lure.facing = 'left';
    g.litSet.add(`8,7`);
    g.vis.reveal(8, 7);
  });
  await page.waitForTimeout(300);
  await page.keyboard.press(' ');
  await page.waitForTimeout(1500);

  const videoPath = await page.video()?.path();
  await context.close();
  if (videoPath) {
    const target = path.join(OUT, 'sonar.webm');
    if (fs.existsSync(target)) fs.unlinkSync(target);
    fs.copyFileSync(videoPath, target);
    console.log('Wrote proof/sonar.webm from', videoPath);
  } else {
    console.log('No video path for sonar');
  }
}

// ---------- hunt.webm ----------
{
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    recordVideo: { dir: OUT, size: { width: 1280, height: 720 } },
  });
  const page = await context.newPage();
  page.on('pageerror', (err) => console.log('pageerror:', err.message));

  await page.goto('http://localhost:' + PORT + '/sub/path/', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  await page.click('canvas');
  await page.waitForTimeout(200);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(2000);

  await page.evaluate(() => {
    const g = (window).__game;
    if (!g) return;
    g.forager.col = 17;
    g.forager.row = 14;
    g.forager.x = 64 + 32 * 17 + 16;
    g.forager.y = 80 + 32 * 14 + 16;
    g.forager.dir = 'left';
    g.forager.facing = 'left';
    g.forager.brightness = 0;
    const listener = g.predators[1];
    listener.inDen = false;
    listener.col = 19;
    listener.row = 14;
    listener.x = 64 + 32 * 19 + 16;
    listener.y = 80 + 32 * 14 + 16;
    listener.dir = 'left';
    listener.facing = 'left';
    listener.state = 'hunt';
    listener.fixCol = 17;
    listener.fixRow = 14;
    listener.huntTimer = 8;
    listener.chaseSpeed = listener.baseChaseSpeed;
    g.litSet.add(`19,14`);
    g.vis.reveal(19, 14);
  });

  await page.keyboard.down('ArrowLeft');
  await page.waitForTimeout(900);
  await page.keyboard.up('ArrowLeft');
  await page.keyboard.down('ArrowDown');
  await page.waitForTimeout(900);
  await page.keyboard.up('ArrowDown');
  await page.waitForTimeout(900);

  const videoPath = await page.video()?.path();
  await context.close();
  if (videoPath) {
    const target = path.join(OUT, 'hunt.webm');
    if (fs.existsSync(target)) fs.unlinkSync(target);
    fs.copyFileSync(videoPath, target);
    console.log('Wrote proof/hunt.webm from', videoPath);
  } else {
    console.log('No video path for hunt');
  }
}

await browser.close();
server.close();
