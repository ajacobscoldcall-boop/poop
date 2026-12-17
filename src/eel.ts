// The eel's visible body: a tube rebuilt every frame around the simulated
// centreline, with an eel-shaped profile and wet, counter-shaded skin.

import * as THREE from 'three';
import { BODY, type Body } from './body';
import { noiseField, smoothstep } from './noise';

const RINGS = 150;
const SIDES = 18;
const RADIUS = 0.165;

/**
 * Half-widths of the body at u (0 = snout, 1 = tail tip): [side to side, back to belly].
 * Round at the head, then flattening into the tall, thin ribbon of the tail fins.
 */
function profile(u: number): [number, number] {
  const snout = u < 0.075 ? Math.sin((Math.PI / 2) * (u / 0.075)) ** 0.62 : 1;
  const jowl = 1 + 0.08 * Math.exp(-(((u - 0.085) / 0.03) ** 2));
  const taper = u < 0.3 ? 1 : 1 - 0.94 * ((u - 0.3) / 0.7) ** 1.3;
  const r = RADIUS * snout * jowl * taper;
  const wide = r * (1.05 - 0.55 * smoothstep(0.1, 0.9, u));
  const tall = r * (0.82 + 0.5 * smoothstep(0.05, 0.5, u));
  return [Math.max(wide, 1e-4), Math.max(tall, 1e-4)];
}

function skinTextures(): { map: THREE.DataTexture; normalMap: THREE.DataTexture } {
  const size = 256;
  const blotch = noiseField(size, 7);
  const grain = noiseField(size, 91);
  const colour = new Uint8Array(size * size * 4);
  const normal = new Uint8Array(size * size * 4);
  const h = (x: number, y: number) =>
    grain[((y + size) % size) * size + ((x + size) % size)] * 0.7 +
    blotch[((y + size) % size) * size + ((x + size) % size)] * 0.3;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      // Dark blotches over a lighter ground; the vertex colours supply the hue.
      const v = 0.62 + 0.38 * smoothstep(0.35, 0.65, blotch[y * size + x]);
      colour[i] = 255 * v;
      colour[i + 1] = 255 * v * 0.97;
      colour[i + 2] = 255 * v * 0.93;
      colour[i + 3] = 255;
      const dx = (h(x + 1, y) - h(x - 1, y)) * 6;
      const dy = (h(x, y + 1) - h(x, y - 1)) * 6;
      const len = Math.hypot(dx, dy, 1);
      normal[i] = 255 * (0.5 - (dx / len) * 0.5);
      normal[i + 1] = 255 * (0.5 - (dy / len) * 0.5);
      normal[i + 2] = 255 * (0.5 + (1 / len) * 0.5);
      normal[i + 3] = 255;
    }
  }
  const make = (data: Uint8Array, srgb: boolean) => {
    const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return { map: make(colour, true), normalMap: make(normal, false) };
}

export class EelMesh {
  readonly group = new THREE.Group();
  private geometry = new THREE.BufferGeometry();
  private positions: THREE.BufferAttribute;
  private normals: THREE.BufferAttribute;
  private skin: THREE.MeshPhysicalMaterial;
  private eyes: THREE.Mesh[] = [];
  private fins: THREE.Mesh[] = [];
  private mouth: THREE.Mesh[] = [];
  private basis = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  private curve: THREE.CatmullRomCurve3;
  private samples: THREE.Vector3[] = [];
  private healthy: THREE.Color;
  private sick = new THREE.Color(0.86, 0.9, 0.62);

  // Scratch vectors, reused every frame.
  private T = new THREE.Vector3();
  private L = new THREE.Vector3();
  private D = new THREE.Vector3();
  private v = new THREE.Vector3();
  private m = new THREE.Matrix4();
  private mouthA = [new THREE.Vector3(), new THREE.Vector3()];
  private mouthB = [new THREE.Vector3(), new THREE.Vector3()];
  private xAxis = new THREE.Vector3(1, 0, 0);

