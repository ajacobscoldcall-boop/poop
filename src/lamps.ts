// The ROV's lamps: the only light in the scene. Standard materials are lit
// by real spotlights; the haze, snow and brine surface use the same lamps
// through the shader snippet below, so everything agrees on where light is.

import * as THREE from 'three';

const ANGLE = 0.66;
const PENUMBRA = 0.85;
const DECAY = 1.6;
/** Camera distance the lamp brightness is tuned for. */
const REF_DIST = 13.9;

const RIG = [
  { offset: new THREE.Vector3(-4.2, 3.4, 0.5), colour: 0xfff1dc, power: 300, shadow: true },
  { offset: new THREE.Vector3(4.8, 2.2, 0.5), colour: 0xe4f0ff, power: 150, shadow: false },
];

/** Paste into a shader to get `lampLight(worldPosition)`. */
export const LAMP_GLSL = /* glsl */ `
uniform vec3 uLampPos[2];
uniform vec3 uLampDir[2];
uniform vec3 uLampColour[2];
uniform vec2 uLampCone;
uniform float uLampDecay;

vec3 lampFrom(int i, vec3 p) {
  vec3 d = p - uLampPos[i];
  float dist = max(length(d), 0.5);
  float cone = smoothstep(uLampCone.x, uLampCone.y, dot(d / dist, uLampDir[i]));
  return uLampColour[i] * cone / pow(dist, uLampDecay);
}

vec3 lampLight(vec3 p) {
  return lampFrom(0, p) + lampFrom(1, p);
}
`;

export class Lamps {
  readonly uniforms = {
    uLampPos: { value: [new THREE.Vector3(), new THREE.Vector3()] },
    uLampDir: { value: [new THREE.Vector3(), new THREE.Vector3()] },
    uLampColour: { value: [new THREE.Vector3(), new THREE.Vector3()] },
    uLampCone: {
      value: new THREE.Vector2(Math.cos(ANGLE), Math.cos(ANGLE * (1 - PENUMBRA))),
    },
    uLampDecay: { value: DECAY },
  };
  private lights: THREE.SpotLight[] = [];

  constructor(scene: THREE.Scene) {
    for (const r of RIG) {
      const light = new THREE.SpotLight(r.colour, r.power, 0, ANGLE, PENUMBRA, DECAY);
      if (r.shadow) {
        light.castShadow = true;
        light.shadow.mapSize.set(2048, 2048);
        light.shadow.camera.near = 1;
        light.shadow.camera.far = 70;
        light.shadow.bias = -0.0004;
        light.shadow.normalBias = 0.03;
      }
      scene.add(light, light.target);
      this.lights.push(light);
    }
  }

  /** Shadows cost a second pass over the scene; they can be switched off on slow machines. */
  setShadows(on: boolean): void {
    this.lights.forEach((light, i) => (light.castShadow = on && RIG[i].shadow));
  }

  /** Mount the lamps beside the camera and point them at what it is looking at. */
  update(camera: THREE.Vector3, subject: THREE.Vector3): void {
    const dist = camera.distanceTo(subject);
    // Closer shots would blow out; scale the rig and its power with distance,
    // the way a camera operator would dim the lamps.
    const k = dist / REF_DIST;
    this.lights.forEach((light, i) => {
      const r = RIG[i];
      light.position.copy(camera).addScaledVector(r.offset, k);
      light.target.position.copy(subject);
      light.intensity = r.power * k ** DECAY;
      this.uniforms.uLampPos.value[i].copy(light.position);
      this.uniforms.uLampDir.value[i].copy(subject).sub(light.position).normalize();
      this.uniforms.uLampColour.value[i]
        .set(light.color.r, light.color.g, light.color.b)
        .multiplyScalar(light.intensity);
    });
  }
}
