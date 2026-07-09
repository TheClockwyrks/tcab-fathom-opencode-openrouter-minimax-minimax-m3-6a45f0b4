// Game entities: forager, predators, bonus drifter.
//
// All movement is along corridor center lines, tile-locked, at fixed speed.
// Each entity has a current pixel position, a current direction, and a
// "next tile center" it is heading toward. When the entity reaches a tile
// center, the direction is re-evaluated.

import type { MazeData } from './maze';
import {
  bfsDistances,
  cellAt,
  getNeighbors,
  isForagerPassable,
  isPlanktonTile,
  isPredatorPassable,
  pixelToTile,
  tileCenter,
  wrapCol,
} from './maze';

export type Direction = 'up' | 'down' | 'left' | 'right';

export const DIR_VEC: Record<Direction, { dx: number; dy: number }> = {
  up: { dx: 0, dy: -1 },
  down: { dx: 0, dy: 1 },
  left: { dx: -1, dy: 0 },
  right: { dx: 1, dy: 0 },
};

export function opposite(d: Direction): Direction {
  if (d === 'up') return 'down';
  if (d === 'down') return 'up';
  if (d === 'left') return 'right';
  return 'left';
}

export function dirFromDelta(dx: number, dy: number): Direction {
  if (dx > 0) return 'right';
  if (dx < 0) return 'left';
  if (dy > 0) return 'down';
  return 'up';
}

export function isOpenForForager(maze: MazeData, c: number, r: number): boolean {
  return isForagerPassable(maze, c, r);
}

// A point that's "at a tile center" if it is within tileCenterEpsilon pixels.
const TILE_CENTER_EPS = 0.5;

interface MovingEntity {
  x: number;
  y: number;
  dir: Direction | null;
  speed: number; // px / s
  animPhase: number; // for swim cycle
  facing: Direction; // last facing direction (sprite uses this)
  // The column/row the entity is "in". We track it to detect tile-center crossings.
  col: number;
  row: number;
}

function setAtTileCenter(e: MovingEntity, col: number, row: number) {
  const { x, y } = tileCenter(col, row);
  e.x = x;
  e.y = y;
  e.col = col;
  e.row = row;
}

// ---------------------------------------------------------------------------
// Forager
// ---------------------------------------------------------------------------

export class Forager {
  x: number;
  y: number;
  dir: Direction | null = null;
  facing: Direction = 'left';
  speed = 128;
  animPhase = 0;
  col: number;
  row: number;

  // Brightness (0..1). Eating adds, decays exponentially.
  brightness = 0;

  // Ink cooldown (seconds; 0 = ready).
  inkCooldown = 0;
  // Active ink clouds, drawn as overlays. (cloud, age, x, y, life)
  inkClouds: InkCloud[] = [];

  // Sonar cooldown.
  sonarCooldown = 0;

  // For tile-locked movement: when the player requests a direction at a tile
  // center, we set this. It's used when reaching the next tile center.
  pendingDir: Direction | null = null;

  constructor(col: number, row: number) {
    this.col = col;
    this.row = row;
    const tc = tileCenter(col, row);
    this.x = tc.x;
    this.y = tc.y;
  }

  reset(col: number, row: number) {
    this.col = col;
    this.row = row;
    const tc = tileCenter(col, row);
    this.x = tc.x;
    this.y = tc.y;
    this.dir = null;
    this.facing = 'left';
    this.brightness = 0;
    this.inkCooldown = 0;
    this.sonarCooldown = 0;
    this.inkClouds.length = 0;
    this.pendingDir = null;
    this.animPhase = 0;
  }

  setDesired(d: Direction | null) {
    // Reverse always allowed, even mid-tile.
    if (d !== null && this.dir !== null && d === opposite(this.dir)) {
      this.dir = d;
      this.facing = d;
    }
    this.pendingDir = d;
  }

  // Returns true if the forager's center is on a tile where there's plankton.
  // If so, the forager eats it.
  tryEatPlankton(maze: MazeData, plankton: Set<string>): { ate: boolean; col: number; row: number } {
    const { col, row } = pixelToTile(this.x, this.y);
    if (!isPlanktonTile(maze, col, row)) return { ate: false, col, row };
    const key = `${col},${row}`;
    if (plankton.has(key)) {
      plankton.delete(key);
      this.brightness = Math.min(1, this.brightness + 0.34);
      return { ate: true, col, row };
    }
    return { ate: false, col, row };
  }

