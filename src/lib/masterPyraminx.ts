import {
  Euler,
  Matrix4,
  Object3D,
  Quaternion,
  Vector3,
} from 'three';
import { ANIMATION_CONFIG } from './rotationEngine';
import { getSpeedTiming, isPausedSpeed } from './speedControl';

export type PyraminxAxis = 'U' | 'F' | 'R' | 'L';
export type PyraminxDepth = 1 | 2 | 3;
export type PyraminxDir = 1 | -1;

export interface PyraminxMove {
  axis: PyraminxAxis;
  depth: PyraminxDepth;
  dir: PyraminxDir;
}

export interface PyraminxStickerSpec {
  faceIndex: 0 | 1 | 2 | 3;
  color: string;
  position: [number, number, number];
  rotation: [number, number, number];
  normal: [number, number, number];
  localCorners: [[number, number, number], [number, number, number], [number, number, number]];
}

export interface PyraminxPieceSpec {
  id: string;
  kind: 'tetra' | 'octa';
  homeCoords: [number, number, number, number];
  homeCenter: [number, number, number];
  localVertices: [number, number, number][];
  bodyFaces: [number, number, number][];
  outerStickers: PyraminxStickerSpec[];
}

export interface PyraminxPieceState {
  id: string;
  coords: [number, number, number, number];
  quat: [number, number, number, number];
}

export interface PyraminxPose {
  position: [number, number, number];
  quaternion: [number, number, number, number];
}

export interface PyraminxAnimationController {
  readonly isDone: boolean;
  readonly progress: number;
  readonly currentAngle: number;
  update(dt: number, options?: { speed?: number; duration?: number }): boolean;
  getPoses(): Map<string, PyraminxPose>;
  getResult(): PyraminxPieceState[];
}

export const PYRAMINX_AXES: readonly PyraminxAxis[] = ['U', 'F', 'R', 'L'];
export const PYRAMINX_DEPTHS: readonly PyraminxDepth[] = [1, 2, 3];
export const PYRAMINX_LAYERS = 4;
export const PYRAMINX_RADIUS = 2.25;
export const PYRAMINX_BODY_COLOR = '#161618';

// Face k is opposite vertex k (0: bottom Yellow, 1: back Green, 2: front-left Blue, 3: front-right Red)
export const PYRAMINX_FACE_COLORS: readonly [string, string, string, string] = [
  '#ffd500',
  '#009b48',
  '#0058d6',
  '#d91e2a',
];

const BODY_SHRINK = 0.945;
const STICKER_SCALE = 0.82;
const STICKER_OFFSET_EXTRA = 0.008;

function makeVertex(azimuthDeg: number, y: number, rHoriz: number): Vector3 {
  const rad = (azimuthDeg * Math.PI) / 180;
  return new Vector3(rHoriz * Math.sin(rad), y, rHoriz * Math.cos(rad));
}

const rBase = PYRAMINX_RADIUS * Math.sqrt(8 / 9);
const yBase = -PYRAMINX_RADIUS / 3;

export const PYRAMINX_VERTICES: readonly [Vector3, Vector3, Vector3, Vector3] = [
  new Vector3(0, PYRAMINX_RADIUS, 0),
  makeVertex(28, yBase, rBase),
  makeVertex(148, yBase, rBase),
  makeVertex(-92, yBase, rBase),
];

export const PYRAMINX_FACE_NORMALS: readonly [Vector3, Vector3, Vector3, Vector3] = [
  PYRAMINX_VERTICES[0].clone().normalize().negate(),
  PYRAMINX_VERTICES[1].clone().normalize().negate(),
  PYRAMINX_VERTICES[2].clone().normalize().negate(),
  PYRAMINX_VERTICES[3].clone().normalize().negate(),
];

export const PYRAMINX_AXIS_VECTORS: Record<PyraminxAxis, Vector3> = {
  U: PYRAMINX_VERTICES[0].clone().normalize(),
  F: PYRAMINX_VERTICES[1].clone().normalize(),
  R: PYRAMINX_VERTICES[2].clone().normalize(),
  L: PYRAMINX_VERTICES[3].clone().normalize(),
};

