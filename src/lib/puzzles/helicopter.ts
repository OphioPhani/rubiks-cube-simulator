import { Quaternion, Vector3 } from 'three';
import { FACE_COLORS, FACE_NORMALS, type Face } from '../cube';
import {
  clipPolyhedronByPlane,
  computePolyhedronCentroid,
  createBoxPolyhedron,
  insetPolygon,
  translateFaces,
  vecDot,
  vecNormalize,
} from './polyhedron';
import type {
  PolygonFace,
  TwistyMove,
  TwistyPieceSpec,
  TwistyPieceState,
  TwistyPuzzleDefinition,
  Vec3,
} from './types';

// Authentic 32-piece Helicopter Cube (8 corners + 24 center triangles = 8 triangles per face)
// Cube half-extent H = 1.30 => corner radius 2.252 < 2.65 AxisRings3D inner clearance
const H = 1.3;
const PLANE_D = H / Math.SQRT2;
const GAP = 0.022;
const STICKER_INSET = 0.068;
const JUMBLE_ANGLE = Math.acos(1 / 3); // ~70.5288° tetrahedral dihedral jumble angle

interface EdgeAxisDef {
  id: string;
  normal: Vec3;
  signs: [number, number, number];
}

const EDGE_DEFS: readonly EdgeAxisDef[] = [
  { id: 'UF', normal: vecNormalize([0, 1, 1]), signs: [0, 1, 1] },
  { id: 'UR', normal: vecNormalize([1, 1, 0]), signs: [1, 1, 0] },
  { id: 'UB', normal: vecNormalize([0, 1, -1]), signs: [0, 1, -1] },
  { id: 'UL', normal: vecNormalize([-1, 1, 0]), signs: [-1, 1, 0] },
  { id: 'DF', normal: vecNormalize([0, -1, 1]), signs: [0, -1, 1] },
  { id: 'DR', normal: vecNormalize([1, -1, 0]), signs: [1, -1, 0] },
  { id: 'DB', normal: vecNormalize([0, -1, -1]), signs: [0, -1, -1] },
  { id: 'DL', normal: vecNormalize([-1, -1, 0]), signs: [-1, -1, 0] },
  { id: 'FR', normal: vecNormalize([1, 0, 1]), signs: [1, 0, 1] },
  { id: 'FL', normal: vecNormalize([-1, 0, 1]), signs: [-1, 0, 1] },
  { id: 'BR', normal: vecNormalize([1, 0, -1]), signs: [1, 0, -1] },
  { id: 'BL', normal: vecNormalize([-1, 0, -1]), signs: [-1, 0, -1] },
];

const CUBE_FACES: readonly { face: Face; normal: Vec3 }[] = [
  { face: 'U', normal: FACE_NORMALS.U },
  { face: 'D', normal: FACE_NORMALS.D },
  { face: 'R', normal: FACE_NORMALS.R },
  { face: 'L', normal: FACE_NORMALS.L },
  { face: 'F', normal: FACE_NORMALS.F },
  { face: 'B', normal: FACE_NORMALS.B },
];

function extractStickers(
  localFaces: readonly PolygonFace[],
  insetAmount: number
): Array<PolygonFace & { color: string }> {
  const stickers: Array<PolygonFace & { color: string }> = [];
  for (const face of localFaces) {
    for (const cf of CUBE_FACES) {
      if (vecDot(face.normal, cf.normal) > 0.995) {
        stickers.push({
          ...insetPolygon(face, insetAmount, 0.008),
          color: FACE_COLORS[cf.face],
        });
        break;
      }
    }
  }
  return stickers;
}

function finalizePolyPiece(
  id: string,
  kind: string,
  worldFaces: readonly PolygonFace[],
  insetAmount: number
): TwistyPieceSpec {
  const homePos = computePolyhedronCentroid(worldFaces);
  const localFaces = translateFaces(worldFaces, [
    -homePos[0],
    -homePos[1],
    -homePos[2],
  ]);
  return {
    id,
    kind,
    homePos,
    body: {
      kind: 'convex-polyhedron',
      bodyFaces: localFaces,
      stickerFaces: extractStickers(localFaces, insetAmount),
    },
  };
}

