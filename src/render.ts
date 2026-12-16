// Grey-box renderer: plain shapes only. The camera looks side-on at a
// cut-away of the pool, so the whole play area is always on screen.

import * as THREE from 'three';
import { CFG, groundY, type Sim } from './sim';

const DEPTH_BACK = -8;
const VIEW_HALF_W = CFG.halfWidth + 1.5;
const VIEW_CENTRE_Y = 1;
const VIEW_HALF_H = 9.5;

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
  private head: THREE.Mesh;
  private segs: THREE.Mesh[] = [];
  private foods: THREE.Mesh[] = [];
  private eelMat = new THREE.MeshStandardMaterial({ color: 0xb8c0c8, roughness: 0.6 });
  private clean = new THREE.Color(0xb8c0c8);
  private toxic = new THREE.Color(0xd9e23c);
  private tmp = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.scene.background = new THREE.Color(0x0b1420);

    this.scene.add(new THREE.AmbientLight(0xffffff, 0.9));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(-6, 12, 14);
    this.scene.add(sun);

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

    const sphere = new THREE.SphereGeometry(1, 16, 12);
    this.head = new THREE.Mesh(sphere, this.eelMat);
    this.head.scale.setScalar(CFG.headRadius);
    this.scene.add(this.head);
    for (let i = 0; i < CFG.segments; i++) {
      const m = new THREE.Mesh(sphere, this.eelMat);
      const taper = 1 - i / CFG.segments;
      m.scale.setScalar(0.08 + 0.14 * taper);
      this.scene.add(m);
      this.segs.push(m);
    }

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
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Pull back far enough that the whole pool fits, whatever the window shape.
    const t = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const dist = Math.max(VIEW_HALF_H / t, VIEW_HALF_W / (t * this.camera.aspect));
    this.camera.position.set(0, VIEW_CENTRE_Y, dist);
    this.camera.lookAt(0, VIEW_CENTRE_Y, 0);
    this.camera.updateProjectionMatrix();
  }

  /** Where a point on the swim plane lands on screen, in CSS pixels. */
  project(x: number, y: number): { x: number; y: number } {
    this.tmp.set(x, y, 0).project(this.camera);
    return {
      x: ((this.tmp.x + 1) / 2) * window.innerWidth,
      y: ((1 - this.tmp.y) / 2) * window.innerHeight,
    };
  }

  draw(sim: Sim): void {
    const h = sim.head;
    this.eelMat.color.lerpColors(this.clean, this.toxic, sim.tox / 100);
    this.head.position.set(h.x, h.y, 0);

    // A swimming wave runs down the body, stronger the faster the eel moves.
    const speed = Math.hypot(h.vx, h.vy);
    const amp = sim.shocked ? 0 : 0.1 * Math.min(1, speed / 4);
    let px = h.x;
    let py = h.y;
    sim.segs.forEach((s, i) => {
      const dx = s.x - px;
      const dy = s.y - py;
      const d = Math.hypot(dx, dy) || 1;
      const wave = amp * (i / CFG.segments) * Math.sin(sim.clock * 11 - i * 0.6);
      this.segs[i].position.set(s.x + (-dy / d) * wave, s.y + (dx / d) * wave, 0);
      px = s.x;
      py = s.y;
    });

    sim.foods.forEach((f, i) => {
      const m = this.foods[i];
      m.visible = f.respawn <= 0;
      m.position.set(f.x, f.y, 0);
      m.rotation.set(sim.clock * 0.4 + i, sim.clock * 0.3 + i * 2, 0);
    });

    this.renderer.render(this.scene, this.camera);
  }
}
