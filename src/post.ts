// The camera's fingerprint: everything a real deep-sea camera does to the
// picture after the light has reached it.

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

const LensShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uStress: { value: 0 },
    uShock: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uStress; // 0..1 as the eel is poisoned
    uniform float uShock;  // 1 while it is in shock
    varying vec2 vUv;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      // A dome port bulges the picture outwards at the edges.
      vec2 uv = 0.5 + c * (1.0 + 0.11 * r2) * 0.948;
      // As the eel is poisoned the feed itself starts to swim...
      uv += 0.004 * uStress * vec2(sin(uTime * 5.0 + c.y * 9.0), cos(uTime * 4.3 + c.x * 7.0));
      // ...and in shock, lines of it tear sideways.
      float line = floor(uv.y * 110.0);
      float tear = step(0.86, hash(vec2(line, floor(uTime * 20.0))));
      uv.x += uShock * tear * 0.03 * (hash(vec2(line, 7.0)) - 0.5);
      // Colours part company towards the corners of a wide lens.
      vec2 fringe = c * (r2 * 0.012 + 0.006 * uStress + 0.012 * uShock);
      vec3 colour = vec3(
        texture2D(tDiffuse, uv + fringe).r,
        texture2D(tDiffuse, uv).g,
        texture2D(tDiffuse, uv - fringe).b
      );
      // A gentle contrast curve keeps the unlit water properly black.
      colour = mix(colour, smoothstep(0.0, 1.0, colour), 0.4);
      // The lamps light the middle of the frame; the corners fall away.
      colour *= 1.0 - (0.5 + 0.3 * uStress) * smoothstep(0.3 - 0.12 * uStress, 0.8, length(c));
      // Colour drains, and in shock the picture pulses.
      float grey = dot(colour, vec3(0.299, 0.587, 0.114));
      colour = mix(colour, vec3(grey), 0.25 * uStress + 0.35 * uShock);
      colour *= 1.0 - 0.22 * uShock * (0.5 + 0.5 * sin(uTime * 13.0));
      // Sensor noise, strongest in the dark, where the gain is working hardest.
      float luma = dot(colour, vec3(0.299, 0.587, 0.114));
      float grain = hash(gl_FragCoord.xy + fract(uTime) * 91.7) - 0.5;
      colour += grain * mix(0.06, 0.02, smoothstep(0.0, 0.5, luma)) * (1.0 + 2.0 * uStress);
      gl_FragColor = vec4(colour, 1.0);
    }
  `,
};

export class Post {
  private composer: EffectComposer;
  private lens: ShaderPass;
  private bloom: UnrealBloomPass;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    // Half-float so highlights keep their range until tone mapping; multisampled for clean edges.
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(scene, camera));
    // Only the brightest highlights bleed, as they do through a housing's glass.
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.18, 0.6, 1.0);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.lens = new ShaderPass(LensShader);
    this.composer.addPass(this.lens);
  }

  setSize(width: number, height: number, pixelRatio: number): void {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
  }

  /** Bloom is the first thing to go when the machine is struggling. */
  setBloom(on: boolean): void {
    this.bloom.enabled = on;
  }

  render(time: number, stress: number, shock: number): void {
    this.lens.uniforms.uTime.value = time;
    this.lens.uniforms.uStress.value = stress;
    this.lens.uniforms.uShock.value = shock;
    this.composer.render();
  }
}
