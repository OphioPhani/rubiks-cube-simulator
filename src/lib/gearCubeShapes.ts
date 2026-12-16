import { Euler, Matrix4, Path, Shape, Vector3 } from 'three';
import type { GearPieceKind } from './gearCube';

export type Point2D = readonly [number, number];

function chaikinSmooth(
  points: readonly Point2D[],
  iterations: number,
  pinMask?: readonly boolean[]
): Point2D[] {
  let current: Point2D[] = points.map((p) => [p[0], p[1]]);
  let mask = pinMask ? [...pinMask] : undefined;

  for (let iter = 0; iter < iterations; iter++) {
    const next: Point2D[] = [];
    const nextMask: boolean[] = [];
    const n = current.length;

    for (let i = 0; i < n; i++) {
      const p0 = current[i];
      const p1 = current[(i + 1) % n];
      const p0Pinned = mask ? mask[i] : false;
      const p1Pinned = mask ? mask[(i + 1) % n] : false;

      if (p0Pinned && p1Pinned) {
        next.push(p0);
        nextMask.push(true);
      } else {
        const q: Point2D = [
          p0[0] * 0.75 + p1[0] * 0.25,
          p0[1] * 0.75 + p1[1] * 0.25,
        ];
        const r: Point2D = [
          p0[0] * 0.25 + p1[0] * 0.75,
          p0[1] * 0.25 + p1[1] * 0.75,
        ];
        if (p0Pinned) {
          next.push(p0);
          nextMask.push(true);
        }
        next.push(q, r);
        nextMask.push(false, false);
      }
    }

    current = next;
    mask = mask ? nextMask : undefined;
  }

  return current;
}

/**
 * Signed polygon area (>0 means counter-clockwise winding).
 */
export function polygonSignedArea(points: readonly Point2D[]): number {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const [x1, y1] = points[i];
    const [x2, y2] = points[(i + 1) % points.length];
    area += x1 * y2 - x2 * y1;
  }
  return area * 0.5;
}

function ensureCCW(points: Point2D[]): Point2D[] {
  return polygonSignedArea(points) >= 0 ? points : [...points].reverse();
}

/**
 * Builds a centered high-resolution rounded-square contour (Meffert's / Oskar Gear Cube center cap).
 */
function buildRoundedSquareContour(halfSize: number, cornerRadius: number): Point2D[] {
  const r = Math.min(cornerRadius, halfSize * 0.45);
  const inner = halfSize - r;
  const corners: Array<{ cx: number; cy: number; startAngle: number }> = [
    { cx: inner, cy: inner, startAngle: 0 },
    { cx: -inner, cy: inner, startAngle: Math.PI * 0.5 },
    { cx: -inner, cy: -inner, startAngle: Math.PI },
    { cx: inner, cy: -inner, startAngle: Math.PI * 1.5 },
  ];
  const segmentsPerCorner = 10;
  const pts: Point2D[] = [];
  for (const corner of corners) {
    for (let s = 0; s <= segmentsPerCorner; s++) {
      const ang = corner.startAngle + (s / segmentsPerCorner) * (Math.PI * 0.5);
      pts.push([corner.cx + Math.cos(ang) * r, corner.cy + Math.sin(ang) * r]);
    }
  }
  return ensureCCW(pts);
}

/**
 * Builds a phase-locked 3-tooth involute half-cog edge contour (Oskar 2:1 Gear Cube edge):
 *   y = -0.44 is the flat outer cube rim,
 *   +y points inward with 3 rounded involute gear teeth at -58°, 0°, and +58°
 *   reaching across the ±0.48 pitch line into adjacent corner & center valleys.
 */
function buildEdgeCogContour(scale: number, outerMargin: number): Point2D[] {
  const outerY = -0.44 + outerMargin;
  const s = (x: number, y: number): Point2D => [x * scale, y * scale];
  const control: Point2D[] = [
    [-0.42 * scale, outerY],
    [0.42 * scale, outerY],
    s(0.45, -0.36),
    s(0.39, -0.2),
    // Right involute tooth (+58°) meshing into right corner pocket
    s(0.5, -0.04),
    s(0.525, 0.05),
    s(0.48, 0.14),
    s(0.3, 0.14),
    // Upper-right concave valley receiving right corner inward tooth
    s(0.18, 0.18),
    s(0.13, 0.26),
    // Center involute tooth (0°) aligned with center H-bridge & spur valley
    s(0.095, 0.41),
    s(0.045, 0.47),
    s(0.0, 0.478),
    s(-0.045, 0.47),
    s(-0.095, 0.41),
    // Upper-left concave valley receiving left corner inward tooth
    s(-0.13, 0.26),
    s(-0.18, 0.18),
    // Left involute tooth (-58°) meshing into left corner pocket
    s(-0.3, 0.14),
    s(-0.48, 0.14),
    s(-0.525, 0.05),
    s(-0.5, -0.04),
    s(-0.39, -0.2),
    s(-0.45, -0.36),
  ];

  const pins = control.map((_, idx) => idx === 0 || idx === 1);
  return ensureCCW(chaikinSmooth(control, 3, pins));
}

