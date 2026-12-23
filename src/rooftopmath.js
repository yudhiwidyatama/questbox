// Pure maths and data for the rooftop-ring scenery (a boxing ring on a skyscraper roof above a
// Jakarta-style city at night). It has no Three.js dependency, so it can be unit-tested with Node.
//
// World frame (same as the beach): the player stands in the middle of the ring at the origin and
// faces -Z. The ring canvas is the real floor (y = 0). The roof deck is RING_H below it and the
// street is ROOF_H below the roof.

import { hash2, smoothstep, sunDirection } from './beachmath.js';

export { smoothstep, sunDirection };

// ------------------------------------------------------------------ ring and roof
export const RING_HALF = 3.7;   // half size inside the ropes (7.4 m ring, a large pro ring)
export const APRON = 0.6;       // canvas outside the ropes
export const POST_INSET = 0.12; // corner posts stand just outside the rope square
export const RING_H = 0.6;      // ring platform height above the roof deck (m)
export const ROOF_Y = -RING_H;  // roof deck height
/** Rope heights above the canvas (m): 4 ropes, as in professional rings. */
export const ROPE_HEIGHTS = [0.46, 0.76, 1.07, 1.37];
export const POST_HEIGHT = 1.55;
/** Roof deck extent (x0..x1, z0..z1). The front edge is close so you can look down past the ring. */
export const ROOF = { x0: -20, x1: 20, z0: -10, z1: 26 };
export const ROOF_H = 150;                 // roof height above the street (m)
export const STREET_Y = ROOF_Y - ROOF_H;   // street level in world coordinates
/** Square lighting truss over the ring: towers at the corners, frame at TRUSS_Y. */
export const TRUSS_HALF = 5.2;
export const TRUSS_Y = 5.2;

// ------------------------------------------------------------------ city grid
export const BLOCK = 120;   // street grid pitch (m)
export const ROAD = 20;     // road width (m), road centre lines at x, z = BLOCK/2 + k*BLOCK
export const CITY_RADIUS = 940;
/** Elevated toll roads: one along z = HIGHWAY_Z, one (higher, crossing it) along x = HIGHWAY_X. */
export const HIGHWAY_Z = -180;
export const HIGHWAY_X = 180;
export const HIGHWAY_W = 22;
export const HIGHWAY_Y = [STREET_Y + 14, STREET_Y + 26];

/** Distance from a coordinate to the nearest road centre line along one axis. */
export function axisRoadDist(v) {
  const m = (((v - BLOCK / 2) % BLOCK) + BLOCK) % BLOCK;
  return Math.min(m, BLOCK - m);
}

/** True if (x, z) lies on a road (optionally widened by `margin`). */
export function onRoad(x, z, margin = 0) {
  return axisRoadDist(x) < ROAD / 2 + margin || axisRoadDist(z) < ROAD / 2 + margin;
}

/** True if an axis-aligned footprint (centre x, z, size w, d) stays clear of every road. */
export function footprintClear(x, z, w, d, margin = 2) {
  const lim = ROAD / 2 + margin;
  // the footprint must not cross a road centre band on either axis
  const cx = Math.round((x - BLOCK / 2) / BLOCK) * BLOCK + BLOCK / 2; // nearest road centre in x
  const cz = Math.round((z - BLOCK / 2) / BLOCK) * BLOCK + BLOCK / 2;
  return Math.abs(x - cx) - w / 2 >= lim && Math.abs(z - cz) - d / 2 >= lim;
}

/** Block that holds the city park with the monument (block indices, centre = index * BLOCK). */
export const PARK_BLOCK = [-1, -6];

/** Seeded random generator (mulberry32). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Facade styles used by the tower shader.
 * 0 glass curtain wall, 1 office with punched windows, 2 horizontal ribbon windows,
 * 3 apartments (warm light, balconies), 4 plain service box (no windows).
 */
