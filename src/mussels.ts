// The life around the pool: a ring of mussels crowding the shoreline, where
// they feed on the methane seeping out, and carbonate rocks beyond them.

import * as THREE from 'three';
import { smoothstep } from './noise';
import { terrainY } from './terrain';

const MUSSEL_TRIES = 5200;
const ROCKS = 46;

function rng(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** One shell, lying along x: narrow at the hinge, broad and rounded at the far end. */
function musselGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(0.5, 12, 9);
  const pos = geo.attributes.position;
  const colours = new Float32Array(pos.count * 3);
  const worn = new THREE.Color(0xb9ad98);
  const shell = new THREE.Color(0x2b1f17);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const t = x + 0.5; // 0 at the hinge, 1 at the broad end
    const girth = 0.45 + 0.55 * smoothstep(0, 0.6, t);
    pos.setY(i, pos.getY(i) * 0.42 * girth + 0.04 * Math.sin(Math.PI * t));
    pos.setZ(i, pos.getZ(i) * 0.58 * girth);
    // The hinge end wears pale; growth rings band the rest.
    c.lerpColors(worn, shell, smoothstep(0.03, 0.4, t));
    c.multiplyScalar(0.88 + 0.12 * Math.sin(t * 46));
    colours.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  geo.computeVertexNormals();
  return geo;
}

function buildMussels(): THREE.InstancedMesh {
  const rnd = rng(4711);
  const placed: THREE.Matrix4[] = [];
  const tints: THREE.Color[] = [];
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const palette = [new THREE.Color(0xffffff), new THREE.Color(0xd9b98a), new THREE.Color(0x8f9bb0)];
  for (let i = 0; i < MUSSEL_TRIES; i++) {
    const angle = rnd() * Math.PI * 2;
    // Densest right at the brine's edge, thinning out up the shore.
    const r = 10.75 + Math.abs(rnd() + rnd() + rnd() - 1.5) * 2.4;
    const x = r * Math.cos(angle);
    const z = (r * Math.sin(angle)) / 0.45;
    // Beds are patchy, not a uniform carpet.
    const patch = 0.55 + 0.45 * Math.sin(angle * 7 + 1) * Math.sin(angle * 13 + r * 1.7);
    if (rnd() > patch) continue;
    // Nothing between the camera and the swim plane that could hide the eel.
    if (z > 3) continue;
    const size = 0.42 + 0.34 * rnd();
    // Packed mussels stand on their hinge end, leaning every which way.
    e.set((rnd() - 0.5) * 1.0, rnd() * Math.PI * 2, 0.35 + rnd() * 1.0, 'YZX');
    q.setFromEuler(e);
    placed.push(
      new THREE.Matrix4().compose(
        new THREE.Vector3(x, terrainY(x, z) + size * 0.16, z),
        q,
        new THREE.Vector3(size, size * (0.9 + 0.3 * rnd()), size),
      ),
    );
    tints.push(palette[Math.floor(rnd() * palette.length)].clone().multiplyScalar(0.7 + 0.5 * rnd()));
  }
  const mesh = new THREE.InstancedMesh(
    musselGeometry(),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42 }),
    placed.length,
  );
  placed.forEach((m, i) => {
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, tints[i]);
  });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function buildRocks(): THREE.InstancedMesh {
  const geo = new THREE.IcosahedronGeometry(1, 3);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const lump =
      1 +
      0.22 * Math.sin(x * 3.1 + 1) * Math.sin(y * 2.7) +
      0.14 * Math.sin(z * 5.3 + x * 2.2) +
      0.08 * Math.sin(y * 9 + z * 7);
    pos.setXYZ(i, x * lump, y * lump * 0.62, z * lump);
  }
  geo.computeVertexNormals();
  const rnd = rng(99);
  const mesh = new THREE.InstancedMesh(
    geo,
    new THREE.MeshStandardMaterial({ color: 0x9c968a, roughness: 0.9 }),
    ROCKS,
  );
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  let n = 0;
  while (n < ROCKS) {
    const x = (rnd() - 0.5) * 76;
    const z = -2.5 - rnd() * 44; // only behind the swim plane
    if (Math.hypot(x, z * 0.45) < 13.5) continue;
    const size = 0.45 + rnd() ** 2 * 2.1;
    e.set((rnd() - 0.5) * 0.6, rnd() * 6.3, (rnd() - 0.5) * 0.6);
    q.setFromEuler(e);
    mesh.setMatrixAt(
      n++,
      new THREE.Matrix4().compose(
        new THREE.Vector3(x, terrainY(x, z) + size * 0.2, z),
        q,
        new THREE.Vector3(size, size, size),
      ),
    );
  }
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function buildShoreLife(): THREE.Group {
  const group = new THREE.Group();
  group.add(buildMussels(), buildRocks());
  return group;
}
