// Main game class. State machine, fixed-step simulation, render loop.

import { PALETTE, preloadAllAssets, frameUrl, getCachedImage } from './assets';
import { AudioEngine } from './audio';
import {
  Drifter,
  Flarefish,
  Forager,
  Listener,
  Lure,
  Predator,
  tickForager,
  tickPredator,
} from './entities';
import { type InputState, attachInput, createInputState, endTick } from './input';
import { buildMaze, type MazeData, cellAt, isPlanktonTile, isForagerPassable, tileCenter } from './maze';
import {
  drawDrifter,
  drawFlare,
  drawForager,
  drawForagerLight,
  drawGameOver,
  drawHUD,
  drawHowToPlay,
  drawInk,
  drawMaze,
  drawPause,
  drawPlankton,
  drawPredator,
  drawSonarPulse,
  drawTitleScreen,
  drawTrenchCleared,
  drawDiveCountdown,
} from './render';
import {
  SonarPulse,
  VisibilityMap,
  computeFloodedSet,
  passiveLitSet,
} from './visibility';

type GameState =
  | 'title'
  | 'howto'
  | 'trench'
  | 'dive'
  | 'cleared'
  | 'paused'
  | 'gameover';

const STAGE_W = 1280;
const STAGE_H = 720;

const SONAR_COOLDOWN = 3.5;
const INK_COOLDOWN = 8;
const SONAR_VISUAL_DURATION = 0.9;
const PREDATOR_MARK_DURATION = 1.5;
const DRIFTER_SPAWN_INTERVAL = 25; // while plankton remain
const DRIFTER_LIFE = 12;
const DIVE_COUNTDOWN_DURATION = 1.5;
const TRENCH_CLEARED_DURATION = 1.6;
const PLANKTON_SCORE = 10;
const DRIFTER_SCORE = 200;
const TRENCH_BONUS = 500;

interface SonarRecord {
  pulse: SonarPulse;
  color: string;
  isForager: boolean;
  // Pulse origin's tile (for tile-center cross-fade).
}

export class Game {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private maze!: MazeData;
  private vis!: VisibilityMap;
  private forager!: Forager;
  private predators: Predator[] = [];
  private drifter: Drifter | null = null;
  private plankton: Set<string> = new Set();
  private sonarPulses: SonarRecord[] = [];
  private input: InputState = createInputState();
  private audio = new AudioEngine();
  private state: GameState = 'title';
  private prevState: GameState = 'title';

  private score = 0;
  private lives = 3;
  private depth = 1;

  // Menu / overlay state.
  private titleMenu = { items: ['DIVE', 'HOW TO PLAY'], selected: 0 };
  private pauseMenu = { items: ['RESUME', 'RESTART', 'QUIT TO MENU'], selected: 0 };
  private gameoverMenu = { items: ['PLAY AGAIN', 'MENU'], selected: 0 };

  // Trench / life cycle.
  private diveTimer = 0;
  private clearedTimer = 0;
  private drifterSpawnTimer = 5; // first spawn 5 s in
  private trenchTime = 0; // total time in this trench (resets on descend/life)
  private lifeTime = 0;
  private lastFrame = 0;
  private accumulator = 0;
  private fixedDt = 1 / 120;

  private modeLabel = 'TRENCH';
  private muted = false;

  private litSet: Set<string> = new Set();
  private rememberedSet: Set<string> = new Set();
  private flarefishPulses: SonarRecord[] = []; // alias, not used

  // Listener pulse origins
  private listenerPulses: SonarRecord[] = [];

