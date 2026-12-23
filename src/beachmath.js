// Pure maths and data for the tropical beach scenery.
// It has no Three.js dependency, so it can be unit-tested with Node.
//
// World frame: the player stands on the deck at the origin and faces -Z (toward the sea).
// The deck top is the real floor (y = 0). The sand sits a little below it and slopes down into the sea.

export const SEA_LEVEL = -0.8;   // water surface height (m)
export const SAND_TOP = -0.32;   // sand height around the deck (m)
export const BEACH_SLOPE = 0.07; // fall of the beach toward the sea (m per m)
export const FLAT = 4;           // flat sand in front of the deck before the slope starts (m)
export const BAY_CURVE = 0.002;  // how quickly the shoreline curls toward the player at the sides
export const ISLAND_RADIUS = 230; // beyond this the land sinks under the sea (we are on an island)

/**
 * Shore coordinate: distance toward the sea along the (curved) beach normal.
 * s grows toward the sea; s < 0 is inland behind the player.
 */
export function shoreCoord(x, z) {
  return -z + BAY_CURVE * x * x;
}

export const STEEPEN = 0.0025;   // the slope steepens offshore (quadratic term)

/** Shore coordinate of the waterline: solves BEACH_SLOPE*d + STEEPEN*d^2 = SAND_TOP - SEA_LEVEL. */
export const SHORE_S = FLAT + (-BEACH_SLOPE + Math.sqrt(BEACH_SLOPE ** 2 + 4 * STEEPEN * (SAND_TOP - SEA_LEVEL))) / (2 * STEEPEN);

/**
 * Smooth ground height without the small-scale noise. The sea shader uses the same formula,
 * so keep it in sync with `sandBaseGLSL` in beach.js.
 */
export function sandBase(x, z) {
  const s = shoreCoord(x, z);
  let h = SAND_TOP;
  if (s > FLAT) {
    const d = s - FLAT;
    h -= BEACH_SLOPE * d + STEEPEN * d * d;
  } else if (s < -6) {
    h += Math.min(1.6, 0.045 * (-s - 6)); // gentle dunes rising toward the tree line
  }
  h = Math.max(h, -14);
  // The island edge sinks below the sea so you never see the end of the land.
  const r = Math.hypot(x, z - 40);
  const edge = smoothstep(ISLAND_RADIUS - 70, ISLAND_RADIUS, r);
  return h + (-6 - h) * edge;
}

export function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Water depth at (x, z). It is <= 0 on dry land. */
export function waterDepth(x, z) {
  return SEA_LEVEL - sandBase(x, z);
}

/** Small deterministic hash -> [0, 1). */
export function hash2(x, y) {
  let h = Math.imul((x | 0) ^ 0x27d4eb2d, 0x9e3779b1) ^ Math.imul((y | 0) ^ 0x165667b1, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/** 2D value noise in the range [0, 1]. `period` makes it tile (0 = no tiling). */
export function valueNoise(x, y, period = 0) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const w = (i, j) => {
    let a = xi + i, b = yi + j;
    if (period) { a = ((a % period) + period) % period; b = ((b % period) + period) % period; }
    return hash2(a, b);
  };
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = w(0, 0) + (w(1, 0) - w(0, 0)) * u;
  const b = w(0, 1) + (w(1, 1) - w(0, 1)) * u;
  return a + (b - a) * v;
}

/** Fractal noise (sum of octaves) in the range [0, 1]. */
export function fbm(x, y, octaves = 4, period = 0) {
  let sum = 0, amp = 0.5, norm = 0, f = 1;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise(x * f, y * f, period ? period * f : 0);
    norm += amp; amp *= 0.5; f *= 2;
  }
  return sum / norm;
}

/** Ground height including small ripples and dune noise (used to build the sand mesh). */
export function sandHeight(x, z) {
  const base = sandBase(x, z);
  const s = shoreCoord(x, z);
  // wind ripples on dry sand, smoothed out near the deck and under water
  const dry = smoothstep(SHORE_S + 0.5, SHORE_S - 2, s);
  const ripple = 0.025 * Math.sin(x * 2.1 + Math.sin(z * 0.7) * 1.5) * Math.sin(z * 1.7);
  const dunes = (fbm(x * 0.05, z * 0.05, 3) - 0.5) * 0.9 * smoothstep(-4, -18, s);
  const nearDeck = smoothstep(2.6, 5.5, Math.max(Math.abs(x), Math.abs(z + 0.8) - 0.8)); // deck: z -3.8 … 2.2
  return base + (ripple * dry + dunes) * nearDeck;
}

/** Sun direction from elevation/azimuth in degrees. Azimuth 0 = straight ahead (-Z), positive = to the right. */
export function sunDirection(elevationDeg, azimuthDeg) {
  const e = (elevationDeg * Math.PI) / 180, a = (azimuthDeg * Math.PI) / 180;
  return [Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)];
}

/**
 * Time-of-day looks. The colours are sRGB hex values. Three.js converts them to linear space.
 * torch: 0 = torches off, 1 = fully lit. waves: wave height multiplier.
 */
