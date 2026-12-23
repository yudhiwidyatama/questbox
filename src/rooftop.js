// Rooftop ring scenery: a professional boxing ring on the roof of a 150 m tower in a Jakarta-style
// city at night. Around you: a lighting truss with par cans and light beams, LED strips that pulse on
// the beat, a glass balustrade, a helipad, water tanks, plant rooms, an antenna mast and a judges'
// table. Below and around: ~470 towers with procedurally lit windows, LED crowns and aviation lights,
// streets and two elevated toll roads full of moving head- and tail-lights, tower cranes slowly
// slewing, a floodlit monument in a park, a supertall with a spire, LED billboards that show your
// combo, aircraft and a helicopter crossing the sky, searchlights, stars, a moon and drifting clouds.
// Three looks: dusk, night and a rainy night (rain streaks, wet shiny surfaces, low glowing clouds).
//
// Everything is generated in code (no downloaded assets). Quest 3 budget: ~14 draw calls, no real-time
// shadows, no post-processing. Anti-aliasing: window, street and car patterns fade to their average
// colour when they get smaller than a pixel (fwidth), so the distant city doesn't shimmer.
// Comfort: everything within reach is still. Only distant things move (traffic, cranes, aircraft,
// clouds, searchlights), and nothing stands in the view cone toward the targets.
//
// The scene is split over a few modules: rooftopkit.js (helpers), rooftopcity.js (sky, streets, towers, toll roads),
// rooftopring.js (deck, ring, props, glass) and rooftopfx.js (LEDs, beams, billboards, lights, rain).

import * as THREE from 'three';
import { V } from './rooftopkit.js';
import {
  cityLayout, sunDirection, ROOFTOP_PRESETS, billboardContent,
} from './rooftopmath.js';
import { cityParts } from './rooftopcity.js';
import { ringParts } from './rooftopring.js';
import { fxParts } from './rooftopfx.js';

export class Rooftop {
  /**
   * @param {{hemi: THREE.HemisphereLight, sun: THREE.DirectionalLight}} lights scene lights; the "sun" becomes the ring's key light.
   */
  constructor({ hemi, sun } = {}) {
    this.hemi = hemi;
    this.sun = sun;
    this.group = new THREE.Group();
    this.group.name = 'rooftop';
    this.fog = new THREE.Fog(0x1c2346, 200, 1000);
    this.background = new THREE.Color(0x1c2346);
    this.uTime = { value: 0 };
    this.uPulse = { value: 0 };
    this.uFogColor = { value: new THREE.Color(0x1c2346) };
    this.uFogNear = { value: 200 };
    this.uFogFar = { value: 1000 };
    this.moonDir = V(0, 0.5, -1).normalize();
    this.presetId = null;
    this.billboardKey = null;
    this.searchLevel = 0;
    this.layout = cityLayout();

    this._buildSky();
    this._buildStreets();
    this._buildTowers();
    this._buildHighways();
    this._buildRoofDeck();
    this._buildRing();
    this._buildProps();
    this._buildGlass();
    this._buildLeds();
    this._buildBeams();
    this._buildBillboards();
    this._buildPointLights();
    this._buildRain();
    this.setPreset('night');
  }

