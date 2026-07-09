// Maze layout — 36 columns x 18 rows.
//
// Each cell is one of:
//   '#' wall (rock; nobody enters)
//   '.' open corridor (forager and predators)
//   'D' den interior (predators only; forager treats as wall)
//   'G' den gate (predators can pass; forager treats as wall)
//   'W' wrap edge — the left and right edges of the wrap row, open
//
// The layout is hand-tuned to be:
//   * mirror-symmetric left-to-right (col c and col 35-c match);
//   * one connected open region (ignoring the den, which is its own region
//     reached only through the gate);
//   * no dead ends: every open corridor tile has at least 2 open
//     orthogonal neighbors;
//   * one-tile-wide corridors (no 2x2 open blocks);
//   * a solid border except the wrap row.

export type CellKind = 'wall' | 'open' | 'den' | 'gate' | 'wrap';

export interface MazeData {
  cols: number;
  rows: number;
  cells: string[];
  wrapRow: number;
  denGateTiles: { col: number; row: number }[];
  denInteriorTiles: { col: number; row: number }[];
  foragerStart: { col: number; row: number };
}

// The maze is described row by row. Each row is exactly 36 characters.
export const MAZE_LAYOUT: string[] = [
  '####################################', //  0  border
  '#..................................#', //  1  wide
  '#.##.##.##.##.##.##.##.##.##.##.##.#', //  2  narrow
  '#..................................#', //  3  wide
  '#.##.##.##.##.##.##.##.##.##.##.##.#', //  4  narrow
  '#..................................#', //  5  wide
  '#.##.##.##.##.###GG###.##.##.##.##.#', //  6  narrow + den top + gate
  '#.............#DDDDDD#.............#', //  7  wide + den
  '#.##.##.##.##.#DDDDDD#.##.##.##.##.#', //  8  narrow + den
  '#.............#DDDDDD#.............#', //  9  wide + den
  '#.##.##.##.##.########.##.##.##.##.#', // 10  narrow + den bottom
  '#.##.##.##.##.########.##.##.##.##.#', // 11  narrow, cols 16/19 closed to avoid dead ends against the wrap row
  'W..................................W', // 12  WRAP row (open both edges)
  '#.##.##.##.##.##.##.##.##.##.##.##.#', // 13  narrow (below wrap)
  '#..................................#', // 14  wide
  '#.##.##.##.##.##.##.##.##.##.##.##.#', // 15  narrow
  '#..................................#', // 16  wide
  '####################################', // 17  border
];

(function assertLayout() {
  const H = MAZE_LAYOUT.length;
  if (H !== 18) throw new Error(`Maze rows must be 18, got ${H}`);
  for (const [i, row] of MAZE_LAYOUT.entries()) {
    if (row.length !== 36) throw new Error(`Row ${i} has width ${row.length}, expected 36`);
  }
  for (let r = 0; r < H; r++) {
    const row = MAZE_LAYOUT[r];
    for (let c = 0; c < 36; c++) {
      const a = row[c];
      const b = row[35 - c];
      if (a !== b) {
        throw new Error(`Maze is not mirror-symmetric at row ${r}, cols ${c}/${35 - c} (${a} vs ${b})`);
      }
    }
  }
})();

export function buildMaze(): MazeData {
  const rows = MAZE_LAYOUT.length;
  const cols = MAZE_LAYOUT[0].length;

  const wrapRow = 12;
  const denGateTiles: { col: number; row: number }[] = [];
  const denInteriorTiles: { col: number; row: number }[] = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const ch = MAZE_LAYOUT[r][c];
      if (ch === 'G') denGateTiles.push({ col: c, row: r });
      else if (ch === 'D') denInteriorTiles.push({ col: c, row: r });
    }
  }

  return {
    cols,
    rows,
    cells: MAZE_LAYOUT.slice(),
    wrapRow,
    denGateTiles,
    denInteriorTiles,
    foragerStart: { col: 17, row: 14 },
  };
}

// A cell is "passable for the forager" if it is open or a wrap edge.
export function isForagerPassable(maze: MazeData, col: number, row: number): boolean {
  if (row < 0 || row >= maze.rows) return false;
  if (col < 0 || col >= maze.cols) return false;
  const ch = maze.cells[row][col];
  return ch === '.' || ch === 'W';
}

// A cell is "passable for a predator" if it is open, wrap edge, gate, or den.
export function isPredatorPassable(maze: MazeData, col: number, row: number): boolean {
  if (row < 0 || row >= maze.rows) return false;
  if (col < 0 || col >= maze.cols) return false;
  const ch = maze.cells[row][col];
  return ch === '.' || ch === 'W' || ch === 'G' || ch === 'D';
}