const AXIS_INDEX: Record<PyraminxAxis, 0 | 1 | 2 | 3> = {
  U: 0,
  F: 1,
  R: 2,
  L: 3,
};

const TETRA_EDGE_LENGTH = PYRAMINX_RADIUS * Math.sqrt(8 / 3);
export const PYRAMINX_SUB_TRIANGLE_RADIUS =
  TETRA_EDGE_LENGTH / PYRAMINX_LAYERS / Math.sqrt(3);
export const PYRAMINX_STICKER_RADIUS = PYRAMINX_SUB_TRIANGLE_RADIUS * STICKER_SCALE;

// Derive exact CW (+1 => -120° around outward vertex axis) coordinate permutation from 3D vertices
const CW_PERM: Record<PyraminxAxis, readonly [number, number, number, number]> = (() => {
  const result = {} as Record<PyraminxAxis, readonly [number, number, number, number]>;
  const angle = (-2 * Math.PI) / 3;
  const q = new Quaternion();
  const rotated = new Vector3();

  for (const axis of PYRAMINX_AXES) {
    const axisIdx = AXIS_INDEX[axis];
    q.setFromAxisAngle(PYRAMINX_AXIS_VECTORS[axis], angle);
    const perm = [0, 1, 2, 3];

    for (let k = 0; k < 4; k++) {
      if (k === axisIdx) {
        perm[k] = k;
        continue;
      }
      rotated.copy(PYRAMINX_VERTICES[k]).applyQuaternion(q);
      let bestIdx = k;
      let bestDist = Infinity;
      for (let m = 0; m < 4; m++) {
        if (m === axisIdx) continue;
        const d = rotated.distanceTo(PYRAMINX_VERTICES[m]);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = m;
        }
      }
      perm[k] = bestIdx;
    }

    result[axis] = perm as unknown as [number, number, number, number];
  }

  return result;
})();

function barycentricPoint(b: readonly [number, number, number, number]): Vector3 {
  const p = new Vector3();
  for (let k = 0; k < 4; k++) {
    p.addScaledVector(PYRAMINX_VERTICES[k], b[k]);
  }
  return p;
}

function orientTriangleOutward(
  a: number,
  b: number,
  c: number,
  verts: readonly Vector3[]
): [number, number, number] {
  const va = verts[a];
  const vb = verts[b];
  const vc = verts[c];
  const center = va.clone().add(vb).add(vc).multiplyScalar(1 / 3);
  const normal = vb.clone().sub(va).cross(vc.clone().sub(va));
  return normal.dot(center) >= 0 ? [a, b, c] : [a, c, b];
}

function buildStickerSpec(
  faceIndex: 0 | 1 | 2 | 3,
  p0: Vector3,
  p1: Vector3,
  p2: Vector3,
  homeCenter: Vector3
): PyraminxStickerSpec {
  const normal = PYRAMINX_FACE_NORMALS[faceIndex];
  const triCenterWorld = p0.clone().add(p1).add(p2).multiplyScalar(1 / 3);
  const localCenter = triCenterWorld
    .clone()
    .sub(homeCenter)
    .addScaledVector(normal, STICKER_OFFSET_EXTRA);

  const up = p0.clone().sub(triCenterWorld).normalize();
  const right = new Vector3().crossVectors(up, normal).normalize();
  const basis = new Matrix4().makeBasis(right, up, normal);
  const euler = new Euler().setFromRotationMatrix(basis, 'XYZ');

  const scaledCorners = [p0, p1, p2].map((pt) => {
    const v = pt
      .clone()
      .sub(triCenterWorld)
      .multiplyScalar(STICKER_SCALE)
      .add(triCenterWorld)
      .sub(homeCenter)
      .addScaledVector(normal, STICKER_OFFSET_EXTRA + 0.012);
    return [v.x, v.y, v.z] as [number, number, number];
  }) as [[number, number, number], [number, number, number], [number, number, number]];

  // Ensure localCorners wind CCW around outward normal for software 3D
  const e1 = new Vector3(...scaledCorners[1]).sub(new Vector3(...scaledCorners[0]));
  const e2 = new Vector3(...scaledCorners[2]).sub(new Vector3(...scaledCorners[0]));
  if (e1.cross(e2).dot(normal) < 0) {
    const tmp = scaledCorners[1];
    scaledCorners[1] = scaledCorners[2];
    scaledCorners[2] = tmp;
  }

  return {
    faceIndex,
    color: PYRAMINX_FACE_COLORS[faceIndex],
    position: [localCenter.x, localCenter.y, localCenter.z],
    rotation: [euler.x, euler.y, euler.z],
    normal: [normal.x, normal.y, normal.z],
    localCorners: scaledCorners,
  };
}

