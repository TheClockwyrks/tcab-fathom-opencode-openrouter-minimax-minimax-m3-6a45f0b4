// Asset loader.
//
// Vite resolves `import.meta.glob` at build time, returning URLs for every
// matching asset. We use that to collect every frame of every sheet so the
// rest of the game can pull frames by sheet name and index.
//
// Because `base: './'` is set in vite.config.js, every URL Vite emits is
// page-relative and works under any base path the build is mounted at.

const glimmerfinFrames = import.meta.glob('../assets/glimmerfin/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

const lanternjawFrames = import.meta.glob('../assets/lanternjaw/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

const gloamfinFrames = import.meta.glob('../assets/gloamfin/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

const flarefishFrames = import.meta.glob('../assets/flarefish/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

const sonarFrames = import.meta.glob('../assets/sonar-pulse/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

const flareBloomFrames = import.meta.glob('../assets/flare-bloom/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

const trenchFrames = import.meta.glob('../assets/trench-walls/*.png', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

export interface SheetSpec {
  frames: number;
  frameSize: number; // 32 for sprites/tiles, 128 for effects
}

export const SHEETS: Record<string, SheetSpec> = {
  glimmerfin: { frames: 8, frameSize: 32 },
  lanternjaw: { frames: 16, frameSize: 32 },
  gloamfin: { frames: 8, frameSize: 32 },
  flarefish: { frames: 8, frameSize: 32 },
  sonar: { frames: 8, frameSize: 128 },
  flare: { frames: 8, frameSize: 128 },
  trench: { frames: 19, frameSize: 32 },
};

function indexFrames(frames: Record<string, string>): string[] {
  // The keys look like '../assets/<sheet>/0.png'; map by the trailing index.
  const arr: string[] = [];
  for (const [key, url] of Object.entries(frames)) {
    const m = key.match(/(\d+)\.png$/);
    if (!m) continue;
    const idx = parseInt(m[1], 10);
    arr[idx] = url;
  }
  return arr;
}

const URLS: Record<string, string[]> = {
  glimmerfin: indexFrames(glimmerfinFrames),
  lanternjaw: indexFrames(lanternjawFrames),
  gloamfin: indexFrames(gloamfinFrames),
  flarefish: indexFrames(flarefishFrames),
  sonar: indexFrames(sonarFrames),
  flare: indexFrames(flareBloomFrames),
  trench: indexFrames(trenchFrames),
};

// Sanity: every frame of every sheet must be present.
(function assertSheets() {
  for (const [sheet, spec] of Object.entries(SHEETS)) {
    const arr = URLS[sheet];
    if (!arr || arr.length !== spec.frames) {
      throw new Error(
        `Sheet ${sheet} expected ${spec.frames} frames, got ${arr?.length ?? 0}`,
      );
    }
    for (let i = 0; i < spec.frames; i++) {
      if (!arr[i]) throw new Error(`Sheet ${sheet} missing frame ${i}`);
      if (arr[i].startsWith('/') && !arr[i].startsWith('//')) {
        throw new Error(`Asset URL has root-absolute path: ${arr[i]}`);
      }
    }
  }
})();

export function frameUrl(sheet: keyof typeof SHEETS, index: number): string {
  return URLS[sheet][index];
}

const imageCache = new Map<string, HTMLImageElement>();
const loadingPromises = new Map<string, Promise<HTMLImageElement>>();

export function loadImage(url: string): Promise<HTMLImageElement> {
  const cached = imageCache.get(url);
  if (cached) return Promise.resolve(cached);
  const inflight = loadingPromises.get(url);
  if (inflight) return inflight;

  const p = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      imageCache.set(url, img);
      resolve(img);
    };
    img.onerror = () => reject(new Error(`Failed to load image: ${url}`));
    img.src = url;
  });
  loadingPromises.set(url, p);
  return p;
}

export async function preloadAllAssets(): Promise<void> {
  const promises: Promise<HTMLImageElement>[] = [];
  for (const sheet of Object.keys(SHEETS) as (keyof typeof SHEETS)[]) {
    for (let i = 0; i < SHEETS[sheet].frames; i++) {
      promises.push(loadImage(frameUrl(sheet, i)));
    }
  }
  await Promise.all(promises);
}

export function getCachedImage(url: string): HTMLImageElement | null {
  return imageCache.get(url) ?? null;
}

export const PALETTE = {
  bg: '#03060c',
  corridor: '#0a1422',
  wall: '#16293d',
  wallRim: '#24506b',
  forager: '#46f0e0',
  plankton: '#b8f5c8',
  sonar: '#5ef2ff',
  lure: '#ffd166',
  listener: '#c46bff',
  flare: '#ff7a59',
  ink: '#0b0a1f',
  text: '#e6edf3',
  textDim: '#8a94a6',
} as const;
