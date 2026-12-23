// Rooftop scenery, the city: night sky, streets with traffic, ~960 instanced towers with procedurally lit
// windows, and the elevated toll roads. Mixed into the Rooftop class (methods use `this`).

import * as THREE from 'three';
import {
  col, V, tmpM, tmpQ, tmpS, tmpP, HASH_GLSL, SKY_GLSL, CITY_GLSL, makeCloudTexture,
} from './rooftopkit.js';
import {
  STREET_Y, BLOCK, ROAD, CITY_RADIUS, HIGHWAY_Z, HIGHWAY_X, HIGHWAY_W, HIGHWAY_Y, PARK_BLOCK,
} from './rooftopmath.js';

export const cityParts = {
  // -------------------------------------------------------------------------------- sky
  _buildSky() {
    this.skyUniforms = {
      uSkyTop: { value: col('#03060f') }, uSkyHorizon: { value: col('#1c2346') },
      uGlow: { value: col('#d0884e') }, uGlowStrength: { value: 0.5 },
      uMoonDir: { value: this.moonDir }, uMoonColor: { value: col('#9fb6ff') }, uMoonDisc: { value: col('#f4f1e6') },
      uMoonSize: { value: 0.99985 }, uStars: { value: 1 },
      uCloudLit: { value: col('#5a5f86') }, uCloudShade: { value: col('#0c1020') }, uCover: { value: 0.3 },
      uClouds: { value: makeCloudTexture() }, uTime: this.uTime, uSearch: { value: 0 },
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
        ${HASH_GLSL}
        uniform vec3 uMoonDisc;
        uniform float uMoonSize;
        uniform float uStars;
        uniform vec3 uCloudLit;
        uniform vec3 uCloudShade;
        uniform float uCover;
        uniform float uTime;
        uniform sampler2D uClouds;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          vec3 c = skyColor(d);
          float mu = dot(d, uMoonDir);
          // moon: disc with darker maria, plus a soft halo
          float disc = smoothstep(uMoonSize, uMoonSize + 0.00006, mu);
          float maria = texture2D(uClouds, d.xy * 9.0 + 0.3).r;
          c = mix(c, uMoonDisc * (1.05 - 0.3 * smoothstep(0.45, 0.8, maria)), disc);
          c += uMoonColor * pow(max(mu, 0.0), 400.0) * 0.35 * step(uMoonSize, 1.0);
          float cover = 0.0;
          if (d.y > 0.0) {
            // stars: one random star per small cell of the sky, twinkling
            vec3 sp = d * 300.0;
            vec3 cell = floor(sp);
            float h = hash13(cell);
            vec3 off = vec3(hash13(cell + 1.7), hash13(cell + 3.1), hash13(cell + 5.3)) - 0.5;
            float sd = length(fract(sp) - 0.5 - off * 0.5);
            float star = step(0.993, h) * smoothstep(0.32, 0.0, sd) * (0.6 + 0.4 * sin(uTime * (1.5 + h * 4.0) + h * 90.0));
            star *= smoothstep(0.03, 0.3, d.y) * uStars;
            // clouds lit from below by the city
            vec2 uv = d.xz / (d.y + 0.08) * 0.11 + vec2(uTime * 0.0018, uTime * 0.0007);
            float n = texture2D(uClouds, uv).r * 0.65 + texture2D(uClouds, uv * 2.9 + vec2(0.37, 0.71)).r * 0.35;
            cover = smoothstep(1.0 - uCover, 1.0 - uCover + 0.3, n) * smoothstep(0.0, 0.08, d.y);
            vec3 cc = mix(uCloudShade, uCloudLit, smoothstep(0.3, 0.95, n) * (0.5 + 0.5 * exp(-d.y * 4.0)));
            cc += uMoonColor * pow(max(mu, 0.0), 6.0) * 0.25;
            c += vec3(0.9, 0.92, 1.0) * star * (1.0 - cover);
            c = mix(c, cc, cover * 0.95);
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
    sky.name = 'rooftop-sky';
    this.group.add(sky);
  },

  // -------------------------------------------------------------------------------- streets
  _buildStreets() {
    this.streetUniforms = {
      uTime: this.uTime, uTraffic: { value: 1 }, uWet: { value: 0 }, uLit: { value: 0.6 },
      uFogColor: this.uFogColor, uFogNear: this.uFogNear, uFogFar: this.uFogFar,
      uPark: { value: new THREE.Vector2(PARK_BLOCK[0], PARK_BLOCK[1]) },
    };
    const g = new THREE.CircleGeometry(CITY_RADIUS + 20, 96);
    g.rotateX(-Math.PI / 2);
    g.translate(0, STREET_Y, 0);
    const mat = new THREE.ShaderMaterial({
      uniforms: this.streetUniforms,
      vertexShader: /* glsl */`
        varying vec3 vWorld;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorld = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */`
        ${HASH_GLSL}
        ${CITY_GLSL}
        uniform float uTime;
        uniform float uTraffic;
        uniform float uWet;
        uniform float uLit;
        uniform vec3 uFogColor;
        uniform float uFogNear;
        uniform float uFogFar;
        uniform vec2 uPark;
        varying vec3 vWorld;
        void main() {
          vec2 p = vWorld.xz;
          float dist = length(cameraPosition - vWorld);
          float px = max(length(fwidth(p)), 0.02); // metres per pixel
          float ox = roadOffset(p.x), oz = roadOffset(p.y);
          float rx = 1.0 - smoothstep(ROAD * 0.5 - px, ROAD * 0.5 + px, abs(ox)); // road along z
          float rz = 1.0 - smoothstep(ROAD * 0.5 - px, ROAD * 0.5 + px, abs(oz)); // road along x
          float road = max(rx, rz);
          vec2 blk = floor((p + BLOCK * 0.5) / BLOCK);
          float park = step(length(blk - uPark), 0.1);
          vec3 warm = vec3(1.0, 0.72, 0.38);
          // ---- block interiors: low-rise roofs (kampung) with scattered lamps, or the park
          vec2 lot = floor(p / 9.0);
          float hl = hash12(lot + blk * 17.0);
          vec3 c = mix(vec3(0.03, 0.03, 0.036) * (0.6 + 0.9 * hl), vec3(0.012, 0.03, 0.016) * (0.7 + 0.6 * hl), park);
          vec2 lp = fract(p / 9.0) - 0.5;
          float lamp = step(1.0 - 0.3 * uLit, hash12(lot * 1.7 + 3.1)) * (1.0 - smoothstep(0.04, 0.16, length(lp)));
          float lod = smoothstep(0.4, 2.0, px);
          c += warm * mix(lamp, 0.3 * uLit * 0.07, lod) * 0.9 * (1.0 - park * 0.6);
          // park: lit paths in a ring and a cross around the monument
          vec2 pc = p - uPark * BLOCK;
          float paths = (1.0 - smoothstep(1.0, 1.0 + px, abs(length(pc) - 32.0))) + (1.0 - smoothstep(0.8, 0.8 + px, min(abs(pc.x), abs(pc.y))));
          c += park * vec3(0.9, 0.85, 0.7) * 0.12 * min(paths, 1.0) * step(length(pc), 46.0);
          // ---- roads
          if (road > 0.0) {
            vec3 asphalt = vec3(0.028, 0.028, 0.032) * (1.0 + 0.6 * uWet);
            vec3 rc = asphalt;
            // lane markings (dashed centre line), faded out when tiny
            float along = rx > rz ? p.y : p.x;
            float across = rx > rz ? ox : oz;
            float dash = (1.0 - smoothstep(0.12, 0.12 + px, abs(across))) * step(0.5, fract(along / 6.0));
            rc += vec3(0.25) * dash * (1.0 - lod) * 0.4;
            // street lamps along both kerbs every 24 m: pools of sodium light on the asphalt
            float lampAlong = abs(fract(along / 24.0) - 0.5) * 24.0;
            float kerb = abs(abs(across) - (ROAD * 0.5 - 1.5));
            float pool = exp(-(lampAlong * lampAlong + kerb * kerb) / (8.0 + 10.0 * uWet));
            float poolAvg = 0.25;
            rc += warm * mix(pool, poolAvg, smoothstep(2.0, 6.0, px)) * (0.22 + 0.25 * uWet);
            // traffic: 2 lanes each way; headlights coming one way, tail-lights going the other
            float id = rx > rz ? floor(p.x / BLOCK) : floor(p.y / BLOCK) + 50.0;
            float dir = sign(across);
            float laneIdx = abs(across) < 5.0 ? 0.0 : 1.0;
            float laneC = laneIdx < 0.5 ? 2.8 : 6.6;
            float inLane = 1.0 - smoothstep(0.9, 0.9 + px, abs(abs(across) - laneC));
            vec2 tr = traffic(along * dir, laneIdx + (dir > 0.0 ? 2.0 : 0.0), id, uTime, 11.0, 0.5 * uTraffic, px);
            vec3 head = vec3(1.0, 0.93, 0.78), tail = vec3(1.0, 0.12, 0.06);
            vec3 lightC = dir > 0.0 ? head : tail;
            rc = mix(rc, vec3(0.06), tr.y * inLane * 0.6);
            rc += lightC * tr.x * inLane * 1.6 * (1.0 + 0.5 * uWet);
            // wet roads: reflections of the lights smear along the road
            rc += lightC * tr.y * uWet * 0.25 * (1.0 - smoothstep(1.5, 3.5, abs(abs(across) - laneC)));
            c = mix(c, rc, road);
          }
          c = mix(c, uFogColor, smoothstep(uFogNear, uFogFar, dist));
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
      fog: false,
    });
    const streets = new THREE.Mesh(g, mat);
    streets.name = 'rooftop-streets';
    streets.frustumCulled = false;
    this.group.add(streets);
  },

  // -------------------------------------------------------------------------------- towers
  _buildTowers() {
    const list = this.layout;
    const n = list.length;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const size = new Float32Array(n * 3), info = new Float32Array(n * 4);
    this.towerUniforms = {
      uTime: this.uTime, uPulse: this.uPulse, uLit: { value: 0.6 },
      uFacade: { value: col('#1a2032') }, uFacadeLight: { value: 0.35 }, uGlassSky: { value: 0.3 },
      uSkyTop: { value: col('#03060f') }, uSkyHorizon: { value: col('#1c2346') },
      uWarm: { value: col('#ffc98a') }, uCool: { value: col('#cfe6ff') },
      uAccent: { value: col('#3a8bff') }, uAccent2: { value: col('#ff3a8a') },
      uFogColor: this.uFogColor, uFogNear: this.uFogNear, uFogFar: this.uFogFar, uWet: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.towerUniforms,
      vertexShader: /* glsl */`
        attribute vec3 aSize;
        attribute vec4 aInfo;
        varying vec3 vLocal;
        varying vec3 vN;
        varying vec3 vWorld;
        varying vec4 vInfo;
        varying vec3 vSize;
        void main() {
          vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vLocal = position * aSize;
          vN = normal;
          vWorld = wp.xyz;
          vInfo = aInfo;
          vSize = aSize;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */`
        ${HASH_GLSL}
        uniform float uTime;
        uniform float uPulse;
        uniform float uLit;
        uniform vec3 uFacade;
        uniform float uFacadeLight;
        uniform float uGlassSky;
        uniform vec3 uSkyTop;
        uniform vec3 uSkyHorizon;
        uniform vec3 uWarm;
        uniform vec3 uCool;
        uniform vec3 uAccent;
        uniform vec3 uAccent2;
        uniform vec3 uFogColor;
        uniform float uFogNear;
        uniform float uFogFar;
        uniform float uWet;
        varying vec3 vLocal;
        varying vec3 vN;
        varying vec3 vWorld;
        varying vec4 vInfo;
        varying vec3 vSize;
        void main() {
          float style = vInfo.x, seed = vInfo.y, flags = vInfo.w;
          float street = mod(flags, 2.0);                 // 1: stands on the street (has a lobby)
          float crown = mod(floor(flags / 2.0), 2.0);     // 2: LED crown
          float hero = mod(floor(flags / 4.0), 2.0);      // 4: crown pulses with the music
          float self = mod(floor(flags / 8.0), 2.0);      // 8: our own building
          vec3 N = normalize(vN);
          float dist = length(cameraPosition - vWorld);
          float y = vLocal.y + vSize.y * 0.5;             // height above the bottom of this box
          vec3 c;
          if (N.y > 0.5) {
            // roof: dark membrane with a lighter rim
            vec2 e = vSize.xz * 0.5 - abs(vLocal.xz);
            float rim = 1.0 - smoothstep(0.3, 0.9, min(e.x, e.y));
            c = uFacade * (0.22 + 0.25 * rim) * (0.8 + 0.4 * hash12(vec2(seed * 91.0, 3.0)));
          } else if (N.y < -0.5) {
            c = vec3(0.01);
          } else {
            float side = abs(N.x) > 0.5 ? 1.0 : 0.0;
            float u = side > 0.5 ? vLocal.z * sign(N.x) : -vLocal.x * sign(N.z);
            float faceW = side > 0.5 ? vSize.z : vSize.x;
            float face = side > 0.5 ? (N.x > 0.0 ? 0.0 : 1.0) : (N.z > 0.0 ? 2.0 : 3.0);
            // facade grid per style
            float floorH = 3.6, bayW = 2.6, mx = 0.18, my = 0.22;
            if (style < 0.5)      { floorH = 3.9; bayW = 1.5; mx = 0.05; my = 0.08; }   // glass curtain wall
            else if (style < 1.5) { floorH = 3.6; bayW = 2.6; mx = 0.2;  my = 0.24; }   // office
            else if (style < 2.5) { floorH = 3.7; bayW = 4.0; mx = 0.01; my = 0.33; }   // ribbon windows
            else if (style < 3.5) { floorH = 3.0; bayW = 3.2; mx = 0.24; my = 0.2;  }   // apartments
            vec2 cell = vec2((u + faceW * 0.5) / bayW, y / floorH);
            vec2 id = floor(cell);
            vec2 fr = fract(cell);
            vec2 fw = fwidth(cell);
            float wx = smoothstep(mx - fw.x, mx + fw.x, fr.x) * smoothstep(mx - fw.x, mx + fw.x, 1.0 - fr.x);
            float wy = smoothstep(my - fw.y, my + fw.y, fr.y) * smoothstep(my - fw.y, my + fw.y, 1.0 - fr.y);
            float win = style > 3.5 ? 0.0 : wx * wy;
            float h1 = hash12(id + vec2(face * 131.0 + seed * 977.0, seed * 313.0));
            float h2 = hash12(id.yx * 1.37 + vec2(seed * 71.0, face));
            float floorBias = hash12(vec2(id.y * 0.7, seed * 503.0 + face)); // whole floors on / off in offices
            float litP = clamp(uLit * (style > 2.5 ? 1.1 : 0.55 + 0.9 * floorBias), 0.0, 1.0);
            float lit = step(h1, litP);
            vec3 wc = mix(uWarm, uCool, step(style > 2.5 ? 0.8 : 0.45, h2)) * (0.45 + 0.75 * h2);
            wc *= 0.75 + 0.35 * fr.y;                                     // ceiling lights / blinds
            if (style > 2.5 && h2 > 0.97) wc = vec3(0.5, 0.65, 1.0) * (0.7 + 0.3 * sin(uTime * 7.0 + h1 * 40.0)); // TV flicker
            float skyT = clamp((vWorld.y + 160.0) / 400.0, 0.0, 1.0);
            vec3 glass = mix(uFacade * 0.35, mix(uSkyHorizon, uSkyTop, skyT), uGlassSky * (style < 0.5 ? 1.0 : 0.6));
            vec3 wall = uFacade * uFacadeLight * (0.85 + 0.3 * hash12(vec2(face, seed * 37.0))) * (side > 0.5 ? 0.8 : 1.0);
            vec3 detail = mix(wall, lit > 0.5 ? wc : glass, win);
            // far away: average colour of the pattern, so windows don't shimmer
            float area = (1.0 - 2.0 * mx) * (1.0 - 2.0 * my);
            vec3 avgWin = litP * mix(uWarm, uCool, 0.35) * 0.72 + (1.0 - litP) * glass;
            vec3 avg = mix(wall, avgWin, style > 3.5 ? 0.0 : area);
            float lod = smoothstep(0.3, 0.75, max(fw.x, fw.y));
            c = mix(detail, avg, lod);
            // lit lobby / shopfronts at street level
            if (street > 0.5 && self < 0.5) c = mix(c, uWarm * 1.1, (1.0 - smoothstep(5.5, 6.0, y)) * step(0.8, y) * 0.85);
            // vertical LED fins on the corners of glass towers
            float edge = faceW * 0.5 - abs(u);
            if (style < 0.5 && crown > 0.5) c += uAccent2 * 0.6 * (1.0 - smoothstep(0.2, 0.2 + fw.x * bayW, edge));
            // LED crown band near the top
            if (crown > 0.5) {
              float band = smoothstep(vSize.y - 7.0, vSize.y - 6.5, y) * (1.0 - smoothstep(vSize.y - 1.5, vSize.y - 1.0, y));
              float k = hero > 0.5 ? 0.55 + 0.9 * uPulse : 0.75;
              vec3 cc = mix(uAccent, uAccent2, hero > 0.5 ? 0.5 + 0.5 * sin(uTime * 0.6) : hash12(vec2(seed, 9.0)));
              c = mix(c, cc * k, band);
            }
            // wet facades shine a little
            c += uWet * 0.025 * glass;
          }
          c = mix(c, uFogColor, smoothstep(uFogNear, uFogFar, dist));
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
      fog: false,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    list.forEach((t, i) => {
      tmpM.compose(tmpP.set(t.x, t.base + t.h / 2, t.z), tmpQ.identity(), tmpS.set(t.w, t.h, t.d));
      mesh.setMatrixAt(i, tmpM);
      size[i * 3] = t.w; size[i * 3 + 1] = t.h; size[i * 3 + 2] = t.d;
      const flags = (t.base === STREET_Y ? 1 : 0) + (t.crown ? 2 : 0) + (t.id === 'supertall' ? 4 : 0) + (t.self ? 8 : 0);
      info[i * 4] = t.style; info[i * 4 + 1] = t.seed; info[i * 4 + 2] = 0; info[i * 4 + 3] = flags;
    });
    geo.setAttribute('aSize', new THREE.InstancedBufferAttribute(size, 3));
    geo.setAttribute('aInfo', new THREE.InstancedBufferAttribute(info, 4));
    mesh.frustumCulled = false;
    mesh.name = 'rooftop-towers';
    this.group.add(mesh);
  },

  // -------------------------------------------------------------------------------- elevated toll roads
  _buildHighways() {
    const pos = [], uv = [], kind = [];
    const quad = (a, b, c, d, ua, ub, uc, ud, k) => {
      for (const [p, t] of [[a, ua], [b, ub], [c, uc], [a, ua], [c, uc], [d, ud]]) { pos.push(p.x, p.y, p.z); uv.push(t[0], t[1]); kind.push(k); }
    };
    const W = HIGHWAY_W / 2;
    // axis = 'x' (runs along x at z = HIGHWAY_Z) or 'z' (runs along z at x = HIGHWAY_X)
    const road = (axis, at, y) => {
      const L = Math.sqrt(CITY_RADIUS ** 2 - at ** 2);
      const P = (s, w, h) => (axis === 'x' ? V(s, h, at + w) : V(at + w, h, s));
      const seg = 40;
      for (let s = -L; s < L; s += seg) {
        const e = Math.min(L, s + seg);
        quad(P(s, -W, y), P(e, -W, y), P(e, W, y), P(s, W, y), [s, -W], [e, -W], [e, W], [s, W], 0); // deck
        for (const sd of [-1, 1]) { // parapet walls with a light strip
          quad(P(s, sd * W, y - 1.6), P(e, sd * W, y - 1.6), P(e, sd * W, y + 1.1), P(s, sd * W, y + 1.1), [s, -1.6], [e, -1.6], [e, 1.1], [s, 1.1], 1);
        }
        // pier (concrete column with a cap) every 40 m
        const h0 = STREET_Y, h1 = y - 1.6;
        for (const [ax, az, bx, bz] of [[-1.6, -1.6, 1.6, -1.6], [1.6, -1.6, 1.6, 1.6], [1.6, 1.6, -1.6, 1.6], [-1.6, 1.6, -1.6, -1.6]]) {
          const a = P(s + ax, az, h0), b = P(s + bx, bz, h0), c2 = P(s + bx, bz, h1), d = P(s + ax, az, h1);
          quad(a, b, c2, d, [0, 0], [1, 0], [1, h1 - h0], [0, h1 - h0], 2);
        }
      }
    };
    road('x', HIGHWAY_Z, HIGHWAY_Y[0]);
    road('z', HIGHWAY_X, HIGHWAY_Y[1]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 1));
    g.computeBoundingSphere();
    this.highwayUniforms = {
      uTime: this.uTime, uTraffic: { value: 1 }, uWet: { value: 0 }, uFacade: { value: col('#1a2032') },
      uFogColor: this.uFogColor, uFogNear: this.uFogNear, uFogFar: this.uFogFar,
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.highwayUniforms,
      vertexShader: /* glsl */`
        attribute float aKind;
        varying vec2 vUv;
        varying float vKind;
        varying vec3 vWorld;
        void main() {
          vUv = uv; vKind = aKind;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorld = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }`,
      fragmentShader: /* glsl */`
        ${HASH_GLSL}
        ${CITY_GLSL}
        uniform float uTime;
        uniform float uTraffic;
        uniform float uWet;
        uniform vec3 uFacade;
        uniform vec3 uFogColor;
        uniform float uFogNear;
        uniform float uFogFar;
        varying vec2 vUv;
        varying float vKind;
        varying vec3 vWorld;
        void main() {
          float dist = length(cameraPosition - vWorld);
          float px = max(length(fwidth(vUv)), 0.02);
          vec3 c;
          if (vKind < 0.5) {
            // deck: 3 lanes each way, fast traffic
            float across = vUv.y;
            float dir = sign(across);
            float lane = floor(abs(across) / 3.4);
            float laneC = lane * 3.4 + 1.9;
            float inLane = (1.0 - smoothstep(0.85, 0.85 + px, abs(abs(across) - laneC))) * step(lane, 2.5);
            vec2 tr = traffic(vUv.x * dir, lane + (dir > 0.0 ? 3.0 : 0.0), floor(vWorld.y), uTime, 22.0, 0.62 * uTraffic, px);
            vec3 lightC = dir > 0.0 ? vec3(1.0, 0.93, 0.78) : vec3(1.0, 0.12, 0.06);
            c = vec3(0.03, 0.03, 0.035) * (1.0 + 0.6 * uWet);
            float lamp = exp(-pow((fract(vUv.x / 30.0) - 0.5) * 30.0, 2.0) / 30.0);
            c += vec3(1.0, 0.75, 0.45) * mix(lamp, 0.3, smoothstep(2.0, 6.0, px)) * 0.18;
            c = mix(c, vec3(0.06), tr.y * inLane * 0.6);
            c += lightC * tr.x * inLane * 1.7;
          } else if (vKind < 1.5) {
            // parapet: concrete with an orange light strip under the rail
            c = uFacade * 0.6;
            c += vec3(1.0, 0.6, 0.25) * 0.5 * (1.0 - smoothstep(0.12, 0.12 + px, abs(vUv.y - 0.85)));
          } else {
            // piers: lit from below by the street
            c = uFacade * (0.35 + 0.6 * exp(-vUv.y * 0.15)) + vec3(0.05, 0.035, 0.02) * exp(-vUv.y * 0.2);
          }
          c = mix(c, uFogColor, smoothstep(uFogNear, uFogFar, dist));
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
      fog: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = 'rooftop-highways';
    mesh.frustumCulled = false;
    this.group.add(mesh);
  },
};