  releaseInk() {
    if (this.inkCooldown > 0) return false;
    this.inkCooldown = 8;
    this.inkClouds.push({ x: this.x, y: this.y, age: 0, life: 3 });
    if (this.inkClouds.length > 8) this.inkClouds.shift();
    return true;
  }

  // Returns true if a predator at (px, py) is blinded by any active ink cloud.
  static blindedBy(inkClouds: InkCloud[], px: number, py: number): boolean {
    for (const c of inkClouds) {
      if (c.age >= c.life) continue;
      const d = Math.hypot(c.x - px, c.y - py);
      if (d <= 80) return true;
    }
    return false;
  }

  // Returns true if a line from (ax, ay) to (bx, by) passes through any active ink cloud.
  static lineCrossesInk(inkClouds: InkCloud[], ax: number, ay: number, bx: number, by: number): boolean {
    for (const c of inkClouds) {
      if (c.age >= c.life) continue;
      // Distance from cloud center to the segment
      const dx = bx - ax;
      const dy = by - ay;
      const len2 = dx * dx + dy * dy;
      if (len2 < 0.0001) {
        if (Math.hypot(c.x - ax, c.y - ay) <= 80) return true;
        continue;
      }
      let t = ((c.x - ax) * dx + (c.y - ay) * dy) / len2;
      t = Math.max(0, Math.min(1, t));
      const px = ax + t * dx;
      const py = ay + t * dy;
      if (Math.hypot(c.x - px, c.y - py) <= 80) return true;
    }
    return false;
  }

  tick(dt: number) {
    // Cooldowns.
    this.inkCooldown = Math.max(0, this.inkCooldown - dt);
    this.sonarCooldown = Math.max(0, this.sonarCooldown - dt);
    // Brightness decay.
    this.brightness = this.brightness * Math.pow(0.5, dt / 0.9);
    if (this.brightness < 0.001) this.brightness = 0;
    // Ink clouds age.
    for (const c of this.inkClouds) c.age += dt;
    this.inkClouds = this.inkClouds.filter((c) => c.age < c.life);
  }
}

export interface InkCloud {
  x: number;
  y: number;
  age: number;
  life: number;
}

// ---------------------------------------------------------------------------
// Forager movement (tile-locked, with wrap).
// ---------------------------------------------------------------------------

export function tickForager(f: Forager, maze: MazeData, dt: number) {
  // At a tile center, resolve a new direction.
  const tc = tileCenter(f.col, f.row);
  const dx = f.x - tc.x;
  const dy = f.y - tc.y;
  const atCenter = Math.hypot(dx, dy) < TILE_CENTER_EPS;

  if (atCenter) {
    // Look for a turn.
    const desired = f.pendingDir;
    if (desired) {
      // Try to take the desired direction.
      const v = DIR_VEC[desired];
      const nc = wrapCol(maze, f.col + v.dx, f.row + v.dy);
      const nr = f.row + v.dy;
      if (isOpenForForager(maze, nc, nr)) {
        f.dir = desired;
        f.facing = desired;
      }
    }
    // If no direction, stay.
    if (!f.dir) return;

    // Check whether the current direction is still open.
    const v = DIR_VEC[f.dir];
    const nc = wrapCol(maze, f.col + v.dx, f.row + v.dy);
    const nr = f.row + v.dy;
    if (!isOpenForForager(maze, nc, nr)) {
      f.dir = null;
      return;
    }
  }

  if (!f.dir) return;

  // Move.
  const v = DIR_VEC[f.dir];
  let nx = f.x + v.dx * f.speed * dt;
  let ny = f.y + v.dy * f.speed * dt;

  // Apply wrap on the wrap row for x.
  if (f.row === maze.wrapRow) {
    // Allow nx to go off either edge, then wrap.
    while (nx < 64) {
      const col = Math.floor((nx - 64) / 32);
      // col 0 at x=64..96, col -1 at x=32..64
      // We want col -1 to become col 35.
      nx += 32 * maze.cols;
    }
    while (nx >= 64 + 32 * maze.cols) {
      nx -= 32 * maze.cols;
    }
  } else {
    if (nx < 64) nx = 64;
    if (nx >= 64 + 32 * maze.cols) nx = 64 + 32 * maze.cols - 0.01;
  }

  // Update col/row based on new position.
  const newColRaw = Math.floor((nx - 64) / 32);
  let newRow = Math.floor((ny - 80) / 32);
  let newCol = newColRaw;
  if (f.row === maze.wrapRow) {
    if (newColRaw < 0) newCol = maze.cols - 1 + (newColRaw + 1);
    else if (newColRaw >= maze.cols) newCol = newColRaw - maze.cols;
  }

  // Clamp y to maze bounds.
  if (newRow < 0) {
    ny = 80;
    newRow = 0;
    f.dir = null;
  } else if (newRow >= maze.rows) {
    ny = 80 + 32 * maze.rows - 0.01;
    newRow = maze.rows - 1;
    f.dir = null;
  }

  // If we've crossed into a wall, snap back to center and stop.
  if (!isOpenForForager(maze, newCol, newRow)) {
    // Snap to current tile center and stop.
    const c2 = tileCenter(f.col, f.row);
    f.x = c2.x;
    f.y = c2.y;
    f.dir = null;
    return;
  }

  f.x = nx;
  f.y = ny;
  f.col = newCol;
  f.row = newRow;
  f.animPhase = (f.animPhase + dt * 9) % 2; // 9 Hz, two-frame cycle

  // If we just crossed into a new tile center, schedule re-evaluation.
  const tc2 = tileCenter(f.col, f.row);
  if (Math.hypot(f.x - tc2.x, f.y - tc2.y) < TILE_CENTER_EPS && f.pendingDir) {
    // Already at center; will be re-evaluated next tick.
  }
}