function buildMasterPyraminxSpecs(): {
  specs: PyraminxPieceSpec[];
  byId: Map<string, PyraminxPieceSpec>;
} {
  const specs: PyraminxPieceSpec[] = [];
  const byId = new Map<string, PyraminxPieceSpec>();

  for (let i0 = 0; i0 < PYRAMINX_LAYERS; i0++) {
    for (let i1 = 0; i1 < PYRAMINX_LAYERS; i1++) {
      for (let i2 = 0; i2 < PYRAMINX_LAYERS; i2++) {
        for (let i3 = 0; i3 < PYRAMINX_LAYERS; i3++) {
          const sum = i0 + i1 + i2 + i3;
          const coords: [number, number, number, number] = [i0, i1, i2, i3];

          if (sum === 3) {
            // Upward tetrahedron: 4 corners = (i + e_k) / 4
            const corners: Vector3[] = [];
            for (let k = 0; k < 4; k++) {
              const b: [number, number, number, number] = [
                (i0 + (k === 0 ? 1 : 0)) / PYRAMINX_LAYERS,
                (i1 + (k === 1 ? 1 : 0)) / PYRAMINX_LAYERS,
                (i2 + (k === 2 ? 1 : 0)) / PYRAMINX_LAYERS,
                (i3 + (k === 3 ? 1 : 0)) / PYRAMINX_LAYERS,
              ];
              corners.push(barycentricPoint(b));
            }
            const center = new Vector3();
            for (const c of corners) center.add(c);
            center.multiplyScalar(1 / 4);

            const localVecs = corners.map((c) =>
              c.clone().sub(center).multiplyScalar(BODY_SHRINK)
            );
            const bodyFaces: [number, number, number][] = [
              orientTriangleOutward(1, 2, 3, localVecs),
              orientTriangleOutward(0, 2, 3, localVecs),
              orientTriangleOutward(0, 1, 3, localVecs),
              orientTriangleOutward(0, 1, 2, localVecs),
            ];

            const outerStickers: PyraminxStickerSpec[] = [];
            for (let faceIdx = 0; faceIdx < 4; faceIdx++) {
              if (coords[faceIdx] !== 0) continue;
              const others = [0, 1, 2, 3].filter((idx) => idx !== faceIdx);
              outerStickers.push(
                buildStickerSpec(
                  faceIdx as 0 | 1 | 2 | 3,
                  corners[others[0]],
                  corners[others[1]],
                  corners[others[2]],
                  center
                )
              );
            }

            const id = `T:${i0},${i1},${i2},${i3}`;
            const spec: PyraminxPieceSpec = {
              id,
              kind: 'tetra',
              homeCoords: coords,
              homeCenter: [center.x, center.y, center.z],
              localVertices: localVecs.map((v) => [v.x, v.y, v.z]),
              bodyFaces,
              outerStickers,
            };
            specs.push(spec);
            byId.set(id, spec);
          } else if (sum === 2) {
            // Regular octahedron: 6 corners = (i + e_a + e_b) / 4 for 0 <= a < b <= 3
            const pairs: [number, number][] = [];
            const corners: Vector3[] = [];
            for (let a = 0; a < 4; a++) {
              for (let b = a + 1; b < 4; b++) {
                pairs.push([a, b]);
                const bar: [number, number, number, number] = [
                  (i0 + (a === 0 || b === 0 ? 1 : 0)) / PYRAMINX_LAYERS,
                  (i1 + (a === 1 || b === 1 ? 1 : 0)) / PYRAMINX_LAYERS,
                  (i2 + (a === 2 || b === 2 ? 1 : 0)) / PYRAMINX_LAYERS,
                  (i3 + (a === 3 || b === 3 ? 1 : 0)) / PYRAMINX_LAYERS,
                ];
                corners.push(barycentricPoint(bar));
              }
            }

            const center = new Vector3();
            for (const c of corners) center.add(c);
            center.multiplyScalar(1 / 6);

            const localVecs = corners.map((c) =>
              c.clone().sub(center).multiplyScalar(BODY_SHRINK)
            );

            // 8 octahedral faces:
            // - 4 faces where coord k === 0 (vertex indices where pair excludes k)
            // - 4 faces where coord k === 1 (vertex indices where pair includes k)
            const bodyFaces: [number, number, number][] = [];
            for (let k = 0; k < 4; k++) {
              const excl: number[] = [];
              const incl: number[] = [];
              pairs.forEach(([a, b], idx) => {
                if (a !== k && b !== k) excl.push(idx);
                if (a === k || b === k) incl.push(idx);
              });
              bodyFaces.push(orientTriangleOutward(excl[0], excl[1], excl[2], localVecs));
              bodyFaces.push(orientTriangleOutward(incl[0], incl[1], incl[2], localVecs));
            }

            const outerStickers: PyraminxStickerSpec[] = [];
            for (let faceIdx = 0; faceIdx < 4; faceIdx++) {
              if (coords[faceIdx] !== 0) continue;
              const excl: number[] = [];
              pairs.forEach(([a, b], idx) => {
                if (a !== faceIdx && b !== faceIdx) excl.push(idx);
              });
              outerStickers.push(
                buildStickerSpec(
                  faceIdx as 0 | 1 | 2 | 3,
                  corners[excl[0]],
                  corners[excl[1]],
                  corners[excl[2]],
                  center
                )
              );
            }

            const id = `O:${i0},${i1},${i2},${i3}`;
            const spec: PyraminxPieceSpec = {
              id,
              kind: 'octa',
              homeCoords: coords,
              homeCenter: [center.x, center.y, center.z],
              localVertices: localVecs.map((v) => [v.x, v.y, v.z]),
              bodyFaces,
              outerStickers,
            };
            specs.push(spec);
            byId.set(id, spec);
          }
        }
      }
    }
  }

  return { specs, byId };
}

