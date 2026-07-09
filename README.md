# Fathom

**Fathom** is a bioluminescent deep-sea maze chase that runs entirely in the
browser. You are a small glowing forager threading the flooded corridors of a
pitch-dark trench, grazing drifting plankton while three very different predators
hunt you. The trench is dark: you only know what your own light has touched or
what a **sonar** pulse has revealed, so the game is as much about *sensing* where
the danger is as about outrunning it.

Fathom's defining idea is **hunting in the dark**. The maze begins unseen and is
uncovered as you explore or ping it; the predators stay hidden between glimpses;
and each predator hunts by a different sense — one tracks your **light**, one
tracks **sound**, one hunts only in the flash of its own **flare**. Skilled play
is about controlling what you reveal and reading the faint tells each predator
gives off, not just memorizing a route.

## Quick start

The project is a Node + Vite + TypeScript build.

```bash
npm ci          # install the locked dependencies (Playwright + Vite + TypeScript)
npm run build   # produce the static site under dist/
```

The output is a fully static site. Serve `dist/` with any static file server,
or run `npm run preview` to use Vite's preview server on port 8080.

```bash
npm run preview
# then open http://localhost:8080/ in your browser
```

The build is page-relative: it works under any base path the site is mounted at
(the play-back environment serves the build from a per-run sub-path).

## Development

For local development with hot reload:

```bash
npm run dev     # Vite dev server on port 8080
```

The dev server is also page-relative, so the same paths work as the production
build.

## How to play

| Action  | Key                                    |
| ------- | -------------------------------------- |
| Move    | `Arrow keys` or `W` `A` `S` `D`         |
| Sonar   | `Space`                                |
| Ink     | `Shift` (left or right)                |
| Pause   | `Esc` or `P`                           |
| Confirm | `Enter` (menus)                        |
| Back    | `Esc` (menus)                          |

The trench is dark. Your **light** travels in a straight line and only shows
what is in direct line of sight around you — it cannot bend around corners.
A **sonar pulse** follows the open corridors like sound, reaching around
corners to reveal the maze ahead and mark any predator standing in the flooded
area for a brief moment, but every ping strongly attracts the **Listener**.

The three predators each hunt a different one of your signals:

- **The Lure** (amber) is drawn to your brightness — go dim to lose it, or drop
  ink to blind it.
- **The Listener** (violet) tracks sonar and very close sound, ignoring ink —
  juke it at junctions, because it cannot turn when it is going too fast.
- **The Flarefish** (orange) is blind between flares; when its flare blooms,
  break out of the lit radius or get behind a wall, or it sees you.

Clear every plankton in a trench to descend a depth. Deeper trenches are
faster (predators) and your sonar range shrinks.

## Project structure

```
.
├── assets/                Provided sprite art (do not modify)
│   ├── flare-bloom/       8-frame 128x128 flare effect
│   ├── flarefish/         8-frame 32x32 Flarefish sprite
│   ├── glimmerfin/        8-frame 32x32 forager sprite
│   ├── gloamfin/          8-frame 32x32 Listener sprite
│   ├── lanternjaw/        16-frame 32x32 Lure sprite
│   ├── sonar-pulse/       8-frame 128x128 sonar effect
│   └── trench-walls/      19-frame 32x32 wall autotile + floor + fog + den gate
├── reference/             Target screenshots for title, gameplay, game over
├── scripts/               Playwright verification + capture scripts
│   ├── capture.mjs        Title, gameplay, game-over screenshots
│   ├── clips.mjs          Sonar + hunt .webm clips
│   └── smoke.mjs          Sub-path serve + load + console-error check
├── specs/                 Game design specification (read all of these first)
├── src/
│   ├── assets.ts          Asset loader (Vite import.meta.glob, page-relative URLs)
│   ├── audio.ts           Web Audio synthesis (no audio files)
│   ├── entities.ts        Forager, Lure, Listener, Flarefish, Drifter
│   ├── game.ts            Main game class, state machine, fixed-step loop
│   ├── input.ts           Keyboard input
│   ├── main.ts            Entry point
│   ├── maze.ts            Maze data (36x18 grid, den, wrap, helpers)
│   ├── render.ts          Canvas 2D rendering
│   └── visibility.ts      Fog of war, passive light, sonar flood
├── index.html             Vite entry
├── package.json
├── tsconfig.json
├── vite.config.js         `base: './'` for page-relative builds
└── proof/                 (captured by scripts; title, gameplay, game-over, sonar, hunt)
```

## Build interface

- `npm ci` then `npm run build` produces `dist/index.html` and `dist/assets/...`
  with no further manual step. The build is **page-relative** (Vite's
  `base: './'`), so the served output works unchanged at any base path
  (e.g. `http://localhost:8080/sub/path/`), including a per-run
  `/runs/<id>/build/`.
- The build commits `package-lock.json` so `npm ci` is deterministic.

## Verifying the build

`scripts/smoke.mjs` serves `dist/` at a non-root sub-path, opens it in a
headless Chromium driven by Playwright, and asserts that no console errors and
no failed network requests occur.

```bash
node scripts/smoke.mjs
```

`scripts/capture.mjs` and `scripts/clips.mjs` record the proof-of-implementation
artifacts (`proof/title.png`, `proof/gameplay.png`, `proof/game-over.png`,
`proof/sonar.webm`, `proof/hunt.webm`).

## License

The provided sprite art in `assets/` is the canonical art for this build and
is shipped as part of the project. The game code is original.