export const STYLE = { GLASS: 0, OFFICE: 1, RIBBON: 2, APARTMENT: 3, PLAIN: 4 };

/** Our own building (the ring sits on its roof). */
export const SELF_TOWER = {
  x: (ROOF.x0 + ROOF.x1) / 2, z: (ROOF.z0 + ROOF.z1) / 2,
  w: ROOF.x1 - ROOF.x0, d: ROOF.z1 - ROOF.z0, h: ROOF_H - 0.35, style: STYLE.OFFICE, seed: 0.5, self: true,
};

/**
 * Hand-placed towers that frame the view: two that carry big LED billboards facing the player,
 * a supertall with an LED crown, and a lower neighbour with a lit rooftop pool you can look down on.
 * `billboard` is the face that carries the screen (+z = facing the player).
 */
export const HERO_TOWERS = [
  { id: 'billboard-left', x: -100, z: -100, w: 34, d: 30, h: 190, style: STYLE.GLASS, billboard: { face: '+z', w: 26, h: 15, y: 150 } },
  { id: 'billboard-right', x: 104, z: -96, w: 30, d: 34, h: 176, style: STYLE.RIBBON, billboard: { face: '+z', w: 22, h: 13, y: 141 } },
  { id: 'supertall', x: 360, z: -600, w: 48, d: 48, h: 330, style: STYLE.GLASS, crown: true, spire: 60 },
  { id: 'pool-neighbour', x: 36, z: -32, w: 22, d: 28, h: 92, style: STYLE.APARTMENT, pool: true },
];

/** The monument in the park: a tall obelisk with a golden flame on top. */
export const MONUMENT = { x: PARK_BLOCK[0] * BLOCK, z: PARK_BLOCK[1] * BLOCK, h: 132 };

/** Corridor straight ahead that is kept low, so the view over the ring opens down onto the city. */
export function inViewCorridor(x, z) {
  return z < -40 && z > -300 && Math.abs(x) < 46 + (-z - 40) * 0.12;
}

/**
 * Generates the city: a deterministic list of towers on the street grid.
 * Each tower: { x, z, w, d, h, style, seed, base } where base is the y of its bottom.
 * Stacked setback tiers and roof boxes are extra entries (base above the street).
 */
