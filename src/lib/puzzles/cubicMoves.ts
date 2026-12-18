import { Quaternion, Vector3 } from 'three';
import { FACE_COLORS, FACE_NORMALS, type Face } from '../cube';
import { DOUBLE_TURN_DURATION_MULTIPLIER } from '../speedControl';
import type {
  RoundedBoxSticker,
  TwistyMove,
  TwistyPieceSpec,
  TwistyPieceState,
  Vec3,
} from './types';

const ALL_FACES: readonly Face[] = ['U', 'D', 'F', 'B', 'R', 'L'];

const _chkQuat = new Quaternion();
const _chkNorm = new Vector3();

/**
 * Color-based solved verification for NxN cubes (4x4, 5x5) where identical-color
 * center pieces can swap positions without changing visible cube appearance.
 */
export function areNxNStickersColorSolved(
  pieceMap: ReadonlyMap<string, TwistyPieceSpec>,
  pieces: readonly TwistyPieceState[],
  outerPlaneDistance: number
): boolean {
  if (pieces.length !== pieceMap.size) return false;

  for (const piece of pieces) {
    const spec = pieceMap.get(piece.id);
    if (!spec || spec.body.kind !== 'rounded-box') return false;
    _chkQuat.set(piece.quat[0], piece.quat[1], piece.quat[2], piece.quat[3]);

    for (const sticker of spec.body.stickers) {
      _chkNorm
        .set(sticker.normal[0], sticker.normal[1], sticker.normal[2])
        .applyQuaternion(_chkQuat);

      let matchedFace: Face | null = null;
      for (const face of ALL_FACES) {
        const fn = FACE_NORMALS[face];
        const dot =
          _chkNorm.x * fn[0] + _chkNorm.y * fn[1] + _chkNorm.z * fn[2];
        if (dot > 0.985) {
          matchedFace = face;
          break;
        }
      }
      if (!matchedFace) return false;
      if (sticker.color !== FACE_COLORS[matchedFace]) return false;

      const fn = FACE_NORMALS[matchedFace];
      const planeDist =
        piece.position[0] * fn[0] +
        piece.position[1] * fn[1] +
        piece.position[2] * fn[2];
      if (Math.abs(planeDist - outerPlaneDistance) > 0.03) return false;
    }
  }

  return true;
}

export interface CubicLayerSpec {
  prefix: string;
  axis: Vec3;
  layerGroup: string;
}

export const OUTER_FACE_LAYERS: readonly (CubicLayerSpec & {
  face: Face;
  axisIndex: 0 | 1 | 2;
  sign: 1 | -1;
})[] = [
  { prefix: 'U', face: 'U', axis: FACE_NORMALS.U, layerGroup: 'U', axisIndex: 1, sign: 1 },
  { prefix: 'D', face: 'D', axis: FACE_NORMALS.D, layerGroup: 'D', axisIndex: 1, sign: -1 },
  { prefix: 'R', face: 'R', axis: FACE_NORMALS.R, layerGroup: 'R', axisIndex: 0, sign: 1 },
  { prefix: 'L', face: 'L', axis: FACE_NORMALS.L, layerGroup: 'L', axisIndex: 0, sign: -1 },
  { prefix: 'F', face: 'F', axis: FACE_NORMALS.F, layerGroup: 'F', axisIndex: 2, sign: 1 },
  { prefix: 'B', face: 'B', axis: FACE_NORMALS.B, layerGroup: 'B', axisIndex: 2, sign: -1 },
];