  /** `tint` darkens or colours the whole skin, to tell one eel from another. */
  constructor(tint = 0xffffff) {
    this.healthy = new THREE.Color(tint);
    const count = RINGS * (SIDES + 1);
    this.positions = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    this.normals = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    this.positions.setUsage(THREE.DynamicDrawUsage);
    this.normals.setUsage(THREE.DynamicDrawUsage);
    const uvs = new Float32Array(count * 2);
    const colours = new Float32Array(count * 3);

    const back = new THREE.Color(0x2e2925);
    const flank = new THREE.Color(0x6f6257);
    const belly = new THREE.Color(0xc9bfb2);
    const fin = new THREE.Color(0x1b1816);
    const c = new THREE.Color();
    for (let j = 0; j < RINGS; j++) {
      const u = j / (RINGS - 1);
      for (let k = 0; k <= SIDES; k++) {
        const i = j * (SIDES + 1) + k;
        const theta = (k / SIDES) * Math.PI * 2;
        const up = Math.sin(theta); // 1 on the back, -1 on the belly
        uvs[i * 2] = u * BODY.length * 0.55;
        uvs[i * 2 + 1] = (k / SIDES) * 2;
        // Counter-shading: dark above, pale below, like most open-water fish.
        if (up > 0) c.lerpColors(flank, back, smoothstep(0, 0.75, up));
        else c.lerpColors(flank, belly, smoothstep(0, 0.8, -up));
        // The fins run along the back and belly of the tail and are darker.
        const onFin = smoothstep(0.82, 0.98, Math.abs(up)) * smoothstep(0.3, 0.55, u);
        c.lerp(fin, Math.max(onFin, 0.7 * smoothstep(0.75, 1, u)));
        colours[i * 3] = c.r;
        colours[i * 3 + 1] = c.g;
        colours[i * 3 + 2] = c.b;
      }
    }
    const index: number[] = [];
    for (let j = 0; j < RINGS - 1; j++) {
      for (let k = 0; k < SIDES; k++) {
        const a = j * (SIDES + 1) + k;
        const b = a + SIDES + 1;
        index.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    this.geometry.setAttribute('position', this.positions);
    this.geometry.setAttribute('normal', this.normals);
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    this.geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    this.geometry.setIndex(index);

    const { map, normalMap } = skinTextures();
    this.skin = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      map,
      normalMap,
      normalScale: new THREE.Vector2(0.35, 0.35),
      roughness: 0.5,
      // A thin, glossy coat over the skin reads as slime and water.
      clearcoat: 1,
      clearcoatRoughness: 0.15,
      sheen: 0.15,
      sheenColor: new THREE.Color(0x8fa3b8),
      sheenRoughness: 0.5,
    });
    const mesh = new THREE.Mesh(this.geometry, this.skin);
    mesh.frustumCulled = false; // the bounds change every frame
    mesh.castShadow = true;
    this.group.add(mesh);

    const eyeMat = new THREE.MeshPhysicalMaterial({
      color: 0x050505,
      roughness: 0.1,
      clearcoat: 1,
      clearcoatRoughness: 0.03,
    });
    const eyeGeo = new THREE.SphereGeometry(0.046, 16, 12);
    for (let i = 0; i < 2; i++) {
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      this.eyes.push(eye);
      this.group.add(eye);
    }

    // A fin: a thin leaf running along +x from its root.
    const finGeo = new THREE.SphereGeometry(0.5, 10, 8);
    finGeo.scale(1, 0.05, 0.42);
    finGeo.translate(0.5, 0, 0);
    const finMat = new THREE.MeshPhysicalMaterial({
      color: 0x463e37,
      roughness: 0.5,
      clearcoat: 1,
      clearcoatRoughness: 0.2,
      transparent: true,
      opacity: 0.8,
    });
    const mouthGeo = new THREE.SphereGeometry(0.5, 10, 6);
    mouthGeo.scale(1, 0.05, 0.035);
    const mouthMat = new THREE.MeshStandardMaterial({ color: 0x0c0a09, roughness: 0.8 });
    for (let i = 0; i < 2; i++) {
      const fin = new THREE.Mesh(finGeo, finMat);
      fin.scale.setScalar(0.28);
      this.fins.push(fin);
      const line = new THREE.Mesh(mouthGeo, mouthMat);
      this.mouth.push(line);
      this.group.add(fin, line);
    }

    for (let i = 0; i < BODY.points; i++) this.samples.push(new THREE.Vector3());
    this.curve = new THREE.CatmullRomCurve3(this.samples, false, 'centripetal');
  }

