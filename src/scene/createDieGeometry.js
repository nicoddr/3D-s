import * as THREE from 'three';

export const DIE_SIZE = 2.0;

/**
 * Maps Three.js BufferGeometry material group index (0..5) to die face number (1..6)
 * and outward local face normal. Opposite faces always sum to 7 (2+5, 6+1, 3+4).
 */
export const FACE_ORDER = [
  {
    groupIndex: 0,
    faceNumber: 2,
    normal: new THREE.Vector3(1, 0, 0),
    right: new THREE.Vector3(0, 0, -1),
    up: new THREE.Vector3(0, 1, 0),
  },
  {
    groupIndex: 1,
    faceNumber: 5,
    normal: new THREE.Vector3(-1, 0, 0),
    right: new THREE.Vector3(0, 0, 1),
    up: new THREE.Vector3(0, 1, 0),
  },
  {
    groupIndex: 2,
    faceNumber: 6,
    normal: new THREE.Vector3(0, 1, 0),
    right: new THREE.Vector3(1, 0, 0),
    up: new THREE.Vector3(0, 0, -1),
  },
  {
    groupIndex: 3,
    faceNumber: 1,
    normal: new THREE.Vector3(0, -1, 0),
    right: new THREE.Vector3(1, 0, 0),
    up: new THREE.Vector3(0, 0, 1),
  },
  {
    groupIndex: 4,
    faceNumber: 3,
    normal: new THREE.Vector3(0, 0, 1),
    right: new THREE.Vector3(1, 0, 0),
    up: new THREE.Vector3(0, 1, 0),
  },
  {
    groupIndex: 5,
    faceNumber: 4,
    normal: new THREE.Vector3(0, 0, -1),
    right: new THREE.Vector3(-1, 0, 0),
    up: new THREE.Vector3(0, 1, 0),
  },
];

/**
 * Warps linear [-1, 1] grid coordinates slightly toward the edges so the curved
 * bevel zones receive higher tessellation density while keeping flat faces crisp.
 */
function warpBevelCoord(t) {
  const s = Math.sign(t);
  const a = Math.abs(t);
  return s * (0.68 * a + 0.32 * Math.pow(a, 1.55));
}

export function createDieGeometry(size = DIE_SIZE, radius = 0.27, segments = 32) {
  const half = size * 0.5;
  const inner = Math.max(0.01, half - radius);

  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];

  const geometry = new THREE.BufferGeometry();
  const q = new THREE.Vector3();
  const c = new THREE.Vector3();
  const d = new THREE.Vector3();
  const pos = new THREE.Vector3();

  let vertexOffset = 0;

  for (let faceIdx = 0; faceIdx < FACE_ORDER.length; faceIdx++) {
    const { normal, right, up } = FACE_ORDER[faceIdx];
    const startIndex = indices.length;

    for (let iy = 0; iy <= segments; iy++) {
      const ty = warpBevelCoord((iy / segments) * 2 - 1);
      for (let ix = 0; ix <= segments; ix++) {
        const tx = warpBevelCoord((ix / segments) * 2 - 1);

        q.copy(normal)
          .multiplyScalar(half)
          .addScaledVector(right, tx * half)
          .addScaledVector(up, ty * half);

        c.set(
          THREE.MathUtils.clamp(q.x, -inner, inner),
          THREE.MathUtils.clamp(q.y, -inner, inner),
          THREE.MathUtils.clamp(q.z, -inner, inner),
        );

        d.subVectors(q, c);
        if (d.lengthSq() > 1e-10) {
          d.normalize();
        } else {
          d.copy(normal);
        }

        pos.copy(c).addScaledVector(d, radius);

        positions.push(pos.x, pos.y, pos.z);
        normals.push(d.x, d.y, d.z);

        const u = 0.5 + pos.dot(right) / size;
        const v = 0.5 + pos.dot(up) / size;
        uvs.push(u, v);
      }
    }

    const rowStride = segments + 1;
    for (let iy = 0; iy < segments; iy++) {
      for (let ix = 0; ix < segments; ix++) {
        const v00 = vertexOffset + iy * rowStride + ix;
        const v10 = v00 + 1;
        const v01 = v00 + rowStride;
        const v11 = v01 + 1;

        indices.push(v00, v10, v11);
        indices.push(v00, v11, v01);
      }
    }

    const count = indices.length - startIndex;
    geometry.addGroup(startIndex, count, faceIdx);
    vertexOffset += rowStride * rowStride;
  }

  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  return geometry;
}
