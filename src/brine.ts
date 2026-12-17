// The surface of the brine pool. Brine and seawater barely differ in how
// they bend light, so the interface is not a mirror like a lake: what the
// camera sees is the haze that collects there, catching the lamps, and
// glints off its slow, heavy waves.

import * as THREE from 'three';
import type { Body } from './body';
import { LAMP_GLSL, type Lamps } from './lamps';
import { NO_REFLECT_LAYER, type Mirror } from './mirror';

const GRID_W = 192;
const GRID_D = 128;
const CELL = 0.125;
const X0 = -(GRID_W * CELL) / 2;
/** The surface is cut away just in front of the swim plane so the eel is never hidden. */
const Z_FRONT = 0.5;
const Z0 = Z_FRONT - GRID_D * CELL;
/** Ripples on a density interface are far slower than ripples on a pond. */
const WAVE_SPEED = 1.5;
const DAMPING = 0.5;
const STEP = 1 / 60;

const VERT = /* glsl */ `
uniform mat4 uMirrorMatrix;
varying vec3 vWorld;
varying vec4 vMirror;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vMirror = uMirrorMatrix * w;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const FRAG = /* glsl */ `
${LAMP_GLSL}
uniform sampler2D uRipples;
uniform vec4 uGrid; // x0, z0, 1/width, 1/depth
uniform float uCell;
uniform float uTime;
uniform float uFront;
uniform sampler2D uMirror;
uniform float uMirrorOn;
varying vec3 vWorld;
varying vec4 vMirror;

float ripple(vec2 xz) {
  vec2 uv = (xz - uGrid.xy) * uGrid.zw;
  return texture2D(uRipples, uv).r;
}