export function cityLayout(seed = 7) {
  const r = rng(seed);
  const towers = [];
  const add = (t) => { towers.push({ base: STREET_Y, seed: r(), ...t }); return t; };
  add({ ...SELF_TOWER, base: STREET_Y });
  for (const h of HERO_TOWERS) add({ ...h, hero: true });
  const heroHit = (x, z, w, d) => HERO_TOWERS.some((h) => Math.abs(h.x - x) < (h.w + w) / 2 + 4 && Math.abs(h.z - z) < (h.d + d) / 2 + 4);
  const n = Math.ceil(CITY_RADIUS / BLOCK);
  for (let bx = -n; bx <= n; bx++) {
    for (let bz = -n; bz <= n; bz++) {
      const cx = bx * BLOCK, cz = bz * BLOCK;
      const dist = Math.hypot(cx, cz);
      if (dist > CITY_RADIUS) continue;
      if (bx === PARK_BLOCK[0] && bz === PARK_BLOCK[1]) continue; // the park
      // lots: the block interior split into 1, 2 or 4 parcels
      const inner = BLOCK - ROAD - 8;
      const split = r();
      const lots = split < 0.25 ? [[0, 0, inner, inner]]
        : split < 0.5 ? [[-inner / 4, 0, inner / 2, inner], [inner / 4, 0, inner / 2, inner]]
          : [[-inner / 4, -inner / 4, inner / 2, inner / 2], [inner / 4, -inner / 4, inner / 2, inner / 2],
            [-inner / 4, inner / 4, inner / 2, inner / 2], [inner / 4, inner / 4, inner / 2, inner / 2]];
      for (const [ox, oz, lw, ld] of lots) {
        if (bx === 0 && bz === 0) continue; // our own block holds only our building and the pool neighbour
        if (r() < 0.12) continue; // empty lot (low-rise, drawn on the ground)
        const w = lw * (0.5 + r() * 0.38), d = ld * (0.5 + r() * 0.38);
        const x = cx + ox + (r() - 0.5) * (lw - w) * 0.8, z = cz + oz + (r() - 0.5) * (ld - d) * 0.8;
        if (heroHit(x, z, w, d)) continue;
        // taller in the business district near the centre, lower toward the edge of the city
        const cbd = 1 - smoothstep(150, 750, dist);
        let h = (22 + 60 * r() + 170 * cbd * Math.pow(r(), 1.6)) * (0.75 + 0.5 * r());
        if (r() < 0.07 * (0.3 + cbd)) h += 90 + r() * 110; // occasional landmark-height tower
        if (inViewCorridor(x, z)) h = Math.min(h, ROOF_H - 18); // keep the view ahead open
        h = Math.max(12, Math.min(h, 300));
        const styleR = r();
        const style = h < 45 ? (styleR < 0.55 ? STYLE.APARTMENT : STYLE.OFFICE)
          : styleR < 0.35 ? STYLE.GLASS : styleR < 0.6 ? STYLE.OFFICE : styleR < 0.8 ? STYLE.RIBBON : STYLE.APARTMENT;
        const t = add({ x, z, w, d, h, style, crown: h > 200 && r() < 0.5 });
        // setback tier on top of some taller towers
        if (h > 80 && r() < 0.4) {
          const k = 0.55 + r() * 0.25, th = h * (0.18 + r() * 0.22);
          add({ x, z, w: w * k, d: d * k, h: th, style: t.style, base: STREET_Y + h, tier: true, crown: t.crown });
          t.crown = false;
          t.topY = STREET_Y + h + th;
        }
        // rooftop plant rooms / lift overruns
        const top = t.topY ?? STREET_Y + h;
        const nb = r() < 0.65 ? 1 + Math.floor(r() * 2) : 0;
        for (let i = 0; i < nb; i++) {
          const bw = Math.min(w, d) * (0.18 + r() * 0.2);
          add({ x: x + (r() - 0.5) * w * 0.4, z: z + (r() - 0.5) * d * 0.4, w: bw, d: bw * (0.8 + r() * 0.6), h: 3 + r() * 4,
            style: STYLE.PLAIN, base: top, roofBox: true });
        }
      }
    }
  }
  return towers;
}

// ------------------------------------------------------------------ time-of-day / weather looks
/**
 * Looks for the rooftop. Colours are sRGB hex. `lit` is the fraction of lit windows,
 * `rain` 0..1 turns on rain and wet surfaces, `moon` is the direction of the moon (it also gives
 * the key-light direction of the floodlights).
 */
