// Headless Playwright smoke test for the Fathom build.
// Serves the production build from a non-root sub-path, opens it, and checks
// that the page loads with no console errors and no failed network requests.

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
  if (p.endsWith('.json')) return 'application/json';
  return 'application/octet-stream';
}

// The build is mounted under a sub-path; the actual files live at the dist
// root, so we resolve each URL by stripping any leading path segments until
// we find a file inside DIST.
function resolveInDist(url) {
  let rel = url.replace(/^\/+/, '');
  if (rel === '') rel = 'index.html';
  // Try successively shorter paths until we find a real file.
  while (rel.length > 0) {
    const full = path.normalize(path.join(DIST, rel));
    if (full.startsWith(DIST) && fs.existsSync(full) && fs.statSync(full).isFile()) {
      return full;
    }
    // strip the first path segment and try again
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
  // SPA fallback to index.html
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
console.log('Serving dist/ on http://localhost:' + PORT);

const browser = await chromium.launch({
  args: ['--no-sandbox'],
});
const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await context.newPage();

const errors = [];
const failed = [];
const allConsole = [];
page.on('console', (msg) => {
  allConsole.push(msg.type() + ': ' + msg.text());
  if (msg.type() === 'error') errors.push(msg.text());
});
page.on('pageerror', (err) => errors.push('pageerror: ' + err.message));
page.on('requestfailed', (req) => failed.push(req.url() + ' :: ' + (req.failure()?.errorText ?? '?')));
page.on('response', (res) => {
  if (res.status() >= 400) failed.push(res.url() + ' :: ' + res.status());
});

await page.goto('http://localhost:' + PORT + '/sub/path/', { waitUntil: 'networkidle', timeout: 30000 });
await page.waitForTimeout(2000);

const result = { errors, failed, allConsole };
console.log(JSON.stringify(result, null, 2));

await browser.close();
server.close();
process.exit(errors.length > 0 || failed.length > 0 ? 1 : 0);