  // -------------------------------------------------------------------------------- looks
  /** Switch look: 'dusk' | 'night' | 'rain'. */
  setPreset(id) {
    const P = ROOFTOP_PRESETS[id] || ROOFTOP_PRESETS.night;
    if (this.presetId === P.id) return;
    this.presetId = P.id;
    this.preset = P;
    const [mx, my, mz] = sunDirection(P.moon.elevation, P.moon.azimuth);
    this.moonDir.set(mx, my, mz).normalize();
    const s = this.skyUniforms;
    s.uSkyTop.value.set(P.skyTop); s.uSkyHorizon.value.set(P.skyHorizon);
    s.uGlow.value.set(P.glow); s.uGlowStrength.value = P.glowStrength;
    s.uMoonColor.value.set(P.moonColor); s.uMoonDisc.value.set(P.moonDisc); s.uMoonSize.value = P.moonSize;
    s.uStars.value = P.stars;
    s.uCloudLit.value.set(P.cloudLit); s.uCloudShade.value.set(P.cloudShade); s.uCover.value = P.cloudCover;
    // haze colour = the sky right at the horizon (incl. the city glow), so the city melts into the sky
    const fogC = new THREE.Color(P.skyHorizon).add(new THREE.Color(P.glow).multiplyScalar(P.glowStrength * 0.35));
    this.uFogColor.value.copy(fogC);
    this.uFogNear.value = P.fogNear; this.uFogFar.value = P.fogFar;
    this.fog.color.copy(fogC); this.fog.near = P.fogNear; this.fog.far = P.fogFar;
    this.background.copy(fogC);
    const tw = this.towerUniforms;
    tw.uLit.value = P.lit; tw.uFacade.value.set(P.facade); tw.uFacadeLight.value = P.facadeLight; tw.uGlassSky.value = P.glassSky;
    tw.uSkyTop.value.set(P.skyTop); tw.uSkyHorizon.value.set(P.skyHorizon);
    tw.uAccent.value.set(P.accent); tw.uAccent2.value.set(P.accent2); tw.uWet.value = P.wet;
    this.streetUniforms.uTraffic.value = P.traffic; this.streetUniforms.uWet.value = P.wet; this.streetUniforms.uLit.value = P.lit;
    this.highwayUniforms.uTraffic.value = P.traffic; this.highwayUniforms.uWet.value = P.wet; this.highwayUniforms.uFacade.value.set(P.facade);
    this.ledUniforms.uAccent.value.set(P.accent); this.ledUniforms.uAccent2.value.set(P.accent2);
    this.boardUniforms.uAccent.value.set(P.accent); this.boardUniforms.uAccent2.value.set(P.accent2);
    this.beamUniforms.uRain.value = P.rain;
    this.rainUniforms.uRain.value = P.rain;
    this.rain.visible = P.rain > 0;
    // wet look: shinier canvas, deck and metal in the rain
    const wet = P.wet;
    this.deckMat.shininess = 20 + 80 * wet; this.deckMat.specular.setScalar(0.07 + 0.35 * wet);
    this.ringMat.shininess = 12 + 60 * wet; this.ringMat.specular.setScalar(0.04 + 0.25 * wet);
    this.propsMat.shininess = 30 + 50 * wet; this.propsMat.specular.setScalar(0.13 + 0.3 * wet);
    // the floods are focused on the ring: the deck around it is darker (wet concrete darker still)
    this.deckMat.color.setScalar((this.deckMat.map ? 0.55 : 0.45) * (1 - 0.3 * wet));
    if (this.hemi) {
      this.hemi.color.set(P.hemiSky); this.hemi.groundColor.set(P.hemiGround); this.hemi.intensity = P.hemiIntensity;
    }
    if (this.sun) { // ring floodlights from above, slightly from the front-right
      this.sun.color.set(P.light); this.sun.intensity = P.lightIntensity;
      this.sun.position.set(0.35, 1, 0.25).normalize().multiplyScalar(20);
    }
    this._drawBillboards(billboardContent({ playing: false }));
  }

  /**
   * Per-frame animation.
   * @param {number} dt seconds since the last frame
   * @param {number} time seconds (any running clock)
   * @param {{pulse?: number, rest?: boolean, combo?: number, playing?: boolean}} music pulse = 1 on each beat, decaying to 0
   */
  update(dt, time, { pulse = 0, rest = true, combo = 0, playing = false } = {}) {
    this.uTime.value = time;
    this.uPulse.value = rest ? 0 : pulse;
    const P = this.preset;
    this.ledUniforms.uGain.value = rest ? 0.55 : 1;
    this.beamUniforms.uSpot.value = rest ? 0.4 : 0.55 + 0.45 * pulse;
    // searchlights brighten as the combo grows
    const target = playing && !rest ? 0.25 + 0.75 * Math.min(combo, 30) / 30 : P.id === 'dusk' ? 0.05 : 0.2;
    this.searchLevel += (target - this.searchLevel) * Math.min(1, dt * 1.5);
    this.beamUniforms.uSearch.value = this.searchLevel;
    this.boardUniforms.uBright.value = rest ? 0.7 : 1;
    // redraw the billboards when the content changes: at once for a new mode, at most ~3x a second for combo counts
    const content = billboardContent({ rest, combo, playing });
    if (content.key !== this.billboardKey && (content.mode !== this.boardMode || time - this.boardDrawnAt > 0.33)) {
      this._drawBillboards(content);
      this.boardDrawnAt = time;
    }
    this._updateMovers(time);
  }
}

Object.assign(Rooftop.prototype, cityParts, ringParts, fxParts);
