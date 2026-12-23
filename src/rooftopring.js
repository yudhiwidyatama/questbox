// Rooftop scenery, within reach: the roof deck, the ring (canvas + skirt), every merged prop (ring hardware,
// lighting truss, penthouse, water tanks, HVAC, helipad, planters, far landmarks, tower cranes) and the glass
// balustrade. Mixed into the Rooftop class (methods use `this`).

import * as THREE from 'three';
import {
  col, V, Builder, UNIT_BOX, rodGeo, compose, truss, makeRingTexture, makePaverTexture,
} from './rooftopkit.js';
import {
  RING_HALF, APRON, POST_INSET, RING_H, ROOF_Y, ROPE_HEIGHTS, POST_HEIGHT, ROOF, STREET_Y, TRUSS_HALF, TRUSS_Y, MONUMENT, rng,
} from './rooftopmath.js';

export const ringParts = {
  // -------------------------------------------------------------------------------- roof deck
  _buildRoofDeck() {
    const w = ROOF.x1 - ROOF.x0, d = ROOF.z1 - ROOF.z0;
    const g = new THREE.PlaneGeometry(w, d);
    g.rotateX(-Math.PI / 2);
    g.translate((ROOF.x0 + ROOF.x1) / 2, ROOF_Y, (ROOF.z0 + ROOF.z1) / 2);
    const tex = makePaverTexture();
    if (tex) tex.repeat.set(w / 4.8, d / 4.8);
    this.deckMat = new THREE.MeshPhongMaterial({ color: tex ? 0xffffff : 0x7d7a76, map: tex, shininess: 20, specular: 0x111111 });
    const deck = new THREE.Mesh(g, this.deckMat);
    deck.name = 'rooftop-deck';
    this.group.add(deck);
  },

  // -------------------------------------------------------------------------------- ring (canvas + skirt)
  _buildRing() {
    const E = RING_HALF + APRON, top = 0, bot = ROOF_Y;
    const pos = [], nor = [], uv = [];
    const push = (p, n, t) => { pos.push(...p); nor.push(...n); uv.push(...t); };
    // canvas top: maps to the upper 1024 px (v from 128/1152 to 1)
    const v0 = 128 / 1152;
    const tv = (z) => v0 + (1 - v0) * ((E - z) / (2 * E)); // canvas y grows toward +z (texture top = -z side)
    const tu = (x) => (x + E) / (2 * E);
    const quadTop = [[-E, -E], [E, -E], [E, E], [-E, E]];
    for (const idx of [0, 2, 1, 0, 3, 2]) {
      const [x, z] = quadTop[idx];
      push([x, top, z], [0, 1, 0], [tu(x), tv(z)]);
    }
    // skirt: four sides mapped to the banner strip (v 0..128/1152)
    const sides = [
      [V(-E, 0, -E), V(E, 0, -E), V(0, 0, -1)],
      [V(E, 0, -E), V(E, 0, E), V(1, 0, 0)],
      [V(E, 0, E), V(-E, 0, E), V(0, 0, 1)],
      [V(-E, 0, E), V(-E, 0, -E), V(-1, 0, 0)],
    ];
    for (const [a, b, n] of sides) {
      const A = [a.x, top, a.z], B = [b.x, top, b.z], C = [b.x, bot, b.z], D = [a.x, bot, a.z];
      // outward-facing: A-B-C, A-C-D
      for (const [p, t] of [[A, [1, v0]], [B, [0, v0]], [C, [0, 0]], [A, [1, v0]], [C, [0, 0]], [D, [1, 0]]]) push(p, [n.x, 0, n.z], t);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeBoundingSphere();
    const tex = makeRingTexture();
    this.ringMat = new THREE.MeshPhongMaterial({ color: tex ? 0xffffff : 0x254270, map: tex, shininess: 12, specular: 0x0a0a0a });
    const ring = new THREE.Mesh(g, this.ringMat);
    ring.name = 'rooftop-ring';
    this.group.add(ring);
  },

  // -------------------------------------------------------------------------------- props (one merged mesh)
  _buildProps() {
    const b = new Builder();
    const r = rng(77);
    const C = {
      concrete: col('#8a8782'), concreteDk: col('#5d5b58'), steel: col('#9aa3ad'), steelDk: col('#4a5058'),
      chrome: col('#d6dde6'), black: col('#17181c'), rope: col('#f2f2f2'), ropeRed: col('#c8202c'),
      red: col('#c22430'), blue: col('#2459c4'), white: col('#e9ecf2'), navy: col('#16213d'),
      wood: col('#8a5a32'), woodDk: col('#5a3a20'), green: col('#2f5a2a'), greenDk: col('#1f3e1e'),
      paint: col('#c9c4b8'), yellow: col('#e0b81e'), tank: col('#b8bec6'), gold: col('#d9a640'),
      leather: col('#7a1a1a'), orange: col('#e8692a'),
    };
    const Y = ROOF_Y;

    // ---- roof slab edge, coping kerb, glass balustrade posts and handrail
    b.box(ROOF.x0 - 0.3, Y - 0.6, ROOF.z0 - 0.3, ROOF.x1 + 0.3, Y - 0.01, ROOF.z1 + 0.3, C.concreteDk);
    const kerb = 0.28;
    const edges = [
      [V(ROOF.x0, 0, ROOF.z0), V(ROOF.x1, 0, ROOF.z0)], [V(ROOF.x1, 0, ROOF.z0), V(ROOF.x1, 0, ROOF.z1)],
      [V(ROOF.x1, 0, ROOF.z1), V(ROOF.x0, 0, ROOF.z1)], [V(ROOF.x0, 0, ROOF.z1), V(ROOF.x0, 0, ROOF.z0)],
    ];
    this.glassPanels = [];
    for (const [a, c] of edges) {
      const len = a.distanceTo(c), dir = c.clone().sub(a).normalize();
      const mid = a.clone().add(c).multiplyScalar(0.5);
      const ang = Math.atan2(-dir.z, dir.x);
      b.add(UNIT_BOX, compose(mid.x, Y + kerb / 2, mid.z, ang, V(len + 0.3, kerb, 0.3)), C.concrete);
      const n = Math.round(len / 1.5);
      for (let i = 0; i <= n; i++) {
        const p = a.clone().addScaledVector(dir, (len * i) / n);
        b.box(p.x - 0.03, Y + kerb, p.z - 0.03, p.x + 0.03, Y + 1.15, p.z + 0.03, C.chrome);
        if (i < n) this.glassPanels.push([p.clone(), a.clone().addScaledVector(dir, (len * (i + 1)) / n)]);
      }
      b.rod(V(a.x, Y + 1.17, a.z), V(c.x, Y + 1.17, c.z), 0.035, C.chrome, 8);
    }

    // ---- ring hardware: corner posts, turnbuckle pads, ropes, spacers
    const P = RING_HALF + POST_INSET;
    const corners = [[-P, -P], [P, -P], [P, P], [-P, P]];
    const padColor = (x, z) => (x < 0 && z > 0 ? C.red : x > 0 && z < 0 ? C.blue : C.white);
    for (const [x, z] of corners) {
      b.add(rodGeo(14), compose(x, POST_HEIGHT / 2, z, 0, V(0.065, POST_HEIGHT, 0.065)), C.chrome);
      b.add(rodGeo(14), compose(x, 0.02, z, 0, V(0.16, 0.04, 0.16)), C.steelDk); // base plate
      // corner pad faces the ring centre
      const ix = x - Math.sign(x) * 0.12, iz = z - Math.sign(z) * 0.12;
      b.add(UNIT_BOX, compose(ix, 0.9, iz, Math.PI / 4, V(0.26, 1.2, 0.16)), padColor(x, z));
      b.add(UNIT_BOX, compose(ix, 1.51, iz, Math.PI / 4, V(0.27, 0.03, 0.17)), C.black);
      for (const h of ROPE_HEIGHTS) { // turnbuckles
        b.add(rodGeo(8), compose(x - Math.sign(x) * 0.06, h, z - Math.sign(z) * 0.06, 0, V(0.03, 0.1, 0.03)), C.steelDk);
      }
    }
    ROPE_HEIGHTS.forEach((h, k) => {
      const rc = k === ROPE_HEIGHTS.length - 1 || k === 0 ? C.ropeRed : C.rope;
      for (let i = 0; i < 4; i++) {
        const [x1, z1] = corners[i], [x2, z2] = corners[(i + 1) % 4];
        const a = V(x1 - Math.sign(x1) * 0.08, h, z1 - Math.sign(z1) * 0.08), c = V(x2 - Math.sign(x2) * 0.08, h, z2 - Math.sign(z2) * 0.08);
        const mid = a.clone().add(c).multiplyScalar(0.5).add(V(0, -0.012, 0)); // a hint of sag
        const curve = new THREE.CatmullRomCurve3([a, a.clone().lerp(mid, 0.5).add(V(0, -0.006, 0)), mid, c.clone().lerp(mid, 0.5).add(V(0, -0.006, 0)), c]);
        b.add(new THREE.TubeGeometry(curve, 32, 0.024, 8, false), null, rc);
        // rope spacers (vertical straps) at 1/3 and 2/3
        if (k === 0) {
          for (const t of [1 / 3, 2 / 3]) {
            const p = a.clone().lerp(c, t);
            const ang = Math.atan2(-(c.z - a.z), c.x - a.x);
            b.add(UNIT_BOX, compose(p.x, (ROPE_HEIGHTS[0] + ROPE_HEIGHTS[3]) / 2, p.z, ang, V(0.06, ROPE_HEIGHTS[3] - ROPE_HEIGHTS[0] + 0.06, 0.055)), C.navy);
          }
        }
      }
    });
    // ring steps (red corner side) and corner stools, buckets, a towel over the top rope
    for (let i = 0; i < 3; i++) {
      const y1 = Y + ((i + 1) * RING_H) / 3.2;
      b.box(-RING_HALF - APRON - 1.2 + i * 0.36, Y, 2.6, -RING_HALF - APRON, y1, 3.6, i % 2 ? C.steelDk : C.steel);
    }
    b.rod(V(-RING_HALF - APRON - 1.2, Y + 0.9, 2.6), V(-RING_HALF - APRON, 0.9, 2.6), 0.02, C.chrome);
    b.rod(V(-RING_HALF - APRON - 1.2, Y + 0.9, 3.6), V(-RING_HALF - APRON, 0.9, 3.6), 0.02, C.chrome);
    for (const [x, z, cc] of [[-P - 0.62, P + 0.62, C.red], [P + 0.62, -P - 0.62, C.blue]]) {
      const sy = Y; // stools stand on the roof deck just outside the corner
      b.add(rodGeo(16), compose(x, sy + 0.62, z, 0, V(0.22, 0.06, 0.22)), cc);
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + 0.4;
        b.rod(V(x + Math.cos(a) * 0.16, sy, z + Math.sin(a) * 0.16), V(x + Math.cos(a) * 0.1, sy + 0.6, z + Math.sin(a) * 0.1), 0.014, C.chrome, 5);
      }
      b.add(rodGeo(12), compose(x + 0.45 * Math.sign(x), sy + 0.18, z, 0, V(0.15, 0.36, 0.15)), C.white);   // water bucket
      b.add(rodGeo(12), compose(x, sy + 0.14, z + 0.45 * Math.sign(z), 0, V(0.13, 0.28, 0.13)), C.steelDk); // spit bucket
    }
    b.add(UNIT_BOX, compose(-P + 0.5, ROPE_HEIGHTS[3] - 0.17, P + 0.03, 0, V(0.5, 0.36, 0.02)), C.white); // towel

    // ---- lighting truss: 4 towers + square frame, par cans, line-array speakers
    const T = TRUSS_HALF;
    const trussCol = C.steelDk;
    for (const [x, z] of [[-T, -T], [T, -T], [T, T], [-T, T]]) {
      truss(b, V(x, Y + 0.15, z), V(x, TRUSS_Y, z), 0.3, trussCol);
      b.box(x - 0.4, Y, z - 0.4, x + 0.4, Y + 0.15, z + 0.4, C.black); // base plate
      b.box(x - 0.22, TRUSS_Y - 0.22, z - 0.22, x + 0.22, TRUSS_Y + 0.22, z + 0.22, C.steel); // corner block
    }
    for (let i = 0; i < 4; i++) {
      const [x1, z1] = [[-T, -T], [T, -T], [T, T], [-T, T]][i], [x2, z2] = [[-T, -T], [T, -T], [T, T], [-T, T]][(i + 1) % 4];
      truss(b, V(x1, TRUSS_Y, z1), V(x2, TRUSS_Y, z2), 0.3, trussCol);
    }
    // par cans hang under the frame and aim at the ring
    this.lampLenses = [];
    for (let s = 0; s < 4; s++) {
      for (let k = 0; k < 6; k++) {
        const t = (k + 0.5) / 6 * 2 - 1;
        const x = s === 0 ? t * T : s === 1 ? T : s === 2 ? -t * T : -T;
        const z = s === 0 ? -T : s === 1 ? t * T : s === 2 ? T : -t * T;
        const pos = V(x, TRUSS_Y - 0.35, z);
        const aim = V(x * 0.35, 0, z * 0.35);
        const dir = aim.clone().sub(pos).normalize();
        const q = new THREE.Quaternion().setFromUnitVectors(V(0, -1, 0), dir);
        b.add(rodGeo(10), new THREE.Matrix4().compose(pos, q, V(0.11, 0.32, 0.11)), C.black);
        b.rod(pos, V(x, TRUSS_Y - 0.15, z), 0.015, C.steel, 4); // clamp
        this.lampLenses.push({ pos: pos.clone().addScaledVector(dir, 0.17), dir, slot: (s + k) % 2 ? 1 : 2 });
      }
    }
    for (const [x, z] of [[-T, T], [T, T], [-T, -T], [T, -T]]) { // line arrays at the corners, angled down
      for (let k = 0; k < 4; k++) {
        const yy = TRUSS_Y - 0.5 - k * 0.32;
        b.add(UNIT_BOX, compose(x * 1.05, yy, z * 1.05, Math.atan2(-x, -z), V(0.7, 0.28, 0.45), 0.08 * k), C.black);
      }
    }

    // ---- judges' table with chairs, bell and a TV camera
    b.box(-1.3, Y + 0.72, 6.2, 1.3, Y + 0.76, 7.0, C.black);
    b.box(-1.28, Y, 6.22, 1.28, Y + 0.72, 6.28, C.navy); // front panel
    for (const x of [-0.85, 0, 0.85]) {
      b.box(x - 0.24, Y + 0.45, 7.3, x + 0.24, Y + 0.5, 7.75, C.black);
      b.box(x - 0.24, Y + 0.5, 7.72, x + 0.24, Y + 1.0, 7.77, C.black);
      for (const [dx, dz] of [[-0.2, 7.34], [0.2, 7.34], [-0.2, 7.72], [0.2, 7.72]]) b.box(x + dx - 0.015, Y, dz - 0.015, x + dx + 0.015, Y + 0.45, dz + 0.015, C.steel);
    }
    b.add(new THREE.SphereGeometry(0.12, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), compose(1.0, Y + 0.84, 6.6), C.gold); // bell
    b.box(0.92, Y + 0.76, 6.52, 1.08, Y + 0.84, 6.68, C.woodDk);
    const cam = V(-6.6, Y, -1.0);
    for (let k = 0; k < 3; k++) { const a = (k / 3) * Math.PI * 2; b.rod(cam.clone().add(V(Math.cos(a) * 0.45, 0, Math.sin(a) * 0.45)), cam.clone().add(V(0, 1.35, 0)), 0.015, C.black, 4); }
    b.add(UNIT_BOX, compose(cam.x, Y + 1.5, cam.z, -Math.PI / 2 + 0.25, V(0.55, 0.3, 0.25)), C.black);
    b.add(rodGeo(10), compose(cam.x + 0.33, Y + 1.5, cam.z + 0.08, 0, V(0.09, 0.2, 0.09), 0, Math.PI / 2), C.steelDk);

    // ---- stair / lift penthouse with antenna mast
    const ph = { x0: -15, x1: -8, z0: 14, z1: 21, h: 3.4 };
    b.box(ph.x0, Y, ph.z0, ph.x1, Y + ph.h, ph.z1, C.paint);
    b.box(ph.x0 - 0.15, Y + ph.h, ph.z0 - 0.15, ph.x1 + 0.15, Y + ph.h + 0.25, ph.z1 + 0.15, C.concreteDk);
    b.box(-11.9, Y, ph.z0 - 0.02, -10.9, Y + 2.2, ph.z0, C.steelDk); // door
    b.box(-12.0, Y + 2.25, ph.z0 - 0.25, -10.8, Y + 2.3, ph.z0, C.concreteDk); // canopy
    b.box(-14.4, Y + ph.h + 0.25, 15, -12.4, Y + ph.h + 1.4, 16.4, C.tank); // lift motor room AC
    const mast = V(-10, Y + ph.h + 0.25, 19.5);
    this.mastTop = mast.clone().add(V(0, 14, 0));
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2;
      b.rod(mast.clone().add(V(Math.cos(a) * 0.35, 0, Math.sin(a) * 0.35)), this.mastTop.clone().add(V(Math.cos(a) * 0.06, 0, Math.sin(a) * 0.06)), 0.03, C.white, 5);
    }
    for (let i = 0; i < 18; i++) {
      const t0 = i / 18, t1 = (i + 1) / 18;
      const ra = 0.35 - 0.29 * t0, rb = 0.35 - 0.29 * t1;
      const a0 = (i % 3) * (Math.PI * 2 / 3), a1 = a0 + Math.PI * 2 / 3;
      b.rod(mast.clone().add(V(Math.cos(a0) * ra, 14 * t0, Math.sin(a0) * ra)), mast.clone().add(V(Math.cos(a1) * rb, 14 * t1, Math.sin(a1) * rb)), 0.012, i % 2 ? C.red : C.white, 4);
    }
    for (const [h, a] of [[6, 0.3], [9, 2.4], [11.5, 4.2]]) { // microwave dishes
      b.add(new THREE.CylinderGeometry(0.4, 0.4, 0.18, 14), compose(mast.x + Math.cos(a) * 0.5, mast.y + h, mast.z + Math.sin(a) * 0.5, -a, 1, 0, Math.PI / 2), C.white);
    }

    // ---- water tanks on a steel stand with a ladder
    for (const z of [17, 21.5]) {
      const x = 15.5, base = Y + 1.6;
      for (const [dx, dz] of [[-1.2, -1.2], [1.2, -1.2], [1.2, 1.2], [-1.2, 1.2]]) b.rod(V(x + dx, Y, z + dz), V(x + dx, base, z + dz), 0.06, C.steelDk);
      b.box(x - 1.45, base - 0.12, z - 1.45, x + 1.45, base, z + 1.45, C.steelDk);
      b.add(new THREE.CylinderGeometry(1.35, 1.35, 2.6, 24, 6), compose(x, base + 1.3, z), (lx, ly) => (Math.abs(ly % 0.45) < 0.04 ? C.steel : C.tank));
      b.add(new THREE.CylinderGeometry(1.38, 0.3, 0.4, 24), compose(x, base + 2.8, z), C.tank);
      b.rod(V(x - 1.4, Y, z), V(x - 1.4, base + 2.8, z), 0.02, C.steel, 4);
      b.rod(V(x - 1.4, Y, z + 0.4), V(x - 1.4, base + 2.8, z + 0.4), 0.02, C.steel, 4);
      for (let i = 0; i < 14; i++) b.rod(V(x - 1.4, Y + 0.3 * (i + 1), z), V(x - 1.4, Y + 0.3 * (i + 1), z + 0.4), 0.012, C.steel, 4);
      b.rod(V(x - 0.6, Y + 0.1, z + 1.2), V(x - 0.6, base + 0.2, z + 1.2), 0.07, C.steel); // pipe
    }
    b.rod(V(14.9, Y + 0.12, 18.2), V(14.9, Y + 0.12, -4), 0.07, C.steel); // pipe run along the deck
    b.rod(V(14.9, Y + 0.12, -4), V(19.5, Y + 0.12, -4), 0.07, C.steel);

    // ---- HVAC condenser units with fans and a cable tray
    for (const [x, z] of [[11.5, 3], [11.5, 6.4], [11.5, 9.8], [16.5, 3], [16.5, 6.4]]) {
      b.box(x - 1.3, Y, z - 1.4, x + 1.3, Y + 1.5, z + 1.4, (lx, ly) => (Math.abs(((ly + 0.5) * 12) % 1) < 0.18 ? C.steelDk : C.steel));
      for (const dz of [-0.65, 0.65]) {
        b.add(new THREE.CylinderGeometry(0.55, 0.55, 0.12, 20), compose(x, Y + 1.56, z + dz), C.steelDk);
        b.add(new THREE.TorusGeometry(0.55, 0.04, 6, 20), compose(x, Y + 1.62, z + dz, 0, 1, Math.PI / 2), C.black);
        b.box(x - 0.5, Y + 1.63, z + dz - 0.04, x + 0.5, Y + 1.65, z + dz + 0.04, C.black);
        b.box(x - 0.04, Y + 1.63, z + dz - 0.5, x + 0.04, Y + 1.65, z + dz + 0.5, C.black);
      }
    }
    b.box(9.8, Y + 0.3, -2, 10.2, Y + 0.4, 12, C.steelDk);
    for (let z = -2; z <= 12; z += 2) b.box(9.85, Y, z - 0.04, 10.15, Y + 0.3, z + 0.04, C.steelDk);

    // ---- helipad
    const hp = V(0, Y + 0.012, 17.5), R = 6.8;
    b.add(new THREE.CircleGeometry(R, 48), compose(hp.x, hp.y, hp.z, 0, 1, -Math.PI / 2), C.concreteDk);
    b.add(new THREE.RingGeometry(R - 0.55, R - 0.25, 48), compose(hp.x, hp.y + 0.004, hp.z, 0, 1, -Math.PI / 2), C.yellow);
    b.add(new THREE.RingGeometry(3.2, 3.45, 48), compose(hp.x, hp.y + 0.004, hp.z, 0, 1, -Math.PI / 2), C.white);
    b.box(-1.4, hp.y, hp.z - 1.9, -0.8, hp.y + 0.01, hp.z + 1.9, C.white); // H
    b.box(0.8, hp.y, hp.z - 1.9, 1.4, hp.y + 0.01, hp.z + 1.9, C.white);
    b.box(-0.8, hp.y, hp.z - 0.3, 0.8, hp.y + 0.01, hp.z + 0.3, C.white);
    this.helipad = { center: hp, R };
    // windsock
    b.rod(V(18.6, Y, 24.6), V(18.6, Y + 4.2, 24.6), 0.04, C.white, 6);
    b.add(new THREE.CylinderGeometry(0.16, 0.3, 1.5, 12, 4, true), compose(19.25, Y + 4.05, 24.6, 0, 1, 0, Math.PI / 2 - 0.25), (lx, ly) => ((Math.floor((ly + 0.75) / 0.3) % 2) ? C.white : C.orange));

    // ---- planters with frangipani trees, benches, a heavy-bag rack
    const tree = (x, z, s) => {
      b.box(x - 0.7, Y, z - 0.7, x + 0.7, Y + 0.55, z + 0.7, C.concreteDk);
      b.box(x - 0.62, Y + 0.5, z - 0.62, x + 0.62, Y + 0.56, z + 0.62, col('#3b2a1c'));
      const top = V(x + (r() - 0.5) * 0.3, Y + 0.55 + 1.7 * s, z + (r() - 0.5) * 0.3);
      b.rod(V(x, Y + 0.55, z), top, 0.07 * s, C.woodDk, 6);
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + r();
        const tip = top.clone().add(V(Math.cos(a) * 0.7 * s, 0.35 * s, Math.sin(a) * 0.7 * s));
        b.rod(top, tip, 0.045 * s, C.woodDk, 5);
        b.add(new THREE.IcosahedronGeometry(0.42 * s, 0), compose(tip.x, tip.y + 0.12, tip.z, r() * 3, V(1, 0.6, 1)), k % 2 ? C.green : C.greenDk);
        for (let j = 0; j < 3; j++) b.add(new THREE.IcosahedronGeometry(0.06, 0), compose(tip.x + (r() - 0.5) * 0.5, tip.y + 0.32, tip.z + (r() - 0.5) * 0.5), col('#fff4e0'));
      }
    };
    for (const [x, z] of [[-18.2, -7.8], [18.2, -7.8], [-18.2, 1], [18.2, 13], [-18.2, 9], [-4, 24.6], [6, 24.6]]) tree(x, z, 0.9 + r() * 0.4);
    for (const [x, z, ry] of [[-18.3, -3.5, Math.PI / 2], [-18.3, 5, Math.PI / 2], [3, 24.8, 0]]) {
      const m = compose(x, Y, z, ry);
      for (let k = 0; k < 4; k++) b.add(UNIT_BOX, m.clone().multiply(compose(0, 0.45, -0.2 + k * 0.13, 0, V(1.8, 0.04, 0.1))), C.wood);
      for (const dx of [-0.75, 0.75]) b.add(UNIT_BOX, m.clone().multiply(compose(dx, 0.22, 0, 0, V(0.06, 0.45, 0.5))), C.black);
    }
    const bag = V(-15.5, Y, 4);
    b.rod(bag.clone().add(V(-1.2, 0, 0)), bag.clone().add(V(-1.2, 2.8, 0)), 0.06, C.black);
    b.rod(bag.clone().add(V(1.2, 0, 0)), bag.clone().add(V(1.2, 2.8, 0)), 0.06, C.black);
    b.rod(bag.clone().add(V(-1.3, 2.8, 0)), bag.clone().add(V(1.3, 2.8, 0)), 0.06, C.black);
    b.rod(bag.clone().add(V(0, 2.8, 0)), bag.clone().add(V(0, 2.2, 0)), 0.01, C.steel, 4);
    b.add(new THREE.CylinderGeometry(0.19, 0.19, 1.2, 16), compose(bag.x, bag.y + 1.6, bag.z), (lx, ly) => (ly > 0.5 || ly < -0.55 ? C.black : C.leather));

    // ---- our tower's crown below the deck (fins), visible when you look over the glass
    for (let x = ROOF.x0; x <= ROOF.x1; x += 2.5) {
      for (const z of [ROOF.z0 - 0.32, ROOF.z1 + 0.32]) b.box(x - 0.1, Y - 6, z - 0.1, x + 0.1, Y - 0.6, z + 0.1, C.concreteDk);
    }

    // ---- far landmarks: the floodlit monument in the park and the supertall's spire
    const M = MONUMENT, my = STREET_Y;
    b.box(M.x - 45, my, M.z - 45, M.x + 45, my + 0.3, M.z + 45, col('#202820')); // plaza
    b.box(M.x - 22, my, M.z - 22, M.x + 22, my + 3, M.z + 22, C.paint);
    b.add(new THREE.CylinderGeometry(26, 15, 14, 4, 1), compose(M.x, my + 3 + 7, M.z, Math.PI / 4), C.white); // cup platform
    b.add(new THREE.CylinderGeometry(3.2, 6.5, M.h - 17 - 14, 4, 6), compose(M.x, my + 17 + (M.h - 31) / 2, M.z, Math.PI / 4),
      (lx, ly) => C.white.clone().multiplyScalar(0.75 + 0.35 * Math.max(0, -ly) / 50)); // floodlit shaft
    b.add(new THREE.CylinderGeometry(4.5, 3.4, 4, 8), compose(M.x, my + M.h - 12, M.z), C.paint);
    this.flameAt = V(M.x, my + M.h - 6, M.z);
    const st = this.layout.find((t) => t.id === 'supertall');
    if (st) {
      const top = st.base + st.h;
      b.add(new THREE.CylinderGeometry(0.6, 3, st.spire, 8), compose(st.x, top + st.spire / 2, st.z), C.steel);
      b.box(st.x - st.w * 0.3, top, st.z - st.d * 0.3, st.x + st.w * 0.3, top + 8, st.z + st.d * 0.3, C.steelDk);
      this.spireTop = V(st.x, top + st.spire, st.z);
    }

    // ---- tower cranes on construction sites (slowly slewing)
    this.cranes = [];
    const want = [[-260, -380], [420, -150], [-420, 160], [140, -520]];
    for (const [wx, wz] of want) {
      let best = null, bd = Infinity;
      for (const t of this.layout) {
        if (t.roofBox || t.tier || t.hero || t.self || t.h < 60 || t.h > 200) continue;
        const d = Math.hypot(t.x - wx, t.z - wz);
        if (d < bd) { bd = d; best = t; }
      }
      if (!best) continue;
      const base = V(best.x + best.w * 0.2, (best.topY ?? best.base + best.h), best.z - best.d * 0.15);
      const H = 38, jib = 48, cj = 15, yel = C.yellow;
      b.setPivot(0, 0, 0, 0);
      truss(b, base, base.clone().add(V(0, H, 0)), 1.8, yel);
      b.setPivot(base.x, base.z, 0.05 + r() * 0.04, r() * 6);
      const top = base.clone().add(V(0, H, 0));
      truss(b, top.clone().add(V(-cj, 0.8, 0)), top.clone().add(V(jib, 0.8, 0)), 1.4, yel);
      b.box(top.x - 1.4, top.y, top.z - 1.2, top.x + 1.4, top.y + 2.6, top.z + 1.2, C.white); // cab
      b.box(top.x - cj - 0.5, top.y - 1.5, top.z - 1, top.x - cj + 4, top.y + 0.6, top.z + 1, C.concreteDk); // counterweights
      b.rod(top.clone().add(V(0, 8, 0)), top.clone().add(V(jib * 0.7, 1.5, 0)), 0.08, C.steel, 4); // tie bars
      b.rod(top.clone().add(V(0, 8, 0)), top.clone().add(V(-cj, 1.5, 0)), 0.08, C.steel, 4);
      truss(b, top, top.clone().add(V(0, 8, 0)), 1.2, yel);
      b.rod(top.clone().add(V(jib * 0.55, 0.3, 0)), top.clone().add(V(jib * 0.55, -14, 0)), 0.05, C.black, 4); // hook line
      b.box(top.x + jib * 0.55 - 0.6, top.y - 15, top.z - 0.6, top.x + jib * 0.55 + 0.6, top.y - 14, top.z + 0.6, C.orange);
      b.setPivot(0, 0, 0, 0);
      this.cranes.push(top.clone().add(V(0, 8.5, 0)));
    }

    this.propsMat = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 30, specular: 0x222222 });
    this.propsMat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.uTime;
      const slew = /* glsl */`
        float slewA = aPivot.z != 0.0 ? sin(uTime * aPivot.z + aPivot.w) * 0.9 : 0.0;
        mat2 slewR = mat2(cos(slewA), -sin(slewA), sin(slewA), cos(slewA));`;
      sh.vertexShader = `attribute vec4 aPivot;\nuniform float uTime;\n${sh.vertexShader}`
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        ${slew}
        objectNormal.xz = slewR * objectNormal.xz;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed.xz = slewR * (transformed.xz - aPivot.xy) + aPivot.xy;`);
    };
    this.propsMat.customProgramCacheKey = () => 'questbox-rooftop-props';
    const props = new THREE.Mesh(b.build(), this.propsMat);
    props.name = 'rooftop-props';
    props.frustumCulled = false;
    this.group.add(props);
  },

  // -------------------------------------------------------------------------------- glass balustrade
  _buildGlass() {
    const pos = [], nor = [];
    const Y = ROOF_Y + 0.28, H = 0.86;
    for (const [a, c] of this.glassPanels) {
      const n = V(-(c.z - a.z), 0, c.x - a.x).normalize();
      const A = [a.x, Y, a.z], B = [c.x, Y, c.z], Cc = [c.x, Y + H, c.z], D = [a.x, Y + H, a.z];
      for (const p of [A, B, Cc, A, Cc, D]) { pos.push(...p); nor.push(n.x, n.y, n.z); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.computeBoundingSphere();
    this.glassMat = new THREE.MeshPhongMaterial({
      color: 0x9fc4d8, transparent: true, opacity: 0.14, shininess: 120, specular: 0x666666,
      side: THREE.DoubleSide, depthWrite: false,
    });
    const glass = new THREE.Mesh(g, this.glassMat);
    glass.name = 'rooftop-glass';
    glass.renderOrder = 4;
    this.group.add(glass);
  },
};