// ---------------------------------------------------------------------------
// Predator base
// ---------------------------------------------------------------------------

export type PredatorKind = 'lure' | 'listener' | 'flarefish';

export abstract class Predator {
  abstract kind: PredatorKind;
  x: number;
  y: number;
  col: number;
  row: number;
  dir: Direction | null = null;
  facing: Direction = 'left';
  animPhase = 0;

  // Behavior tuning
  patrolSpeed: number; // px/s
  chaseSpeed: number; // px/s (current target speed; can ramp up)
  basePatrolSpeed: number;
  baseChaseSpeed: number;
  acceleration: number; // px/s^2
  topSpeed: number;
  maxTurnSpeed: number; // above this, can't take a turn at a junction
  state: 'patrol' | 'hunt' = 'patrol';
  huntTimer = 0; // counts down; while > 0, keeps hunting last fix
  fixCol = -1;
  fixRow = -1;
  inDen = true; // true while still inside the den
  denReleaseTimer = 0; // counts up; exits when >= releaseAt
  denReleaseAt: number; // time (seconds from trench start) when this predator exits the den
  blinded = false;
  patrolTarget: { col: number; row: number } | null = null;

  // For Listener: cool down between its own pulses.
  listenerPulseTimer = 3;
  // For Flarefish: countdown to next flare.
  flareTimer = 7;
  // Flare phases
  flareCharge = 0; // 0..1 (build-up)
  flareBloom = 0; // 0..1
  flareFade = 0; // 0..1
  flareActive = false; // true during charge + bloom
  flareFlashing = false; // true during bloom

  constructor(col: number, row: number, releaseAt: number) {
    this.col = col;
    this.row = row;
    const tc = tileCenter(col, row);
    this.x = tc.x;
    this.y = tc.y;
    this.denReleaseAt = releaseAt;
    this.basePatrolSpeed = 116;
    this.baseChaseSpeed = 184;
    this.acceleration = 50;
    this.topSpeed = 184;
    this.maxTurnSpeed = 130;
    this.patrolSpeed = this.basePatrolSpeed;
    this.chaseSpeed = this.basePatrolSpeed;
  }

  abstract spriteColor(): string;

  reset(col: number, row: number) {
    this.col = col;
    this.row = row;
    const tc = tileCenter(col, row);
    this.x = tc.x;
    this.y = tc.y;
    this.dir = null;
    this.facing = 'left';
    this.state = 'patrol';
    this.huntTimer = 0;
    this.fixCol = -1;
    this.fixRow = -1;
    this.inDen = true;
    this.denReleaseTimer = 0;
    this.blinded = false;
    this.listenerPulseTimer = 3;
    this.flareTimer = 7;
    this.flareCharge = 0;
    this.flareBloom = 0;
    this.flareFade = 0;
    this.flareActive = false;
    this.flareFlashing = false;
    this.patrolSpeed = this.basePatrolSpeed;
    this.chaseSpeed = this.basePatrolSpeed;
  }