const BUILT = buildMasterPyraminxSpecs();
export const MASTER_PYRAMINX_SPECS: readonly PyraminxPieceSpec[] = BUILT.specs;
const PIECE_SPEC_MAP = BUILT.byId;

export function getPyraminxPieceSpec(id: string): PyraminxPieceSpec {
  const spec = PIECE_SPEC_MAP.get(id);
  if (!spec) {
    throw new Error(`Unknown Master Pyraminx piece id: "${id}"`);
  }
  return spec;
}

export function createSolvedPyraminxState(): PyraminxPieceState[] {
  return MASTER_PYRAMINX_SPECS.map((spec) => ({
    id: spec.id,
    coords: [...spec.homeCoords] as [number, number, number, number],
    quat: [0, 0, 0, 1],
  }));
}

export function isOnPyraminxLayer(
  axis: PyraminxAxis,
  depth: PyraminxDepth,
  coords: readonly [number, number, number, number]
): boolean {
  return coords[AXIS_INDEX[axis]] >= PYRAMINX_LAYERS - depth;
}

export function getPyraminxMoveAngle(dir: PyraminxDir): number {
  return dir * ((-2 * Math.PI) / 3);
}

const scratchRotQuat = new Quaternion();
const scratchOldQuat = new Quaternion();
const scratchNewQuat = new Quaternion();

export function applyPyraminxMove(
  pieces: readonly PyraminxPieceState[],
  move: PyraminxMove
): PyraminxPieceState[] {
  const perm = CW_PERM[move.axis];
  const angle = getPyraminxMoveAngle(move.dir);
  scratchRotQuat.setFromAxisAngle(PYRAMINX_AXIS_VECTORS[move.axis], angle);

  return pieces.map((piece) => {
    if (!isOnPyraminxLayer(move.axis, move.depth, piece.coords)) {
      return piece;
    }

    const nextCoords: [number, number, number, number] = [0, 0, 0, 0];
    if (move.dir === 1) {
      for (let k = 0; k < 4; k++) {
        nextCoords[perm[k]] = piece.coords[k];
      }
    } else {
      for (let k = 0; k < 4; k++) {
        nextCoords[k] = piece.coords[perm[k]];
      }
    }

    scratchOldQuat.set(
      piece.quat[0],
      piece.quat[1],
      piece.quat[2],
      piece.quat[3]
    );
    scratchNewQuat.copy(scratchRotQuat).multiply(scratchOldQuat).normalize();

    return {
      id: piece.id,
      coords: nextCoords,
      quat: [
        scratchNewQuat.x,
        scratchNewQuat.y,
        scratchNewQuat.z,
        scratchNewQuat.w,
      ],
    };
  });
}

