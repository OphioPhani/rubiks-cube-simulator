import type { PolygonFace, Vec3 } from './types';

const EPS = 1e-6;

export function vecDot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function vecCross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function vecSub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function vecAdd(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function vecScale(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}

export function vecLen(a: Vec3): number {
  return Math.hypot(a[0], a[1], a[2]);
}

export function vecNormalize(a: Vec3): Vec3 {
  const len = vecLen(a);
  if (len <= 1e-12) return [0, 1, 0];
  return [a[0] / len, a[1] / len, a[2] / len];
}

export function getTangentBasis(normal: Vec3): { u: Vec3; v: Vec3 } {
  const n = vecNormalize(normal);
  const helper: Vec3 = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = vecNormalize(vecCross(helper, n));
  const v = vecNormalize(vecCross(n, u));
  return { u, v };
}

function ensureCCW(vertices: Vec3[], normal: Vec3): Vec3[] {
  if (vertices.length < 3) return vertices;
  const e1 = vecSub(vertices[1], vertices[0]);
  const e2 = vecSub(vertices[2], vertices[0]);
  if (vecDot(vecCross(e1, e2), normal) < 0) {
    return [...vertices].reverse();
  }
  return vertices;
}

export function createBoxPolyhedron(
  xMin: number,
  xMax: number,
  yMin: number,
  yMax: number,
  zMin: number,
  zMax: number
): PolygonFace[] {
  const p000: Vec3 = [xMin, yMin, zMin];
  const p100: Vec3 = [xMax, yMin, zMin];
  const p110: Vec3 = [xMax, yMax, zMin];
  const p010: Vec3 = [xMin, yMax, zMin];
  const p001: Vec3 = [xMin, yMin, zMax];
  const p101: Vec3 = [xMax, yMin, zMax];
  const p111: Vec3 = [xMax, yMax, zMax];
  const p011: Vec3 = [xMin, yMax, zMax];

  const raw: PolygonFace[] = [
    { vertices: [p011, p111, p110, p010], normal: [0, 1, 0] }, // +Y
    { vertices: [p000, p100, p101, p001], normal: [0, -1, 0] }, // -Y
    { vertices: [p001, p101, p111, p011], normal: [0, 0, 1] }, // +Z
    { vertices: [p100, p000, p010, p110], normal: [0, 0, -1] }, // -Z
    { vertices: [p101, p100, p110, p111], normal: [1, 0, 0] }, // +X
    { vertices: [p000, p001, p011, p010], normal: [-1, 0, 0] }, // -X
  ];
  return raw.map((f) => ({
    normal: f.normal,
    vertices: ensureCCW(f.vertices, f.normal),
  }));
}

function dedupPolygonVertices(verts: Vec3[], eps = 1e-5): Vec3[] {
  const out: Vec3[] = [];
  for (const v of verts) {
    if (out.length === 0) {
      out.push(v);
      continue;
    }
    const prev = out[out.length - 1];
    if (vecLen(vecSub(v, prev)) > eps) {
      out.push(v);
    }
  }
  if (out.length >= 2 && vecLen(vecSub(out[0], out[out.length - 1])) <= eps) {
    out.pop();
  }
  return out;
}

/**
 * Clips a convex polyhedron against the closed half-space `dot(normal, p) <= d`.
 */
export function clipPolyhedronByPlane(
  faces: readonly PolygonFace[],
  planeNormalInput: Vec3,
  d: number
): PolygonFace[] {
  const n = vecNormalize(planeNormalInput);
  const nextFaces: PolygonFace[] = [];
  const capCandidates: Vec3[] = [];

  for (const face of faces) {
    const verts = face.vertices;
    if (verts.length < 3) continue;

    // Preserve a face that is already coplanar with the clip plane (dot(face.normal, n) > 0.9999)
    const clipped: Vec3[] = [];
    for (let i = 0; i < verts.length; i++) {
      const curr = verts[i];
      const next = verts[(i + 1) % verts.length];
      const dCurr = vecDot(n, curr) - d;
      const dNext = vecDot(n, next) - d;
      const currIn = dCurr <= EPS;
      const nextIn = dNext <= EPS;

      if (currIn) {
        clipped.push(curr);
        if (Math.abs(dCurr) <= 1e-4) {
          capCandidates.push(curr);
        }
      }
      if (currIn !== nextIn) {
        const denom = dCurr - dNext;
        const t = Math.abs(denom) > 1e-12 ? dCurr / denom : 0.5;
        const inter: Vec3 = [
          curr[0] + (next[0] - curr[0]) * t,
          curr[1] + (next[1] - curr[1]) * t,
          curr[2] + (next[2] - curr[2]) * t,
        ];
        clipped.push(inter);
        capCandidates.push(inter);
      }
    }

    const cleaned = dedupPolygonVertices(clipped);
    if (cleaned.length >= 3) {
      nextFaces.push({
        vertices: ensureCCW(cleaned, face.normal),
        normal: face.normal,
        color: face.color,
      });
    }
  }

  // Deduplicate cap vertices globally and create the closing cap face if non-degenerate
  const uniqueCap: Vec3[] = [];
  for (const pt of capCandidates) {
    if (uniqueCap.every((u) => vecLen(vecSub(u, pt)) > 1e-4)) {
      uniqueCap.push(pt);
    }
  }

  if (uniqueCap.length >= 3) {
    const centroid = uniqueCap.reduce<Vec3>(
      (acc, p) => [acc[0] + p[0], acc[1] + p[1], acc[2] + p[2]],
      [0, 0, 0]
    );
    const center: Vec3 = [
      centroid[0] / uniqueCap.length,
      centroid[1] / uniqueCap.length,
      centroid[2] / uniqueCap.length,
    ];
    const { u, v } = getTangentBasis(n);
    const sorted = [...uniqueCap].sort((a, b) => {
      const da = vecSub(a, center);
      const db = vecSub(b, center);
      const angA = Math.atan2(vecDot(da, v), vecDot(da, u));
      const angB = Math.atan2(vecDot(db, v), vecDot(db, u));
      return angA - angB;
    });
    nextFaces.push({
      vertices: ensureCCW(sorted, n),
      normal: n,
    });
  }

  return nextFaces;
}

export function computePolyhedronCentroid(faces: readonly PolygonFace[]): Vec3 {
  const uniqueVerts: Vec3[] = [];
  for (const f of faces) {
    for (const v of f.vertices) {
      if (uniqueVerts.every((u) => vecLen(vecSub(u, v)) > 1e-4)) {
        uniqueVerts.push(v);
      }
    }
  }
  if (uniqueVerts.length === 0) return [0, 0, 0];
  const sum = uniqueVerts.reduce<Vec3>(
    (acc, v) => [acc[0] + v[0], acc[1] + v[1], acc[2] + v[2]],
    [0, 0, 0]
  );
  return [
    sum[0] / uniqueVerts.length,
    sum[1] / uniqueVerts.length,
    sum[2] / uniqueVerts.length,
  ];
}

export function translateFaces(
  faces: readonly PolygonFace[],
  offset: Vec3
): PolygonFace[] {
  return faces.map((f) => ({
    normal: f.normal,
    color: f.color,
    vertices: f.vertices.map((v) => vecAdd(v, offset)),
  }));
}

export function insetPolygon(
  face: PolygonFace,
  insetAmount: number,
  liftOutward: number
): PolygonFace {
  const verts = face.vertices;
  const n = vecNormalize(face.normal);
  if (verts.length < 3) return face;

  // Project vertices into 2D tangent plane
  const origin = verts[0];
  const { u, v } = getTangentBasis(n);
  const pts2d = verts.map((p): [number, number] => {
    const d = vecSub(p, origin);
    return [vecDot(d, u), vecDot(d, v)];
  });

  // Ensure CCW in 2D (u, v) space
  let signedArea = 0;
  for (let i = 0; i < pts2d.length; i++) {
    const [x1, y1] = pts2d[i];
    const [x2, y2] = pts2d[(i + 1) % pts2d.length];
    signedArea += x1 * y2 - x2 * y1;
  }
  const ccwSign = signedArea >= 0 ? 1 : -1;

  // Compute offset half-lines for each edge: a*x + b*y = c (with inward normal pointing left of CCW edge)
  const lines: Array<{ nx: number; ny: number; d: number }> = [];
  for (let i = 0; i < pts2d.length; i++) {
    const [x1, y1] = pts2d[i];
    const [x2, y2] = pts2d[(i + 1) % pts2d.length];
    const ex = x2 - x1;
    const ey = y2 - y1;
    const len = Math.hypot(ex, ey) || 1;
    // Inward unit normal
    const nx = (-ey / len) * ccwSign;
    const ny = (ex / len) * ccwSign;
    const d = nx * x1 + ny * y1 + insetAmount;
    lines.push({ nx, ny, d });
  }

  const inset2d: Array<[number, number]> = [];
  for (let i = 0; i < lines.length; i++) {
    const l1 = lines[(i - 1 + lines.length) % lines.length];
    const l2 = lines[i];
    const det = l1.nx * l2.ny - l2.nx * l1.ny;
    if (Math.abs(det) < 1e-6) {
      inset2d.push(pts2d[i]);
    } else {
      const ix = (l1.d * l2.ny - l2.d * l1.ny) / det;
      const iy = (l1.nx * l2.d - l2.nx * l1.d) / det;
      inset2d.push([ix, iy]);
    }
  }

  // Fallback to centroid scaling if an aggressive inset inverted the polygon
  let areaAfter = 0;
  for (let i = 0; i < inset2d.length; i++) {
    const [x1, y1] = inset2d[i];
    const [x2, y2] = inset2d[(i + 1) % inset2d.length];
    areaAfter += x1 * y2 - x2 * y1;
  }

  let final2d = inset2d;
  if (areaAfter * ccwSign <= 1e-5 || Math.abs(areaAfter) > Math.abs(signedArea)) {
    const cx =
      pts2d.reduce((acc, p) => acc + p[0], 0) / Math.max(1, pts2d.length);
    const cy =
      pts2d.reduce((acc, p) => acc + p[1], 0) / Math.max(1, pts2d.length);
    final2d = pts2d.map(([x, y]) => [
      cx + (x - cx) * 0.72,
      cy + (y - cy) * 0.72,
    ]);
  }

  const lift = vecScale(n, liftOutward);
  const outVerts = final2d.map(([px, py]) =>
    vecAdd(vecAdd(origin, vecAdd(vecScale(u, px), vecScale(v, py))), lift)
  );

  return {
    vertices: ensureCCW(outVerts, n),
    normal: n,
    color: face.color,
  };
}

/**
 * Isotropic O(3)-equivariant pillowing distortion with smooth tip clamping.
 */
export function pillowPoint(
  p: Vec3,
  strength: number,
  maxRadius: number,
  clampRadius: number
): Vec3 {
  const r = vecLen(p);
  if (r <= 1e-6) return p;
  const ratio = Math.min(1.05, r / maxRadius);
  let targetR = r * (1 + strength * (1 - ratio * ratio));
  if (targetR > clampRadius) {
    targetR = clampRadius;
  }
  const s = targetR / r;
  return [p[0] * s, p[1] * s, p[2] * s];
}

export function subdivideFaceWithPillow(
  face: PolygonFace,
  homePos: Vec3,
  subdivisions: number,
  strength: number,
  maxRadius: number,
  clampRadius: number,
  normalLift = 0
): PolygonFace[] {
  const verts = face.vertices;
  if (verts.length < 3) return [];

  const n = vecNormalize(face.normal);
  const centerLocal = verts.reduce<Vec3>(
    (acc, v) => [acc[0] + v[0], acc[1] + v[1], acc[2] + v[2]],
    [0, 0, 0]
  );
  const c: Vec3 = [
    centerLocal[0] / verts.length,
    centerLocal[1] / verts.length,
    centerLocal[2] / verts.length,
  ];

  const mapLocalToPillowed = (localPt: Vec3): Vec3 => {
    const worldPt = vecAdd(localPt, homePos);
    const pillowedWorld = pillowPoint(worldPt, strength, maxRadius, clampRadius);
    const liftedWorld =
      normalLift !== 0
        ? vecAdd(pillowedWorld, vecScale(n, normalLift))
        : pillowedWorld;
    return vecSub(liftedWorld, homePos);
  };

  const triangles: PolygonFace[] = [];
  const N = Math.max(1, subdivisions);

  // Decompose convex polygon into N-subdivided sectors from center `c` to each edge `(a, b)`
  for (let edgeIdx = 0; edgeIdx < verts.length; edgeIdx++) {
    const a = verts[edgeIdx];
    const b = verts[(edgeIdx + 1) % verts.length];

    for (let row = 0; row < N; row++) {
      const t0 = row / N;
      const t1 = (row + 1) / N;
      const count0 = row;
      const count1 = row + 1;

      const row0: Vec3[] = [];
      for (let j = 0; j <= count0; j++) {
        const s = count0 === 0 ? 0 : j / count0;
        const pOnEdge: Vec3 = [
          a[0] + (b[0] - a[0]) * s,
          a[1] + (b[1] - a[1]) * s,
          a[2] + (b[2] - a[2]) * s,
        ];
        const pt: Vec3 = [
          c[0] + (pOnEdge[0] - c[0]) * t0,
          c[1] + (pOnEdge[1] - c[1]) * t0,
          c[2] + (pOnEdge[2] - c[2]) * t0,
        ];
        row0.push(mapLocalToPillowed(pt));
      }

      const row1: Vec3[] = [];
      for (let j = 0; j <= count1; j++) {
        const s = j / count1;
        const pOnEdge: Vec3 = [
          a[0] + (b[0] - a[0]) * s,
          a[1] + (b[1] - a[1]) * s,
          a[2] + (b[2] - a[2]) * s,
        ];
        const pt: Vec3 = [
          c[0] + (pOnEdge[0] - c[0]) * t1,
          c[1] + (pOnEdge[1] - c[1]) * t1,
          c[2] + (pOnEdge[2] - c[2]) * t1,
        ];
        row1.push(mapLocalToPillowed(pt));
      }

      for (let j = 0; j < count1; j++) {
        const p0 = row0[Math.min(j, row0.length - 1)];
        const p1 = row1[j];
        const p2 = row1[j + 1];
        const triVerts = ensureCCW([p0, p1, p2], n);
        const triNormal = vecNormalize(
          vecCross(
            vecSub(triVerts[1], triVerts[0]),
            vecSub(triVerts[2], triVerts[0])
          )
        );
        triangles.push({
          vertices: triVerts,
          normal: vecDot(triNormal, n) >= 0 ? triNormal : n,
          color: face.color,
        });

        if (j < count0) {
          const pNext = row0[j + 1];
          const upperVerts = ensureCCW([p0, p2, pNext], n);
          const upperNormal = vecNormalize(
            vecCross(
              vecSub(upperVerts[1], upperVerts[0]),
              vecSub(upperVerts[2], upperVerts[0])
            )
          );
          triangles.push({
            vertices: upperVerts,
            normal: vecDot(upperNormal, n) >= 0 ? upperNormal : n,
            color: face.color,
          });
        }
      }
    }
  }

  return triangles;
}