function buildHelicopterPieces(): TwistyPieceSpec[] {
  const pieces: TwistyPieceSpec[] = [];
  const signs: readonly (1 | -1)[] = [-1, 1];

  // 1. 8 Corner Pieces (each inside its 3 incident edge planes, outside the other 9 edge planes)
  for (const sx of signs) {
    for (const sy of signs) {
      for (const sz of signs) {
        let faces = createBoxPolyhedron(-H, H, -H, H, -H, H);
        for (const edge of EDGE_DEFS) {
          const isIncident =
            (edge.signs[0] === 0 || edge.signs[0] === sx) &&
            (edge.signs[1] === 0 || edge.signs[1] === sy) &&
            (edge.signs[2] === 0 || edge.signs[2] === sz);
          if (isIncident) {
            faces = clipPolyhedronByPlane(
              faces,
              [-edge.normal[0], -edge.normal[1], -edge.normal[2]],
              -(PLANE_D + GAP)
            );
          } else {
            faces = clipPolyhedronByPlane(faces, edge.normal, PLANE_D - GAP);
          }
        }
        pieces.push(
          finalizePolyPiece(
            `hc:corner:${sx},${sy},${sz}`,
            'corner',
            faces,
            STICKER_INSET
          )
        );
      }
    }
  }

  // 2. 24 Center Triangle Pieces (4 per face, meeting diagonally at face center)
  const faceDefs: Array<{
    face: Face;
    axisIdx: 0 | 1 | 2;
    sign: 1 | -1;
  }> = [
    { face: 'U', axisIdx: 1, sign: 1 },
    { face: 'D', axisIdx: 1, sign: -1 },
    { face: 'R', axisIdx: 0, sign: 1 },
    { face: 'L', axisIdx: 0, sign: -1 },
    { face: 'F', axisIdx: 2, sign: 1 },
    { face: 'B', axisIdx: 2, sign: -1 },
  ];

  for (const fc of faceDefs) {
    const otherAxes = ([0, 1, 2] as const).filter((a) => a !== fc.axisIdx);
    for (const sa of signs) {
      for (const sb of signs) {
        const edgeA = EDGE_DEFS.find(
          (e) =>
            e.signs[fc.axisIdx] === fc.sign &&
            e.signs[otherAxes[0]] === sa &&
            e.signs[otherAxes[1]] === 0
        )!;
        const edgeB = EDGE_DEFS.find(
          (e) =>
            e.signs[fc.axisIdx] === fc.sign &&
            e.signs[otherAxes[0]] === 0 &&
            e.signs[otherAxes[1]] === sb
        )!;

        let faces = createBoxPolyhedron(-H, H, -H, H, -H, H);
        for (const edge of EDGE_DEFS) {
          if (edge.id === edgeA.id || edge.id === edgeB.id) {
            faces = clipPolyhedronByPlane(
              faces,
              [-edge.normal[0], -edge.normal[1], -edge.normal[2]],
              -(PLANE_D + GAP)
            );
          } else {
            faces = clipPolyhedronByPlane(faces, edge.normal, PLANE_D - GAP);
          }
        }

        pieces.push(
          finalizePolyPiece(
            `hc:petal:${fc.face}:${sa},${sb}`,
            'petal',
            faces,
            STICKER_INSET
          )
        );
      }
    }
  }

  return pieces;
}

const moves: TwistyMove[] = [
  // Standard 180° edge turns (each rotates 2 corners + 4 center triangles)
  ...EDGE_DEFS.map(
    (e): TwistyMove => ({
      id: e.id,
      notation: e.id,
      axis: e.normal,
      angle: -Math.PI,
      layerGroup: `hc:${e.id}`,
      inverseId: e.id,
      turns: 1,
      order: 2,
      durationMultiplier: 1.2,
    })
  ),
  // Legal jumbled ±70.53° edge turns
  ...EDGE_DEFS.flatMap((e): TwistyMove[] => [
    {
      id: `${e.id}+`,
      notation: `${e.id}+`,
      axis: e.normal,
      angle: -JUMBLE_ANGLE,
      layerGroup: `hc:${e.id}`,
      inverseId: `${e.id}-`,
      durationMultiplier: 1.1,
    },
    {
      id: `${e.id}-`,
      notation: `${e.id}-`,
      axis: e.normal,
      angle: JUMBLE_ANGLE,
      layerGroup: `hc:${e.id}`,
      inverseId: `${e.id}+`,
      durationMultiplier: 1.1,
    },
  ]),
];

const pieces = buildHelicopterPieces();
const pieceMap = new Map(pieces.map((p) => [p.id, p] as const));
const moveMap = new Map(moves.map((m) => [m.id, m] as const));
const scrambleMoveIds = EDGE_DEFS.map((e) => e.id);

const _tmpVec = new Vector3();
const _tmpQuat = new Quaternion();

function canApplyHelicopterMove(
  currentPieces: readonly TwistyPieceState[],
  move: TwistyMove
): boolean {
  const ax = move.axis[0];
  const ay = move.axis[1];
  const az = move.axis[2];
  const tol = 0.008;

  for (const piece of currentPieces) {
    const spec = pieceMap.get(piece.id);
    if (!spec || spec.body.kind !== 'convex-polyhedron') continue;
    _tmpQuat.set(piece.quat[0], piece.quat[1], piece.quat[2], piece.quat[3]);

    let minD = Infinity;
    let maxD = -Infinity;
    for (const face of spec.body.bodyFaces) {
      for (const v of face.vertices) {
        _tmpVec.set(v[0], v[1], v[2]).applyQuaternion(_tmpQuat);
        const wx = _tmpVec.x + piece.position[0];
        const wy = _tmpVec.y + piece.position[1];
        const wz = _tmpVec.z + piece.position[2];
        const d = wx * ax + wy * ay + wz * az - PLANE_D;
        if (d < minD) minD = d;
        if (d > maxD) maxD = d;
      }
    }

    if (minD < -tol && maxD > tol) {
      return false;
    }
  }

  return true;
}

export const HELICOPTER_DEFINITION: TwistyPuzzleDefinition = {
  id: 'helicopter',
  label: 'HELICOPTER CUBE',
  shortTag: 'EDGE-AXIS',
  panelMeta: 'EDGE // HELICOPTER',
  hudTitle: 'TACTICAL VISUALIZATION // HELICOPTER CUBE',
  hudTitleCompact: 'HELICOPTER',
  solvedStatusLine: 'HELICOPTER MATRIX RESTORED · ALL 6 FACES & 32 PIECES ALIGNED',
  scrambledStatusLine: 'SCRAMBLE COMPLETE · READY FOR HELICOPTER SOLVE',
  readyStatusDetail: '32-PIECE DIAGONAL EDGE-AXIS MATRIX ONLINE',
  coreRadius: 0.68,
  scrambleLength: 18,
  pieces,
  pieceMap,
  moves,
  moveMap,
  scrambleMoveIds,
  isPieceAffected(piece, move) {
    return vecDot(piece.position, move.axis) > PLANE_D;
  },
  canApplyMove: canApplyHelicopterMove,
};
