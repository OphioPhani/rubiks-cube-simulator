import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import type { Coord, CubieSticker, Face } from './cube';
import { FACE_COLORS, FACE_NORMALS, FACE_ROTATIONS } from './cube';

export type CubeMode = 'rubik' | 'mirror-gold';

export const DEFAULT_CUBE_MODE: CubeMode = 'rubik';

export const MIRROR_CORE_HALF = 0.39;
export const MIRROR_GAP = 0.05;
export const MIRROR_TILE_INSET = 0.055;
export const MIRROR_TILE_THICKNESS = 0.026;
export const MIRROR_TILE_OFFSET_EXTRA = 0.004;

export const MIRROR_BODY_COLOR = '#111214';
export const MIRROR_GOLD_COLOR = '#f3c64f';

const SLICE_THICKNESS: {
  x: Record<Coord, number>;
  y: Record<Coord, number>;
  z: Record<Coord, number>;
} = {
  x: { '-1': 0.46, '0': 0.78, '1': 1.22 },
  y: { '-1': 0.56, '0': 0.78, '1': 1.12 },
  z: { '-1': 0.66, '0': 0.78, '1': 1.02 },
};

const COLOR_TO_HOME_FACE: Record<string, Face> = {
  [FACE_COLORS.U]: 'U',
  [FACE_COLORS.D]: 'D',
  [FACE_COLORS.F]: 'F',
  [FACE_COLORS.B]: 'B',
  [FACE_COLORS.R]: 'R',
  [FACE_COLORS.L]: 'L',
};

export interface MirrorFaceSpec {
  face: Face;
  normal: [number, number, number];
  rotation: [number, number, number];
  position: [number, number, number];
  tileSize: [number, number];
}

export interface MirrorCubieSpec {
  id: string;
  homeCoords: [Coord, Coord, Coord];
  sliceSize: [number, number, number];
  bodySize: [number, number, number];
  homeCenter: [number, number, number];
  outerFaces: MirrorFaceSpec[];
}

function axisCenter(coord: Coord, thickness: number): number {
  if (coord === 0) return 0;
  return coord * (MIRROR_CORE_HALF + thickness / 2);
}

function tileSizeForFace(
  face: Face,
  bodySize: [number, number, number]
): [number, number] {
  const [bx, by, bz] = bodySize;
  switch (face) {
    case 'F':
    case 'B':
      return [bx - MIRROR_TILE_INSET, by - MIRROR_TILE_INSET];
    case 'R':
    case 'L':
      return [bz - MIRROR_TILE_INSET, by - MIRROR_TILE_INSET];
    case 'U':
    case 'D':
      return [bx - MIRROR_TILE_INSET, bz - MIRROR_TILE_INSET];
  }
}

function buildMirrorCubieSpec(id: string): MirrorCubieSpec {
  const parts = id.split(',').map(Number);
  if (
    parts.length !== 3 ||
    parts.some((n) => n !== -1 && n !== 0 && n !== 1)
  ) {
    throw new Error(`Invalid cubie id for mirror spec: "${id}"`);
  }

  const [hx, hy, hz] = parts as [Coord, Coord, Coord];
  const tx = SLICE_THICKNESS.x[hx];
  const ty = SLICE_THICKNESS.y[hy];
  const tz = SLICE_THICKNESS.z[hz];

  const sliceSize: [number, number, number] = [tx, ty, tz];
  const bodySize: [number, number, number] = [
    tx - MIRROR_GAP,
    ty - MIRROR_GAP,
    tz - MIRROR_GAP,
  ];
  const homeCenter: [number, number, number] = [
    axisCenter(hx, tx),
    axisCenter(hy, ty),
    axisCenter(hz, tz),
  ];

  const candidateFaces: Array<{ face: Face; active: boolean }> = [
    { face: 'U', active: hy === 1 },
    { face: 'D', active: hy === -1 },
    { face: 'F', active: hz === 1 },
    { face: 'B', active: hz === -1 },
    { face: 'R', active: hx === 1 },
    { face: 'L', active: hx === -1 },
  ];

  const outerFaces: MirrorFaceSpec[] = [];
  for (const { face, active } of candidateFaces) {
    if (!active) continue;
    const normal = FACE_NORMALS[face];
    const rotation = FACE_ROTATIONS[face];
    const position: [number, number, number] = [
      normal[0] * (bodySize[0] / 2 + MIRROR_TILE_OFFSET_EXTRA),
      normal[1] * (bodySize[1] / 2 + MIRROR_TILE_OFFSET_EXTRA),
      normal[2] * (bodySize[2] / 2 + MIRROR_TILE_OFFSET_EXTRA),
    ];
    outerFaces.push({
      face,
      normal: [...normal],
      rotation: [...rotation],
      position,
      tileSize: tileSizeForFace(face, bodySize),
    });
  }

  return {
    id,
    homeCoords: [hx, hy, hz],
    sliceSize,
    bodySize,
    homeCenter,
    outerFaces,
  };
}

