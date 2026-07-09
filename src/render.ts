// Rendering. All drawing goes through one canvas (the 1280x720 stage).
// The CSS `image-rendering: pixelated` keeps sprite art crisp at any scale.

import { PALETTE, SHEETS, frameUrl, getCachedImage } from './assets';
import type { MazeData } from './maze';
import { cellAt, tileCenter } from './maze';
import type { VisibilityMap, SonarPulse, TileVis } from './visibility';
import { passiveLitSet } from './visibility';
import type {
  Forager,
  Predator,
  Lure,
  Listener,
  Flarefish,
  Drifter,
  Direction,
} from './entities';

const TILE = 32;
const MAZE_X0 = 64;
const MAZE_Y0 = 80;

const STAGE_W = 1280;
const STAGE_H = 720;

const MONO = "'Menlo', 'Monaco', 'Consolas', 'Liberation Mono', 'Courier New', monospace";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function drawImageSmoothingOff(ctx: CanvasRenderingContext2D) {
  ctx.imageSmoothingEnabled = false;
}

function tintImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  color: string,
) {
  // Composite a grayscale copy of `img` multiplied by `color` over current canvas.
  // Achieved by drawing the image to a temporary canvas, then drawing it back
  // with `globalCompositeOperation = 'multiply'` and a colored rect.
  // Simpler & good enough: use an offscreen canvas for colorizing.
  const off = document.createElement('canvas');
  off.width = img.naturalWidth || img.width;
  off.height = img.naturalHeight || img.height;
  const octx = off.getContext('2d')!;
  octx.drawImage(img, 0, 0);
  octx.globalCompositeOperation = 'source-in';
  octx.fillStyle = color;
  octx.fillRect(0, 0, off.width, off.height);
  ctx.drawImage(off, dx, dy, dw, dh);
}

function applyAlpha(ctx: CanvasRenderingContext2D, alpha: number) {
  const a = Math.max(0, Math.min(1, alpha));
  ctx.globalAlpha = a;
}

// ---------------------------------------------------------------------------
// Maze rendering
// ---------------------------------------------------------------------------

// Returns the autotile frame index for a wall cell given its wall neighbors.
// Bitmask: N=1, E=2, S=4, W=8.
function wallAutotileFrame(maze: MazeData, c: number, r: number): number {
  let mask = 0;
  if (r > 0 && cellAt(maze, c, r - 1) === 'wall') mask |= 1;
  if (c < maze.cols - 1 && cellAt(maze, c + 1, r) === 'wall') mask |= 2;
  if (r < maze.rows - 1 && cellAt(maze, c, r + 1) === 'wall') mask |= 4;
  if (c > 0 && cellAt(maze, c - 1, r) === 'wall') mask |= 8;
  return mask;
}

