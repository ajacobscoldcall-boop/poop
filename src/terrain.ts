// The seafloor: a real basin around the swim plane. On the swim plane itself
// (z = 0) it matches the game's collision profile exactly.

import * as THREE from 'three';
import { noiseField, smoothstep } from './noise';
import { groundY } from './sim';

/** How quickly the pool closes off in front of and behind the swim plane. */
const POOL_SQUASH = 0.45;

export function terrainY(x: number, z: number): number {
  const r = Math.hypot(x, z * POOL_SQUASH);
  // No bumps near the swim plane, so what you see there is what you collide with.
  const fade = smoothstep(1.2, 6, Math.abs(z));
  const far = smoothstep(11, 22, r);
  const bumps =
    0.22 * Math.sin(x * 0.9 + z * 0.5) * Math.sin(z * 0.7 - x * 0.3) +
    0.12 * Math.sin(x * 2.1 + 1.3) * Math.sin(z * 1.7 + 0.4) +
    far * (0.9 * Math.sin(x * 0.21 + 2) * Math.sin(z * 0.17 + 1) + 0.5 * Math.sin(x * 0.45 - z * 0.38));
  return groundY(r) + bumps * fade;
}

function sedimentNormals(): THREE.DataTexture {
  const size = 256;
  const h = noiseField(size, 23);
  const data = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const dx = (at(x + 1, y) - at(x - 1, y)) * 5;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 5;
      const len = Math.hypot(dx, dy, 1);
      data[i] = 255 * (0.5 - (dx / len) * 0.5);
      data[i + 1] = 255 * (0.5 - (dy / len) * 0.5);
      data[i + 2] = 255 * (0.5 + 0.5 / len);
      data[i + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

export function buildTerrain(): THREE.Mesh {
  const width = 110;
  const depth = 80;
  const centreZ = -16;
  const geo = new THREE.PlaneGeometry(width, depth, 220, 160);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0, centreZ);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, terrainY(x, z));
    uv.setXY(i, x * 0.3, z * 0.3);
  }
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({
      color: 0x8d8272,
      roughness: 0.95,
      normalMap: sedimentNormals(),
      normalScale: new THREE.Vector2(0.8, 0.8),
    }),
  );
  mesh.receiveShadow = true;
  return mesh;
}