export const ROOFTOP_PRESETS = {
  dusk: {
    id: 'dusk', label: 'Dusk',
    moon: { elevation: 4, azimuth: -28 }, moonColor: '#ffb070', moonDisc: '#ffe2b0', moonSize: 0.9996,
    skyTop: '#26305e', skyHorizon: '#ff8a5c', glow: '#ff9a6a', glowStrength: 0.35, stars: 0.15,
    cloudLit: '#ff9e86', cloudShade: '#4a3d6e', cloudCover: 0.42,
    fogNear: 300, fogFar: 1500,
    lit: 0.3, facade: '#3c4660', facadeLight: 0.55, glassSky: 0.55,
    hemiSky: '#b0a8d8', hemiGround: '#4a3a40', hemiIntensity: 0.9,
    light: '#fff1e0', lightIntensity: 2.7,
    accent: '#ff7a3a', accent2: '#3ab8ff', rain: 0, wet: 0.15, traffic: 0.8,
  },
  night: {
    id: 'night', label: 'Night',
    moon: { elevation: 32, azimuth: 24 }, moonColor: '#9fb6ff', moonDisc: '#f4f1e6', moonSize: 0.99985,
    skyTop: '#03060f', skyHorizon: '#1c2346', glow: '#d0884e', glowStrength: 0.5, stars: 1,
    cloudLit: '#5a5f86', cloudShade: '#0c1020', cloudCover: 0.3,
    fogNear: 320, fogFar: 1600,
    lit: 0.38, facade: '#1a2032', facadeLight: 0.35, glassSky: 0.3,
    hemiSky: '#6c7fb8', hemiGround: '#3a2c2a', hemiIntensity: 0.75,
    light: '#f1f4ff', lightIntensity: 3.1,
    accent: '#3a8bff', accent2: '#ff3a8a', rain: 0, wet: 0.1, traffic: 1,
  },
  rain: {
    id: 'rain', label: 'Rainy night',
    moon: { elevation: 40, azimuth: -10 }, moonColor: '#7f8aa8', moonDisc: '#9aa2b8', moonSize: 1.1,
    skyTop: '#0a0d16', skyHorizon: '#3a3040', glow: '#e0905a', glowStrength: 0.75, stars: 0,
    cloudLit: '#7a5a52', cloudShade: '#14141e', cloudCover: 0.86,
    fogNear: 160, fogFar: 1000,
    lit: 0.34, facade: '#1c2030', facadeLight: 0.3, glassSky: 0.25,
    hemiSky: '#6a6f8c', hemiGround: '#40302a', hemiIntensity: 0.7,
    light: '#e8eeff', lightIntensity: 2.9,
    accent: '#ff2a6a', accent2: '#2affd0', rain: 1, wet: 1, traffic: 0.9,
  },
};

/** Look that matches a workout: Warm-up = dusk, Cardio Boxing = night, Knockout HIIT = rainy night. */
export function rooftopPresetForWorkout(workoutId) {
  return { warmup: 'dusk', cardio: 'night', hiit: 'rain' }[workoutId] || 'night';
}

/** Rooftop look for a scenery setting ('rooftop-auto' follows the workout). Null if not a rooftop setting. */
export function resolveRooftop(setting, workoutId) {
  const m = /^rooftop-(auto|dusk|night|rain)$/.exec(setting || '');
  if (!m) return null;
  return m[1] === 'auto' ? rooftopPresetForWorkout(workoutId) : m[1];
}

// ------------------------------------------------------------------ billboard text
/**
 * What the LED billboards show for the current game state. Pure, so the texture is redrawn only when
 * the returned `key` changes.
 */
export function billboardContent({ rest = true, combo = 0, playing = false } = {}) {
  if (!playing) return { key: 'idle', title: 'QUESTBOX', sub: 'ROOFTOP FIGHT NIGHT', mode: 'idle' };
  if (rest) return { key: 'rest', title: 'BREATHE', sub: 'REST ROUND', mode: 'rest' };
  if (combo >= 5) {
    const tier = combo >= 30 ? 'x4' : combo >= 20 ? 'x3' : combo >= 10 ? 'x2' : '';
    return { key: `combo-${combo}`, title: `${combo} COMBO`, sub: tier ? `MULTIPLIER ${tier}` : 'KEEP IT UP', mode: 'combo' };
  }
  return { key: 'fight', title: 'FIGHT!', sub: 'HANDS UP \u2022 CHIN DOWN', mode: 'fight' };
}

/** Deterministic flicker / blink helper for aviation lights: on for 25% of each period. */
export function blinkOn(time, period = 1.5, phase = 0) {
  const p = ((time / period + phase) % 1 + 1) % 1;
  return p < 0.25;
}

/** Stable per-window random value (used by the tower shader too, kept here for tests and the CPU fallback). */
export function windowHash(seed, face, floor, bay) {
  return hash2(Math.floor(seed * 10007) * 31 + face * 7 + bay, floor * 13 + bay * 3);
}