export function cellAt(maze: MazeData, col: number, row: number): CellKind {
  if (row < 0 || row >= maze.rows) return 'wall';
  if (col < 0 || col >= maze.cols) return 'wall';
  const ch = maze.cells[row][col];
  if (ch === '#') return 'wall';
  if (ch === 'D') return 'den';
  if (ch === 'G') return 'gate';
  if (ch === 'W') return 'wrap';
  return 'open';
}

// Convert (col, row) to pixel center.
export function tileCenter(col: number, row: number): { x: number; y: number } {
  return { x: 64 + 32 * col + 16, y: 80 + 32 * row + 16 };
}

// Convert (x, y) pixel to (col, row) tile (no wrap; raw).
export function pixelToTile(x: number, y: number): { col: number; row: number } {
  return { col: Math.floor((x - 64) / 32), row: Math.floor((y - 80) / 32) };
}

// True if a cell is part of the corridor system (plankton lives here).
export function isPlanktonTile(maze: MazeData, col: number, row: number): boolean {
  if (row < 0 || row >= maze.rows) return false;
  if (col < 0 || col >= maze.cols) return false;
  const ch = maze.cells[row][col];
  return ch === '.' || ch === 'W';
}

// Wrap-aware lookup for moving the forager/predator through the wrap.
export function wrapCol(maze: MazeData, col: number, row: number): number {
  if (row !== maze.wrapRow) {
    if (col < 0) return 0;
    if (col >= maze.cols) return maze.cols - 1;
    return col;
  }
  if (col < 0) return maze.cols - 1;
  if (col >= maze.cols) return 0;
  return col;
}

// BFS path through open tiles, respecting wrap on the wrap row only.
export function bfsPath(
  maze: MazeData,
  startCol: number,
  startRow: number,
  goalCol: number,
  goalRow: number,
  passable: (maze: MazeData, c: number, r: number) => boolean,
): { col: number; row: number }[] | null {
  const visited = new Set<string>();
  const cameFrom = new Map<string, string>();
  const queue: { col: number; row: number }[] = [{ col: startCol, row: startRow }];
  visited.add(`${startCol},${startRow}`);

  const goalKey = `${goalCol},${goalRow}`;
  let found = startCol === goalCol && startRow === goalRow;

  while (queue.length > 0 && !found) {
    const current = queue.shift()!;
    const neighbors = getNeighbors(maze, current.col, current.row);
    for (const n of neighbors) {
      if (!passable(maze, n.col, n.row)) continue;
      const key = `${n.col},${n.row}`;
      if (visited.has(key)) continue;
      visited.add(key);
      cameFrom.set(key, `${current.col},${current.row}`);
      if (n.col === goalCol && n.row === goalRow) {
        found = true;
        break;
      }
      queue.push(n);
    }
  }

  if (!found) return null;

  const path: { col: number; row: number }[] = [];
  let cur = goalKey;
  while (cur !== `${startCol},${startRow}`) {
    const [c, r] = cur.split(',').map(Number);
    path.push({ col: c, row: r });
    cur = cameFrom.get(cur)!;
  }
  path.reverse();
  return path;
}

export function getNeighbors(
  maze: MazeData,
  col: number,
  row: number,
): { col: number; row: number }[] {
  const result: { col: number; row: number }[] = [];
  if (row > 0) result.push({ col, row: row - 1 });
  if (row < maze.rows - 1) result.push({ col, row: row + 1 });
  if (row === maze.wrapRow) {
    result.push({ col: col === 0 ? maze.cols - 1 : col - 1, row });
    result.push({ col: col === maze.cols - 1 ? 0 : col + 1, row });
  } else {
    if (col > 0) result.push({ col: col - 1, row });
    if (col < maze.cols - 1) result.push({ col: col + 1, row });
  }
  return result;
}

export function bfsDistances(
  maze: MazeData,
  startCol: number,
  startRow: number,
  passable: (maze: MazeData, c: number, r: number) => boolean,
): Map<string, number> {
  const dist = new Map<string, number>();
  const queue: { col: number; row: number }[] = [{ col: startCol, row: startRow }];
  dist.set(`${startCol},${startRow}`, 0);

  while (queue.length > 0) {
    const current = queue.shift()!;
    const d = dist.get(`${current.col},${current.row}`)!;
    for (const n of getNeighbors(maze, current.col, current.row)) {
      if (!passable(maze, n.col, n.row)) continue;
      const key = `${n.col},${n.row}`;
      if (dist.has(key)) continue;
      dist.set(key, d + 1);
      queue.push(n);
    }
  }
  return dist;
}
