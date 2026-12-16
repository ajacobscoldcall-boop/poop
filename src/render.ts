// Renderer. The pool is still grey-box shapes; the eel is the real thing.
// The camera looks side-on at a cut-away of the pool and follows the eel.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EelMesh } from './eel';
import { CFG, groundY, type Sim } from './sim';

const DEPTH_BACK = -8;
const VIEW_HALF_W = CFG.halfWidth + 1.5;
/** Half the height of the view, in world units, in play and on the title screen. */
const PLAY_HALF_H = 6.5;
const TITLE_HALF_H = 2.4;
const VIEW_BOTTOM = -8.2;
const VIEW_TOP = 9.6;

function profileShape(halfWidth: number, closeAtY: number): THREE.Shape {
  const shape = new THREE.Shape();
  const step = 0.25;
  shape.moveTo(-halfWidth, groundY(-halfWidth));
  for (let x = -halfWidth + step; x <= halfWidth + 1e-6; x += step) {
    shape.lineTo(x, groundY(x));
  }
  shape.lineTo(halfWidth, closeAtY);
  shape.lineTo(-halfWidth, closeAtY);
  shape.closePath();
  return shape;
}

export class Renderer {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(50, 1, 0.1, 200);
  private eel = new EelMesh();
  private foods: THREE.Mesh[] = [];
  private tmp = new THREE.Vector3();
  private halfH = TITLE_HALF_H;
  private centre = new THREE.Vector2();
  private snap = true;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.scene.background = new THREE.Color(0x0b1420);

    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;

    // Stand-in lighting until the ROV lights arrive: a key light from the
    // camera's side, a cool rim light, and dim surroundings for the wet
    // skin to reflect.
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.35));
    const key = new THREE.DirectionalLight(0xfff4e6, 2.6);
    key.position.set(-5, 9, 14);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x6fa8d8, 1.4);
    rim.position.set(8, -3, -6);
    this.scene.add(rim);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.3;
    pmrem.dispose();

    // Seafloor, cut away just behind the plane the eel swims in.
    const ground = new THREE.Mesh(
      new THREE.ExtrudeGeometry(profileShape(VIEW_HALF_W + 30, -80), {
        depth: -0.3 - DEPTH_BACK,
        bevelEnabled: false,
      }),
      new THREE.MeshStandardMaterial({ color: 0x4a4f57, roughness: 1 }),
    );
    ground.position.z = DEPTH_BACK;
    this.scene.add(ground);

    // The brine fills the bowl up to y = 0 and surrounds the swim plane.
    const brine = new THREE.Mesh(
      new THREE.ExtrudeGeometry(profileShape(CFG.poolHalfWidth, 0), {
        depth: 1.5 - DEPTH_BACK,
        bevelEnabled: false,
      }),
      new THREE.MeshBasicMaterial({
        color: 0x8f9a3a,
        transparent: true,
        opacity: 0.32,
        depthWrite: false,
      }),
    );
    brine.position.z = DEPTH_BACK;
    brine.renderOrder = 2;
    this.scene.add(brine);

    const surface = new THREE.Mesh(
      new THREE.BoxGeometry(CFG.poolHalfWidth * 2, 0.06, 1.5 - DEPTH_BACK),
      new THREE.MeshBasicMaterial({ color: 0xe6edb0, transparent: true, opacity: 0.55 }),
    );
    surface.position.set(0, 0, (1.5 + DEPTH_BACK) / 2);
    surface.renderOrder = 3;
    this.scene.add(surface);

    this.scene.add(this.eel.group);

    const box = new THREE.BoxGeometry(1, 1, 1);
    for (const value of CFG.foodValues) {
      const colour = value >= 6 ? 0xff7a3c : value >= 3 ? 0xffb347 : 0xffe08a;
      const m = new THREE.Mesh(box, new THREE.MeshStandardMaterial({ color: colour }));
      m.scale.setScalar(0.3 + 0.07 * value);
      this.scene.add(m);
      this.foods.push(m);
    }

    this.resize();
  }

  resize(): void {
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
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

  draw(sim: Sim, dt: number): void {
    this.aim(sim, dt);
    this.eel.update(sim.body, sim.tox);

    sim.foods.forEach((f, i) => {
      const m = this.foods[i];
      m.visible = f.respawn <= 0;
      m.position.set(f.x, f.y, 0);
      m.rotation.set(sim.clock * 0.4 + i, sim.clock * 0.3 + i * 2, 0);
    });

    this.renderer.render(this.scene, this.camera);
  }
}
