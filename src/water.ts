// What fills the space between the camera and everything else: haze that
// makes the lamp beams visible, the murk of the brine, and marine snow.

import * as THREE from 'three';
import { LAMP_GLSL, type Lamps } from './lamps';
import { NO_REFLECT_LAYER } from './mirror';

/**
 * Sheets facing the camera at these depths, back to front. Each one adds the
 * light scattered by the water in its slab, which is a cheap way to march
 * through the volume.
 */
const SHEETS = [-34, -26, -19, -14, -10, -7, -4.5, -2.5, -0.9, 1, 3, 6, 9.5];

const NOISE_GLSL = /* glsl */ `
float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float noise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
`;

const HAZE_VERT = /* glsl */ `
attribute float aThick;
varying vec3 vWorld;
varying float vThick;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vThick = aThick;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const HAZE_FRAG = /* glsl */ `
${LAMP_GLSL}
${NOISE_GLSL}
uniform float uTime;
varying vec3 vWorld;
varying float vThick;

void main() {
  // Each sheet stands in for a slab of water. Sample a random height within
  // the slab along the line of sight, so the sheets blend into a smooth
  // volume instead of showing as stripes where they cross the brine surface.
  float climb = (vWorld.y - cameraPosition.y) / max(cameraPosition.z - vWorld.z, 0.5);
  float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233)) + uTime) * 43758.5453) - 0.5;
  float spread = abs(climb) * vThick;
  float y = vWorld.y + jitter * spread;
  float soft = 0.06 + 0.25 * spread;
  // 1 inside the brine, 0 in the seawater above it.
  float brine = smoothstep(soft, -soft, y);
  // A band of haze sits right on the interface.
  float layer = exp(-pow(y / (0.2 + 0.5 * spread), 2.0)) * 0.2 / (0.2 + 0.5 * spread);
  vec3 drift = vec3(uTime * 0.02, uTime * 0.008, uTime * 0.015);
  float clumps = 0.45 + 1.1 * noise(vWorld * vec3(0.4, 0.7, 0.4) + drift);
  float wisps = 0.5 + noise(vWorld * vec3(1.3, 3.0, 1.3) - drift * 2.0);

  float scatter = 0.0007 + brine * 0.0013 * clumps + layer * 0.002 * wisps;
  vec3 tint = mix(vec3(0.62, 0.80, 0.88), vec3(0.80, 0.80, 0.60), clamp(brine + layer, 0.0, 1.0));

  float toCamera = distance(vWorld, cameraPosition);
  // Sheets fade out as the camera reaches them, so none pop when it moves.
  float fadeIn = smoothstep(0.3, 2.5, cameraPosition.z - vWorld.z);
  vec3 colour = lampLight(vWorld) * tint * scatter * vThick * exp(-toCamera * 0.03) * fadeIn;
  float blocked = (1.0 - exp(-(brine * 0.02 * clumps + layer * 0.015) * vThick)) * fadeIn;

  gl_FragColor = vec4(colour, blocked);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function buildHaze(lamps: Lamps, time: THREE.IUniform): THREE.Mesh {
  const positions: number[] = [];
  const thick: number[] = [];
  const index: number[] = [];
  SHEETS.forEach((z, i) => {
    const before = SHEETS[i - 1] ?? z - 7;
    const after = SHEETS[i + 1] ?? z + 2;
    const t = (after - before) / 2;
    const b = i * 4;
    positions.push(-70, -12, z, 70, -12, z, 70, 16, z, -70, 16, z);
    thick.push(t, t, t, t);
    index.push(b, b + 1, b + 2, b, b + 2, b + 3);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aThick', new THREE.Float32BufferAttribute(thick, 1));
  geo.setIndex(index);
  const mesh = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      uniforms: { ...lamps.uniforms, uTime: time },
      vertexShader: HAZE_VERT,
      fragmentShader: HAZE_FRAG,
      transparent: true,
      depthWrite: false,
      // Colour is added as light; alpha only dims what is behind.
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.layers.set(NO_REFLECT_LAYER);
  return mesh;
}

const SNOW_COUNT = 5000;
const SNOW_BOX = new THREE.Vector3(56, 26, 34);

const SNOW_VERT = /* glsl */ `
${LAMP_GLSL}
attribute vec2 aSeed;
uniform float uTime;
uniform float uPixels; // screen pixels per world unit at distance 1
uniform float uFocus;
uniform vec3 uBox;
uniform vec3 uCentre;
varying vec3 vLight;
varying float vSharp;

void main() {
  vec3 p = position * uBox;
  // Sink slowly, wandering a little, as marine snow does.
  p.y -= uTime * (0.05 + 0.12 * aSeed.x);
  p.x += 0.25 * sin(uTime * 0.21 + aSeed.y * 40.0);
  p.z += 0.25 * cos(uTime * 0.17 + aSeed.x * 31.0);
  // Wrap around a box that travels with the camera.
  p = mod(p - uCentre + 0.5 * uBox, uBox) - 0.5 * uBox + uCentre;

  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float dist = max(-mv.z, 0.1);
  // Flakes away from the focal distance smear into soft discs.
  float blur = abs(dist - uFocus) / uFocus;
  float size = (0.022 + 0.03 * aSeed.y) * (1.0 + 7.0 * blur * blur);
  gl_PointSize = clamp(size * uPixels / dist, 1.0, 90.0);
  vSharp = 1.0 / (1.0 + 30.0 * blur * blur * blur);
  vLight = lampLight(p) * (0.5 + aSeed.x);
}
`;

const SNOW_FRAG = /* glsl */ `
varying vec3 vLight;
varying float vSharp;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float disc = smoothstep(1.0, 0.55, d);
  gl_FragColor = vec4(vLight * vec3(0.95, 0.97, 1.0) * disc * vSharp * 0.07, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export class Water {
  readonly group = new THREE.Group();
  private time: THREE.IUniform = { value: 0 };
  private snow: Record<string, THREE.IUniform>;

  constructor(lamps: Lamps) {
    this.group.add(buildHaze(lamps, this.time));

    const positions = new Float32Array(SNOW_COUNT * 3);
    const seeds = new Float32Array(SNOW_COUNT * 2);
    let s = 12345;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < SNOW_COUNT; i++) {
      positions.set([rnd(), rnd(), rnd()], i * 3);
      seeds.set([rnd(), rnd()], i * 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 2));
    this.snow = {
      ...lamps.uniforms,
      uTime: this.time,
      uPixels: { value: 1 },
      uFocus: { value: 14 },
      uBox: { value: SNOW_BOX },
      uCentre: { value: new THREE.Vector3() },
    };
    const points = new THREE.Points(
      geo,
      new THREE.ShaderMaterial({
        uniforms: this.snow,
        vertexShader: SNOW_VERT,
        fragmentShader: SNOW_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    points.frustumCulled = false;
    points.renderOrder = 3;
    points.layers.set(NO_REFLECT_LAYER);
    this.group.add(points);
  }

  update(time: number, camera: THREE.PerspectiveCamera, viewportHeight: number): void {
    this.time.value = time;
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    this.snow.uPixels.value = viewportHeight / (2 * tan);
    this.snow.uFocus.value = camera.position.z;
    // Keep the snow box around the camera, reaching from just behind it into the distance.
    (this.snow.uCentre.value as THREE.Vector3).set(
      camera.position.x,
      camera.position.y,
      camera.position.z + 1 - SNOW_BOX.z / 2,
    );
  }
}