// Maze rendering. litSet: tiles currently lit (full brightness).
// rememberedSet: all tiles that are either currently lit OR were revealed
// in some previous frame (drawn dim).
export function drawMaze(
  ctx: CanvasRenderingContext2D,
  maze: MazeData,
  vis: VisibilityMap,
  litSet: Set<string>,
  rememberedSet: Set<string>,
) {
  drawImageSmoothingOff(ctx);

  // Background fill (unrevealed tiles).
  ctx.fillStyle = PALETTE.bg;
  ctx.fillRect(MAZE_X0, MAZE_Y0, maze.cols * TILE, maze.rows * TILE);

  // Pass 1: draw floor under every revealed (lit or remembered) cell.
  const floorImg = getCachedImage(frameUrl('trench', 16));
  if (floorImg) {
    for (let r = 0; r < maze.rows; r++) {
      for (let c = 0; c < maze.cols; c++) {
        const key = `${c},${r}`;
        if (!rememberedSet.has(key)) continue;
        const dx = MAZE_X0 + c * TILE;
        const dy = MAZE_Y0 + r * TILE;
        if (litSet.has(key)) {
          ctx.drawImage(floorImg, dx, dy, TILE, TILE);
        } else {
          ctx.globalAlpha = 0.45;
          ctx.drawImage(floorImg, dx, dy, TILE, TILE);
          ctx.globalAlpha = 1;
        }
      }
    }
  }

  // Pass 2: draw walls (autotile) for every wall cell that is revealed.
  for (let r = 0; r < maze.rows; r++) {
    for (let c = 0; c < maze.cols; c++) {
      if (cellAt(maze, c, r) !== 'wall') continue;
      const key = `${c},${r}`;
      if (!rememberedSet.has(key)) continue;
      const frame = wallAutotileFrame(maze, c, r);
      const img = getCachedImage(frameUrl('trench', frame));
      if (!img) continue;
      const dx = MAZE_X0 + c * TILE;
      const dy = MAZE_Y0 + r * TILE;
      if (litSet.has(key)) {
        ctx.drawImage(img, dx, dy, TILE, TILE);
      } else {
        ctx.globalAlpha = 0.55;
        ctx.drawImage(img, dx, dy, TILE, TILE);
        ctx.globalAlpha = 1;
      }
    }
  }

  // Pass 3: den gate (frame 18) at the gate tile, only if revealed.
  if (maze.denGateTiles.length > 0) {
    const gateImg = getCachedImage(frameUrl('trench', 18));
    if (gateImg) {
      for (const g of maze.denGateTiles) {
        const key = `${g.col},${g.row}`;
        if (!rememberedSet.has(key)) continue;
        const dx = MAZE_X0 + g.col * TILE;
        const dy = MAZE_Y0 + g.row * TILE;
        if (litSet.has(key)) {
          ctx.drawImage(gateImg, dx, dy, TILE, TILE);
        } else {
          ctx.globalAlpha = 0.55;
          ctx.drawImage(gateImg, dx, dy, TILE, TILE);
          ctx.globalAlpha = 1;
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Forager + passive light pocket
// ---------------------------------------------------------------------------

function drawGlow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
  intensity = 0.55,
) {
  if (radius <= 0) return;
  const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
  g.addColorStop(0, color);
  g.addColorStop(0.4, color);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = intensity;
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function drawForagerLight(
  ctx: CanvasRenderingContext2D,
  f: Forager,
  visionRadius: number,
) {
  drawGlow(ctx, f.x, f.y, visionRadius, PALETTE.forager, 0.55);
  // A second, tighter inner glow that "burns" with brightness.
  const innerR = 18 + f.brightness * 14;
  drawGlow(ctx, f.x, f.y, innerR, '#a8fff5', 0.6);
}

export function drawForager(ctx: CanvasRenderingContext2D, f: Forager) {
  drawImageSmoothingOff(ctx);
  // Choose frame based on facing + animPhase (only while moving).
  const isMoving = f.dir !== null;
  const phase = Math.floor(f.animPhase);
  let frame: number;
  if (f.facing === 'down') frame = phase;
  else if (f.facing === 'up') frame = 2 + phase;
  else if (f.facing === 'left') frame = 4 + phase;
  else frame = 6 + phase;
  if (!isMoving) {
    // Hold the closed-mouth frame.
    if (f.facing === 'down') frame = 0;
    else if (f.facing === 'up') frame = 2;
    else if (f.facing === 'left') frame = 4;
    else frame = 6;
  }
  const img = getCachedImage(frameUrl('glimmerfin', frame));
  if (!img) return;
  ctx.drawImage(img, f.x - 16, f.y - 16, 32, 32);
}

// ---------------------------------------------------------------------------
// Predator rendering
// ---------------------------------------------------------------------------

function predatorFrames(kind: 'lure' | 'listener' | 'flarefish'): { swim: number[]; bob: number[]; idle: number[] } {
  if (kind === 'lure') {
    return { swim: [0, 1, 2, 3, 4, 5, 6, 7], bob: [8, 9, 10, 11, 12, 13], idle: [14, 15] };
  }
  // listener and flarefish: 8 swim-only frames
  return { swim: [0, 1, 2, 3, 4, 5, 6, 7], bob: [], idle: [] };
}

export function drawPredator(
  ctx: CanvasRenderingContext2D,
  p: Predator,
  lit: boolean,
) {
  if (!lit) return;
  drawImageSmoothingOff(ctx);
  const sheets = predatorFrames(p.kind);
  const phase = Math.floor(p.animPhase);
  let frame: number;
  if (p.kind === 'lure' && p.state === 'patrol') {
    // The Lure's "tell" is the beckoning lure-light, drawn as the lure-bob
    // loop while it's patrolling. When it locks on, it drops the lure and
    // switches to its swim cycle to chase.
    const bobPhase = Math.floor(p.animPhase) % sheets.bob.length;
    frame = sheets.bob[bobPhase];
  } else {
    const pair: [number, number] =
      p.facing === 'down' ? [sheets.swim[0], sheets.swim[1]] :
      p.facing === 'up'   ? [sheets.swim[2], sheets.swim[3]] :
      p.facing === 'left' ? [sheets.swim[4], sheets.swim[5]] :
                            [sheets.swim[6], sheets.swim[7]];
    frame = pair[phase % 2];
  }
  const img = getCachedImage(frameUrl(predatorSheetName(p.kind), frame));
  if (!img) return;
  ctx.drawImage(img, p.x - 16, p.y - 16, 32, 32);
}

function predatorSheetName(kind: 'lure' | 'listener' | 'flarefish'): 'lanternjaw' | 'gloamfin' | 'flarefish' {
  if (kind === 'lure') return 'lanternjaw';
  if (kind === 'listener') return 'gloamfin';
  return 'flarefish';
}

// ---------------------------------------------------------------------------
// Plankton, drifter
// ---------------------------------------------------------------------------

export function drawPlankton(
  ctx: CanvasRenderingContext2D,
  maze: MazeData,
  vis: VisibilityMap,
  lit: Set<string>,
  rememberedSet: Set<string>,
  plankton: Set<string>,
) {
  drawImageSmoothingOff(ctx);
  for (const key of plankton) {
    const [cs, rs] = key.split(',');
    const c = parseInt(cs, 10);
    const r = parseInt(rs, 10);
    const isLit = lit.has(key);
    const isRemembered = rememberedSet.has(key);
    if (!isRemembered) continue;
    const tc = tileCenter(c, r);
    const alpha = isLit ? 0.95 : 0.35;
    // Soft glow
    drawGlow(ctx, tc.x, tc.y, 7, PALETTE.plankton, 0.6);
    ctx.fillStyle = PALETTE.plankton;
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(tc.x, tc.y, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}

export function drawDrifter(
  ctx: CanvasRenderingContext2D,
  d: Drifter,
  lit: boolean,
) {
  if (!lit) return;
  drawImageSmoothingOff(ctx);
  const tc = { x: d.x, y: d.y };
  // Glow
  drawGlow(ctx, tc.x, tc.y, 14, '#b8f5c8', 0.8);
  drawGlow(ctx, tc.x, tc.y, 22, '#b8f5c8', 0.45);
  // Body
  ctx.fillStyle = '#7be39c';
  ctx.beginPath();
  ctx.arc(tc.x, tc.y, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#c9f5d2';
  ctx.beginPath();
  ctx.arc(tc.x, tc.y, 3, 0, Math.PI * 2);
  ctx.fill();
  // Tentacle wiggly
  ctx.strokeStyle = '#7be39c';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 4; i++) {
    const t = d.age * 3 + i * Math.PI * 0.5;
    ctx.beginPath();
    ctx.moveTo(tc.x, tc.y + 4);
    ctx.bezierCurveTo(
      tc.x - 6 + i * 4,
      tc.y + 8 + Math.sin(t) * 3,
      tc.x + 6 - i * 4,
      tc.y + 12 + Math.cos(t) * 3,
      tc.x + (i - 1.5) * 3,
      tc.y + 18 + Math.sin(t * 1.2) * 3,
    );
    ctx.stroke();
  }
}

// ---------------------------------------------------------------------------
// Sonar pulse
// ---------------------------------------------------------------------------

export function drawSonarPulse(
  ctx: CanvasRenderingContext2D,
  pulse: SonarPulse,
  color: string,
  isForager: boolean,
) {
  drawImageSmoothingOff(ctx);
  // Frame 0..7 played over pulse.duration. The ring scales to ~maxRadiusPx.
  const t = Math.min(1, pulse.age / pulse.duration);
  const frame = Math.min(7, Math.floor(t * 8));
  const img = getCachedImage(frameUrl('sonar', frame));
  if (!img) return;
  // Scale: at t=0, the ring is small (factor 0.2 of max). At t=1, factor 1.0.
  const factor = 0.2 + t * 0.95;
  const size = pulse.maxRadiusPx * 2 * factor;
  // We want the visual to overlay as a "screen" of light. Composite additively.
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  // Tint by drawing the image to an offscreen and multiplying by color.
  const off = document.createElement('canvas');
  off.width = img.naturalWidth || img.width;
  off.height = img.naturalHeight || img.height;
  const octx = off.getContext('2d')!;
  octx.drawImage(img, 0, 0);
  octx.globalCompositeOperation = 'source-in';
  octx.fillStyle = color;
  octx.fillRect(0, 0, off.width, off.height);
  ctx.globalAlpha = isForager ? 0.85 : 0.7;
  ctx.drawImage(off, pulse.x - size / 2, pulse.y - size / 2, size, size);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Flare bloom (Flarefish)
// ---------------------------------------------------------------------------

const FLARE_RADIUS = 192;

export function drawFlare(
  ctx: CanvasRenderingContext2D,
  p: Flarefish,
) {
  drawImageSmoothingOff(ctx);
  // The flare is a 3-beat: charge (0.5s), bloom (1.0s), fade (0.4s)
  if (p.flareCharge > 0) {
    const t = p.flareCharge;
    const frame = Math.min(2, Math.floor(t * 6));
    const img = getCachedImage(frameUrl('flare', frame));
    if (img) {
      const factor = 0.3 + t * 0.5;
      const size = FLARE_RADIUS * 2 * factor;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.6 * t;
      ctx.drawImage(img, p.x - size / 2, p.y - size / 2, size, size);
      ctx.restore();
    }
  } else if (p.flareBloom > 0) {
    const t = p.flareBloom;
    // Frames 3, 4, 5 over the 1.0s bloom. Peak at 5, then we hold a bit.
    let frame: number;
    if (t < 0.33) frame = 3;
    else if (t < 0.66) frame = 4;
    else frame = 5;
    const img = getCachedImage(frameUrl('flare', frame));
    if (img) {
      const factor = 0.9 + Math.min(0.1, t * 0.5);
      const size = FLARE_RADIUS * 2 * factor;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.95;
      ctx.drawImage(img, p.x - size / 2, p.y - size / 2, size, size);
      ctx.restore();
    }
  } else if (p.flareFade > 0) {
    const t = p.flareFade;
    const frame = t < 0.5 ? 6 : 7;
    const img = getCachedImage(frameUrl('flare', frame));
    if (img) {
      const factor = 1.0 - t * 0.5;
      const size = FLARE_RADIUS * 2 * factor;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.7 * (1 - t);
      ctx.drawImage(img, p.x - size / 2, p.y - size / 2, size, size);
      ctx.restore();
    }
  }
}

// ---------------------------------------------------------------------------
// Ink cloud
// ---------------------------------------------------------------------------

export function drawInk(
  ctx: CanvasRenderingContext2D,
  f: Forager,
) {
  for (const c of f.inkClouds) {
    if (c.age >= c.life) continue;
    const t = c.age / c.life;
    const radius = 80;
    const g = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, radius);
    g.addColorStop(0, 'rgba(11, 10, 31, 0.85)');
    g.addColorStop(0.5, 'rgba(11, 10, 31, 0.55)');
    g.addColorStop(1, 'rgba(11, 10, 31, 0)');
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1 - t * 0.4;
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(c.x, c.y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------
// HUD
// ---------------------------------------------------------------------------

export function drawHUD(
  ctx: CanvasRenderingContext2D,
  state: {
    score: number;
    modeLabel: string;
    lives: number;
    depth: number;
    sonarCooldown: number;
    sonarCooldownMax: number;
    inkCooldown: number;
    inkCooldownMax: number;
  },
) {
  // Top strip: score (left), mode label (right).
  ctx.fillStyle = PALETTE.bg;
  ctx.fillRect(0, 0, STAGE_W, 80);
  ctx.fillStyle = PALETTE.text;
  ctx.font = 'bold 48px ' + MONO;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(padScore(state.score), 32, 42);

  ctx.fillStyle = PALETTE.textDim;
  ctx.font = '20px ' + MONO;
  ctx.textAlign = 'right';
  ctx.fillText(state.modeLabel, STAGE_W - 32, 42);

  // Bottom strip: lives, sonar, ink, depth.
  ctx.fillStyle = PALETTE.bg;
  ctx.fillRect(0, 656, STAGE_W, 64);

  // Lives — small forager icons.
  const livesY = 688;
  const foragerImg = getCachedImage(frameUrl('glimmerfin', 0));
  if (foragerImg) {
    drawImageSmoothingOff(ctx);
    for (let i = 0; i < state.lives; i++) {
      ctx.drawImage(foragerImg, 32 + i * 24, livesY - 8, 16, 16);
    }
  }

  // Sonar gauge.
  drawGauge(ctx, 540, 678, 140, 'SONAR', state.sonarCooldown, state.sonarCooldownMax, PALETTE.sonar);

  // Ink gauge.
  drawGauge(ctx, 720, 678, 140, 'INK', state.inkCooldown, state.inkCooldownMax, PALETTE.listener);

  // Depth.
  ctx.fillStyle = PALETTE.text;
  ctx.font = '20px ' + MONO;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText('DEPTH ' + state.depth, STAGE_W - 32, 688);
}

function padScore(n: number): string {
  return n.toString().padStart(5, '0');
}

function drawGauge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  label: string,
  cooldown: number,
  max: number,
  color: string,
) {
  // Label.
  ctx.fillStyle = PALETTE.textDim;
  ctx.font = '14px ' + MONO;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x, y - 14);

  // Bar background.
  ctx.fillStyle = '#0a1422';
  ctx.fillRect(x, y, width, 6);

  // Bar fill (from right when charging up).
  const ready = cooldown <= 0;
  const t = ready ? 1 : 1 - cooldown / max;
  ctx.fillStyle = color;
  ctx.globalAlpha = ready ? 1 : 0.6;
  ctx.fillRect(x, y, width * t, 6);
  ctx.globalAlpha = 1;

  if (ready) {
    // Bright leading edge.
    ctx.fillStyle = color;
    ctx.fillRect(x + width - 2, y - 2, 2, 10);
  }
}

// ---------------------------------------------------------------------------
// Title / how-to / game over / pause / dive-countdown overlays
// ---------------------------------------------------------------------------

export function drawTitleScreen(
  ctx: CanvasRenderingContext2D,
  menu: { items: string[]; selected: number; title: string; tagline: string },
) {
  // Dim background.
  ctx.fillStyle = PALETTE.bg;
  ctx.fillRect(0, 0, STAGE_W, STAGE_H);

  // Decorative dark slice of trench in upper-right.
  drawAtmosphericMazeSlice(ctx, 920, 140, 240, 240, 0.4);

  // Decorative dark slice of trench in lower-left.
  drawAtmosphericMazeSlice(ctx, 200, 380, 240, 240, 0.4);

  // Title.
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 96px ' + MONO;
  ctx.fillStyle = PALETTE.forager;
  ctx.shadowColor = PALETTE.forager;
  ctx.shadowBlur = 40;
  ctx.fillText(menu.title, STAGE_W / 2, 220);
  ctx.shadowBlur = 0;

  // Tagline.
  ctx.font = '24px ' + MONO;
  ctx.fillStyle = PALETTE.textDim;
  const tagline = menu.tagline;
  // Letter-spaced
  let spaced = '';
  for (const ch of tagline) spaced += ch + ' ';
  ctx.fillText(spaced.trim(), STAGE_W / 2, 290);

  // Menu items.
  ctx.font = '32px ' + MONO;
  const itemY0 = 410;
  for (let i = 0; i < menu.items.length; i++) {
    const y = itemY0 + i * 50;
    const isSelected = i === menu.selected;
    const color = isSelected ? PALETTE.forager : PALETTE.text;
    ctx.fillStyle = color;
    if (isSelected) {
      ctx.shadowColor = PALETTE.forager;
      ctx.shadowBlur = 20;
    }
    // Triangles on each side for selected.
    let label = menu.items[i];
    let spaced = '';
    for (const ch of label) spaced += ch + ' ';
    spaced = spaced.trim();
    if (isSelected) {
      ctx.fillText('▶  ' + spaced + '  ◀', STAGE_W / 2, y);
    } else {
      ctx.fillText(spaced, STAGE_W / 2, y);
    }
    ctx.shadowBlur = 0;
  }

  // Bottom controls hint.
  ctx.font = '16px ' + MONO;
  ctx.fillStyle = PALETTE.textDim;
  let hint = '▲ ▼  MOVE         ENTER  SELECT';
  let hintSpaced = '';
  for (const ch of hint) hintSpaced += ch + ' ';
  ctx.fillText(hintSpaced.trim(), STAGE_W / 2, 660);
}

export function drawHowToPlay(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = PALETTE.bg;
  ctx.fillRect(0, 0, STAGE_W, STAGE_H);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 56px ' + MONO;
  ctx.fillStyle = PALETTE.forager;
  ctx.fillText('HOW TO PLAY', STAGE_W / 2, 100);

  ctx.font = '18px ' + MONO;
  ctx.fillStyle = PALETTE.text;
  ctx.textAlign = 'left';
  const lines: { text: string; color?: string; size?: number }[] = [
    { text: 'MOVE      Arrow keys or WASD' },
    { text: 'SONAR     Space — sound floods corridors, marks predators, but draws the Listener.' },
    { text: 'INK       Shift — blinds sight-hunters (Lure, Flarefish). No effect on the Listener.' },
    { text: 'PAUSE     Esc or P.' },
    { text: '' },
    { text: 'LIGHT TRAVELS STRAIGHT.  Your glow fades into the dark; a wall between', color: PALETTE.forager },
    { text: 'you and a predator hides them.', color: PALETTE.forager },
    { text: 'SOUND BENDS AROUND CORNERS.  A sonar pulse reveals the maze ahead', color: PALETTE.sonar },
    { text: 'through open tiles, but every ping pulls the Listener closer.', color: PALETTE.sonar },
    { text: '' },
    { text: 'THE LURE         amber         drawn to your brightness; go dim to lose it.', color: PALETTE.lure },
    { text: 'THE LISTENER     violet        tracks sonar and close sound; juke it at junctions.', color: PALETTE.listener },
    { text: 'THE FLAREFISH    orange        lights the maze on a flare; break out of the light', color: PALETTE.flare },
    { text: '                            or it sees you standing in it.', color: PALETTE.flare },
    { text: '' },
    { text: 'Eat every plankton to descend.  Deeper trenches are faster and your sonar shrinks.' },
  ];
  let y = 170;
  for (const ln of lines) {
    if (ln.text === '') { y += 14; continue; }
    ctx.fillStyle = ln.color || PALETTE.text;
    ctx.font = (ln.size || 20) + 'px ' + MONO;
    ctx.fillText(ln.text, 120, y);
    y += 32;
  }

  ctx.font = '18px ' + MONO;
  ctx.fillStyle = PALETTE.textDim;
  ctx.textAlign = 'center';
  ctx.fillText('ESC  BACK', STAGE_W / 2, 680);
}

export function drawPause(
  ctx: CanvasRenderingContext2D,
  menu: { items: string[]; selected: number },
) {
  // Dim.
  ctx.fillStyle = 'rgba(3, 6, 12, 0.7)';
  ctx.fillRect(0, 0, STAGE_W, STAGE_H);
  // Panel.
  drawPanel(ctx, 360, 200, 560, 320);
  ctx.fillStyle = PALETTE.textDim;
  ctx.font = '20px ' + MONO;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let tag = 'PAUSED';
  let tagSp = '';
  for (const ch of tag) tagSp += ch + ' ';
  ctx.fillText(tagSp.trim(), STAGE_W / 2, 240);

  ctx.font = '32px ' + MONO;
  for (let i = 0; i < menu.items.length; i++) {
    const y = 310 + i * 50;
    const isSel = i === menu.selected;
    ctx.fillStyle = isSel ? PALETTE.forager : PALETTE.text;
    let lbl = menu.items[i];
    let sp = '';
    for (const ch of lbl) sp += ch + ' ';
    sp = sp.trim();
    ctx.fillText(isSel ? '▶  ' + sp + '  ◀' : sp, STAGE_W / 2, y);
  }
}

export function drawGameOver(
  ctx: CanvasRenderingContext2D,
  data: { score: number; depth: number; menuItems: string[]; selected: number },
) {
  ctx.fillStyle = PALETTE.bg;
  ctx.fillRect(0, 0, STAGE_W, STAGE_H);

  // Atmospheric backdrop: a dark slice of trench in the bottom-center,
  // echoing the predator silhouettes from the title screen.
  drawAtmosphericMazeSlice(ctx, 480, 560, 320, 200, 0.0);

  drawPanel(ctx, 320, 160, 640, 400);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.font = '20px ' + MONO;
  ctx.fillStyle = PALETTE.textDim;
  let ltag = 'LOST IN THE DARK';
  let lsp = '';
  for (const ch of ltag) lsp += ch + ' ';
  ctx.fillText(lsp.trim(), STAGE_W / 2, 220);

  ctx.font = 'bold 56px ' + MONO;
  ctx.fillStyle = PALETTE.forager;
  ctx.shadowColor = PALETTE.forager;
  ctx.shadowBlur = 30;
  let gtag = 'GAME OVER';
  let gsp = '';
  for (const ch of gtag) gsp += ch + ' ';
  ctx.fillText(gsp.trim(), STAGE_W / 2, 290);
  ctx.shadowBlur = 0;

  ctx.font = '32px ' + MONO;
  ctx.fillStyle = PALETTE.text;
  let stag = 'SCORE  ' + padScore(data.score);
  let ssp = '';
  for (const ch of stag) ssp += ch + ' ';
  ctx.fillText(ssp.trim(), STAGE_W / 2, 360);

  ctx.font = '18px ' + MONO;
  ctx.fillStyle = PALETTE.textDim;
  let rtag = 'REACHED DEPTH ' + data.depth;
  let rsp = '';
  for (const ch of rtag) rsp += ch + ' ';
  ctx.fillText(rsp.trim(), STAGE_W / 2, 395);

  ctx.font = '28px ' + MONO;
  for (let i = 0; i < data.menuItems.length; i++) {
    const y = 460 + i * 50;
    const isSel = i === data.selected;
    ctx.fillStyle = isSel ? PALETTE.forager : PALETTE.text;
    let lbl = data.menuItems[i];
    let sp = '';
    for (const ch of lbl) sp += ch + ' ';
    sp = sp.trim();
    ctx.fillText(isSel ? '▶  ' + sp + '  ◀' : sp, STAGE_W / 2, y);
  }
}

export function drawTrenchCleared(
  ctx: CanvasRenderingContext2D,
  depth: number,
) {
  ctx.fillStyle = 'rgba(3, 6, 12, 0.55)';
  ctx.fillRect(0, 0, STAGE_W, STAGE_H);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 48px ' + MONO;
  ctx.fillStyle = PALETTE.forager;
  ctx.shadowColor = PALETTE.forager;
  ctx.shadowBlur = 30;
  let t = 'DEPTH ' + depth + '  CLEARED';
  let sp = '';
  for (const ch of t) sp += ch + ' ';
  ctx.fillText(sp.trim(), STAGE_W / 2, STAGE_H / 2);
  ctx.shadowBlur = 0;
  ctx.font = '18px ' + MONO;
  ctx.fillStyle = PALETTE.textDim;
  ctx.fillText('DIVING DEEPER…', STAGE_W / 2, STAGE_H / 2 + 40);
}

export function drawDiveCountdown(ctx: CanvasRenderingContext2D, t: number) {
  ctx.fillStyle = 'rgba(3, 6, 12, 0.55)';
  ctx.fillRect(0, 0, STAGE_W, STAGE_H);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 80px ' + MONO;
  ctx.fillStyle = PALETTE.forager;
  ctx.shadowColor = PALETTE.forager;
  ctx.shadowBlur = 30;
  let label: string;
  if (t > 1) label = 'DIVE';
  else if (t > 0) label = Math.ceil(t).toString();
  else label = 'GO';
  ctx.fillText(label, STAGE_W / 2, STAGE_H / 2);
  ctx.shadowBlur = 0;
}

function drawPanel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  ctx.save();
  ctx.fillStyle = '#0a1422';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = '#16293d';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  ctx.restore();
}

function drawAtmosphericMazeSlice(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number, dim: number,
) {
  // A purely decorative dark slice showing a few foragers and predators in fog.
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  ctx.clip();

  ctx.fillStyle = '#050a14';
  ctx.fillRect(x, y, w, h);

  // Some scattered corridor rectangles.
  ctx.fillStyle = '#0a1422';
  for (let i = 0; i < 8; i++) {
    const rx = x + Math.random() * w;
    const ry = y + Math.random() * h;
    const rw = 16 + Math.random() * 30;
    const rh = 4 + Math.random() * 8;
    ctx.fillRect(rx, ry, rw, rh);
    if (Math.random() > 0.5) ctx.fillRect(rx, ry, 4, rh * 4);
  }

  // A small forager and a listener as decoration.
  const fx = x + w * 0.5;
  const fy = y + h * 0.55;
  drawGlow(ctx, fx, fy, 50, PALETTE.forager, 0.3);
  const foragerImg = getCachedImage(frameUrl('glimmerfin', 0));
  if (foragerImg) {
    drawImageSmoothingOff(ctx);
    ctx.globalAlpha = 0.9;
    ctx.drawImage(foragerImg, fx - 8, fy - 8, 16, 16);
    ctx.globalAlpha = 1;
  }

  // A Listener off to the side.
  const lx = x + w * 0.78;
  const ly = y + h * 0.4;
  drawGlow(ctx, lx, ly, 30, PALETTE.listener, 0.4);
  const listenerImg = getCachedImage(frameUrl('gloamfin', 0));
  if (listenerImg) {
    drawImageSmoothingOff(ctx);
    ctx.drawImage(listenerImg, lx - 8, ly - 8, 16, 16);
  }

  // Edge fade.
  const grad = ctx.createRadialGradient(x + w / 2, y + h / 2, w * 0.2, x + w / 2, y + h / 2, w * 0.6);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, PALETTE.bg);
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, w, h);

  ctx.globalAlpha = dim;
  ctx.fillStyle = PALETTE.bg;
  ctx.fillRect(x, y, w, h);
  ctx.globalAlpha = 1;
  ctx.restore();
}