const mirrorSpecCache = new Map<string, MirrorCubieSpec>();

export function getMirrorCubieSpec(id: string): MirrorCubieSpec {
  let spec = mirrorSpecCache.get(id);
  if (!spec) {
    spec = buildMirrorCubieSpec(id);
    mirrorSpecCache.set(id, spec);
  }
  return spec;
}

// Reusable scratch math objects for zero-allocation per-frame pose evaluation
const scratchA0 = new Vector3();
const scratchB0 = new Vector3();
const scratchC0 = new Vector3();
const scratchA1 = new Vector3();
const scratchB1 = new Vector3();
const scratchC1 = new Vector3();
const scratchM0 = new Matrix4();
const scratchM1 = new Matrix4();
const scratchMResult = new Matrix4();
const scratchBaseQuat = new Quaternion();
const scratchTurnEuler = new Euler();
const scratchTurnQuat = new Quaternion();

export function computeMirrorCubieBaseQuaternion(
  stickers: readonly CubieSticker[] | undefined,
  out: Quaternion = new Quaternion()
): Quaternion {
  if (!stickers || stickers.length < 2) {
    return out.identity();
  }

  const s0 = stickers[0];
  const s1 = stickers[1];
  const homeFace0 = COLOR_TO_HOME_FACE[s0.color];
  const homeFace1 = COLOR_TO_HOME_FACE[s1.color];

  if (!homeFace0 || !homeFace1) {
    return out.identity();
  }

  const n0Home = FACE_NORMALS[homeFace0];
  const n1Home = FACE_NORMALS[homeFace1];

  scratchA0.set(n0Home[0], n0Home[1], n0Home[2]);
  scratchB0.set(n1Home[0], n1Home[1], n1Home[2]);
  scratchC0.crossVectors(scratchA0, scratchB0);

  scratchA1.set(s0.normal[0], s0.normal[1], s0.normal[2]);
  scratchB1.set(s1.normal[0], s1.normal[1], s1.normal[2]);
  scratchC1.crossVectors(scratchA1, scratchB1);

  scratchM0.makeBasis(scratchA0, scratchB0, scratchC0).transpose();
  scratchM1.makeBasis(scratchA1, scratchB1, scratchC1);
  scratchMResult.multiplyMatrices(scratchM1, scratchM0);

  return out.setFromRotationMatrix(scratchMResult);
}

export function computeMirrorCubieWorldPose(
  id: string,
  stickers: readonly CubieSticker[] | undefined,
  turnRotation: readonly [number, number, number],
  outPos: Vector3,
  outQuat: Quaternion
): void {
  const spec = getMirrorCubieSpec(id);
  computeMirrorCubieBaseQuaternion(stickers, scratchBaseQuat);
  scratchTurnEuler.set(
    turnRotation[0],
    turnRotation[1],
    turnRotation[2],
    'XYZ'
  );
  scratchTurnQuat.setFromEuler(scratchTurnEuler);

  outQuat.copy(scratchTurnQuat).multiply(scratchBaseQuat);
  outPos
    .set(spec.homeCenter[0], spec.homeCenter[1], spec.homeCenter[2])
    .applyQuaternion(outQuat);
}
