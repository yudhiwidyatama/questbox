// Tropical beach scenery (Bali / Lombok style): a teak deck on white sand, a shader sea with waves,
// foam and a sun glitter path, a sky with sun and drifting clouds, palm trees swaying in the wind,
// lava rocks, jukung outrigger boats, a bale hut, tiki torches, gulls and volcanic islands.
//
// Everything is generated in code (no downloaded assets). The scene is built for the Meta Quest 3 budget:
// about 15 draw calls, no real-time shadows (shadows are baked into the sand colours), Lambert lighting,
// and two cheap full-screen shaders (sky and sea).

import * as THREE from 'three';
import {
  SEA_LEVEL, SAND_TOP, BEACH_SLOPE, STEEPEN, FLAT, BAY_CURVE, ISLAND_RADIUS, SHORE_S,
  sandBase, sandHeight, shoreCoord, fbm, hash2, smoothstep, sunDirection, PRESETS, NEAR_PALMS, blocksView,
} from './beachmath.js';

const f = (x) => (Number.isInteger(x) ? `${x}.0` : String(x)); // JS number -> GLSL float literal

// Ground formula shared with beachmath.sandBase (constants are injected so both always match).
const SAND_BASE_GLSL = /* glsl */`
float sandBase(vec2 p) {
  float s = -p.y + ${f(BAY_CURVE)} * p.x * p.x;
  float h = ${f(SAND_TOP)};
  if (s > ${f(FLAT)}) { float d = s - ${f(FLAT)}; h -= ${f(BEACH_SLOPE)} * d + ${f(STEEPEN)} * d * d; }
  else if (s < -6.0) { h += min(1.6, 0.045 * (-s - 6.0)); }
  h = max(h, -14.0);
  float r = length(vec2(p.x, p.y - 40.0));
  float e = smoothstep(${f(ISLAND_RADIUS - 70)}, ${f(ISLAND_RADIUS)}, r);
  return mix(h, -6.0, e);
}`;

const SKY_GLSL = /* glsl */`
uniform vec3 uSkyTop;
uniform vec3 uSkyHorizon;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
vec3 skyColor(vec3 d) {
  float t = pow(clamp(d.y, 0.0, 1.0), 0.45);
  vec3 c = mix(uSkyHorizon, uSkyTop, t);
  float mu = max(dot(d, uSunDir), 0.0);
  c += uSunColor * (pow(mu, 8.0) * 0.35 + pow(mu, 3.0) * 0.28 * (1.0 - t));
  return c;
}`;

// ------------------------------------------------------------------------------------------ helpers
const col = (hex) => new THREE.Color(hex);
const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpS = new THREE.Vector3();
const tmpP = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/** Collects triangles (position, normal, vertex colour) from many parts into one geometry = one draw call. */
class GeoBuilder {
  constructor() { this.p = []; this.n = []; this.c = []; }

  /** Add a Three.js geometry transformed by `matrix`. `color` is a Color or (x, y, z) => Color in local space. */
  add(geo, matrix, color) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    const local = g.attributes.position.clone();
    if (matrix) g.applyMatrix4(matrix);
    const pos = g.attributes.position, nor = g.attributes.normal;
    for (let i = 0; i < pos.count; i++) {
      this.p.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      this.n.push(nor.getX(i), nor.getY(i), nor.getZ(i));
      const c = typeof color === 'function' ? color(local.getX(i), local.getY(i), local.getZ(i)) : color;
      this.c.push(c.r, c.g, c.b);
    }
    g.dispose();
    return this;
  }

  /** Add one triangle with per-vertex colours (normal = face normal). */
  tri(a, b, c, ca, cb = ca, cc = cb) {
    const e1 = tmpP.subVectors(b, a), e2 = tmpS.subVectors(c, a);
    const n = new THREE.Vector3().crossVectors(e1, e2).normalize();
    for (const [v, k] of [[a, ca], [b, cb], [c, cc]]) {
      this.p.push(v.x, v.y, v.z); this.n.push(n.x, n.y, n.z); this.c.push(k.r, k.g, k.b);
    }
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeBoundingSphere();
    return g;
  }
}

const compose = (x, y, z, ry = 0, s = 1, rx = 0, rz = 0) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')),
    typeof s === 'number' ? new THREE.Vector3(s, s, s) : s);

