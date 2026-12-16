// What the eel has come for: animals that wandered into the brine, died,
// and were pickled by it. Three sizes, matching the three food values.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { smoothstep } from './noise';

const UP = new THREE.Vector3(0, 1, 0);

/** A cylinder running from a to b. */
function stick(a: THREE.Vector3, b: THREE.Vector3, radius: number): THREE.BufferGeometry {
  const dir = b.clone().sub(a);
  const geo = new THREE.CylinderGeometry(radius * 0.7, radius, dir.length(), 6);
  geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir.clone().normalize()));
  const mid = a.clone().add(b).multiplyScalar(0.5);
  geo.translate(mid.x, mid.y, mid.z);
  return geo;
}

function blob(sx: number, sy: number, sz: number, x = 0, y = 0, z = 0): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 14, 10);
  geo.scale(sx, sy, sz);
  geo.translate(x, y, z);
  return geo;
}

/** A crab on its back, legs curled in over the belly. */
function crab(): THREE.BufferGeometry {
  const parts = [blob(0.3, 0.11, 0.24)];
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  for (const side of [1, -1]) {
    for (const x of [-0.18, -0.06, 0.06, 0.18]) {
      const base = v(x, 0.02, side * 0.2);
      const knee = v(x * 1.5, 0.2, side * 0.4);
      const tip = v(x * 1.3, 0.3, side * 0.2);
      parts.push(stick(base, knee, 0.03), stick(knee, tip, 0.024));
    }
    const elbow = v(0.4, 0.1, side * 0.2);
    parts.push(stick(v(0.24, 0.02, side * 0.12), elbow, 0.04));
    parts.push(blob(0.1, 0.055, 0.06, 0.46, 0.14, side * 0.14));
  }
  return mergeGeometries(parts);
}

/** A small fish, tapering to a flat tail. */
function fish(): THREE.BufferGeometry {
  const body = blob(0.42, 0.12, 0.06);
  const pos = body.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const thin = 1 - 0.6 * smoothstep(0, -0.42, pos.getX(i));
    pos.setY(i, pos.getY(i) * thin);
    pos.setZ(i, pos.getZ(i) * thin);
  }
  body.computeVertexNormals();
  return mergeGeometries([body, blob(0.08, 0.15, 0.012, -0.46, 0, 0)]);
}

/** A curled scrap: a shrimp, or what is left of one. */
function scrap(): THREE.BufferGeometry {
  const curl = new THREE.TorusGeometry(0.15, 0.05, 8, 14, Math.PI * 1.3);
  return mergeGeometries([curl, blob(0.075, 0.065, 0.06, 0.15, 0, 0)]);
}

/** Pale and waxy: the brine preserves flesh rather than letting it rot. */
const flesh = (colour: number) =>
  new THREE.MeshStandardMaterial({ color: colour, roughness: 0.55 });

export function buildCarcass(value: number): THREE.Mesh {
  const mesh =
    value >= 6
      ? new THREE.Mesh(crab(), flesh(0xe6cdb6))
      : value >= 3
        ? new THREE.Mesh(fish(), flesh(0xd8d6cf))
        : new THREE.Mesh(scrap(), flesh(0xe8c3ad));
  mesh.castShadow = true;
  return mesh;
}