/**
 * Builds a phase-locked 2-tooth L-shield corner contour (Oskar 2:1 Gear Cube corner):
 *   (-0.44, -0.44) is the rounded 90° outer cube corner,
 *   2 rounded involute gear teeth reach past the ±0.48 pitch line into adjacent edge valleys,
 *   while deep curved side pockets cradle adjacent edge radial teeth.
 * Symmetric across x = y.
 */
function buildCornerGearContour(scale: number, outerMargin: number): Point2D[] {
  const outer = -0.44 + outerMargin;
  const s = (x: number, y: number): Point2D => [x * scale, y * scale];

  const control: Point2D[] = [
    [outer, outer + 0.075],
    [outer + 0.075, outer],
    [0.44 * scale, outer],
    s(0.46, -0.35),
    s(0.43, -0.22),
    // Deep +X curved involute pocket receiving neighboring edge tooth
    s(0.36, -0.1),
    s(0.35, 0.04),
    s(0.38, 0.14),
    // Bold +X involute gear tooth interlocking into edge upper valley
    s(0.49, 0.21),
    s(0.52, 0.27),
    s(0.49, 0.33),
    s(0.36, 0.32),
    // Smooth concave diagonal bay facing center cap
    s(0.24, 0.24),
    // Bold +Y involute gear tooth (symmetric)
    s(0.32, 0.36),
    s(0.33, 0.49),
    s(0.27, 0.52),
    s(0.21, 0.49),
    // Deep +Y curved involute pocket (symmetric)
    s(0.14, 0.38),
    s(0.04, 0.35),
    s(-0.1, 0.36),
    s(-0.22, 0.43),
    s(-0.35, 0.46),
    [outer, 0.44 * scale],
  ];

  const last = control.length - 1;
  const pins = control.map((_, idx) => idx === 0 || idx === 1 || idx === 2 || idx === last);
  return ensureCCW(chaikinSmooth(control, 3, pins));
}

export const CENTER_BODY_POINTS: readonly Point2D[] = buildRoundedSquareContour(0.315, 0.068);
export const CENTER_TILE_POINTS: readonly Point2D[] = buildRoundedSquareContour(0.252, 0.05);

export const EDGE_BODY_POINTS: readonly Point2D[] = buildEdgeCogContour(1.0, 0.0);
export const EDGE_TILE_POINTS: readonly Point2D[] = buildEdgeCogContour(0.84, 0.052);

export const CORNER_BODY_POINTS: readonly Point2D[] = buildCornerGearContour(1.0, 0.0);
export const CORNER_TILE_POINTS: readonly Point2D[] = buildCornerGearContour(0.85, 0.052);

export const INNER_SPUR_TEETH = 16;
export const INNER_SPUR_PHASE_OFFSET = Math.PI / INNER_SPUR_TEETH;

/**
 * Builds a clean CCW symmetric spur-gear contour centered at (0, 0).
 * Tooth `t` is centered at `t * step + phaseOffsetRad`, so with
 * `phaseOffsetRad = Math.PI / teeth`, root valleys align at 0°, 90°, 180°, 270°
 * for cardinal gear teeth.
 */
function buildSpurGearContour(
  teeth: number,
  outerRadius: number,
  rootRadius: number,
  phaseOffsetRad = 0
): Point2D[] {
  const pts: Point2D[] = [];
  const step = (Math.PI * 2) / teeth;
  for (let t = 0; t < teeth; t++) {
    const center = t * step + phaseOffsetRad;
    const angles = [
      { a: center - step * 0.34, r: rootRadius },
      { a: center - step * 0.17, r: outerRadius },
      { a: center + step * 0.17, r: outerRadius },
      { a: center + step * 0.34, r: rootRadius },
    ];
    for (const { a, r } of angles) {
      pts.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
  }
  return ensureCCW(pts);
}

/**
 * Builds a clean CCW regular polygon contour centered at (0, 0).
 */
function buildRegularPolygonContour(sides: number, radius: number): Point2D[] {
  const pts: Point2D[] = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    pts.push([Math.cos(a) * radius, Math.sin(a) * radius]);
  }
  return ensureCCW(pts);
}

/**
 * Internal mechanical sub-assembly contours (recessed below outer panels).
 */