export function applyPyraminxMoves(
  pieces: readonly PyraminxPieceState[],
  moves: readonly PyraminxMove[]
): PyraminxPieceState[] {
  let cur = pieces.map((p) => ({
    id: p.id,
    coords: [...p.coords] as [number, number, number, number],
    quat: [...p.quat] as [number, number, number, number],
  }));
  for (const move of moves) {
    cur = applyPyraminxMove(cur, move);
  }
  return cur;
}

const scratchCheckQuat = new Quaternion();
const scratchCheckNormal = new Vector3();

export function isPyraminxSolved(pieces: readonly PyraminxPieceState[]): boolean {
  for (const piece of pieces) {
    const spec = getPyraminxPieceSpec(piece.id);
    if (
      piece.coords[0] !== spec.homeCoords[0] ||
      piece.coords[1] !== spec.homeCoords[1] ||
      piece.coords[2] !== spec.homeCoords[2] ||
      piece.coords[3] !== spec.homeCoords[3]
    ) {
      return false;
    }
    if (spec.outerStickers.length > 0) {
      scratchCheckQuat.set(
        piece.quat[0],
        piece.quat[1],
        piece.quat[2],
        piece.quat[3]
      );
      for (const sticker of spec.outerStickers) {
        scratchCheckNormal
          .set(sticker.normal[0], sticker.normal[1], sticker.normal[2])
          .applyQuaternion(scratchCheckQuat);
        if (scratchCheckNormal.dot(PYRAMINX_FACE_NORMALS[sticker.faceIndex]) < 0.99) {
          return false;
        }
      }
    }
  }
  return true;
}

export function pyraminxMoveToNotation(move: PyraminxMove): string {
  const suffix = move.dir === -1 ? "'" : '';
  if (move.depth === 1) {
    return `${move.axis.toLowerCase()}${suffix}`;
  }
  if (move.depth === 2) {
    return `${move.axis}${suffix}`;
  }
  return `${move.axis}w${suffix}`;
}

export function invertPyraminxMove(move: PyraminxMove): PyraminxMove {
  return {
    axis: move.axis,
    depth: move.depth,
    dir: (move.dir === 1 ? -1 : 1) as PyraminxDir,
  };
}

export function simplifyPyraminxMoves(
  moves: readonly PyraminxMove[]
): PyraminxMove[] {
  const stack: Array<{ axis: PyraminxAxis; depth: PyraminxDepth; delta: number }> = [];
  for (const move of moves) {
    const step = move.dir === 1 ? 1 : 2; // mod 3
    const top = stack[stack.length - 1];
    if (top && top.axis === move.axis && top.depth === move.depth) {
      const combined = (top.delta + step) % 3;
      if (combined === 0) {
        stack.pop();
      } else {
        top.delta = combined;
      }
    } else {
      stack.push({ axis: move.axis, depth: move.depth, delta: step });
    }
  }
  return stack.map((item) => ({
    axis: item.axis,
    depth: item.depth,
    dir: (item.delta === 1 ? 1 : -1) as PyraminxDir,
  }));
}

export function solvePyraminxFromScramble(
  scrambleMoves: readonly PyraminxMove[]
): PyraminxMove[] {
  const reversed = [...scrambleMoves].reverse().map(invertPyraminxMove);
  return simplifyPyraminxMoves(reversed);
}

export function verifyPyraminxSolution(
  initialPieces: readonly PyraminxPieceState[],
  moves: readonly PyraminxMove[]
): boolean {
  const finalPieces = applyPyraminxMoves(initialPieces, moves);
  return isPyraminxSolved(finalPieces);
}