  private screenShake = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.canvas.width = STAGE_W;
    this.canvas.height = STAGE_H;
  }

  async start() {
    await preloadAllAssets();
    this.setupMazeAndEntities();
    this.attach();
    this.lastFrame = performance.now();
    requestAnimationFrame(this.frame);
  }

  private setupMazeAndEntities() {
    this.maze = buildMaze();
    this.vis = new VisibilityMap(this.maze);
    this.forager = new Forager(this.maze.foragerStart.col, this.maze.foragerStart.row);
    const speedMul = Math.min(1.40, 1 + 0.08 * (this.depth - 1));
    this.predators = [
      new Lure(0, speedMul),
      new Listener(5, speedMul),
      new Flarefish(10, speedMul),
    ];
    this.plankton = new Set();
    for (let r = 0; r < this.maze.rows; r++) {
      for (let c = 0; c < this.maze.cols; c++) {
        if (isPlanktonTile(this.maze, c, r)) {
          this.plankton.add(`${c},${r}`);
        }
      }
    }
    this.drifter = null;
    this.sonarPulses = [];
    this.listenerPulses = [];
    this.drifterSpawnTimer = 5;
    this.trenchTime = 0;
    this.lifeTime = 0;
  }

  private attach() {
    attachInput(this.input, window);
  }

  // -------------------------------------------------------------------------
  // Main loop
  // -------------------------------------------------------------------------

  private frame = (now: number) => {
    const dt = Math.min(0.1, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    this.accumulator += dt;
    while (this.accumulator >= this.fixedDt) {
      this.tick(this.fixedDt);
      this.accumulator -= this.fixedDt;
    }
    this.render();
    requestAnimationFrame(this.frame);
  };

  // -------------------------------------------------------------------------
  // Tick
  // -------------------------------------------------------------------------

  private tick(dt: number) {
    this.screenShake = Math.max(0, this.screenShake - dt * 4);

    switch (this.state) {
      case 'title':
        this.tickTitle(dt);
        break;
      case 'howto':
        this.tickHowTo(dt);
        break;
      case 'trench':
        this.tickTrench(dt);
        break;
      case 'dive':
        this.tickDive(dt);
        break;
      case 'cleared':
        this.tickCleared(dt);
        break;
      case 'paused':
        this.tickPaused(dt);
        break;
      case 'gameover':
        this.tickGameOver(dt);
        break;
    }
    endTick(this.input);
  }

  // Title menu.
  private tickTitle(dt: number) {
    if (this.input.confirmPressed) {
      this.audio.unlock();
      const item = this.titleMenu.items[this.titleMenu.selected];
      if (item === 'DIVE') {
        this.startNewGame();
        this.beginDiveCountdown();
      } else if (item === 'HOW TO PLAY') {
        this.state = 'howto';
      }
    }
    if (this.input.menuUpPressed) {
      this.titleMenu.selected = (this.titleMenu.selected - 1 + this.titleMenu.items.length) % this.titleMenu.items.length;
    }
    if (this.input.menuDownPressed) {
      this.titleMenu.selected = (this.titleMenu.selected + 1) % this.titleMenu.items.length;
    }
  }

  private tickHowTo(dt: number) {
    if (this.input.backPressed || this.input.confirmPressed) {
      this.state = 'title';
    }
  }

  // Trench (active play).
  private tickTrench(dt: number) {
    if (this.input.pausePressed) {
      this.state = 'paused';
      this.prevState = 'trench';
      return;
    }

    this.trenchTime += dt;
    this.lifeTime += dt;

    // Forager input.
    this.forager.setDesired(this.input.desired);
    if (this.input.sonarPressed && this.forager.sonarCooldown <= 0) {
      this.emitForagerSonar();
    }
    if (this.input.inkPressed && this.forager.inkCooldown <= 0) {
      if (this.forager.releaseInk()) {
        this.audio.ink();
      }
    }
    this.forager.tick(dt);
    tickForager(this.forager, this.maze, dt);

    // Eat plankton.
    const ate = this.forager.tryEatPlankton(this.maze, this.plankton);
    if (ate.ate) {
      this.score += PLANKTON_SCORE;
      this.audio.eat();
    }

    // Trench cleared?
    if (this.plankton.size === 0) {
      this.score += TRENCH_BONUS;
      this.audio.descend();
      this.state = 'cleared';
      this.clearedTimer = TRENCH_CLEARED_DURATION;
      return;
    }

    // Predator ticks.
    for (const p of this.predators) {
      this.tickOnePredator(p, dt);
    }

    // Drifter spawn / tick.
    this.drifterSpawnTimer -= dt;
    if (this.drifterSpawnTimer <= 0 && !this.drifter && this.plankton.size > 0) {
      // Spawn at den gate.
      const g = this.maze.denGateTiles[0];
      this.drifter = new Drifter(g.col, g.row);
      this.drifterSpawnTimer = DRIFTER_SPAWN_INTERVAL;
    }
    if (this.drifter) {
      this.drifter.tick(this.maze, dt);
      if (!this.drifter.alive) this.drifter = null;
    }
    if (this.drifter) {
      // Eat check: if forager center is on drifter's tile, eat it.
      const fc = Math.floor((this.forager.x - 64) / 32);
      const fr = Math.floor((this.forager.y - 80) / 32);
      if (fc === this.drifter.col && fr === this.drifter.row) {
        this.score += DRIFTER_SCORE;
        this.audio.eat();
        this.drifter = null;
      }
    }

    // Sonar pulses tick.
    for (const sp of this.sonarPulses) sp.pulse.tick(dt);
    for (const sp of this.listenerPulses) sp.pulse.tick(dt);
    this.sonarPulses = this.sonarPulses.filter((sp) => sp.pulse.alive);
    this.listenerPulses = this.listenerPulses.filter((sp) => sp.pulse.alive);

    // Visibility — compute lit set this frame.
    const visionRadius = 96 + 64 * this.forager.brightness;
    this.litSet = passiveLitSet(this.maze, this.forager.x, this.forager.y, visionRadius);
    // Mark passive-lit tiles as revealed.
    for (const key of this.litSet) {
      const [c, r] = key.split(',').map(Number);
      this.vis.reveal(c, r);
    }
    // Apply sonar pulses: reveal flooded set, mark predators found.
    for (const sp of this.sonarPulses) {
      for (const key of sp.pulse.flooded) {
        const [c, r] = key.split(',').map(Number);
        this.vis.reveal(c, r);
      }
      if (sp.isForager) {
        for (const p of this.predators) {
          if (p.inDen) continue;
          if (sp.pulse.flooded.has(`${p.col},${p.row}`)) {
            if (!sp.pulse.marked.find((m) => m.x === p.x && m.y === p.y)) {
              sp.pulse.marked.push({ x: p.x, y: p.y, age: 0 });
            }
            if (p.kind === 'listener') {
              const fc = Math.floor((this.forager.x - 64) / 32);
              const fr = Math.floor((this.forager.y - 80) / 32);
              p.setHunt(fc, fr, 5);
            }
            if (p.kind === 'lure' || p.kind === 'flarefish') {
              const fc = Math.floor((this.forager.x - 64) / 32);
              const fr = Math.floor((this.forager.y - 80) / 32);
              p.setHunt(fc, fr, 2);
            }
          }
        }
        if (this.drifter && sp.pulse.flooded.has(`${this.drifter.col},${this.drifter.row}`)) {
          sp.pulse.marked.push({ x: this.drifter.x, y: this.drifter.y, age: 0 });
        }
      }
    }
    // Flarefish flare reveal: reveal everything inside its radius.
    for (const p of this.predators) {
      if (p.kind === 'flarefish' && (p as Flarefish).flareBloom > 0) {
        const flarePos = tileCenter(p.col, p.row);
        const R = 192;
        for (let rr = 0; rr < this.maze.rows; rr++) {
          for (let cc = 0; cc < this.maze.cols; cc++) {
            const tcc = tileCenter(cc, rr);
            if (Math.hypot(tcc.x - flarePos.x, tcc.y - flarePos.y) <= R) {
              this.vis.reveal(cc, rr);
              this.litSet.add(`${cc},${rr}`);
            }
          }
        }
      }
    }

    // Update remembered set.
    this.rememberedSet.clear();
    for (let r = 0; r < this.maze.rows; r++) {
      for (let c = 0; c < this.maze.cols; c++) {
        if (this.vis.isRevealed(c, r) || this.litSet.has(`${c},${r}`)) {
          this.rememberedSet.add(`${c},${r}`);
        }
      }
    }

    // Contact check: did any predator catch the forager?
    for (const p of this.predators) {
      if (p.inDen) continue;
      const d = Math.hypot(p.x - this.forager.x, p.y - this.forager.y);
      if (d < 14) {
        this.handleCaught();
        return;
      }
    }
  }

  private tickOnePredator(p: Predator, dt: number) {
    if (p.inDen) {
      p.tickTimers(dt);
      return;
    }
    tickPredator(p, this.maze, dt);

    // Senses — determine state.
    if (p.blinded && Forager.blindedBy(this.forager.inkClouds, p.x, p.y)) {
      // Stay blinded; don't update senses.
      p.state = 'patrol';
      p.fixCol = -1;
      p.fixRow = -1;
      return;
    } else {
      p.blinded = false;
    }

    if (p.kind === 'lure') {
      const fc = Math.floor((this.forager.x - 64) / 32);
      const fr = Math.floor((this.forager.y - 80) / 32);
      const R = 128 + 192 * this.forager.brightness;
      const tc = tileCenter(fc, fr);
      const d = Math.hypot(tc.x - p.x, tc.y - p.y);
      if (d <= R && lineOfSightClearToTile(this.maze, p.col, p.row, fc, fr)) {
        p.setHunt(fc, fr, 2);
      } else if (p.state === 'hunt') {
        // timer is already running
      } else {
        p.state = 'patrol';
      }
    } else if (p.kind === 'listener') {
      // Listener "hears" at very close range (< 2 tiles = 64 px).
      const fc = Math.floor((this.forager.x - 64) / 32);
      const fr = Math.floor((this.forager.y - 80) / 32);
      const d = Math.hypot(this.forager.x - p.x, this.forager.y - p.y);
      if (d <= 80) {
        p.setHunt(fc, fr, 4);
      }
      // Listener emits its own pulses every 3 s.
      p.listenerPulseTimer -= dt;
      if (p.listenerPulseTimer <= 0) {
        p.listenerPulseTimer = 3;
        this.emitListenerPulse(p as Listener);
      }
    } else if (p.kind === 'flarefish') {
      const ff = p as Flarefish;
      // Flarefish is between flares, patrol. Charge up before next flare.
      ff.flareTimer -= dt;
      if (ff.flareTimer <= 0.5 && ff.flareCharge === 0 && ff.flareBloom === 0 && ff.flareFade === 0) {
        // Start charging.
        ff.flareCharge = 0.001;
        ff.flareTimer = 7;
      }
      if (ff.flareCharge > 0) {
        ff.flareCharge += dt / 0.5;
        if (ff.flareCharge >= 1) {
          ff.flareCharge = 0;
          ff.flareBloom = 0.001;
          // Check: was forager in the lit radius at the bloom?
          const fc = Math.floor((this.forager.x - 64) / 32);
          const fr = Math.floor((this.forager.y - 80) / 32);
          const ftc = tileCenter(fc, fr);
          const d = Math.hypot(ftc.x - p.x, ftc.y - p.y);
          if (d <= 192) {
            p.setHunt(fc, fr, 4);
            this.audio.flare();
          }
        }
      } else if (ff.flareBloom > 0) {
        ff.flareBloom += dt / 1.0;
        if (ff.flareBloom >= 1) {
          ff.flareBloom = 0;
          ff.flareFade = 0.001;
        }
      } else if (ff.flareFade > 0) {
        ff.flareFade += dt / 0.4;
        if (ff.flareFade >= 1) {
          ff.flareFade = 0;
        }
      }
    }
  }

  private emitForagerSonar() {
    this.forager.sonarCooldown = SONAR_COOLDOWN;
    const fc = Math.floor((this.forager.x - 64) / 32);
    const fr = Math.floor((this.forager.y - 80) / 32);
    const E = Math.max(5, 9 - (this.depth - 1));
    const flooded = computeFloodedSet(this.maze, fc, fr, E);
    const maxRadiusPx = E * 32 + 16;
    const pulse = new SonarPulse(this.forager.x, this.forager.y, E, flooded, maxRadiusPx);
    this.sonarPulses.push({ pulse, color: PALETTE.sonar, isForager: true });
    this.audio.sonar();
  }

  private emitListenerPulse(p: Listener) {
    const E = 5; // listener pulses reach less far
    const flooded = computeFloodedSet(this.maze, p.col, p.row, E);
    const maxRadiusPx = E * 32 + 16;
    const pulse = new SonarPulse(p.x, p.y, E, flooded, maxRadiusPx);
    this.listenerPulses.push({ pulse, color: PALETTE.listener, isForager: false });
  }

  private tickDive(dt: number) {
    this.diveTimer -= dt;
    if (this.diveTimer <= 0) {
      this.state = 'trench';
    }
  }

  private tickCleared(dt: number) {
    this.clearedTimer -= dt;
    if (this.clearedTimer <= 0) {
      this.depth += 1;
      this.setupMazeAndEntities();
      this.beginDiveCountdown();
    }
  }

  private tickPaused(dt: number) {
    if (this.input.backPressed || this.input.pausePressed) {
      this.state = 'trench';
      return;
    }
    if (this.input.confirmPressed) {
      const sel = this.pauseMenu.selected;
      if (sel === 0) this.state = 'trench';
      else if (sel === 1) {
        // Restart the trench (same depth).
        this.vis.reset();
        this.forager.reset(this.maze.foragerStart.col, this.maze.foragerStart.row);
        for (const p of this.predators) {
          p.reset(17, 8);
          p.inDen = true;
        }
        this.sonarPulses = [];
        this.listenerPulses = [];
        this.drifter = null;
        this.drifterSpawnTimer = 5;
        this.trenchTime = 0;
        this.lifeTime = 0;
        this.beginDiveCountdown();
      } else if (sel === 2) {
        this.state = 'title';
      }
    }
    if (this.input.menuUpPressed) {
      this.pauseMenu.selected = (this.pauseMenu.selected - 1 + this.pauseMenu.items.length) % this.pauseMenu.items.length;
    }
    if (this.input.menuDownPressed) {
      this.pauseMenu.selected = (this.pauseMenu.selected + 1) % this.pauseMenu.items.length;
    }
  }

  private tickGameOver(dt: number) {
    if (this.input.confirmPressed) {
      const sel = this.gameoverMenu.selected;
      if (sel === 0) {
        this.startNewGame();
        this.beginDiveCountdown();
      } else {
        this.state = 'title';
      }
    }
    if (this.input.menuUpPressed) {
      this.gameoverMenu.selected = (this.gameoverMenu.selected - 1 + this.gameoverMenu.items.length) % this.gameoverMenu.items.length;
    }
    if (this.input.menuDownPressed) {
      this.gameoverMenu.selected = (this.gameoverMenu.selected + 1) % this.gameoverMenu.items.length;
    }
  }

  private startNewGame() {
    this.score = 0;
    this.lives = 3;
    this.depth = 1;
    this.setupMazeAndEntities();
  }

  private beginDiveCountdown() {
    this.state = 'dive';
    this.diveTimer = DIVE_COUNTDOWN_DURATION;
  }

  private handleCaught() {
    this.audio.caught();
    this.screenShake = 1;
    this.lives -= 1;
    if (this.lives <= 0) {
      this.state = 'gameover';
      return;
    }
    // Reset forager, predators, drifter, sonar. Keep fog memory.
    this.forager.reset(this.maze.foragerStart.col, this.maze.foragerStart.row);
    for (const p of this.predators) p.reset(17, 8);
    this.sonarPulses = [];
    this.listenerPulses = [];
    this.drifter = null;
    this.drifterSpawnTimer = 5;
    this.lifeTime = 0;
    this.beginDiveCountdown();
  }

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------

  private render() {
    const ctx = this.ctx;
    ctx.imageSmoothingEnabled = false;
    ctx.save();
    if (this.screenShake > 0) {
      const sh = this.screenShake * 3;
      ctx.translate((Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh);
    }
    if (this.state === 'title') {
      drawTitleScreen(ctx, { ...this.titleMenu, title: 'FATHOM', tagline: 'HUNT IN THE DARK' });
    } else if (this.state === 'howto') {
      drawHowToPlay(ctx);
    } else {
      // In-trench render.
      drawMaze(ctx, this.maze, this.vis, this.litSet, this.rememberedSet);
      // Plankton.
      drawPlankton(ctx, this.maze, this.vis, this.litSet, this.rememberedSet, this.plankton);
      // Drifter.
      if (this.drifter) {
        const inLight = this.litSet.has(`${this.drifter.col},${this.drifter.row}`);
        drawDrifter(ctx, this.drifter, inLight);
      }
      // Sonar pulses (forager).
      for (const sp of this.sonarPulses) drawSonarPulse(ctx, sp.pulse, sp.color, sp.isForager);
      // Listener pulses.
      for (const sp of this.listenerPulses) drawSonarPulse(ctx, sp.pulse, sp.color, sp.isForager);
      // Marked predators (visible for 1.5s after a sonar pulse).
      for (const sp of this.sonarPulses) {
        for (const m of sp.pulse.marked) {
          if (m.age > PREDATOR_MARK_DURATION) continue;
          const t = m.age / PREDATOR_MARK_DURATION;
          ctx.save();
          ctx.globalAlpha = 1 - t;
          ctx.strokeStyle = sp.color;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(m.x, m.y, 12 + t * 8, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }
      // Predators (in den: dim outline; out of den: live if lit).
      for (const p of this.predators) {
        if (p.inDen) {
          // Dim hint inside the den, only if the forager's light reaches.
          const key = `${p.col},${p.row}`;
          if (this.litSet.has(key)) {
            const tc = tileCenter(p.col, p.row);
            ctx.save();
            ctx.globalAlpha = 0.5;
            const sheet = predatorSheetName(p.kind);
            const url = frameUrl(sheet, 0);
            const im = getCachedImage(url);
            if (im) ctx.drawImage(im, tc.x - 16, tc.y - 16, 32, 32);
            ctx.restore();
          }
        } else {
          const inLight = this.litSet.has(`${p.col},${p.row}`);
          drawPredator(ctx, p, inLight);
        }
      }
      // Flarefish flare overlay.
      for (const p of this.predators) {
        if (p.kind === 'flarefish') drawFlare(ctx, p as Flarefish);
      }
      // Forager.
      if (this.state !== 'dive' || this.diveTimer < 1.2) {
        const visionRadius = 96 + 64 * this.forager.brightness;
        drawForagerLight(ctx, this.forager, visionRadius);
        drawForager(ctx, this.forager);
      }
      // Ink.
      drawInk(ctx, this.forager);
      // HUD.
      drawHUD(ctx, {
        score: this.score,
        modeLabel: this.modeLabel,
        lives: this.lives,
        depth: this.depth,
        sonarCooldown: this.forager.sonarCooldown,
        sonarCooldownMax: SONAR_COOLDOWN,
        inkCooldown: this.forager.inkCooldown,
        inkCooldownMax: INK_COOLDOWN,
      });
      // Overlays.
      if (this.state === 'dive') drawDiveCountdown(ctx, this.diveTimer);
      if (this.state === 'cleared') drawTrenchCleared(ctx, this.depth);
      if (this.state === 'paused') drawPause(ctx, this.pauseMenu);
      if (this.state === 'gameover') drawGameOver(ctx, {
        score: this.score,
        depth: this.depth,
        menuItems: this.gameoverMenu.items,
        selected: this.gameoverMenu.selected,
      });
    }
    ctx.restore();
  }
}

function lineOfSightClearToTile(
  maze: MazeData,
  c0: number,
  r0: number,
  c1: number,
  r1: number,
): boolean {
  // Cast through tile centers. Reject if any interior wall blocks.
  const t0 = tileCenter(c0, r0);
  const t1 = tileCenter(c1, r1);
  const dx = t1.x - t0.x;
  const dy = t1.y - t0.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.0001) return true;
  const steps = Math.max(8, Math.ceil(dist / 4));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = t0.x + dx * t;
    const y = t0.y + dy * t;
    const c = Math.floor((x - 64) / 32);
    const r = Math.floor((y - 80) / 32);
    if (cellAt(maze, c, r) === 'wall') return false;
  }
  return true;
}

function predatorSheetName(kind: 'lure' | 'listener' | 'flarefish'): 'lanternjaw' | 'gloamfin' | 'flarefish' {
  if (kind === 'lure') return 'lanternjaw';
  if (kind === 'listener') return 'gloamfin';
  return 'flarefish';
}