export const INNER_SPUR_RING_POINTS: readonly Point2D[] = buildSpurGearContour(
  INNER_SPUR_TEETH,
  0.57,
  0.49,
  INNER_SPUR_PHASE_OFFSET
);
export const EDGE_PLANETARY_COG_POINTS: readonly Point2D[] = buildSpurGearContour(12, 0.43, 0.35, 0);
export const CENTER_CARRIER_RING_POINTS: readonly Point2D[] = buildRegularPolygonContour(32, 0.455);
export const CORNER_PINION_HUB_POINTS: readonly Point2D[] = buildRegularPolygonContour(12, 0.11);

/**
 * 4 cardinal recessed H-bridge lug positions around a center piece:
 * [localRight, localUp, rotationZRadians].
 */
export const CENTER_BRIDGE_OFFSETS: readonly (readonly [number, number, number])[] = [
  [0.39, 0, 0],
  [-0.39, 0, 0],
  [0, 0.39, Math.PI * 0.5],
  [0, -0.39, Math.PI * 0.5],
];

export function getGearContoursForKind(kind: GearPieceKind): {
  body: readonly Point2D[];
  tile: readonly Point2D[];
} {
  if (kind === 'center') {
    return { body: CENTER_BODY_POINTS, tile: CENTER_TILE_POINTS };
  }
  if (kind === 'edge') {
    return { body: EDGE_BODY_POINTS, tile: EDGE_TILE_POINTS };
  }
  return { body: CORNER_BODY_POINTS, tile: CORNER_TILE_POINTS };
}

export function pointsToShape(points: readonly Point2D[]): Shape {
  const shape = new Shape();
  if (points.length === 0) return shape;
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) {
    shape.lineTo(points[i][0], points[i][1]);
  }
  shape.closePath();
  return shape;
}

export function pointsToRingShape(outerPoints: readonly Point2D[], holeRadius: number): Shape {
  const shape = pointsToShape(outerPoints);
  if (holeRadius > 0) {
    const hole = new Path();
    hole.absarc(0, 0, holeRadius, 0, Math.PI * 2, true);
    shape.holes.push(hole);
  }
  return shape;
}

export interface GearStickerBasis {
  right: Vector3;
  up: Vector3;
  normal: Vector3;
  euler: [number, number, number];
}

const CARDINAL_AXES: readonly Vector3[] = [
  new Vector3(1, 0, 0),
  new Vector3(0, 1, 0),
  new Vector3(0, 0, 1),
];

/**
 * Computes an orthonormal right-handed 2D sticker basis (right, up, normal)
 * so that:
 *   - center petals align with the 4 cardinal face axes,
 *   - edge twin gear teeth point inward toward the face center (+up),
 *   - corner 90° rim sits at local (-0.45, -0.45) and diagonal gear lobe points toward face center.
 */
export function getGearStickerBasis(
  kind: GearPieceKind,
  homePosition: readonly [number, number, number],
  normalArr: readonly [number, number, number]
): GearStickerBasis {
  const normal = new Vector3(normalArr[0], normalArr[1], normalArr[2]).normalize();
  const home = new Vector3(homePosition[0], homePosition[1], homePosition[2]);

  // Face-inward vector from homePosition toward the face center
  const faceCoord = home.clone().addScaledVector(normal, -home.dot(normal));

  let right: Vector3;
  let up: Vector3;

  if (kind === 'center') {
    const faceAxes = CARDINAL_AXES.filter((axis) => Math.abs(axis.dot(normal)) < 0.5);
    const a1 = faceAxes[0].clone();
    const a2 = faceAxes[1].clone();
    if (a1.clone().cross(a2).dot(normal) > 0) {
      right = a1;
      up = a2;
    } else {
      right = a2;
      up = a1;
    }
  } else if (kind === 'edge') {
    // Edge homePosition projected onto face has one non-zero component; negative points toward center
    up = faceCoord.clone().negate().normalize();
    right = up.clone().cross(normal).normalize();
  } else {
    // Corner: two inward cardinal face axes so local (-1, -1) lies on the outer corner
    const inwardAxes: Vector3[] = [];
    for (const axis of CARDINAL_AXES) {
      if (Math.abs(axis.dot(normal)) > 0.5) continue;
      const sign = faceCoord.dot(axis) >= 0 ? -1 : 1;
      inwardAxes.push(axis.clone().multiplyScalar(sign));
    }
    const a1 = inwardAxes[0];
    const a2 = inwardAxes[1];
    if (a1.clone().cross(a2).dot(normal) > 0) {
      right = a1;
      up = a2;
    } else {
      right = a2;
      up = a1;
    }
  }

  const mat = new Matrix4().makeBasis(right, up, normal);
  const eulerObj = new Euler().setFromRotationMatrix(mat, 'XYZ');

  return {
    right,
    up,
    normal,
    euler: [eulerObj.x, eulerObj.y, eulerObj.z],
  };
}