export function generatePyraminxScramble(options?: {
  minLength?: number;
  maxLength?: number;
}): { moves: PyraminxMove[]; notation: string } {
  const minLength = options?.minLength ?? 18;
  const maxLength = options?.maxLength ?? 22;
  const length =
    minLength + Math.floor(Math.random() * (maxLength - minLength + 1));

  const moves: PyraminxMove[] = [];
  let lastKey = '';

  for (let i = 0; i < length; i++) {
    let axis: PyraminxAxis;
    let depth: PyraminxDepth;
    let key: string;
    do {
      axis = PYRAMINX_AXES[Math.floor(Math.random() * PYRAMINX_AXES.length)];
      // Favor 2-layer and 3-layer turns while including tip turns for authentic scramble
      const r = Math.random();
      depth = r < 0.2 ? 1 : r < 0.65 ? 2 : 3;
      key = `${axis}:${depth}`;
    } while (key === lastKey);
    lastKey = key;
    const dir: PyraminxDir = Math.random() < 0.5 ? 1 : -1;
    moves.push({ axis, depth, dir });
  }

  return {
    moves,
    notation: moves.map(pyraminxMoveToNotation).join(' '),
  };
}

export interface PyraminxNavigationStep {
  move: PyraminxMove;
  segmentIndex: number;
  completedAfter: number;
  direction: 'forward' | 'backward';
}

export function buildPyraminxNavigationSteps(
  solutionMoves: readonly PyraminxMove[],
  fromCompleted: number,
  toCompleted: number
): PyraminxNavigationStep[] {
  const total = solutionMoves.length;
  const start = Math.max(0, Math.min(fromCompleted, total));
  const end = Math.max(0, Math.min(toCompleted, total));
  if (start === end) return [];

  const steps: PyraminxNavigationStep[] = [];
  if (end > start) {
    for (let i = start; i < end; i++) {
      steps.push({
        move: { ...solutionMoves[i] },
        segmentIndex: i,
        completedAfter: i + 1,
        direction: 'forward',
      });
    }
  } else {
    for (let i = start - 1; i >= end; i--) {
      steps.push({
        move: invertPyraminxMove(solutionMoves[i]),
        segmentIndex: i,
        completedAfter: i,
        direction: 'backward',
      });
    }
  }
  return steps;
}

export function getPyraminxMoveDurationForSpeed(speed: number): number {
  const timing = getSpeedTiming(speed);
  return timing.paused ? Infinity : timing.moveDurationSec * 1.05;
}

export function computePyraminxPiecePose(
  id: string,
  baseQuat: readonly [number, number, number, number],
  turnQuat: Quaternion,
  outPos: Vector3,
  outQuat: Quaternion
): void {
  const spec = getPyraminxPieceSpec(id);
  outQuat
    .set(baseQuat[0], baseQuat[1], baseQuat[2], baseQuat[3])
    .premultiply(turnQuat);
  outPos
    .set(spec.homeCenter[0], spec.homeCenter[1], spec.homeCenter[2])
    .applyQuaternion(outQuat);
}

