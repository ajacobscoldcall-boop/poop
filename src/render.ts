// Renderer. The camera is the ROV: it sits inside the basin, looks across
// the pool at the eel, and carries the only lights in the scene.

import * as THREE from 'three';
import { BrineSurface } from './brine';
import { buildCarcass } from './carcass';
import { EelMesh } from './eel';
import { Lamps } from './lamps';
import { buildShoreLife } from './mussels';
import { Post } from './post';
import { CFG, type Sim } from './sim';
import { buildTerrain } from './terrain';
import { Water } from './water';

const VIEW_HALF_W = CFG.halfWidth + 1.5;
/** Half the height of the view, in world units, in play and on the title screen. */
const PLAY_HALF_H = 6.5;
const TITLE_HALF_H = 2.4;
const VIEW_BOTTOM = -8.2;
const VIEW_TOP = 9.6;
/** No sunlight reaches this depth; anything the lamps miss is black. */
const DARK = 0x00030a;

export class Renderer {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(50, 1, 0.1, 200);
  private lamps = new Lamps(this.scene);
  private water = new Water(this.lamps);
  private brine = new BrineSurface(this.lamps);
  private eel = new EelMesh();
  private post: Post;
  private foods: THREE.Mesh[] = [];
  private tmp = new THREE.Vector3();
  private subject = new THREE.Vector3();
  private halfH = TITLE_HALF_H;
  private centre = new THREE.Vector2();
  private snap = true;
  private time = 0;
  private pixelRatio = Math.min(window.devicePixelRatio, 1.5);
  private slowFor = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene.background = new THREE.Color(DARK);
    // Water swallows light with distance, so far things sink into the dark.
    this.scene.fog = new THREE.FogExp2(DARK, 0.022);

    this.scene.add(
      buildTerrain(),
      buildShoreLife(),
      this.brine.mesh,
      this.water.group,
      this.eel.group,
    );
    for (const value of CFG.foodValues) {
      const m = buildCarcass(value);
      this.scene.add(m);
      this.foods.push(m);
    }

    this.post = new Post(this.renderer, this.scene, this.camera);
    this.resize();
  }

  resize(): void {
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.post.setSize(window.innerWidth, window.innerHeight, this.pixelRatio);
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.snap = true;
  }

  /** Where a point on the swim plane lands on screen, in CSS pixels. */
  project(x: number, y: number): { x: number; y: number } {
    this.tmp.set(x, y, 0).project(this.camera);
    return {
      x: ((this.tmp.x + 1) / 2) * window.innerWidth,
      y: ((1 - this.tmp.y) / 2) * window.innerHeight,
    };
  }

  /** Close on the eel for the title screen; in play, follow it without leaving the pool. */
  private aim(sim: Sim, dt: number): void {
    let wantH = PLAY_HALF_H;
    let x = sim.head.x;
    let y = sim.head.y;
    if (sim.phase === 'title') {
      wantH = TITLE_HALF_H;
      const mid = sim.body.centre[Math.floor(sim.body.centre.length * 0.3)];
      x = mid.x;
      // Sit the eel in the lower part of the frame, clear of the title panel.
      y = mid.y + wantH * 0.55;
    } else {
      const halfW = wantH * this.camera.aspect;
      const slack = Math.max(0, VIEW_HALF_W - halfW);
      x = THREE.MathUtils.clamp(x, -slack, slack);
      y = THREE.MathUtils.clamp(y, VIEW_BOTTOM + wantH, VIEW_TOP - wantH);
    }
    const k = this.snap ? 1 : 1 - Math.exp(-3.5 * dt);
    this.snap = false;
    this.halfH += (wantH - this.halfH) * k;
    this.centre.x += (x - this.centre.x) * k;
    this.centre.y += (y - this.centre.y) * k;
    const dist = this.halfH / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    this.camera.position.set(this.centre.x, this.centre.y, dist);
    this.camera.lookAt(this.centre.x, this.centre.y, 0);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }

  /** If frames are taking too long, render fewer pixels rather than stutter. */
  private adapt(dt: number): void {
    this.slowFor = dt > 1 / 40 ? this.slowFor + dt : 0;
    if (this.slowFor > 1.5 && this.pixelRatio > 0.5) {
      this.pixelRatio = Math.max(0.5, this.pixelRatio * 0.75);
      this.renderer.setPixelRatio(this.pixelRatio);
      this.resize();
      this.snap = false;
      this.slowFor = 0;
    }
  }

  draw(sim: Sim, dt: number): void {
    this.adapt(dt);
    this.time += dt;
    this.aim(sim, dt);
    this.subject.set(this.centre.x, this.centre.y, 0);
    this.lamps.update(this.camera.position, this.subject);
    this.water.update(this.time, this.camera, this.renderer.domElement.height);
    this.brine.update(dt, this.time, sim.body);
    this.eel.update(sim.body, sim.tox);

    sim.foods.forEach((f, i) => {
      const m = this.foods[i];
      m.visible = f.respawn <= 0;
      if (f.value >= 6) {
        // Crabs lie where they died, on the floor of the pool.
        m.position.set(f.x, f.y - 0.22, 0);
        m.rotation.set(0, f.x * 12.9, 0);
      } else {
        // Lighter remains hang in the dense brine, turning slowly.
        m.position.set(f.x, f.y + 0.05 * Math.sin(this.time * 0.7 + i), 0);
        m.rotation.set(this.time * 0.11 + i, this.time * 0.07 + i * 2, f.x);
      }
    });

    this.post.render(this.time);
  }
}