/** Seeded random generator (mulberry32). */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tileable cloud noise as a small data texture (sampled twice by the sky shader at different scales). */
function makeCloudTexture(size = 256, period = 8) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = fbm((x / size) * period, (y / size) * period, 5, period);
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = Math.round(Math.min(1, Math.max(0, (v - 0.2) / 0.6)) * 255);
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/** Teak wood grain drawn on a canvas (only in the browser). */
function makeWoodTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512; c.height = 64;
  const g = c.getContext('2d');
  if (!g) return null;
  const r = rng(7);
  g.fillStyle = '#b98454';
  g.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < 70; i++) {
    const y0 = r() * c.height;
    g.strokeStyle = `rgba(${70 + r() * 40},${40 + r() * 20},${20 + r() * 10},${0.15 + r() * 0.3})`;
    g.lineWidth = 0.6 + r() * 1.8;
    g.beginPath();
    for (let x = 0; x <= c.width; x += 16) {
      const y = y0 + Math.sin(x * 0.012 + i) * 2.5 + Math.sin(x * 0.041 + i * 3) * 1.2;
      if (x === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.stroke();
  }
  for (let k = 0; k < 3; k++) { // knots
    const x = 60 + r() * 390, y = 10 + r() * 44;
    for (let j = 6; j > 0; j--) {
      g.strokeStyle = `rgba(80,45,22,${0.12 + 0.06 * j})`;
      g.lineWidth = 1;
      g.beginPath(); g.ellipse(x, y, j * 3.2, j * 1.4, 0, 0, Math.PI * 2); g.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

// ------------------------------------------------------------------------------------------ Beach
export class Beach {
  /**
   * @param {{hemi: THREE.HemisphereLight, sun: THREE.DirectionalLight}} lights scene lights. Their colours follow the time of day.
   */
  constructor({ hemi, sun } = {}) {
    this.hemi = hemi;
    this.sun = sun;
    this.group = new THREE.Group();
    this.group.name = 'beach';
    this.fog = new THREE.Fog(0xff9558, 60, 700);
    this.background = new THREE.Color(0xff9558);
    this.uTime = { value: 0 };
    this.presetId = null;
    this.sunDir = new THREE.Vector3(0, 0.1, -1).normalize();

    this._buildSky();
    this._buildSea();
    this._buildSand();
    this._buildDeckAndProps();
    this._buildPalms();
    this._buildRocksAndBushes();
    this._buildBoats();
    this._buildIslands();
    this._buildBirds();
    this._buildFlames();
    this.setPreset('sunset');
  }

  // -------------------------------------------------------------------------------- sky
  _buildSky() {
    this.skyUniforms = {
      uSkyTop: { value: col('#2a3878') }, uSkyHorizon: { value: col('#ff9558') },
      uSunDir: { value: this.sunDir }, uSunColor: { value: col('#ffad66') }, uSunDisc: { value: col('#ffe3b0') },
      uCloudLit: { value: col('#ffffff') }, uCloudShade: { value: col('#888888') }, uCover: { value: 0.5 },
      uClouds: { value: makeCloudTexture() }, uTime: this.uTime,
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      vertexShader: /* glsl */`
        varying vec3 vDir;
        void main() {
          vDir = position;
          vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_Position = p.xyww; // always on the far plane
        }`,
      fragmentShader: /* glsl */`
        ${SKY_GLSL}
        uniform vec3 uSunDisc;
        uniform vec3 uCloudLit;
        uniform vec3 uCloudShade;
        uniform float uCover;
        uniform float uTime;
        uniform sampler2D uClouds;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          vec3 c = skyColor(d);
          float mu = max(dot(d, uSunDir), 0.0);
          c += uSunColor * pow(mu, 64.0) * 0.6;
          float disc = smoothstep(0.99955, 0.99978, mu);
          c = mix(c, uSunDisc * 1.5, disc);
          if (d.y > 0.0) {
            vec2 uv = d.xz / (d.y + 0.08) * 0.11 + vec2(uTime * 0.0015, uTime * 0.0006);
            float n = texture2D(uClouds, uv).r * 0.65 + texture2D(uClouds, uv * 2.9 + vec2(0.37, 0.71)).r * 0.35;
            float cover = smoothstep(1.0 - uCover, 1.0 - uCover + 0.28, n) * smoothstep(0.0, 0.09, d.y);
            vec3 cc = mix(uCloudShade, uCloudLit, smoothstep(0.35, 0.95, n));
            cc += uSunColor * pow(mu, 5.0) * 0.55; // bright rims around the sun
            c = mix(c, cc, cover * 0.92);
          }
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(500, 48, 24), mat);
    sky.frustumCulled = false;
    sky.renderOrder = -10;
    sky.name = 'sky';
    this.group.add(sky);
  }

  // -------------------------------------------------------------------------------- sea
  _buildSea() {
    // Polar grid: dense near the player, coarse toward the horizon (~17k vertices).
    const rings = 96, segs = 200, rMin = 4, rMax = 900;
    const pos = [];
    const idx = [];
    for (let i = 0; i <= rings; i++) {
      const r = rMin + (rMax - rMin) * Math.pow(i / rings, 2.4);
      for (let j = 0; j < segs; j++) {
        const a = (j / segs) * Math.PI * 2;
        pos.push(Math.cos(a) * r, 0, Math.sin(a) * r);
      }
    }
    for (let i = 0; i < rings; i++) {
      for (let j = 0; j < segs; j++) {
        const a = i * segs + j, b = i * segs + ((j + 1) % segs), c = a + segs, d = b + segs;
        idx.push(a, c, b, b, c, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeBoundingSphere();

    this.seaUniforms = {
      uTime: this.uTime,
      uSkyTop: this.skyUniforms.uSkyTop, uSkyHorizon: this.skyUniforms.uSkyHorizon,
      uSunDir: this.skyUniforms.uSunDir, uSunColor: this.skyUniforms.uSunColor,
      uDeep: { value: col('#1a2c5a') }, uShallow: { value: col('#3a7f8c') }, uSand: { value: col('#a08560') },
      uFoam: { value: col('#ffffff') }, uWaveAmp: { value: 1 }, uPulse: { value: 0 },
      uFogNear: { value: 60 }, uFogFar: { value: 700 }, uBodyLight: { value: 1 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.seaUniforms,
      vertexShader: /* glsl */`
        uniform float uTime;
        uniform float uWaveAmp;
        varying vec3 vWorld;
        varying vec3 vNormal;
        varying float vDepth;
        varying float vCrest;
        ${SAND_BASE_GLSL}
        // One travelling wave: returns (height, d/dx, d/dz).
        vec3 wave(vec2 p, vec2 dir, float len, float amp) {
          float k = 6.2831853 / len;
          float w = sqrt(9.8 * k);
          float ph = k * dot(dir, p) - w * uTime;
          return amp * vec3(sin(ph), k * dir.x * cos(ph), k * dir.y * cos(ph));
        }
        void main() {
          vec3 wp = (modelMatrix * vec4(position, 1.0)).xyz;
          vec2 p = wp.xz;
          float depth = ${f(SEA_LEVEL)} - sandBase(p);
          float r = length(p);
          float att = uWaveAmp * smoothstep(0.0, 3.0, depth) * (1.0 - smoothstep(200.0, 700.0, r));
          // waves roll toward the beach (+z)
          vec3 h = wave(p, normalize(vec2(0.15, 1.0)), 21.0, 0.16)
                 + wave(p, normalize(vec2(-0.45, 1.0)), 10.5, 0.075)
                 + wave(p, normalize(vec2(0.75, 0.65)), 5.7, 0.035)
                 + wave(p, normalize(vec2(-0.85, 0.35)), 3.3, 0.018);
          h *= att;
          // swash: the waterline creeps up and down the sand
          float swash = 0.07 * sin(uTime * 0.55 + p.x * 0.11) * (1.0 - smoothstep(0.0, 2.5, depth));
          wp.y = ${f(SEA_LEVEL)} + h.x + swash;
          vWorld = wp;
          vNormal = normalize(vec3(-h.y, 1.0, -h.z));
          vDepth = depth;
          vCrest = h.x / max(0.29 * att, 0.001);
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }`,
      fragmentShader: /* glsl */`
        ${SKY_GLSL}
        uniform float uTime;
        uniform vec3 uDeep;
        uniform vec3 uShallow;
        uniform vec3 uSand;
        uniform vec3 uFoam;
        uniform float uPulse;
        uniform float uFogNear;
        uniform float uFogFar;
        uniform float uBodyLight;
        varying vec3 vWorld;
        varying vec3 vNormal;
        varying float vDepth;
        varying float vCrest;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        void main() {
          vec3 toEye = cameraPosition - vWorld;
          float dist = length(toEye);
          vec3 V = toEye / dist;
          vec2 q = vWorld.xz;
          // small ripples (only close by, to avoid shimmer in the distance)
          float rf = 1.0 - smoothstep(12.0, 90.0, dist);
          vec2 rip = vec2(
            sin(q.x * 3.1 + q.y * 1.7 + uTime * 2.3) + 0.5 * sin(q.x * 5.3 - q.y * 4.1 - uTime * 3.1),
            sin(q.y * 2.9 - q.x * 1.3 + uTime * 2.0) + 0.5 * sin(q.y * 6.1 + q.x * 3.7 + uTime * 3.7));
          vec3 N = normalize(normalize(vNormal) + vec3(rip.x, 0.0, rip.y) * 0.05 * rf);
          float NdV = max(dot(N, V), 0.0);
          float F = 0.02 + 0.98 * pow(1.0 - NdV, 5.0);
          vec3 R = reflect(-V, N);
          R.y = abs(R.y);
          vec3 refl = skyColor(R);
          // water body: turquoise in the shallows, deep blue offshore
          float sunUp = clamp(uSunDir.y * 2.5 + 0.35, 0.35, 1.0);
          vec3 body = mix(uShallow, uDeep, smoothstep(0.15, 7.0, vDepth));
          body *= (0.55 + 0.45 * max(dot(N, uSunDir), 0.0)) * sunUp * uBodyLight;
          body += uShallow * 0.22 * clamp(vCrest, 0.0, 1.0) * sunUp; // light through the wave crests
          vec3 c = mix(body, refl, F);
          // sun reflection and glitter path
          float rs = max(dot(R, uSunDir), 0.0);
          c += uSunColor * (pow(rs, 900.0) * 6.0 + pow(rs, 90.0) * 0.45);
          float g = hash(mod(floor(q * 5.0), 1024.0) + mod(floor(uTime * 6.0), 97.0));
          float glit = step(0.975 - 0.025 * uPulse, g) * pow(rs, 22.0) * (1.0 - smoothstep(25.0, 260.0, dist));
          c += uSunColor * glit * (1.4 + 2.2 * uPulse);
          // thin water over the sand at the waterline
          c = mix(uSand, c, smoothstep(0.0, 0.45, vDepth));
          // foam: bands rolling up the beach plus white caps on high crests
          float shore = 1.0 - smoothstep(0.0, 0.9, vDepth);
          float wob = sin(q.x * 0.9 + sin(q.y * 1.3)) * 0.5 + 0.5;
          float bands = smoothstep(0.55, 1.0, sin(vDepth * 14.0 - uTime * 1.8 + wob * 2.0) * 0.5 + 0.5);
          float lace = hash(mod(floor(q * 9.0), 1024.0)) * 0.35 + 0.65;
          float foam = shore * (0.3 + 0.7 * bands) * lace;
          foam += smoothstep(0.8, 1.0, vCrest) * 0.35 * (1.0 - smoothstep(30.0, 160.0, dist));
          c = mix(c, uFoam * (0.5 + 0.5 * sunUp), clamp(foam, 0.0, 1.0) * 0.85);
          // haze toward the horizon (same colour as the sky at the horizon, so there is no seam)
          vec3 hd = vec3(-V.x, 0.0, -V.z);
          hd /= max(length(hd), 1e-4);
          c = mix(c, skyColor(hd), smoothstep(uFogNear, uFogFar, dist));
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
      fog: false,
    });
    const sea = new THREE.Mesh(g, mat);
    sea.frustumCulled = false;
    sea.name = 'sea';
    this.group.add(sea);
  }

  // -------------------------------------------------------------------------------- sand
  _buildSand() {
    const nx = 180, nz = 150;
    const xs = [], zs = [];
    for (let i = 0; i <= nx; i++) {
      const u = (i / nx) * 2 - 1, a = Math.abs(u);
      xs.push(Math.sign(u) * (0.35 * a + 0.65 * Math.pow(a, 2.2)) * 240);
    }
    for (let j = 0; j <= nz; j++) {
      const v = (j / nz) * 2 - 1, a = Math.abs(v);
      zs.push(v < 0 ? -(0.5 * a + 0.5 * a * a) * 28 : (0.3 * a + 0.7 * Math.pow(a, 2.2)) * 260);
    }
    const pos = new Float32Array((nx + 1) * (nz + 1) * 3);
    const base = new Float32Array((nx + 1) * (nz + 1) * 3); // unshaded colours
    const dry = col('#f0dfb8'), dry2 = col('#e2c99c'), wet = col('#b49a74'), under = col('#9c8562');
    const grass = col('#6f8f3e'), grass2 = col('#4b6a2b');
    const c = new THREE.Color();
    let k = 0;
    for (let j = 0; j <= nz; j++) {
      for (let i = 0; i <= nx; i++, k++) {
        const x = xs[i], z = zs[j];
        const y = sandHeight(x, z);
        pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
        const s = shoreCoord(x, z);
        const n = fbm(x * 0.15, z * 0.15, 3);
        c.copy(dry).lerp(dry2, smoothstep(0.35, 0.75, n));
        c.multiplyScalar(0.94 + 0.12 * hash2(Math.round(x * 7), Math.round(z * 7))); // grain speckle
        const h = sandBase(x, z);
        c.lerp(wet, smoothstep(SEA_LEVEL + 0.35, SEA_LEVEL + 0.05, h));
        c.lerp(under, smoothstep(SEA_LEVEL - 0.05, SEA_LEVEL - 0.6, h));
        const veg = smoothstep(-20, -30, s) * smoothstep(0.35, 0.6, fbm(x * 0.06 + 7, z * 0.06, 3) + smoothstep(-25, -45, s) * 0.4);
        c.lerp(grass, veg).lerp(grass2, veg * smoothstep(0.5, 0.8, n));
        base[k * 3] = c.r; base[k * 3 + 1] = c.g; base[k * 3 + 2] = c.b;
      }
    }
    const idx = [];
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const a = j * (nx + 1) + i, b = a + 1, cc = a + nx + 1, d = cc + 1;
        idx.push(a, cc, b, b, cc, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(base), 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    this.sandBaseColors = base;
    this.sandGeo = g;
    const sand = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }));
    sand.name = 'sand';
    this.group.add(sand);
  }

  /** Bake soft shadows of the deck, hut and palms into the sand colours for the current sun direction. */
  _shadeSand() {
    const g = this.sandGeo;
    const pos = g.attributes.position.array, out = g.attributes.color.array, base = this.sandBaseColors;
    const sd = this.sunDir;
    const elev = Math.asin(Math.min(1, Math.max(-1, sd.y)));
    const strength = 0.2 + 0.32 * smoothstep(0.05, 0.5, elev); // softer shadows when the sun is low
    const reach = Math.min(18, 1 / Math.max(Math.tan(elev), 0.06)); // horizontal shadow length per metre of height
    const hx = -sd.x, hz = -sd.z, hl = Math.hypot(hx, hz) || 1;
    const dx = hx / hl, dz = hz / hl; // direction shadows point to
    const casters = this.shadowCasters;
    for (let k = 0; k < pos.length / 3; k++) {
      const x = pos[k * 3], y = pos[k * 3 + 1], z = pos[k * 3 + 2];
      let shade = 0;
      for (const cst of casters) {
        // project the vertex back toward the sun onto the caster's height
        const along = (cst.h - y) * reach;
        const px = x - dx * along - cst.x, pz = z - dz * along - cst.z;
        if (cst.box) {
          const ox = Math.max(0, Math.abs(px) - cst.hx), oz = Math.max(0, Math.abs(pz) - cst.hz);
          shade = Math.max(shade, 1 - smoothstep(0, 0.35, Math.hypot(ox, oz)));
        } else {
          // crown shadow, stretched along the shadow direction when the sun is low
          const a = px * dx + pz * dz, bOff = px * dz - pz * dx;
          const d = Math.hypot(bOff, a / (1 + Math.min(reach, 6) * 0.5));
          shade = Math.max(shade, (1 - smoothstep(cst.r * 0.45, cst.r, d)) * 0.85);
          if (cst.hut) continue;
          // trunk: the line from the base to the crown shadow
          const tx = x - cst.bx, tz = z - cst.bz;
          const t = tx * dx + tz * dz;
          if (t > 0 && t < (cst.h - y) * reach) {
            const off = Math.abs(tx * dz - tz * dx);
            shade = Math.max(shade, (1 - smoothstep(0.12, 0.3, off)) * 0.7);
          }
        }
      }
      const m = 1 - strength * shade;
      out[k * 3] = base[k * 3] * m; out[k * 3 + 1] = base[k * 3 + 1] * m; out[k * 3 + 2] = base[k * 3 + 2] * m;
    }
    g.attributes.color.needsUpdate = true;
  }

  // -------------------------------------------------------------------------------- deck, hut, torches, lanes
  _buildDeckAndProps() {
    // The deck spans x = ±2.2 and z = -3.8 … +2.2, so the shadow-boxing coach (3 m ahead) stands on it too.
    const len = 4.4, front = -3.8, back = 2.2, depth = back - front, zc = (front + back) / 2;
    this.shadowCasters = [{ x: 0, z: zc, h: 0, box: true, hx: len / 2 + 0.05, hz: depth / 2 + 0.05 }];
    // Planks: one instanced box, teak texture with a per-plank offset so the grain never repeats visibly.
    const plankW = 0.14, gap = 0.012, n = Math.floor(depth / (plankW + gap));
    const wood = makeWoodTexture();
    const plankMat = new THREE.MeshLambertMaterial({ color: 0xffffff, map: wood });
    plankMat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
        #if defined(USE_MAP) && defined(USE_INSTANCING)
          vMapUv.x += fract(float(gl_InstanceID) * 0.618034);
        #endif`);
    };
    plankMat.customProgramCacheKey = () => 'questbox-plank';
    const planks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), plankMat, n);
    const r = rng(11);
    const pc = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const z = front + (plankW + gap) * (i + 0.5) + gap / 2;
      tmpM.compose(tmpP.set(0, -0.02, z), tmpQ.identity(), tmpS.set(len, 0.04, plankW));
      planks.setMatrixAt(i, tmpM);
      pc.setHSL(0.07 + r() * 0.02, 0.3 + r() * 0.15, 0.8 + r() * 0.15);
      if (!wood) pc.multiply(col('#b98454'));
      planks.setColorAt(i, pc);
    }
    planks.name = 'deck-planks';
    this.group.add(planks);

    const b = new GeoBuilder();
    const box = new THREE.BoxGeometry(1, 1, 1);
    const darkWood = col('#5e3b22'), midWood = col('#7a4e2c');
    const H = len / 2 + 0.02, zF = front - 0.02, zB = back + 0.02;
    // fascia boards and posts
    for (const [x, z, sx, sz] of [[0, zF, len + 0.1, 0.05], [0, zB, len + 0.1, 0.05], [-H, zc, 0.05, depth + 0.1], [H, zc, 0.05, depth + 0.1]]) {
      b.add(box, compose(x, -0.2, z, 0, new THREE.Vector3(sx, 0.32, sz)), midWood);
    }
    for (const x of [-H, 0, H]) for (const z of [zF, zc, zB]) {
      if (x === 0 && z === zc) continue;
      b.add(box, compose(x, -0.5, z, 0, new THREE.Vector3(0.12, 0.7, 0.12)), darkWood);
    }
    // back step
    b.add(box, compose(0, -0.19, zB + 0.3, 0, new THREE.Vector3(1.4, 0.05, 0.5)), midWood);
    b.add(box, compose(0, -0.28, zB + 0.3, 0, new THREE.Vector3(1.3, 0.16, 0.45)), darkWood);

    // tiki torches on the deck corners (bamboo poles with node rings)
    const bamboo = col('#c9a35c'), node = col('#8a6a36'), cup = col('#3a2a1c');
    this.torchTops = [];
    for (const [x, z] of [[-2.0, front + 0.2], [2.0, front + 0.2], [-2.0, back - 0.2], [2.0, back - 0.2]]) {
      b.add(new THREE.CylinderGeometry(0.032, 0.04, 1.8, 8, 30), compose(x, 0.9, z), (lx, ly) => {
        const k = (ly + 0.9) / 0.3;
        return Math.abs(k - Math.round(k)) < 0.05 ? node : bamboo;
      });
      b.add(new THREE.CylinderGeometry(0.085, 0.055, 0.2, 10), compose(x, 1.88, z), cup);
      this.torchTops.push(new THREE.Vector3(x, 1.98, z));
    }

    // Balinese bale: a raised open hut with a thatched pyramid roof (back-left of the deck)
    const bx = -11, bz = 7.5, by = sandHeight(bx, bz), rot = 0.35;
    const baleM = compose(bx, by, bz, rot);
    const thatch = col('#a07a45'), thatch2 = col('#7c5a30'), post = col('#4a2e1a'), floor = col('#8f6338');
    const addLocal = (geo, m, c) => b.add(geo, baleM.clone().multiply(m), c);
    for (const [x, z] of [[-1.5, -1.5], [1.5, -1.5], [-1.5, 1.5], [1.5, 1.5]]) {
      addLocal(new THREE.CylinderGeometry(0.08, 0.09, 2.6, 8), compose(x, 1.3, z), post);
    }
    addLocal(box, compose(0, 0.55, 0, 0, new THREE.Vector3(3.3, 0.12, 3.3)), floor);
    addLocal(new THREE.ConeGeometry(2.9, 1.9, 4, 5), compose(0, 3.4, 0, Math.PI / 4),
      (lx, ly) => (Math.abs(Math.sin(ly * 14)) > 0.75 ? thatch2 : thatch));
    addLocal(new THREE.ConeGeometry(0.14, 0.5, 6), compose(0, 4.5, 0), thatch2);
    this.shadowCasters.push({ x: bx, z: bz, h: by + 3.2, r: 2.9, bx, bz, hut: true });

    const props = new THREE.Mesh(b.build(), new THREE.MeshLambertMaterial({ vertexColors: true }));
    props.name = 'deck-props';
    this.group.add(props);

    // inlaid lane lights on the deck (pulse with the beat), in place of the gym's neon lanes
    const lb = new GeoBuilder();
    const white = new THREE.Color(1, 1, 1);
    const laneLen = -0.4 - (front + 0.08);
    for (const x of [-0.9, 0.9]) lb.add(box, compose(x, 0.0015, -0.4 - laneLen / 2, 0, new THREE.Vector3(0.03, 0.004, laneLen)), white);
    this.laneMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    const lanes = new THREE.Mesh(lb.build(), this.laneMat);
    lanes.name = 'deck-lanes';
    this.group.add(lanes);
  }

  // -------------------------------------------------------------------------------- palms
  _palmTrunk() {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.12, 2.0, 0), new THREE.Vector3(0.65, 4.2, 0),
      new THREE.Vector3(1.5, 6.2, 0), new THREE.Vector3(2.3, 7.4, 0)]);
    const segs = 84, rad = 9;
    const pos = [], nor = [], colr = [], idx = [];
    const light = col('#9b8670'), dark = col('#5f5142'), top = col('#6c6a3e');
    const c = new THREE.Color();
    const zAxis = new THREE.Vector3(0, 0, 1);
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const p = curve.getPointAt(t);
      const tan = curve.getTangentAt(t);
      const nrm = new THREE.Vector3().crossVectors(zAxis, tan).normalize();
      const ring = (t * 30) % 1;
      const r = (0.13 + 0.05 * (1 - t) + 0.16 * Math.exp(-t * 14)) * (ring < 0.25 ? 1.05 : 1);
      c.copy(light).lerp(dark, ring < 0.25 ? 0.8 : 0.15 * ring).lerp(top, smoothstep(0.85, 1, t));
      for (let j = 0; j <= rad; j++) {
        const a = (j / rad) * Math.PI * 2;
        const d = nrm.clone().multiplyScalar(Math.cos(a)).addScaledVector(zAxis, Math.sin(a));
        pos.push(p.x + d.x * r, p.y + d.y * r, p.z + d.z * r);
        nor.push(d.x, d.y, d.z);
        colr.push(c.r, c.g, c.b);
      }
    }
    for (let i = 0; i < segs; i++) {
      for (let j = 0; j < rad; j++) {
        const a = i * (rad + 1) + j, b2 = a + 1, cc = a + rad + 1, d = cc + 1;
        idx.push(a, b2, cc, b2, d, cc);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
    g.setIndex(idx);
    g.computeBoundingSphere();
    return { geometry: g, top: curve.getPointAt(1) };
  }

  _palmCrown() {
    const b = new GeoBuilder();
    const r = rng(3);
    const base = col('#2d5a1f'), tip = col('#7aa63e'), dead = col('#9a7f45'), deadTip = col('#c4a868');
    const rib = col('#a9a35a');
    const fronds = 13;
    const v = (x, y, z) => new THREE.Vector3(x, y, z);
    for (let i = 0; i < fronds; i++) {
      const isDead = i % 6 === 5;
      const az = (i / fronds) * Math.PI * 2 + (r() - 0.5) * 0.4;
      const e0 = isDead ? -0.6 : 0.15 + r() * 0.65;
      const L = (isDead ? 2.8 : 3.1) + r() * 1.1;
      const droop = isDead ? 1.4 : 0.55 + r() * 0.3;
      const h = v(Math.cos(az), 0, Math.sin(az));
      const side = v(-Math.sin(az), 0, Math.cos(az));
      const mid = (t) => h.clone().multiplyScalar(L * Math.cos(e0) * t * (1 - 0.12 * t))
        .add(v(0, L * (Math.sin(e0) * t - droop * 0.6 * t * t), 0));
      const cBase = isDead ? dead : base, cTip = isDead ? deadTip : tip;
      const steps = 26, t0 = 0.08;
      const dt = (1 - t0) / steps;
      for (let s = 0; s < steps; s++) {
        const t = t0 + s * dt;
        const a = mid(t), bb = mid(t + dt * 0.9), m2 = mid(Math.min(1, t + dt * 1.8));
        const w = (0.08 + 0.62 * Math.pow(Math.sin(Math.PI * Math.min(t * 1.1, 1)), 0.6)) * (L / 3.6);
        for (const sg of [-1, 1]) {
          const tipP = m2.clone().addScaledVector(side, sg * w).add(v(0, -0.38 * w - 0.06, 0)).addScaledVector(h, 0.1);
          const ct = cBase.clone().lerp(cTip, 0.4 + 0.6 * t);
          b.tri(a, bb, tipP, cBase.clone().lerp(cTip, t * 0.5), cBase.clone().lerp(cTip, t * 0.5), ct);
        }
        // midrib
        const ra = mid(t), rb = mid(t + dt);
        b.tri(ra, rb, rb.clone().add(v(0, -0.035, 0)), rib);
        b.tri(ra, rb.clone().add(v(0, -0.035, 0)), ra.clone().add(v(0, -0.035, 0)), rib);
      }
    }
    // crown base and coconuts
    b.add(new THREE.ConeGeometry(0.22, 0.6, 8), compose(0, -0.15, 0, 0, 1, Math.PI), col('#6a5a3a'));
    const nut = new THREE.SphereGeometry(0.12, 8, 6);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + r();
      b.add(nut, compose(Math.cos(a) * 0.2, -0.32 - r() * 0.12, Math.sin(a) * 0.2), i % 3 ? col('#5d6b26') : col('#6a4a22'));
    }
    return b.build();
  }

  _buildPalms() {
    const trunk = this._palmTrunk();
    const crownGeo = this._palmCrown();
    const r = rng(42);
    const spots = NEAR_PALMS.map(([x, z]) => ({ x, z, s: 0.8 + r() * 0.4 }));
    // a tree line along the back of the beach and around the bay
    let tries = 0;
    while (spots.length < 64 && tries++ < 2000) {
      const x = (r() - 0.5) * 220, z = 18 + r() * 70 + BAY_CURVE * x * x;
      const s = shoreCoord(x, z);
      if (s > -18 || sandBase(x, z) < SEA_LEVEL + 0.4 || blocksView(x, z)) continue;
      if (spots.some((p) => Math.hypot(p.x - x, p.z - z) < 4)) continue;
      spots.push({ x, z, s: 0.85 + r() * 0.5 });
    }
    const n = spots.length;
    const phase = new Float32Array(n);
    const trunkMesh = new THREE.InstancedMesh(trunk.geometry, this._swayMaterial(false), n);
    const crownMesh = new THREE.InstancedMesh(crownGeo, this._swayMaterial(true), n);
    const m = new THREE.Matrix4(), top = new THREE.Matrix4().makeTranslation(trunk.top.x, trunk.top.y, trunk.top.z);
    spots.forEach((p, i) => {
      const y = sandHeight(p.x, p.z) - 0.05;
      // lean roughly toward the sea (local +x is the lean direction), with some variety
      // Rotating by PI/2 about Y turns local +x toward -z (the sea); lean a little outward, away from the view.
      const outward = p.x < 0 ? 0.5 : -0.5;
      let ry = Math.PI / 2 + outward + (r() - 0.5) * 1.2;
      m.compose(tmpP.set(p.x, y, p.z), tmpQ.setFromAxisAngle(UP, ry), tmpS.setScalar(p.s));
      let cm = m.clone().multiply(top);
      const crownPos = new THREE.Vector3().setFromMatrixPosition(cm);
      if (blocksView(crownPos.x, crownPos.z)) { // never let a crown hang into the view of the targets
        ry = Math.PI / 2 + outward * 2.2;
        m.compose(tmpP.set(p.x, y, p.z), tmpQ.setFromAxisAngle(UP, ry), tmpS.setScalar(p.s));
        cm = m.clone().multiply(top);
      }
      trunkMesh.setMatrixAt(i, m);
      crownMesh.setMatrixAt(i, cm);
      phase[i] = r() * Math.PI * 2;
      if (i < NEAR_PALMS.length) {
        const cp = new THREE.Vector3().setFromMatrixPosition(cm);
        this.shadowCasters.push({ x: cp.x, z: cp.z, h: cp.y, r: 3.6 * p.s, bx: p.x, bz: p.z });
      }
    });
    trunk.geometry.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phase, 1));
    crownGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phase, 1));
    trunkMesh.computeBoundingSphere();
    crownMesh.computeBoundingSphere();
    trunkMesh.name = 'palm-trunks';
    crownMesh.name = 'palm-crowns';
    this.group.add(trunkMesh, crownMesh);
  }

  /** Lambert material that sways in the wind (trunk bends, crown follows and the leaves flutter). */
  _swayMaterial(crown) {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: crown ? THREE.DoubleSide : THREE.FrontSide });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.uTime;
      sh.vertexShader = `attribute float aPhase;\nuniform float uTime;\n${sh.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
        float swayA = sin(uTime * 0.8 + aPhase) * 0.12 + sin(uTime * 1.9 + aPhase * 2.0) * 0.03;
        float swayB = sin(uTime * 0.6 + aPhase * 1.7) * 0.07;
        ${crown ? `
        float rr = length(position.xz);
        transformed.x += swayA;
        transformed.z += swayB;
        transformed.y += sin(uTime * 2.4 + aPhase + rr * 1.7 + position.x * 1.3 + position.z * 1.7) * 0.045 * rr;
        ` : `
        float bend = pow(max(position.y, 0.0) / 7.4, 2.0);
        transformed.x += swayA * bend;
        transformed.z += swayB * bend;
        `}`);
    };
    mat.customProgramCacheKey = () => (crown ? 'questbox-palm-crown' : 'questbox-palm-trunk');
    return mat;
  }

  // -------------------------------------------------------------------------------- rocks & bushes
  _buildRocksAndBushes() {
    const r = rng(9);
    // black lava rocks at the waterline on both sides of the bay
    const rockGeo = new THREE.IcosahedronGeometry(1, 2);
    const p = rockGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      tmpP.fromBufferAttribute(p, i);
      const k = 0.75 + 0.5 * fbm(tmpP.x * 1.3 + 5, tmpP.y * 1.3 + tmpP.z * 0.7, 3);
      tmpP.multiplyScalar(k);
      tmpP.y *= 0.65;
      p.setXYZ(i, tmpP.x, tmpP.y, tmpP.z);
    }
    rockGeo.computeVertexNormals();
    const rocks = [];
    while (rocks.length < 30) {
      const x = (r() < 0.5 ? -1 : 1) * (7 + r() * 45);
      const s = SHORE_S - 2.5 + r() * 5;
      const z = -(s - BAY_CURVE * x * x);
      if (blocksView(x, z)) continue;
      rocks.push([x, z, 0.3 + Math.pow(r(), 2) * 1.3]);
    }
    const rockMesh = new THREE.InstancedMesh(rockGeo, new THREE.MeshLambertMaterial({ flatShading: true }), rocks.length);
    const rc = new THREE.Color();
    rocks.forEach(([x, z, s], i) => {
      tmpM.compose(tmpP.set(x, sandHeight(x, z) - s * 0.25, z), tmpQ.setFromEuler(new THREE.Euler(r() * 0.4, r() * 6.3, r() * 0.4)),
        tmpS.set(s * (0.9 + r() * 0.6), s, s * (0.9 + r() * 0.5)));
      rockMesh.setMatrixAt(i, tmpM);
      rc.set('#3d3a37').multiplyScalar(0.8 + r() * 0.5);
      rockMesh.setColorAt(i, rc);
    });
    rockMesh.computeBoundingSphere();
    rockMesh.name = 'rocks';

    // tropical shrubs (pandan / sea grape) along the vegetation line
    const bushGeo = new THREE.IcosahedronGeometry(1, 1);
    const bushes = [];
    let tries = 0;
    while (bushes.length < 90 && tries++ < 3000) {
      const x = (r() - 0.5) * 200, z = 12 + r() * 60 + BAY_CURVE * x * x;
      if (shoreCoord(x, z) > -12 || blocksView(x, z) || sandBase(x, z) < SEA_LEVEL + 0.3) continue;
      if (Math.hypot(x + 11, z - 7.5) < 4) continue; // keep the hut clear
      bushes.push([x, z, 0.6 + r() * 1.2]);
    }
    const bushMesh = new THREE.InstancedMesh(bushGeo, new THREE.MeshLambertMaterial({ flatShading: true }), bushes.length);
    bushes.forEach(([x, z, s], i) => {
      tmpM.compose(tmpP.set(x, sandHeight(x, z) + s * 0.25, z), tmpQ.setFromAxisAngle(UP, r() * 6.3), tmpS.set(s * 1.4, s * 0.8, s * 1.3));
      bushMesh.setMatrixAt(i, tmpM);
      rc.setHSL(0.22 + r() * 0.08, 0.45 + r() * 0.2, 0.2 + r() * 0.12);
      bushMesh.setColorAt(i, rc);
    });
    bushMesh.computeBoundingSphere();
    bushMesh.name = 'bushes';
    this.group.add(rockMesh, bushMesh);
  }

  // -------------------------------------------------------------------------------- jukung boats
  _buildBoats() {
    const b = new GeoBuilder();
    const white = col('#f1eee6'), stripe = col('#2c6ed4'), red = col('#d23a2a'), yellow = col('#f2c230'), bamboo = col('#c9a35c'), deckC = col('#8f6338');
    b.add(new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), compose(0, 0, 0, 0, new THREE.Vector3(0.36, 0.45, 3.1)),
      (x, y) => (y > -0.18 ? stripe : y < -0.8 ? red : white));
    b.add(new THREE.CircleGeometry(1, 16), compose(0, -0.02, 0, 0, new THREE.Vector3(0.36, 3.1, 1), -Math.PI / 2), deckC);
    // upturned "swordfish" bow and stern
    b.add(new THREE.ConeGeometry(0.09, 1.3, 6), compose(0, 0.32, -3.15, 0, 1, -1.0), red);
    b.add(new THREE.ConeGeometry(0.08, 0.9, 6), compose(0, 0.22, 3.05, 0, 1, 1.1), stripe);
    // outriggers and cross arms
    for (const x of [-1.7, 1.7]) b.add(new THREE.CylinderGeometry(0.06, 0.06, 5.0, 6), compose(x, -0.12, 0, 0, 1, Math.PI / 2), bamboo);
    for (const z of [-1.0, 1.0]) b.add(new THREE.CylinderGeometry(0.035, 0.035, 3.6, 5), compose(0, 0.25, z, 0, 1, 0, Math.PI / 2), bamboo);
    // mast and a striped triangular sail
    b.add(new THREE.CylinderGeometry(0.04, 0.045, 3.4, 6), compose(0, 1.7, 0.4), bamboo);
    const A = new THREE.Vector3(0, 3.3, 0.45), B = new THREE.Vector3(0, 0.55, 0.5), C = new THREE.Vector3(0.05, 0.75, -2.3);
    const cols = [red, yellow, white, red, yellow];
    for (let i = 0; i < 5; i++) {
      const p0 = B.clone().lerp(C, i / 5), p1 = B.clone().lerp(C, (i + 1) / 5);
      b.tri(A, p0, p1, cols[i]);
    }
    this.boats = [
      { x: -9.2, z: -8.6, ry: 0.4, beached: true },
      { x: -12.6, z: -6.4, ry: 0.15, beached: true },
      { x: 17, z: -46, ry: 1.25 },
      { x: -48, z: -120, ry: -0.6 },
      { x: 85, z: -205, ry: 0.9 },
    ];
    const mesh = new THREE.InstancedMesh(b.build(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), this.boats.length);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.name = 'jukung-boats';
    this.boatMesh = mesh;
    this._updateBoats(0);
    this.group.add(mesh);
  }

  _updateBoats(t) {
    this.boats.forEach((bt, i) => {
      let y, rx = 0, rz = 0;
      if (bt.beached) {
        y = sandHeight(bt.x, bt.z) + 0.3;
        rz = 0.06;
      } else {
        y = SEA_LEVEL + 0.12 + Math.sin(t * 1.1 + i) * 0.12;
        rx = Math.sin(t * 0.9 + i * 2) * 0.05;
        rz = Math.sin(t * 1.3 + i) * 0.07;
      }
      tmpM.compose(tmpP.set(bt.x, y, bt.z), tmpQ.setFromEuler(new THREE.Euler(rx, bt.ry, rz, 'YXZ')), tmpS.setScalar(1));
      this.boatMesh.setMatrixAt(i, tmpM);
    });
    this.boatMesh.instanceMatrix.needsUpdate = true;
  }

  // -------------------------------------------------------------------------------- distant islands
  _buildIslands() {
    const b = new GeoBuilder();
    const green = col('#3f6a3a'), rock = col('#6b6258'), dkGreen = col('#2f5530');
    // a volcano on the horizon (think Mount Agung seen from the coast)
    const volcano = new THREE.ConeGeometry(250, 130, 64, 8, true);
    const vp = volcano.attributes.position;
    for (let i = 0; i < vp.count; i++) {
      const x = vp.getX(i), y = vp.getY(i), z = vp.getZ(i);
      const t = (y + 65) / 130; // 0 at the base, 1 at the top
      const crater = t > 0.94 ? -10 * (t - 0.94) / 0.06 : 0;
      const n = (fbm(x * 0.02 + 3, z * 0.02, 3) - 0.5) * 30 * (1 - t);
      const ridge = Math.sin(Math.atan2(z, x) * 9) * 6 * (1 - t) * t;
      const k = 1 + (n + ridge) / 250;
      vp.setXYZ(i, x * k, y + crater - 0.25 * (1 - t) * (1 - t) * 40, z * k);
    }
    volcano.computeVertexNormals();
    b.add(volcano, compose(-160, SEA_LEVEL + 60, -440), (x, y) => (y > 25 ? rock : y > 0 ? green.clone().lerp(rock, (y) / 25) : green));
    const isle = new THREE.SphereGeometry(1, 32, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    b.add(isle, compose(240, SEA_LEVEL - 1, -390, 0.3, new THREE.Vector3(120, 24, 70)), dkGreen);
    b.add(isle, compose(70, SEA_LEVEL - 1, -560, -0.2, new THREE.Vector3(85, 14, 40)), green);
    b.add(isle, compose(-330, SEA_LEVEL - 1, -300, 0.8, new THREE.Vector3(70, 18, 50)), dkGreen);
    const mesh = new THREE.Mesh(b.build(), new THREE.MeshLambertMaterial({ vertexColors: true }));
    mesh.name = 'islands';
    this.group.add(mesh);
  }

  // -------------------------------------------------------------------------------- gulls
  _buildBirds() {
    const r = rng(5);
    this.birds = Array.from({ length: 8 }, (_, i) => ({
      cx: (r() - 0.5) * 80, cz: -40 - r() * 60, y: 14 + r() * 18, R: 18 + r() * 25,
      w: (0.12 + r() * 0.1) * (i % 2 ? 1 : -1), ph: r() * 6.3, flap: 2.6 + r() * 1.2,
    }));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.birds.length * 2 * 3 * 3), 3));
    g.attributes.position.setUsage(THREE.DynamicDrawUsage);
    this.birdGeo = g;
    const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x2b2522, side: THREE.DoubleSide }));
    mesh.frustumCulled = false;
    mesh.name = 'gulls';
    this.group.add(mesh);
    this._updateBirds(0);
  }

  _updateBirds(t) {
    const a = this.birdGeo.attributes.position.array;
    let k = 0;
    const put = (x, y, z) => { a[k++] = x; a[k++] = y; a[k++] = z; };
    for (const b of this.birds) {
      const ang = b.ph + t * b.w;
      const x = b.cx + Math.cos(ang) * b.R, z = b.cz + Math.sin(ang) * b.R, y = b.y + Math.sin(t * 0.4 + b.ph) * 1.5;
      const s = Math.sign(b.w);
      const fx = -Math.sin(ang) * s, fz = Math.cos(ang) * s; // flying direction
      const rx = -fz, rz = fx; // right wing direction
      const gliding = Math.sin(t * 0.35 + b.ph) > 0.1;
      const flap = gliding ? 0.15 : Math.sin(t * b.flap * Math.PI * 2 + b.ph) * 0.5;
      const span = 0.75;
      const nose = [x + fx * 0.3, y, z + fz * 0.3], back = [x - fx * 0.15, y, z - fz * 0.15];
      for (const sg of [-1, 1]) {
        put(...nose); put(...back);
        put(x + rx * span * sg - fx * 0.2, y + flap * span, z + rz * span * sg - fz * 0.2);
      }
    }
    this.birdGeo.attributes.position.needsUpdate = true;
  }

  // -------------------------------------------------------------------------------- torch flames
  _buildFlames() {
    const pos = [], uv = [], seed = [], kind = [];
    const quad = (cx, cy, cz, w, h, ang, s, kd) => {
      const dx = Math.cos(ang) * w / 2, dz = Math.sin(ang) * w / 2;
      const v = [[-1, 0, 0, 0], [1, 0, 1, 0], [1, 1, 1, 1], [-1, 0, 0, 0], [1, 1, 1, 1], [-1, 1, 0, 1]];
      for (const [sx, sy, u, vv] of v) {
        pos.push(cx + dx * sx, cy + (sy - (kd ? 0.5 : 0)) * h, cz + dz * sx);
        uv.push(u, vv); seed.push(s); kind.push(kd);
      }
    };
    this.torchTops.forEach((p, i) => {
      for (const ang of [0, Math.PI / 2]) quad(p.x, p.y, p.z, 0.22, 0.5, ang, i * 1.7, 0);
      for (const ang of [0, Math.PI / 2]) quad(p.x, p.y + 0.15, p.z, 1.1, 1.1, ang, i * 1.7, 1);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 1));
    g.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 1));
    g.computeBoundingSphere();
    this.flameUniforms = { uTime: this.uTime, uIntensity: { value: 1 }, uHeight: { value: 1 } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.flameUniforms,
      vertexShader: /* glsl */`
        attribute float aSeed;
        attribute float aKind;
        uniform float uTime;
        uniform float uHeight;
        varying vec2 vUv;
        varying float vSeed;
        varying float vKind;
        void main() {
          vUv = uv; vSeed = aSeed; vKind = aKind;
          vec3 p = position;
          if (aKind < 0.5) {
            float base = p.y - uv.y * 0.5; // flame base height
            p.y = base + uv.y * 0.5 * uHeight;
            p.x += sin(uTime * 7.0 + aSeed) * 0.03 * uv.y * uv.y;
            p.z += cos(uTime * 6.0 + aSeed) * 0.03 * uv.y * uv.y;
          }
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */`
        uniform float uTime;
        uniform float uIntensity;
        varying vec2 vUv;
        varying float vSeed;
        varying float vKind;
        void main() {
          vec2 p = vUv * 2.0 - 1.0;
          float a;
          vec3 c;
          if (vKind < 0.5) {
            float w = 0.62 * (1.0 - vUv.y) + 0.06;
            float flick = sin(vUv.y * 9.0 - uTime * 12.0 + vSeed) * 0.08 + sin(uTime * 17.0 + vSeed * 3.0) * 0.04;
            float d = length(vec2(p.x / w, (vUv.y - 0.28) * 1.5));
            a = 1.0 - smoothstep(0.45, 1.0, d + flick);
            c = mix(vec3(1.0, 0.32, 0.05), vec3(1.0, 0.92, 0.55), 1.0 - smoothstep(0.15, 0.85, d));
          } else {
            float d = length(p);
            a = pow(max(0.0, 1.0 - d), 2.2) * 0.3 * (0.9 + 0.1 * sin(uTime * 9.0 + vSeed));
            c = vec3(1.0, 0.55, 0.2);
          }
          gl_FragColor = vec4(c, a * uIntensity);
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    });
    this.flames = new THREE.Mesh(g, mat);
    this.flames.name = 'torch-flames';
    this.flames.renderOrder = 5;
    this.group.add(this.flames);
  }

  // -------------------------------------------------------------------------------- time of day
  /** Switch to a time-of-day preset: 'sunrise' | 'day' | 'sunset'. */
  setPreset(id) {
    const P = PRESETS[id] || PRESETS.sunset;
    if (this.presetId === P.id) return;
    this.presetId = P.id;
    this.preset = P;
    const [sx, sy, sz] = sunDirection(P.sun.elevation, P.sun.azimuth);
    this.sunDir.set(sx, sy, sz).normalize();
    const u = this.skyUniforms;
    u.uSkyTop.value.set(P.skyTop); u.uSkyHorizon.value.set(P.skyHorizon);
    u.uSunColor.value.set(P.sunColor); u.uSunDisc.value.set(P.sunDisc);
    u.uCloudLit.value.set(P.cloudLit); u.uCloudShade.value.set(P.cloudShade); u.uCover.value = P.cloudCover;
    const s = this.seaUniforms;
    s.uDeep.value.set(P.seaDeep); s.uShallow.value.set(P.seaShallow); s.uWaveAmp.value = P.waves;
    s.uFogNear.value = P.fogNear; s.uFogFar.value = P.fogFar;
    s.uSand.value.set('#b49a74').multiply(new THREE.Color(P.light).lerp(new THREE.Color(1, 1, 1), 0.5)).multiplyScalar(0.85);
    s.uFoam.value.set('#ffffff').lerp(new THREE.Color(P.sunColor), 0.25);
    this.fog.color.set(P.skyHorizon);
    this.fog.near = P.fogNear; this.fog.far = P.fogFar;
    this.background.set(P.skyHorizon);
    if (this.hemi) {
      this.hemi.color.set(P.hemiSky); this.hemi.groundColor.set(P.hemiGround); this.hemi.intensity = P.hemiIntensity;
    }
    if (this.sun) {
      this.sun.color.set(P.light); this.sun.intensity = P.lightIntensity;
      this.sun.position.copy(this.sunDir).multiplyScalar(20);
    }
    this.laneBase = new THREE.Color(P.lane);
    this.flames.visible = P.torch > 0;
    this._shadeSand();
  }

  /**
   * Per-frame animation.
   * @param {number} dt seconds since the last frame
   * @param {number} time seconds (any running clock)
   * @param {{pulse?: number, rest?: boolean, combo?: number}} music pulse = 1 on each beat, decaying to 0
   */
  update(dt, time, { pulse = 0, rest = true, combo = 0 } = {}) {
    this.uTime.value = time;
    this.seaUniforms.uPulse.value = pulse;
    const P = this.preset;
    const k = rest ? 0.25 : 0.3 + 0.9 * pulse;
    this.laneMat.color.copy(this.laneBase).multiplyScalar(k);
    if (this.flames.visible) {
      this.flameUniforms.uIntensity.value = P.torch * (0.85 + 0.35 * pulse);
      this.flameUniforms.uHeight.value = 1 + 0.25 * pulse + 0.6 * Math.min(combo, 30) / 30;
    }
    this._updateBirds(time);
    this._updateBoats(time);
  }
}
