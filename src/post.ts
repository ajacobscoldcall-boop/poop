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
    varying vec2 vUv;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      // A dome port bulges the picture outwards at the edges.
      vec2 uv = 0.5 + c * (1.0 + 0.11 * r2) * 0.948;
      // Colours part company towards the corners of a wide lens.
      vec2 fringe = c * r2 * 0.012;
      vec3 colour = vec3(
        texture2D(tDiffuse, uv + fringe).r,
        texture2D(tDiffuse, uv).g,
        texture2D(tDiffuse, uv - fringe).b
      );
      // A gentle contrast curve keeps the unlit water properly black.
      colour = mix(colour, smoothstep(0.0, 1.0, colour), 0.4);
      // The lamps light the middle of the frame; the corners fall away.
      colour *= 1.0 - 0.5 * smoothstep(0.3, 0.8, length(c));
      // Sensor noise, strongest in the dark, where the gain is working hardest.
      float luma = dot(colour, vec3(0.299, 0.587, 0.114));
      float grain = hash(gl_FragCoord.xy + fract(uTime) * 91.7) - 0.5;
      colour += grain * mix(0.06, 0.02, smoothstep(0.0, 0.5, luma));
      gl_FragColor = vec4(colour, 1.0);
    }
  `,
};

export class Post {
  private composer: EffectComposer;
  private lens: ShaderPass;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    // Half-float so highlights keep their range until tone mapping; multisampled for clean edges.
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(scene, camera));
    // Only the brightest highlights bleed, as they do through a housing's glass.
    this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.18, 0.6, 1.0));
    this.composer.addPass(new OutputPass());
    this.lens = new ShaderPass(LensShader);
    this.composer.addPass(this.lens);
  }

  setSize(width: number, height: number, pixelRatio: number): void {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
  }

  render(time: number): void {
    this.lens.uniforms.uTime.value = time;
    this.composer.render();
  }
}