export function buildQuarterTurnMoveGroup(specs: readonly CubicLayerSpec[]): TwistyMove[] {
  const moves: TwistyMove[] = [];
  for (const spec of specs) {
    const cwId = spec.prefix;
    const ccwId = `${spec.prefix}'`;
    const dblId = `${spec.prefix}2`;

    moves.push(
      {
        id: cwId,
        notation: cwId,
        axis: spec.axis,
        angle: -Math.PI / 2,
        layerGroup: spec.layerGroup,
        inverseId: ccwId,
        turns: 1,
        order: 4,
        durationMultiplier: 1,
      },
      {
        id: ccwId,
        notation: ccwId,
        axis: spec.axis,
        angle: Math.PI / 2,
        layerGroup: spec.layerGroup,
        inverseId: cwId,
        turns: 3,
        order: 4,
        durationMultiplier: 1,
      },
      {
        id: dblId,
        notation: dblId,
        axis: spec.axis,
        angle: -Math.PI,
        layerGroup: spec.layerGroup,
        inverseId: dblId,
        turns: 2,
        order: 4,
        durationMultiplier: DOUBLE_TURN_DURATION_MULTIPLIER,
      }
    );
  }
  return moves;
}

const FACE_UV: Record<Face, { u: Vec3; v: Vec3 }> = {
  U: { u: [1, 0, 0], v: [0, 0, -1] },
  D: { u: [1, 0, 0], v: [0, 0, 1] },
  F: { u: [1, 0, 0], v: [0, 1, 0] },
  B: { u: [-1, 0, 0], v: [0, 1, 0] },
  R: { u: [0, 0, -1], v: [0, 1, 0] },
  L: { u: [0, 0, 1], v: [0, 1, 0] },
};

function isOuterCoord(face: Face, c: Vec3, maxCoord: number): boolean {
  const eps = 1e-5;
  switch (face) {
    case 'U':
      return Math.abs(c[1] - maxCoord) < eps;
    case 'D':
      return Math.abs(c[1] + maxCoord) < eps;
    case 'R':
      return Math.abs(c[0] - maxCoord) < eps;
    case 'L':
      return Math.abs(c[0] + maxCoord) < eps;
    case 'F':
      return Math.abs(c[2] - maxCoord) < eps;
    case 'B':
      return Math.abs(c[2] + maxCoord) < eps;
  }
}

export function buildNxNCubicPieces(options: {
  coords: readonly number[];
  spacing: number;
  boxSize: number;
  boxRadius: number;
  stickerSize: number;
  stickerCornerRadius: number;
  idPrefix: string;
}): TwistyPieceSpec[] {
  const {
    coords,
    spacing,
    boxSize,
    boxRadius,
    stickerSize,
    stickerCornerRadius,
    idPrefix,
  } = options;
  const maxCoord = Math.max(...coords.map(Math.abs));
  const stickerOffset = boxSize / 2 + 0.002;
  const pieces: TwistyPieceSpec[] = [];

  for (const x of coords) {
    for (const y of coords) {
      for (const z of coords) {
        const ax = Math.abs(x);
        const ay = Math.abs(y);
        const az = Math.abs(z);
        if (Math.max(ax, ay, az) < maxCoord - 1e-5) {
          continue;
        }

        const stickers: RoundedBoxSticker[] = [];
        for (const face of ALL_FACES) {
          if (!isOuterCoord(face, [x, y, z], maxCoord)) continue;
          const { u, v } = FACE_UV[face];
          stickers.push({
            normal: FACE_NORMALS[face],
            u,
            v,
            width: stickerSize,
            height: stickerSize,
            offset: stickerOffset,
            cornerRadius: stickerCornerRadius,
            color: FACE_COLORS[face],
          });
        }

        const outerCount =
          (Math.abs(ax - maxCoord) < 1e-5 ? 1 : 0) +
          (Math.abs(ay - maxCoord) < 1e-5 ? 1 : 0) +
          (Math.abs(az - maxCoord) < 1e-5 ? 1 : 0);
        const kind =
          outerCount === 3 ? 'corner' : outerCount === 2 ? 'edge' : 'center';

        pieces.push({
          id: `${idPrefix}:${x},${y},${z}`,
          kind,
          homePos: [x * spacing, y * spacing, z * spacing],
          body: {
            kind: 'rounded-box',
            size: [boxSize, boxSize, boxSize],
            radius: boxRadius,
            segments: 4,
            stickers,
          },
        });
      }
    }
  }

  return pieces;
}
