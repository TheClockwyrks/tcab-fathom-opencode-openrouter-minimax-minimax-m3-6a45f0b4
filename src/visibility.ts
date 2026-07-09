// Visibility — fog of war, the forager's passive light, and the sonar pulse.
//
// The trench starts dark. Each tile is in one of three states:
//   * unrevealed — flat fog, neither wall nor corridor
//   * remembered — once revealed by any source, stays remembered for the
//     current trench (drawn dim)
//   * lit — currently lit by the forager's light, a sonar pulse, or a flare

import type { MazeData } from './maze';
import { cellAt, getNeighbors, isPlanktonTile, tileCenter } from './maze';

export type TileVis = 'unrevealed' | 'remembered' | 'lit';

export class VisibilityMap {
  // Width * Height cells, 0=unrevealed, 1=remembered.
  // The "lit" set is computed each frame and passed in alongside.
  private data: Uint8Array;
  readonly cols: number;
  readonly rows: number;

  constructor(maze: MazeData) {
    this.cols = maze.cols;
    this.rows = maze.rows;
    this.data = new Uint8Array(maze.cols * maze.rows);
  }

  private idx(c: number, r: number) {
    return r * this.cols + c;
  }

  // What is the persistent state at (c, r)? (Does not include the current
  // frame's "lit" cells; those are passed in separately.)
  isRevealed(c: number, r: number): boolean {
    if (c < 0 || c >= this.cols || r < 0 || r >= this.rows) return false;
    return this.data[this.idx(c, r)] !== 0;
  }

  // Reveal a tile (idempotent).
  reveal(c: number, r: number): void {
    if (c < 0 || c >= this.cols || r < 0 || r >= this.rows) return;
    this.data[this.idx(c, r)] = 1;
  }

  // Fully reset (new trench).
  reset(): void {
    this.data.fill(0);
  }
}

// A sonar pulse. Reveals all open tiles within E corridor steps, marks
// any predators/drifter found in the flooded set, and exposes them for
// MARK_DURATION seconds even when not lit.
export class SonarPulse {
  x: number; // pixel center
  y: number;
  age = 0;
  duration = 0.9; // visual expansion duration
  range = 9; // E in tiles; set per-depth
  flooded: Set<string> = new Set(); // tile keys in the flooded set
  marked: { x: number; y: number; age: number }[] = []; // predator markers
  alive = true;
  // For visual rendering
  maxRadiusPx: number;

  constructor(x: number, y: number, range: number, flooded: Set<string>, maxRadiusPx: number) {
    this.x = x;
    this.y = y;
    this.range = range;
    this.flooded = flooded;
    this.maxRadiusPx = maxRadiusPx;
  }

  tick(dt: number) {
    this.age += dt;
    for (const m of this.marked) m.age += dt;
    if (this.age > this.duration + 1.5) this.alive = false;
  }
}

// BFS from the forager's tile through open tiles, up to E corridor steps.
// Wraps on the wrap row only.
export function computeFloodedSet(
  maze: MazeData,
  startCol: number,
  startRow: number,
  rangeTiles: number,
): Set<string> {
  const result = new Set<string>();
  const visited = new Set<string>();
  const queue: { col: number; row: number; dist: number }[] = [
    { col: startCol, row: startRow, dist: 0 },
  ];
  visited.add(`${startCol},${startRow}`);
  result.add(`${startCol},${startRow}`);

  while (queue.length > 0) {
    const { col, row, dist } = queue.shift()!;
    if (dist >= rangeTiles) continue;
    for (const n of getNeighbors(maze, col, row)) {
      const kind = cellAt(maze, n.col, n.row);
      if (kind === 'wall') continue;
      const key = `${n.col},${n.row}`;
      if (visited.has(key)) continue;
      visited.add(key);
      result.add(key);
      queue.push({ col: n.col, row: n.row, dist: dist + 1 });
    }
  }

  return result;
}

// True if a straight line from (x0,y0) to (x1,y1) is not blocked by a wall.
export function lineOfSightClear(
  maze: MazeData,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): boolean {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.0001) return true;
  const steps = Math.max(8, Math.ceil(dist / 4));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = x0 + dx * t;
    const y = y0 + dy * t;
    const { col, row } = pixelToTileClamped(x, y);
    if (cellAt(maze, col, row) === 'wall') return false;
  }
  return true;
}

function pixelToTileClamped(x: number, y: number) {
  const col = Math.floor((x - 64) / 32);
  const row = Math.floor((y - 80) / 32);
  return { col, row };
}

// Return the set of tiles currently lit by the forager's passive light
// (line-of-sight within V of the forager's center).
export function passiveLitSet(
  maze: MazeData,
  fx: number,
  fy: number,
  vPx: number,
): Set<string> {
  const lit = new Set<string>();
  const minCol = Math.max(0, Math.floor((fx - vPx - 64) / 32));
  const maxCol = Math.min(maze.cols - 1, Math.floor((fx + vPx - 64) / 32));
  const minRow = Math.max(0, Math.floor((fy - vPx - 80) / 32));
  const maxRow = Math.min(maze.rows - 1, Math.floor((fy + vPx - 80) / 32));
  for (let r = minRow; r <= maxRow; r++) {
    for (let c = minCol; c <= maxCol; c++) {
      const kind = cellAt(maze, c, r);
      if (kind === 'wall' || kind === 'den') continue;
      const { x, y } = tileCenter(c, r);
      const d = Math.hypot(x - fx, y - fy);
      if (d > vPx) continue;
      if (!lineOfSightClear(maze, fx, fy, x, y)) continue;
      lit.add(`${c},${r}`);
    }
  }
  const fc = Math.floor((fx - 64) / 32);
  const fr = Math.floor((fy - 80) / 32);
  if (fc >= 0 && fc < maze.cols && fr >= 0 && fr < maze.rows) {
    lit.add(`${fc},${fr}`);
  }
  return lit;
}
