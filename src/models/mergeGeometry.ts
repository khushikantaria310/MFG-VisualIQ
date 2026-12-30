import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export interface GeometryPart {
  geometry: THREE.BufferGeometry;
  position?: [number, number, number];
  rotation?: [number, number, number];
  scale?: [number, number, number];
}

/**
 * Transforms and merges a list of BufferGeometries into one static BufferGeometry,
 * converting to non-indexed geometries with matched attributes and disposing intermediates.
 */
export function mergeTransformedGeometries(parts: GeometryPart[]): THREE.BufferGeometry {
  const prepared: THREE.BufferGeometry[] = [];
  const mat4 = new THREE.Matrix4();
  const euler = new THREE.Euler();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();

  for (const part of parts) {
    const base = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
    if (!base.getAttribute("normal")) {
      base.computeVertexNormals();
    }
    // Strip UV/tangent mismatches so mergeGeometries never rejects heterogeneous primitives
    for (const attr of Object.keys(base.attributes)) {
      if (attr !== "position" && attr !== "normal") {
        base.deleteAttribute(attr);
      }
    }
    pos.set(...(part.position ?? [0, 0, 0]));
    euler.set(...(part.rotation ?? [0, 0, 0]));
    quat.setFromEuler(euler);
    scl.set(...(part.scale ?? [1, 1, 1]));
    mat4.compose(pos, quat, scl);
    base.applyMatrix4(mat4);
    prepared.push(base);
    part.geometry.dispose();
  }

  const merged = mergeGeometries(prepared, false);
  for (const g of prepared) g.dispose();
  if (!merged) {
    return new THREE.BufferGeometry();
  }
  return merged;
}