export const PRESETS = {
  sunrise: {
    id: 'sunrise', label: 'Sunrise',
    sun: { elevation: 7, azimuth: 38 }, sunColor: '#ffd3a0', sunDisc: '#fff1d6',
    skyTop: '#4d6db0', skyHorizon: '#ffc497',
    cloudLit: '#ffe0cc', cloudShade: '#8d7fa6', cloudCover: 0.46,
    fogNear: 70, fogFar: 750,
    seaDeep: '#1f4b78', seaShallow: '#47aeb0', waves: 0.85,
    hemiSky: '#ffe2c8', hemiGround: '#a08766', hemiIntensity: 1.0,
    light: '#ffcf9e', lightIntensity: 1.7,
    torch: 0.35, lane: '#ffb45a',
  },
  day: {
    id: 'day', label: 'Midday',
    sun: { elevation: 55, azimuth: -35 }, sunColor: '#fff6e6', sunDisc: '#ffffff',
    skyTop: '#2c7be0', skyHorizon: '#cbe8f7',
    cloudLit: '#ffffff', cloudShade: '#a8b8cc', cloudCover: 0.4,
    fogNear: 90, fogFar: 850,
    seaDeep: '#0a5aa2', seaShallow: '#2fd6c6', waves: 1.0,
    hemiSky: '#d8ecff', hemiGround: '#cdb68c', hemiIntensity: 1.25,
    light: '#fff3df', lightIntensity: 2.3,
    torch: 0, lane: '#38e0ff',
  },
  sunset: {
    id: 'sunset', label: 'Sunset',
    sun: { elevation: 3.5, azimuth: -10 }, sunColor: '#ffad66', sunDisc: '#ffe3b0',
    skyTop: '#2a3878', skyHorizon: '#ff9558',
    cloudLit: '#ffa27a', cloudShade: '#5c4878', cloudCover: 0.52,
    fogNear: 60, fogFar: 700,
    seaDeep: '#1a2c5a', seaShallow: '#3a7f8c', waves: 0.75,
    hemiSky: '#ffb898', hemiGround: '#6a4a5c', hemiIntensity: 0.95,
    light: '#ffa060', lightIntensity: 1.6,
    torch: 1, lane: '#ff7a3a',
  },
};

/** Time of day that matches a workout: Warm-up = sunrise, Cardio = midday, Knockout HIIT = sunset. */
export function presetForWorkout(workoutId) {
  return { warmup: 'sunrise', cardio: 'day', hiit: 'sunset' }[workoutId] || 'sunset';
}

/**
 * Scenery settings stored in localStorage. 'beach-auto' / 'rooftop-auto' follow the workout.
 * The rooftop looks are resolved by resolveRooftop() in rooftopmath.js.
 */
export const SCENERIES = ['beach-auto', 'beach-sunrise', 'beach-day', 'beach-sunset',
  'rooftop-auto', 'rooftop-dusk', 'rooftop-night', 'rooftop-rain', 'gym'];

/** Which environment a scenery setting shows: 'beach' (default), 'rooftop' or 'gym'. */
export function sceneryKind(setting) {
  if (setting === 'gym') return 'gym';
  if (/^rooftop-/.test(setting || '')) return 'rooftop';
  return 'beach';
}

/** Which beach preset to show for a scenery setting and workout. Returns null for the gym and the rooftop. */
export function resolveScenery(setting, workoutId) {
  if (sceneryKind(setting) !== 'beach') return null;
  const fixed = /^beach-(sunrise|day|sunset)$/.exec(setting || '');
  return fixed ? fixed[1] : presetForWorkout(workoutId);
}

/**
 * Beat pulse in [0, 1]: 1 on the beat, decaying quickly until the next beat. It is 0 before the music starts.
 * @param {number} songTime seconds
 * @param {number} beat seconds per beat
 */
export function beatPulse(songTime, beat, sharpness = 5) {
  if (!(beat > 0) || !(songTime >= 0)) return 0;
  const phase = songTime / beat - Math.floor(songTime / beat);
  return Math.exp(-phase * sharpness);
}

/** Palm positions near the deck. They are kept out of the view cone toward the sea (|x| < 6, z < 0). */
export const NEAR_PALMS = [
  [-7.8, -5.2], [-9.8, -1.4], [8.1, -4.3], [10.8, 0.6], [-6.6, 3.2], [6.2, 4.6], [-12.4, -7.4],
  [13.2, -7.9], [-3.4, 7.4], [2.6, 9.1], [-8.4, 10.2], [9.3, 11.4], [-14.6, 4.1], [15.4, 6.3],
  [0.4, 14.2], [-5.2, 16.4], [6.4, 17.3], [-19.5, -3.5], [20.5, -1.8],
];

/** True if a point would block the player's view of the targets and the sea. */
export function blocksView(x, z) {
  return z < 1 && Math.abs(x) < 6 + Math.max(0, -z) * 0.25;
}
