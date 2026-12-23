// Rooftop scenery, light and motion: LEDs and lamps that pulse on the beat, light beams and searchlights,
// LED billboards, aviation / aircraft lights and rain. Mixed into the Rooftop class (methods use `this`).

import * as THREE from 'three';
import {
  f, col, V, UPV, LedBuilder, compose, truss, canvas2d, canvasTexture,
} from './rooftopkit.js';
import {
  RING_HALF, APRON, POST_INSET, ROOF_Y, POST_HEIGHT, STREET_Y, TRUSS_HALF, TRUSS_Y, rng, ROOFTOP_PRESETS, billboardContent,
} from './rooftopmath.js';

export const fxParts = {
  // -------------------------------------------------------------------------------- LEDs and lamps (emissive, pulse on the beat)
  _buildLeds() {
    const L = new LedBuilder();
    const E = RING_HALF + APRON, white = col('#ffffff');
    // apron edge strip (accent) and skirt foot strip (accent 2)
    for (const [x0, z0, x1, z1] of [[-E, -E, E, -E], [E, -E, E, E], [-E, E, E, E], [-E, -E, -E, E]]) {
      const ox = x0 === x1 ? Math.sign(x0) * 0.012 : 0, oz = z0 === z1 ? Math.sign(z0) * 0.012 : 0;
      L.box(x0 + ox - 0.01, -0.055, z0 + oz - 0.01, x1 + ox + 0.01, -0.02, z1 + oz + 0.01, white, 1, 0.35, 0.65);
      L.box(x0 + ox * 2 - 0.01, ROOF_Y + 0.03, z0 + oz * 2 - 0.01, x1 + ox * 2 + 0.01, ROOF_Y + 0.07, z1 + oz * 2 + 0.01, white, 2, 0.3, 0.5);
    }
    // inlaid lane lights on the canvas (the gym's neon lanes)
    for (const x of [-0.9, 0.9]) L.box(x - 0.015, 0.0015, -3.55, x + 0.015, 0.004, -0.4, white, 1, 0.3, 0.9);
    // LED caps on the corner posts
    const P = RING_HALF + POST_INSET;
    for (const [x, z] of [[-P, -P], [P, -P], [P, P], [-P, P]]) {
      L.add(new THREE.CylinderGeometry(0.07, 0.07, 0.05, 12), compose(x, POST_HEIGHT + 0.025, z), white, 2, 0.4, 0.6);
    }
    // par can lenses
    for (const l of this.lampLenses) {
      const q = new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), l.dir);
      L.add(new THREE.CircleGeometry(0.1, 12), new THREE.Matrix4().compose(l.pos, q, V(1, 1, 1)), white, l.slot, 0.45, 0.8);
    }
    // glass balustrade foot light (steady, cool white)
    for (const [a, c] of this.glassPanels) {
      L.box(Math.min(a.x, c.x) - 0.01, ROOF_Y + 0.285, Math.min(a.z, c.z) - 0.01, Math.max(a.x, c.x) + 0.01, ROOF_Y + 0.3, Math.max(a.z, c.z) + 0.01, col('#9cc8ff'), 0, 0.35, 0);
    }
    // EXIT sign, wall lamp, TV camera tally
    L.box(-11.75, ROOF_Y + 2.4, 13.96, -11.05, ROOF_Y + 2.62, 13.99, col('#20ff60'), 0, 1, 0);
    L.box(-9.2, ROOF_Y + 2.5, 13.96, -8.9, ROOF_Y + 2.7, 13.99, col('#ffd8a0'), 0, 1.2, 0);
    L.box(-6.62, ROOF_Y + 1.68, -1.15, -6.56, ROOF_Y + 1.72, -1.09, col('#ff2020'), 0, 1.5, 0);
    // helipad perimeter lights (green) and floodlights
    const { center, R } = this.helipad;
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      L.add(new THREE.CylinderGeometry(0.07, 0.08, 0.08, 8), compose(center.x + Math.cos(a) * (R + 0.1), center.y + 0.04, center.z + Math.sin(a) * (R + 0.1)), col('#30ff70'), 0, 1, 0);
    }
    // rooftop pool on the neighbour below
    const pool = this.layout.find((t) => t.id === 'pool-neighbour');
    if (pool) {
      const top = pool.base + pool.h + 0.05;
      L.box(pool.x - pool.w * 0.3, top, pool.z - pool.d * 0.32, pool.x + pool.w * 0.3, top + 0.02, pool.z + pool.d * 0.32, col('#28d8ff'), 0, 0.9, 0);
      for (let k = 0; k < 6; k++) L.box(pool.x - pool.w * 0.42 + k * pool.w * 0.17, top, pool.z + pool.d * 0.4, pool.x - pool.w * 0.42 + k * pool.w * 0.17 + 0.5, top + 0.6, pool.z + pool.d * 0.4 + 0.5, col('#ffcf8a'), 0, 0.9, 0);
    }
    // monument flame (gold)
    L.add(new THREE.ConeGeometry(3.2, 10, 10), compose(this.flameAt.x, this.flameAt.y + 3, this.flameAt.z), col('#ffc23a'), 0, 1.3, 0);
    this.ledUniforms = {
      uPulse: this.uPulse, uAccent: { value: col('#3a8bff') }, uAccent2: { value: col('#ff3a8a') }, uGain: { value: 1 },
      uFogColor: this.uFogColor, uFogNear: this.uFogNear, uFogFar: this.uFogFar,
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.ledUniforms,
      vertexShader: /* glsl */`
        attribute vec3 aLed;
        varying vec3 vColor;
        varying float vDist;
        uniform vec3 uAccent;
        uniform vec3 uAccent2;
        uniform float uPulse;
        uniform float uGain;
        void main() {
          vec3 c = aLed.x < 0.5 ? color : (aLed.x < 1.5 ? uAccent : uAccent2);
          float k = aLed.y + aLed.z * uPulse;
          vColor = c * (aLed.x < 0.5 ? k : k * uGain);
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vDist = length(cameraPosition - wp.xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 uFogColor;
        uniform float uFogNear;
        uniform float uFogFar;
        varying vec3 vColor;
        varying float vDist;
        void main() {
          vec3 c = mix(vColor, uFogColor, smoothstep(uFogNear, uFogFar, vDist) * 0.8);
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
      vertexColors: true,
      side: THREE.DoubleSide,
      fog: false,
    });
    const mesh = new THREE.Mesh(L.build(), mat);
    mesh.name = 'rooftop-leds';
    mesh.frustumCulled = false;
    this.group.add(mesh);
  },

  // -------------------------------------------------------------------------------- light beams (truss spots + sky searchlights)
  _buildBeams() {
    const pos = [], nor = [], along = [], kind = [], pivot = [];
    const addCone = (geo, matrix, k, piv) => {
      const g = geo.toNonIndexed();
      const local = g.attributes.position.clone();
      if (matrix) g.applyMatrix4(matrix);
      const p = g.attributes.position, n = g.attributes.normal;
      const hh = geo.parameters.height / 2;
      for (let i = 0; i < p.count; i++) {
        pos.push(p.getX(i), p.getY(i), p.getZ(i));
        nor.push(n.getX(i), n.getY(i), n.getZ(i));
        along.push((hh - local.getY(i)) / (2 * hh)); // 0 at the lamp, 1 at the far end
        kind.push(k);
        pivot.push(...piv);
      }
      g.dispose();
    };
    // truss spots aimed at the corners and the sides/back of the ring (never across the target lane in front)
    const T = TRUSS_HALF;
    const spots = [
      [V(-T, TRUSS_Y - 0.4, -T), V(-RING_HALF, 0, -RING_HALF)], [V(T, TRUSS_Y - 0.4, -T), V(RING_HALF, 0, -RING_HALF)],
      [V(T, TRUSS_Y - 0.4, T), V(RING_HALF, 0, RING_HALF)], [V(-T, TRUSS_Y - 0.4, T), V(-RING_HALF, 0, RING_HALF)],
      [V(-T, TRUSS_Y - 0.4, 0), V(-RING_HALF - 0.3, 0, 0)], [V(T, TRUSS_Y - 0.4, 0), V(RING_HALF + 0.3, 0, 0)],
      [V(0, TRUSS_Y - 0.4, T), V(0, 0, RING_HALF + 0.3)],
    ];
    for (const [a, c] of spots) {
      const len = a.distanceTo(c);
      const geo = new THREE.CylinderGeometry(0.08, 1.15, len, 20, 1, true);
      const q = new THREE.Quaternion().setFromUnitVectors(UPV, a.clone().sub(c).normalize());
      addCone(geo, new THREE.Matrix4().compose(a.clone().add(c).multiplyScalar(0.5), q, V(1, 1, 1)), 0, [0, 0, 0, 0]);
    }
    // searchlights from distant rooftops: cones along +y in local space, rotated in the shader
    const lights = [[-330, -520, 0.11, 0.0], [-300, -520, 0.13, 2.1], [420, -330, 0.09, 4.0], [470, -300, 0.12, 1.1]];
    for (const [x, z, sp, ph] of lights) {
      const t = this.layout.filter((o) => !o.roofBox).reduce((best, o) => (Math.hypot(o.x - x, o.z - z) < Math.hypot(best.x - x, best.z - z) ? o : best));
      const y = (t.topY ?? t.base + t.h) + 1;
      // narrow end (the lamp) at the local origin, wide end 520 m up; flipped so `along` starts at the lamp
      addCone(new THREE.CylinderGeometry(0.6, 16, 520, 16, 1, true), compose(0, 260, 0, 0, 1, Math.PI), 1, [t.x, y, t.z, sp + ph * 1000]);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('aAlong', new THREE.Float32BufferAttribute(along, 1));
    g.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 1));
    g.setAttribute('aPivot', new THREE.Float32BufferAttribute(pivot, 4));
    g.computeBoundingSphere();
    this.beamUniforms = {
      uTime: this.uTime, uSpot: { value: 0.5 }, uSearch: { value: 0.2 },
      uSpotColor: { value: col('#cfe0ff') }, uSearchColor: { value: col('#dfe8ff') }, uRain: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.beamUniforms,
      vertexShader: /* glsl */`
        attribute float aAlong;
        attribute float aKind;
        attribute vec4 aPivot;
        uniform float uTime;
        varying float vAlong;
        varying float vKind;
        varying vec3 vN;
        varying vec3 vWorld;
        void main() {
          vec3 p = position;
          vec3 n = normal;
          if (aKind > 0.5) {
            // searchlight: tilt from vertical and sweep around
            float sp = mod(aPivot.w, 1000.0), ph = floor(aPivot.w / 1000.0);
            float tilt = 0.32 + 0.12 * sin(uTime * sp * 0.7 + ph);
            float az = uTime * sp + ph;
            mat3 rx = mat3(1.0, 0.0, 0.0, 0.0, cos(tilt), sin(tilt), 0.0, -sin(tilt), cos(tilt));
            mat3 ry = mat3(cos(az), 0.0, -sin(az), 0.0, 1.0, 0.0, sin(az), 0.0, cos(az));
            p = ry * (rx * p) + aPivot.xyz;
            n = ry * (rx * n);
          }
          vAlong = aAlong; vKind = aKind; vN = n;
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vWorld = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */`
        uniform float uSpot;
        uniform float uSearch;
        uniform vec3 uSpotColor;
        uniform vec3 uSearchColor;
        uniform float uRain;
        varying float vAlong;
        varying float vKind;
        varying vec3 vN;
        varying vec3 vWorld;
        void main() {
          vec3 V = normalize(cameraPosition - vWorld);
          float edge = pow(abs(dot(normalize(vN), V)), 1.6); // soft edges: bright where we look through the middle
          float a;
          vec3 c;
          if (vKind < 0.5) {
            a = uSpot * 0.34 * pow(1.0 - vAlong, 0.8) * edge * (1.0 + 0.8 * uRain);
            c = uSpotColor;
          } else {
            a = uSearch * 0.3 * pow(1.0 - vAlong, 1.4) * edge * (1.0 + uRain);
            c = uSearchColor;
          }
          gl_FragColor = vec4(c * a, a);
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    });
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = 'rooftop-beams';
    mesh.frustumCulled = false;
    mesh.renderOrder = 6;
    this.group.add(mesh);
  },

  // -------------------------------------------------------------------------------- LED billboards
  _buildBillboards() {
    // drawn at half resolution (the LED grid is only 160 x 184 pixels): 4x less to upload on every change
    const cv = canvas2d(512, 592);
    if (cv) cv.g.scale(0.5, 0.5);
    this.boardCanvas = cv;
    this.boardDrawnAt = -Infinity;
    const tex = cv ? canvasTexture(cv.c) : null;
    if (tex) { tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; }
    this.boardTex = tex;
    const pos = [], uv = [];
    const heroes = this.layout.filter((t) => t.billboard);
    heroes.forEach((t, i) => {
      const bb = t.billboard;
      const z = t.z + t.d / 2 + 0.3, y = t.base + bb.y, x = t.x;
      const v0 = i === 0 ? 0.5 : 0, v1 = i === 0 ? 1 : 0.5;
      const A = [x - bb.w / 2, y - bb.h / 2, z], B = [x + bb.w / 2, y - bb.h / 2, z], C = [x + bb.w / 2, y + bb.h / 2, z], D = [x - bb.w / 2, y + bb.h / 2, z];
      for (const [p, t2] of [[A, [0, v0]], [B, [1, v0]], [C, [1, v1]], [A, [0, v0]], [C, [1, v1]], [D, [0, v1]]]) { pos.push(...p); uv.push(...t2); }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeBoundingSphere();
    this.boardUniforms = {
      uMap: { value: tex }, uHasMap: { value: tex ? 1 : 0 }, uTime: this.uTime, uPulse: this.uPulse, uBright: { value: 1 },
      uAccent: { value: col('#3a8bff') }, uAccent2: { value: col('#ff3a8a') },
      uFogColor: this.uFogColor, uFogNear: this.uFogNear, uFogFar: this.uFogFar,
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.boardUniforms,
      vertexShader: /* glsl */`
        varying vec2 vUv;
        varying vec3 vWorld;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorld = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */`
        uniform sampler2D uMap;
        uniform float uHasMap;
        uniform float uTime;
        uniform float uPulse;
        uniform float uBright;
        uniform vec3 uAccent;
        uniform vec3 uAccent2;
        uniform vec3 uFogColor;
        uniform float uFogNear;
        uniform float uFogFar;
        varying vec2 vUv;
        varying vec3 vWorld;
        void main() {
          // LED pixel grid (160 x 92 pixels per screen), faded out when the pixels get tiny
          vec2 res = vec2(160.0, 184.0);
          vec2 cell = vUv * res;
          vec2 fw = fwidth(cell);
          vec2 uvq = (floor(cell) + 0.5) / res;
          vec3 c = uHasMap > 0.5 ? texture2D(uMap, uvq).rgb : mix(uAccent, uAccent2, vUv.y);
          // lower screen: a music equaliser that bounces on the beat
          if (vUv.y < 0.5 && vUv.y < 0.19) {
            float bar = floor(vUv.x * 24.0);
            float h = 0.03 + 0.13 * fract(sin(bar * 12.9898 + floor(uTime * 6.0)) * 43758.5453) * (0.35 + 0.65 * uPulse);
            float on = step(vUv.y, 0.02 + h) * step(0.15, fract(vUv.x * 24.0));
            c = mix(c, mix(uAccent, uAccent2, vUv.y / 0.19), on);
          }
          vec2 f = fract(cell) - 0.5;
          float dotMask = 1.0 - smoothstep(0.28, 0.5, max(abs(f.x), abs(f.y)));
          float lod = smoothstep(0.35, 0.9, max(fw.x, fw.y));
          c *= mix(0.35 + 0.95 * dotMask, 0.85, lod);
          c *= uBright * (0.9 + 0.25 * uPulse);
          float dist = length(cameraPosition - vWorld);
          c = mix(c, uFogColor, smoothstep(uFogNear, uFogFar, dist) * 0.7);
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
      fog: false,
    });
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = 'rooftop-billboards';
    this.group.add(mesh);
    this._drawBillboards(billboardContent({ playing: false }));
  },

  /** Redraws the billboard texture (only when the content changes). */
  _drawBillboards(content) {
    this.billboardKey = content.key;
    this.boardMode = content.mode;
    const cv = this.boardCanvas;
    if (!cv) return;
    const { g } = cv;
    const W = 1024, H = 592; // logical size (the context is scaled to the canvas)
    const P = this.preset || ROOFTOP_PRESETS.night;
    const pal = {
      idle: [P.accent, P.accent2], rest: ['#1a3a7a', '#2a8a9a'], fight: ['#d22a3a', '#ff8a3a'], combo: [P.accent2, '#ffd23a'],
    }[content.mode] || [P.accent, P.accent2];
    // top half: main screen (left tower)
    const gr = g.createLinearGradient(0, 0, W, H);
    gr.addColorStop(0, pal[0]); gr.addColorStop(1, '#05060c');
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(255,255,255,0.08)';
    for (let i = 0; i < 12; i++) { g.beginPath(); g.moveTo(i * 110 - 200, H); g.lineTo(i * 110 + 60, 0); g.lineTo(i * 110 + 110, 0); g.lineTo(i * 110 - 150, H); g.fill(); }
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#ffffff'; g.font = 'bold 190px Arial, sans-serif';
    g.fillText(content.title, W / 2, H * 0.44, W * 0.92);
    g.fillStyle = pal[1]; g.font = 'bold 70px Arial, sans-serif';
    g.fillText(content.sub, W / 2, H * 0.8, W * 0.92);
    // bottom half: brand screen (right tower) with room for the shader equaliser at the bottom
    const y0 = H;
    const gr2 = g.createLinearGradient(0, y0, 0, y0 + H);
    gr2.addColorStop(0, '#05060c'); gr2.addColorStop(1, pal[0]);
    g.fillStyle = gr2; g.fillRect(0, y0, W, H);
    g.strokeStyle = pal[1]; g.lineWidth = 14;
    g.beginPath(); g.arc(W * 0.22, y0 + H * 0.38, 120, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#ffffff'; g.font = 'bold 130px Arial, sans-serif';
    g.fillText('QB', W * 0.22, y0 + H * 0.4);
    g.textAlign = 'left';
    g.font = 'bold 96px Arial, sans-serif'; g.fillText('QUESTBOX', W * 0.4, y0 + H * 0.3, W * 0.56);
    g.fillStyle = pal[1]; g.font = 'bold 52px Arial, sans-serif';
    g.fillText(content.mode === 'rest' ? 'SLOW BREATHS \u2022 SHAKE IT OUT' : 'ROOFTOP SERIES \u2022 LIVE', W * 0.4, y0 + H * 0.5, W * 0.56);
    if (this.boardTex) this.boardTex.needsUpdate = true;
  },

  // -------------------------------------------------------------------------------- point lights (aviation, cranes, aircraft)
  _buildPointLights() {
    const pts = [];
    const add = (p, color, size, period = 0, phase = 0) => pts.push({ p, color: col(color), size, period, phase });
    const r = rng(5);
    // moving aircraft first (their positions are rewritten every frame)
    this.movers = [
      { kind: 'plane', a: V(-720, 250, -560), b: V(720, 280, -420), period: 150, t0: 0 },
      { kind: 'plane', a: V(650, 170, 380), b: V(-560, 110, -260), period: 120, t0: 47 },
      { kind: 'heli', c: V(-180, 95, -260), R: 210, period: 95, t0: 0 },
    ];
    for (const m of this.movers) {
      m.idx = pts.length;
      add(V(), '#ff3030', 2.2, 0, 0);     // left nav / beacon
      add(V(), '#30ff60', 2.2, 0, 0);     // right nav
      add(V(), '#ffffff', 3.0, 1.3, r()); // strobe
    }
    this.moverCount = pts.length;
    // aviation obstruction lights on tall towers (red), steady on mid-rise, flashing on high-rise
    for (const t of this.layout) {
      if (t.roofBox || t.self) continue;
      const top = t.base + t.h;
      if (top < STREET_Y + 90) continue;
      const flashing = top > STREET_Y + 180;
      if (t.tier || !this.layout.some((o) => o.tier && o.x === t.x && o.z === t.z)) {
        add(V(t.x, top + 0.6, t.z), '#ff2a1a', flashing ? 3.2 : 2.2, flashing ? 1.6 : 0, r());
        if (t.w > 30 && flashing) for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) add(V(t.x + sx * t.w * 0.45, top + 0.4, t.z + sz * t.d * 0.45), '#ff2a1a', 2.0, 1.6, 0.5);
      }
    }
    if (this.spireTop) add(this.spireTop, '#ffffff', 4.5, 1.1, 0);
    if (this.mastTop) { add(this.mastTop, '#ff2a1a', 0.35, 1.6, 0.2); add(this.mastTop.clone().add(V(0, -6, 0)), '#ff2a1a', 0.25, 0, 0); }
    for (const c of this.cranes) add(c, '#ff2a1a', 2.4, 1.4, r());
    // street lamps on the highway parapets (seen from far away as a string of lights)
    const n = pts.length;
    const pos = new Float32Array(n * 3), colA = new Float32Array(n * 3), sizeA = new Float32Array(n), blink = new Float32Array(n * 2);
    pts.forEach((q, i) => {
      pos.set([q.p.x, q.p.y, q.p.z], i * 3);
      colA.set([q.color.r, q.color.g, q.color.b], i * 3);
      sizeA[i] = q.size; blink[i * 2] = q.period; blink[i * 2 + 1] = q.phase;
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.attributes.position.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('color', new THREE.BufferAttribute(colA, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(sizeA, 1));
    g.setAttribute('aBlink', new THREE.BufferAttribute(blink, 2));
    g.computeBoundingSphere();
    this.pointGeo = g;
    this.pointUniforms = { uTime: this.uTime, uScale: { value: 750 }, uFogColor: this.uFogColor, uFogFar: this.uFogFar };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.pointUniforms,
      vertexShader: /* glsl */`
        attribute float aSize;
        attribute vec2 aBlink;
        uniform float uTime;
        uniform float uScale;
        varying vec3 vColor;
        varying float vOn;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          float on = aBlink.x > 0.0 ? step(fract(uTime / aBlink.x + aBlink.y), 0.22) : 1.0;
          vOn = on;
          vColor = color;
          gl_PointSize = max(aSize * uScale / max(-mv.z, 0.1), 1.6) * (0.4 + 0.6 * on);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        varying vec3 vColor;
        varying float vOn;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = (1.0 - smoothstep(0.15, 1.0, d)) * (0.15 + 0.85 * vOn);
          gl_FragColor = vec4(vColor * a * 1.6, a);
        }`,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    const points = new THREE.Points(g, mat);
    points.name = 'rooftop-lights';
    points.frustumCulled = false;
    points.renderOrder = 7;
    this.group.add(points);
    this._updateMovers(0);
  },

  _updateMovers(t) {
    const a = this.pointGeo.attributes.position.array;
    const put = (i, v) => { a[i * 3] = v.x; a[i * 3 + 1] = v.y; a[i * 3 + 2] = v.z; };
    for (const m of this.movers) {
      let p, fwd;
      if (m.kind === 'plane') {
        const u = (((t + m.t0) / m.period) % 1 + 1) % 1;
        p = m.a.clone().lerp(m.b, u);
        fwd = m.b.clone().sub(m.a).setY(0).normalize();
      } else {
        const ang = ((t + m.t0) / m.period) * Math.PI * 2;
        p = m.c.clone().add(V(Math.cos(ang) * m.R, Math.sin(ang * 3) * 6, Math.sin(ang) * m.R));
        fwd = V(-Math.sin(ang), 0, Math.cos(ang));
      }
      const right = V(-fwd.z, 0, fwd.x);
      const span = m.kind === 'plane' ? 18 : 4;
      put(m.idx, p.clone().addScaledVector(right, -span));
      put(m.idx + 1, p.clone().addScaledVector(right, span));
      put(m.idx + 2, p.clone().add(V(0, m.kind === 'plane' ? -1.5 : 1.2, 0)));
    }
    this.pointGeo.attributes.position.needsUpdate = true;
  },

  // -------------------------------------------------------------------------------- rain
  _buildRain() {
    const N = 2600, r = rng(41);
    const pos = new Float32Array(N * 2 * 3), end = new Float32Array(N * 2), seed = new Float32Array(N * 2);
    for (let i = 0; i < N; i++) {
      // annulus outside the ring (nothing falls within reach), denser close by
      const a = r() * Math.PI * 2, rad = 5.2 + Math.pow(r(), 1.6) * 34;
      const x = Math.cos(a) * rad, z = Math.sin(a) * rad, y = r() * 26;
      for (let k = 0; k < 2; k++) {
        pos.set([x, y, z], (i * 2 + k) * 3);
        end[i * 2 + k] = k; seed[i * 2 + k] = r();
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    this.rainUniforms = { uTime: this.uTime, uRain: { value: 0 }, uColor: { value: col('#aab4c8') } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.rainUniforms,
      vertexShader: /* glsl */`
        attribute float aEnd;
        attribute float aSeed;
        uniform float uTime;
        varying float vA;
        void main() {
          vec3 p = position;
          float speed = 9.0 + 4.0 * aSeed;
          p.y = ${f(ROOF_Y)} + mod(position.y - uTime * speed, 26.0);
          p += aEnd * vec3(0.06, 0.55, 0.03);           // streak length (motion blur) with a little wind
          vA = (0.35 + 0.65 * aSeed) * (1.0 - aEnd * 0.6);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */`
        uniform float uRain;
        uniform vec3 uColor;
        varying float vA;
        void main() { gl_FragColor = vec4(uColor, vA * 0.22 * uRain); }`,
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    this.rain = new THREE.LineSegments(g, mat);
    this.rain.name = 'rooftop-rain';
    this.rain.frustumCulled = false;
    this.rain.renderOrder = 8;
    this.group.add(this.rain);
  },
};