  update(body: Body, tox: number): void {
    body.centre.forEach((p, i) => this.samples[i].set(p.x, p.y, p.z));
    this.skin.color.lerpColors(this.healthy, this.sick, (tox / 100) ** 2);

    const { T, L, D, v } = this;
    const pos = this.positions.array as Float32Array;
    const nor = this.normals.array as Float32Array;
    const eyeRing = Math.round(0.05 * (RINGS - 1));
    const mouthFrom = Math.round(0.004 * (RINGS - 1));
    const mouthTo = Math.round(0.055 * (RINGS - 1));
    const finRing = Math.round(0.115 * (RINGS - 1));
    const [bx, by, bz] = this.basis;
    const flutter = 0.2 * Math.sin(performance.now() * 0.004);

    for (let j = 0; j < RINGS; j++) {
      const u = j / (RINGS - 1);
      this.curve.getPoint(u, v);
      this.curve.getTangent(u, T).negate(); // point from tail to head: "forward"
      if (j === 0) {
        // Start with the back turned towards the camera, rolled to show a flank.
        L.set(-T.y, T.x, 0);
        if (L.lengthSq() < 1e-6) L.set(0, 1, 0);
        L.normalize().multiplyScalar(Math.cos(body.roll));
        L.z -= Math.sin(body.roll);
        D.crossVectors(T, L).normalize();
      } else {
        // Carry the "back" direction along the body without twisting it.
        D.addScaledVector(T, -D.dot(T)).normalize();
      }
      L.crossVectors(D, T).normalize();

      const [wide, tall] = profile(u);
      for (let k = 0; k <= SIDES; k++) {
        const i = (j * (SIDES + 1) + k) * 3;
        const theta = (k / SIDES) * Math.PI * 2;
        const cs = Math.cos(theta);
        const sn = Math.sin(theta);
        pos[i] = v.x + L.x * cs * wide + D.x * sn * tall;
        pos[i + 1] = v.y + L.y * cs * wide + D.y * sn * tall;
        pos[i + 2] = v.z + L.z * cs * wide + D.z * sn * tall;
        const nx = (L.x * cs) / wide + (D.x * sn) / tall;
        const ny = (L.y * cs) / wide + (D.y * sn) / tall;
        const nz = (L.z * cs) / wide + (D.z * sn) / tall;
        const nl = Math.hypot(nx, ny, nz) || 1;
        nor[i] = nx / nl;
        nor[i + 1] = ny / nl;
        nor[i + 2] = nz / nl;
      }

      if (j === mouthFrom || j === mouthTo) {
        // The mouth is a dark slit along each side of the snout, laid on the skin
        // between a point at the tip and one below the eye.
        const ends = j === mouthFrom ? this.mouthA : this.mouthB;
        ends.forEach((end, e) => {
          const side = e === 0 ? 1 : -1;
          end
            .copy(v)
            .addScaledVector(L, side * wide * 1.03)
            .addScaledVector(D, -tall * 0.3);
        });
      }
      if (j === finRing) {
        // Small pectoral fins trail back and out from behind the head, fanning gently.
        this.fins.forEach((fin, e) => {
          const side = e === 0 ? 1 : -1;
          const out = 0.55 + flutter * side;
          bx.copy(T).multiplyScalar(-Math.cos(out)).addScaledVector(L, side * Math.sin(out));
          bx.addScaledVector(D, -0.2).normalize();
          bz.copy(D).addScaledVector(L, side * 0.8);
          bz.addScaledVector(bx, -bz.dot(bx)).normalize();
          by.crossVectors(bz, bx);
          fin.position
            .copy(v)
            .addScaledVector(L, side * wide * 0.85)
            .addScaledVector(D, -tall * 0.25);
          fin.quaternion.setFromRotationMatrix(this.m.makeBasis(bx, by, bz));
        });
      }
      if (j === eyeRing) {
        // Eyes sit high on the sides of the head.
        this.eyes.forEach((eye, e) => {
          const side = e === 0 ? 1 : -1;
          eye.position
            .copy(v)
            .addScaledVector(L, side * wide * 0.74)
            .addScaledVector(D, tall * 0.42);
        });
      }
    }
    this.mouth.forEach((line, e) => {
      bx.subVectors(this.mouthB[e], this.mouthA[e]);
      const len = bx.length();
      line.position.addVectors(this.mouthA[e], this.mouthB[e]).multiplyScalar(0.5);
      line.quaternion.setFromUnitVectors(this.xAxis, bx.divideScalar(len || 1));
      line.scale.set(len, 1.2, 1.2);
    });
    this.positions.needsUpdate = true;
    this.normals.needsUpdate = true;
  }
}