void main() {
  if (vWorld.z > uFront) discard;
  vec2 p = vWorld.xz;
  float t = uTime;

  // Slope of the surface: eel-made ripples plus a slow background swell.
  float e = uCell;
  vec2 slope = vec2(
    ripple(p + vec2(e, 0.0)) - ripple(p - vec2(e, 0.0)),
    ripple(p + vec2(0.0, e)) - ripple(p - vec2(0.0, e))
  ) / (2.0 * e);
  slope.x += 0.030 * cos(p.x * 0.8 + t * 0.35) + 0.018 * cos(p.x * 2.3 - p.y * 0.7 + t * 0.5);
  slope.y += 0.026 * cos(p.y * 1.1 - t * 0.27 + p.x * 0.3) + 0.016 * cos(p.y * 2.9 + p.x * 1.1 - t * 0.6);

  vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
  vec3 v = normalize(cameraPosition - vWorld);
  if (v.y < 0.0) n = -n; // seen from inside the brine

  float grazing = pow(1.0 - abs(dot(n, v)), 4.0);
  // Disturbed brine mixes with the water above it and turns cloudier.
  float churn = abs(ripple(p));
  vec3 haze = vec3(0.0);
  vec3 glint = vec3(0.0);
  for (int i = 0; i < 2; i++) {
    vec3 light = lampFrom(i, vWorld);
    vec3 l = normalize(uLampPos[i] - vWorld);
    // The haze glows whichever side the lamp is on, a little more when facing it.
    // Slopes facing the lamp catch more of it, which is what makes ripples show.
    float facing = clamp(1.0 + 9.0 * dot(slope, normalize(l.xz + 1e-4)), 0.25, 3.0);
    haze += light * (0.35 + 0.65 * abs(dot(n, l))) * facing;
    vec3 h = normalize(l + v);
    glint += light * pow(max(dot(n, h), 0.0), 180.0);
  }
  vec3 colour = vec3(0.60, 0.66, 0.56) * haze * (0.075 + 0.9 * churn) + glint * (0.4 + 1.5 * grazing);
  float alpha = clamp(0.30 + 0.5 * grazing + 2.0 * churn, 0.0, 0.9);

  // At a shallow angle the surface mirrors what lies beyond it, bent by the ripples.
  if (uMirrorOn > 0.0) {
    vec4 at = vMirror;
    at.xy += slope * 0.35 * at.w;
    vec3 mirrored = texture2DProj(uMirror, at).rgb;
    float shine = uMirrorOn * (0.03 + 0.85 * pow(1.0 - abs(dot(n, v)), 3.0)) * (1.0 - min(1.0, 4.0 * churn));
    colour += mirrored * shine;
    alpha = max(alpha, 0.9 * shine);
  }
  gl_FragColor = vec4(colour, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export class BrineSurface {
  readonly mesh: THREE.Mesh;
  private height = new Float32Array(GRID_W * GRID_D);
  private velocity = new Float32Array(GRID_W * GRID_D);
  private half = new Uint16Array(GRID_W * GRID_D);
  private texture: THREE.DataTexture;
  private uniforms: Record<string, THREE.IUniform>;
  private lastY = new Map<Body, number[]>();
  private acc = 0;

  constructor(lamps: Lamps, mirror: Mirror) {
    this.texture = new THREE.DataTexture(
      this.half,
      GRID_W,
      GRID_D,
      THREE.RedFormat,
      THREE.HalfFloatType,
    );
    this.texture.magFilter = this.texture.minFilter = THREE.LinearFilter;
    this.texture.needsUpdate = true;

    this.uniforms = {
      ...lamps.uniforms,
      uRipples: { value: this.texture },
      uGrid: { value: new THREE.Vector4(X0, Z0, 1 / (GRID_W * CELL), 1 / (GRID_D * CELL)) },
      uCell: { value: CELL },
      uTime: { value: 0 },
      uFront: { value: Z_FRONT },
      uMirror: { value: mirror.texture },
      uMirrorMatrix: { value: mirror.matrix },
      uMirrorOn: { value: 0 },
    };
    // One big sheet at y = 0; the seafloor rising above it trims it to the pool's shape.
    const geo = new THREE.PlaneGeometry(40, 44);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0, Z_FRONT - 22);
    this.mesh = new THREE.Mesh(
      geo,
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: VERT,
        fragmentShader: FRAG,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.mesh.renderOrder = 1;
    this.mesh.layers.set(NO_REFLECT_LAYER);
  }

  /** Push the surface up or down around a point on the swim plane. */
  private splash(x: number, strength: number): void {
    const ci = Math.round((x - X0) / CELL);
    const cj = Math.round((0 - Z0) / CELL);
    const r = 4;
    for (let j = cj - r; j <= cj + r; j++) {
      if (j < 1 || j >= GRID_D - 1) continue;
      for (let i = ci - r; i <= ci + r; i++) {
        if (i < 1 || i >= GRID_W - 1) continue;
        const d2 = (i - ci) ** 2 + (j - cj) ** 2;
        this.velocity[j * GRID_W + i] += strength * Math.exp(-d2 / 5);
      }
    }
  }

  private simulate(): void {
    const h = this.height;
    const v = this.velocity;
    const k = (WAVE_SPEED / CELL) ** 2 * STEP;
    const damp = Math.exp(-DAMPING * STEP);
    for (let j = 1; j < GRID_D - 1; j++) {
      for (let i = 1; i < GRID_W - 1; i++) {
        const c = j * GRID_W + i;
        const lap = h[c - 1] + h[c + 1] + h[c - GRID_W] + h[c + GRID_W] - 4 * h[c];
        v[c] = (v[c] + lap * k) * damp;
      }
    }
    for (let c = 0; c < h.length; c++) h[c] += v[c] * STEP;
    // Let waves reflect off the cut edge and the far end rather than stick to them.
    for (let i = 0; i < GRID_W; i++) {
      h[i] = h[GRID_W + i];
      h[(GRID_D - 1) * GRID_W + i] = h[(GRID_D - 2) * GRID_W + i];
    }
  }

  update(dt: number, time: number, bodies: Body[]): void {
    for (const body of bodies) this.disturb(dt, body);
    this.advance(dt, time);
  }

  private disturb(dt: number, body: Body): void {
    let last = this.lastY.get(body);
    if (!last) this.lastY.set(body, (last = []));
    // Wherever part of the eel passes through the surface, it kicks up a ripple.
    body.centre.forEach((p, i) => {
      const was = last[i];
      if (was !== undefined && was * p.y < 0 && dt > 0) {
        const speed = (p.y - was) / dt;
        const girth = 1 - (0.8 * i) / body.centre.length;
        this.splash(p.x, Math.max(-4, Math.min(4, speed)) * 0.05 * girth);
      }
      last[i] = p.y;
    });
  }

  private advance(dt: number, time: number): void {
    this.acc = Math.min(this.acc + dt, 4 * STEP);
    let stepped = false;
    while (this.acc >= STEP) {
      this.simulate();
      this.acc -= STEP;
      stepped = true;
    }
    if (stepped) {
      for (let c = 0; c < this.height.length; c++) {
        this.half[c] = THREE.DataUtils.toHalfFloat(this.height[c]);
      }
      this.texture.needsUpdate = true;
    }
    this.uniforms.uTime.value = time;
  }

  /** How strongly the surface mirrors, 0..1. It only does so seen from above. */
  setMirror(amount: number): void {
    this.uniforms.uMirrorOn.value = amount;
  }
}