export function createPyraminxRotationController(
  move: PyraminxMove,
  pieces: readonly PyraminxPieceState[],
  options: { duration?: number } = {}
): PyraminxAnimationController {
  const initialDuration = Math.max(
    options.duration ?? ANIMATION_CONFIG.solveMoveDuration,
    0.001
  );
  const axisVec = PYRAMINX_AXIS_VECTORS[move.axis];
  const targetAngle = getPyraminxMoveAngle(move.dir);
  const result = applyPyraminxMove(pieces, move);

  const poses = new Map<string, PyraminxPose>();
  const identityQuat = new Quaternion();
  const tmpPos = new Vector3();
  const tmpQuat = new Quaternion();

  for (const p of pieces) {
    computePyraminxPiecePose(p.id, p.quat, identityQuat, tmpPos, tmpQuat);
    poses.set(p.id, {
      position: [tmpPos.x, tmpPos.y, tmpPos.z],
      quaternion: [tmpQuat.x, tmpQuat.y, tmpQuat.z, tmpQuat.w],
    });
  }

  let progress = 0;
  let currentAngle = 0;
  let done = false;
  const scratchTurn = new Quaternion();
  const ease = (t: number) => t * t * (3 - 2 * t);

  return {
    get isDone() {
      return done;
    },
    get progress() {
      return progress;
    },
    get currentAngle() {
      return currentAngle;
    },
    update(dt: number, updateOptions?: { speed?: number; duration?: number }): boolean {
      if (done) return false;

      let effectiveDuration: number;
      if (updateOptions?.speed !== undefined) {
        if (isPausedSpeed(updateOptions.speed)) {
          return false;
        }
        effectiveDuration = Math.max(
          getPyraminxMoveDurationForSpeed(updateOptions.speed),
          0.001
        );
      } else {
        effectiveDuration = Math.max(
          updateOptions?.duration ?? initialDuration,
          0.001
        );
      }

      if (dt <= 0) return false;

      progress = Math.min(progress + dt / effectiveDuration, 1);
      const eased = ease(progress);
      currentAngle = targetAngle * eased;
      scratchTurn.setFromAxisAngle(axisVec, currentAngle);

      for (const p of pieces) {
        if (!isOnPyraminxLayer(move.axis, move.depth, p.coords)) continue;
        computePyraminxPiecePose(p.id, p.quat, scratchTurn, tmpPos, tmpQuat);
        const existing = poses.get(p.id);
        if (existing) {
          existing.position[0] = tmpPos.x;
          existing.position[1] = tmpPos.y;
          existing.position[2] = tmpPos.z;
          existing.quaternion[0] = tmpQuat.x;
          existing.quaternion[1] = tmpQuat.y;
          existing.quaternion[2] = tmpQuat.z;
          existing.quaternion[3] = tmpQuat.w;
        } else {
          poses.set(p.id, {
            position: [tmpPos.x, tmpPos.y, tmpPos.z],
            quaternion: [tmpQuat.x, tmpQuat.y, tmpQuat.z, tmpQuat.w],
          });
        }
      }

      if (progress >= 1) {
        done = true;
        currentAngle = targetAngle;
        for (const p of result) {
          computePyraminxPiecePose(p.id, p.quat, identityQuat, tmpPos, tmpQuat);
          poses.set(p.id, {
            position: [tmpPos.x, tmpPos.y, tmpPos.z],
            quaternion: [tmpQuat.x, tmpQuat.y, tmpQuat.z, tmpQuat.w],
          });
        }
        return true;
      }

      return false;
    },
    getPoses(): Map<string, PyraminxPose> {
      return poses;
    },
    getResult(): PyraminxPieceState[] {
      return result;
    },
  };
}

/* ---------------- Zero-rerender visual transform store ---------------- */
export const pyraminxPoses = new Map<string, PyraminxPose>();
const pyraminxVisualBindings = new Map<string, Object3D>();

export function applyPyraminxVisual(id: string): void {
  const group = pyraminxVisualBindings.get(id);
  if (!group) return;
  const pose = pyraminxPoses.get(id);
  if (!pose) return;
  group.position.set(pose.position[0], pose.position[1], pose.position[2]);
  group.quaternion.set(
    pose.quaternion[0],
    pose.quaternion[1],
    pose.quaternion[2],
    pose.quaternion[3]
  );
}

export function applyAllPyraminxVisuals(): void {
  for (const id of pyraminxVisualBindings.keys()) {
    applyPyraminxVisual(id);
  }
}

export function registerPyraminxPieceVisual(id: string, group: Object3D): void {
  pyraminxVisualBindings.set(id, group);
  applyPyraminxVisual(id);
}

export function unregisterPyraminxPieceVisual(id: string, group: Object3D): void {
  const existing = pyraminxVisualBindings.get(id);
  if (existing === group) {
    pyraminxVisualBindings.delete(id);
  }
}

export function syncPyraminxTransforms(
  pieces: readonly PyraminxPieceState[]
): void {
  const identityQuat = new Quaternion();
  const pos = new Vector3();
  const quat = new Quaternion();

  for (const piece of pieces) {
    computePyraminxPiecePose(piece.id, piece.quat, identityQuat, pos, quat);
    pyraminxPoses.set(piece.id, {
      position: [pos.x, pos.y, pos.z],
      quaternion: [quat.x, quat.y, quat.z, quat.w],
    });
  }
  applyAllPyraminxVisuals();
}