  getSpeed(): number {
    return this.state === 'hunt' ? this.chaseSpeed : this.patrolSpeed;
  }

  // Force a hunt (set fix and timer). Used by sonar, etc.
  setHunt(fixCol: number, fixRow: number, duration: number) {
    this.fixCol = fixCol;
    this.fixRow = fixRow;
    this.huntTimer = duration;
    this.state = 'hunt';
  }

  setPatrol() {
    this.state = 'patrol';
    this.huntTimer = 0;
  }

  tickTimers(dt: number) {
    if (this.inDen) {
      this.denReleaseTimer += dt;
      if (this.denReleaseTimer >= this.denReleaseAt) {
        this.inDen = false;
        this.dir = null;
      }
    }
    if (this.state === 'hunt') {
      this.huntTimer -= dt;
      if (this.huntTimer <= 0) {
        this.state = 'patrol';
        this.fixCol = -1;
        this.fixRow = -1;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Lure (hunts light)
// ---------------------------------------------------------------------------

export class Lure extends Predator {
  kind: PredatorKind = 'lure';
  constructor(releaseAt: number, speedMul = 1) {
    super(17, 8, releaseAt);
    this.basePatrolSpeed = 116 * speedMul;
    this.baseChaseSpeed = 116 * speedMul;
    this.topSpeed = 116 * speedMul;
    this.acceleration = 200; // instant
    this.maxTurnSpeed = 999; // can always turn
    this.patrolSpeed = this.basePatrolSpeed;
    this.chaseSpeed = this.basePatrolSpeed;
  }
  spriteColor() { return '#ffd166'; }
}

// ---------------------------------------------------------------------------
// Listener (hunts sound)
// ---------------------------------------------------------------------------

export class Listener extends Predator {
  kind: PredatorKind = 'listener';
  constructor(releaseAt: number, speedMul = 1) {
    super(17, 8, releaseAt);
    this.basePatrolSpeed = 120 * speedMul;
    this.baseChaseSpeed = 184 * speedMul;
    this.topSpeed = 184 * speedMul;
    this.acceleration = 240; // high so the juke is tight
    this.maxTurnSpeed = 130;
    this.patrolSpeed = this.basePatrolSpeed;
    this.chaseSpeed = this.basePatrolSpeed;
  }
  spriteColor() { return '#c46bff'; }
}

// ---------------------------------------------------------------------------
// Flarefish (hunts in flare's light)
// ---------------------------------------------------------------------------

export class Flarefish extends Predator {
  kind: PredatorKind = 'flarefish';
  constructor(releaseAt: number, speedMul = 1) {
    super(17, 8, releaseAt);
    this.basePatrolSpeed = 116 * speedMul;
    this.baseChaseSpeed = 116 * speedMul;
    this.topSpeed = 116 * speedMul;
    this.acceleration = 200;
    this.maxTurnSpeed = 999;
    this.patrolSpeed = this.basePatrolSpeed;
    this.chaseSpeed = this.basePatrolSpeed;
  }
  spriteColor() { return '#ff7a59'; }
}

// ---------------------------------------------------------------------------
// Predator movement
// ---------------------------------------------------------------------------

// At a tile center, choose a new direction. Hunting: take the open direction
// that most reduces BFS distance to (fixCol, fixRow). Patrol: pick a random
// open direction, preferring not to immediately reverse. Listeners respect
// maxTurnSpeed.
function chooseDirection(
  maze: MazeData,
  p: Predator,
  atCenter: boolean,
): Direction | null {
  if (!atCenter) return p.dir;
  if (p.inDen) return null;
  if (p.state === 'hunt' && p.fixCol >= 0) {
    // BFS distances from fix
    const dist = bfsDistances(maze, p.fixCol, p.fixRow, isPredatorPassable);
    // Find the neighbor with the smallest distance.
    let best: { d: Direction; dist: number } | null = null;
    const here = dist.get(`${p.col},${p.row}`);
    if (here === undefined) return p.dir;
    for (const d of ['up', 'down', 'left', 'right'] as Direction[]) {
      const v = DIR_VEC[d];
      const nc = wrapCol(maze, p.col + v.dx, p.row + v.dy);
      const nr = p.row + v.dy;
      if (!isPredatorPassable(maze, nc, nr)) continue;
      const d2 = dist.get(`${nc},${nr}`);
      if (d2 === undefined) continue;
      if (d2 >= here) continue;
      if (p.dir && d === opposite(p.dir)) continue; // no immediate reverse
      if (best === null || d2 < best.dist) best = { d, dist: d2 };
    }
    if (best) return best.d;

    // Fall back: any open direction that reduces distance (allow reverse).
    for (const d of ['up', 'down', 'left', 'right'] as Direction[]) {
      const v = DIR_VEC[d];
      const nc = wrapCol(maze, p.col + v.dx, p.row + v.dy);
      const nr = p.row + v.dy;
      if (!isPredatorPassable(maze, nc, nr)) continue;
      const d2 = dist.get(`${nc},${nr}`);
      if (d2 === undefined) continue;
      if (d2 < here) return d;
    }
    return p.dir; // stuck; keep going
  }

  // Patrol: pick a random open direction, no immediate reverse.
  const options: Direction[] = [];
  for (const d of ['up', 'down', 'left', 'right'] as Direction[]) {
    const v = DIR_VEC[d];
    const nc = wrapCol(maze, p.col + v.dx, p.row + v.dy);
    const nr = p.row + v.dy;
    if (!isPredatorPassable(maze, nc, nr)) continue;
    if (p.dir && d === opposite(p.dir)) continue;
    options.push(d);
  }
  if (options.length === 0) {
    // All options are reverse (dead end? or den?). Allow reverse.
    for (const d of ['up', 'down', 'left', 'right'] as Direction[]) {
      const v = DIR_VEC[d];
      const nc = wrapCol(maze, p.col + v.dx, p.row + v.dy);
      const nr = p.row + v.dy;
      if (!isPredatorPassable(maze, nc, nr)) continue;
      options.push(d);
    }
  }
  if (options.length === 0) return null;
  return options[Math.floor(Math.random() * options.length)];
}

export function tickPredator(p: Predator, maze: MazeData, dt: number) {
  p.tickTimers(dt);
  if (p.inDen) {
    // Sit in the den. Drift gently for animation.
    return;
  }

  const tc = tileCenter(p.col, p.row);
  const atCenter = Math.hypot(p.x - tc.x, p.y - tc.y) < TILE_CENTER_EPS;

  // At a tile center, choose a new direction (subject to maxTurnSpeed).
  if (atCenter) {
    // Listener can't take a sharp turn if going faster than maxTurnSpeed.
    const canTurn = p.chaseSpeed <= p.maxTurnSpeed;
    if (canTurn) {
      const nd = chooseDirection(maze, p, true);
      if (nd !== null) {
        p.dir = nd;
        p.facing = nd;
      }
    }
    // If can't turn (Listener overshoot), keep going straight.
  }

  if (!p.dir) {
    // Decelerate to patrol speed.
    if (p.chaseSpeed > p.patrolSpeed) {
      p.chaseSpeed = Math.max(p.patrolSpeed, p.chaseSpeed - p.acceleration * dt);
    }
    return;
  }

  // Accelerate toward target speed.
  const targetSpeed = p.state === 'hunt' ? p.topSpeed : p.patrolSpeed;
  if (p.chaseSpeed < targetSpeed) {
    p.chaseSpeed = Math.min(targetSpeed, p.chaseSpeed + p.acceleration * dt);
  } else if (p.chaseSpeed > targetSpeed) {
    p.chaseSpeed = Math.max(targetSpeed, p.chaseSpeed - p.acceleration * dt);
  }

  const v = DIR_VEC[p.dir];
  const speed = p.chaseSpeed;
  let nx = p.x + v.dx * speed * dt;
  let ny = p.y + v.dy * speed * dt;

  if (p.row === maze.wrapRow) {
    while (nx < 64) nx += 32 * maze.cols;
    while (nx >= 64 + 32 * maze.cols) nx -= 32 * maze.cols;
  } else {
    if (nx < 64) nx = 64;
    if (nx >= 64 + 32 * maze.cols) nx = 64 + 32 * maze.cols - 0.01;
  }

  const newColRaw = Math.floor((nx - 64) / 32);
  let newRow = Math.floor((ny - 80) / 32);
  let newCol = newColRaw;
  if (p.row === maze.wrapRow) {
    if (newColRaw < 0) newCol = maze.cols - 1 + (newColRaw + 1);
    else if (newColRaw >= maze.cols) newCol = newColRaw - maze.cols;
  }

  if (newRow < 0) { ny = 80; newRow = 0; p.dir = null; }
  else if (newRow >= maze.rows) { ny = 80 + 32 * maze.rows - 0.01; newRow = maze.rows - 1; p.dir = null; }

  if (!isPredatorPassable(maze, newCol, newRow)) {
    // Snap to tile center, stop.
    const c2 = tileCenter(p.col, p.row);
    p.x = c2.x;
    p.y = c2.y;
    p.dir = null;
    return;
  }

  p.x = nx;
  p.y = ny;
  p.col = newCol;
  p.row = newRow;
  p.animPhase = (p.animPhase + dt * 7) % 2;
}

// ---------------------------------------------------------------------------
// Bonus drifter
// ---------------------------------------------------------------------------

export class Drifter {
  x: number;
  y: number;
  col: number;
  row: number;
  dir: Direction | null = null;
  facing: Direction = 'left';
  speed = 64;
  age = 0;
  maxAge = 12;
  alive = true;
  animPhase = 0;

  constructor(col: number, row: number) {
    this.col = col;
    this.row = row;
    const tc = tileCenter(col, row);
    this.x = tc.x;
    this.y = tc.y;
  }

  tick(maze: MazeData, dt: number) {
    this.age += dt;
    if (this.age > this.maxAge) { this.alive = false; return; }
    const tc = tileCenter(this.col, this.row);
    const atCenter = Math.hypot(this.x - tc.x, this.y - tc.y) < TILE_CENTER_EPS;
    if (atCenter) {
      const options: Direction[] = [];
      for (const d of ['up', 'down', 'left', 'right'] as Direction[]) {
        const v = DIR_VEC[d];
        const nc = wrapCol(maze, this.col + v.dx, this.row + v.dy);
        const nr = this.row + v.dy;
        if (!isForagerPassable(maze, nc, nr)) continue;
        if (this.dir && d === opposite(this.dir)) continue;
        options.push(d);
      }
      if (options.length === 0) {
        for (const d of ['up', 'down', 'left', 'right'] as Direction[]) {
          const v = DIR_VEC[d];
          const nc = wrapCol(maze, this.col + v.dx, this.row + v.dy);
          const nr = this.row + v.dy;
          if (!isForagerPassable(maze, nc, nr)) continue;
          options.push(d);
        }
      }
      if (options.length === 0) { this.dir = null; return; }
      this.dir = options[Math.floor(Math.random() * options.length)];
      this.facing = this.dir;
    }
    if (!this.dir) return;
    const v = DIR_VEC[this.dir];
    let nx = this.x + v.dx * this.speed * dt;
    let ny = this.y + v.dy * this.speed * dt;
    if (this.row === maze.wrapRow) {
      while (nx < 64) nx += 32 * maze.cols;
      while (nx >= 64 + 32 * maze.cols) nx -= 32 * maze.cols;
    } else {
      if (nx < 64) nx = 64;
      if (nx >= 64 + 32 * maze.cols) nx = 64 + 32 * maze.cols - 0.01;
    }
    const newColRaw = Math.floor((nx - 64) / 32);
    let newRow = Math.floor((ny - 80) / 32);
    let newCol = newColRaw;
    if (this.row === maze.wrapRow) {
      if (newColRaw < 0) newCol = maze.cols - 1 + (newColRaw + 1);
      else if (newColRaw >= maze.cols) newCol = newColRaw - maze.cols;
    }
    if (newRow < 0) { ny = 80; newRow = 0; this.dir = null; }
    else if (newRow >= maze.rows) { ny = 80 + 32 * maze.rows - 0.01; newRow = maze.rows - 1; this.dir = null; }
    if (!isForagerPassable(maze, newCol, newRow)) {
      const c2 = tileCenter(this.col, this.row);
      this.x = c2.x;
      this.y = c2.y;
      this.dir = null;
      return;
    }
    this.x = nx;
    this.y = ny;
    this.col = newCol;
    this.row = newRow;
    this.animPhase = (this.animPhase + dt * 5) % 2;
  }
}
