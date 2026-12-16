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
  const colours = new Float32Array(pos.count * 3);
  const size = 256;
  const mottle = noiseField(size, 5);
  const patches = noiseField(size, 61);
  const sample = (field: Float32Array, x: number, z: number) => {
    const u = ((Math.floor(x * 5) % size) + size) % size;
    const v = ((Math.floor(z * 5) % size) + size) % size;
    return field[v * size + u];
  };
  const silt = new THREE.Color(0x968a78);
  const dark = new THREE.Color(0x5f574b);
  const mat = new THREE.Color(0xd8d2bd);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, terrainY(x, z));
    uv.setXY(i, x * 0.3, z * 0.3);
    const r = Math.hypot(x, z * POOL_SQUASH);
    c.lerpColors(dark, silt, sample(mottle, x, z));
    // The floor under the brine is stained darker.
    c.multiplyScalar(0.72 + 0.28 * smoothstep(8, 11, r));
    // Pale bacterial mats grow in patches along the shoreline.
    const band = smoothstep(9.8, 10.8, r) * (1 - smoothstep(11.8, 13.6, r));
    c.lerp(mat, 0.75 * band * smoothstep(0.42, 0.6, sample(patches, x * 0.6, z * 0.6)));
    colours.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.95,
      normalMap: sedimentNormals(),
      normalScale: new THREE.Vector2(0.8, 0.8),
    }),
  );
  mesh.receiveShadow = true;
  return mesh;
}
