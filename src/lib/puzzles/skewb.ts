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
  TwistyPuzzleDefinition,
  Vec3,
} from './types';

// Cube half-extent 1.30 => corner radius 2.25 < 2.65
const H = 1.3;
const GAP = 0.022; // Clean parting seam & zero collision across 120° deep diagonal cuts
const INNER_CORE_CLEARANCE = 0.16;

const DIAG_AXES: readonly { id: string; axis: Vec3; signs: [1 | -1, 1 | -1, 1 | -1] }[] = [
  { id: 'UFR', axis: vecNormalize([1, 1, 1]), signs: [1, 1, 1] },
  { id: 'DRB', axis: vecNormalize([1, -1, -1]), signs: [1, -1, -1] },
  { id: 'UBL', axis: vecNormalize([-1, 1, -1]), signs: [-1, 1, -1] },
  { id: 'DFL', axis: vecNormalize([-1, -1, 1]), signs: [-1, -1, 1] },
];

const CUBE_FACES: readonly { face: Face; normal: Vec3 }[] = [
  { face: 'U', normal: FACE_NORMALS.U },
  { face: 'D', normal: FACE_NORMALS.D },
  { face: 'R', normal: FACE_NORMALS.R },
  { face: 'L', normal: FACE_NORMALS.L },
  { face: 'F', normal: FACE_NORMALS.F },
  { face: 'B', normal: FACE_NORMALS.B },
];

function extractCubeStickers(localFaces: readonly PolygonFace[]): Array<
  PolygonFace & { color: string }
> {
  const stickers: Array<PolygonFace & { color: string }> = [];
  for (const face of localFaces) {
    for (const cf of CUBE_FACES) {
      if (vecDot(face.normal, cf.normal) > 0.995) {
        stickers.push({
          ...insetPolygon(face, 0.068, 0.008),
          color: FACE_COLORS[cf.face],
        });
        break;
      }
    }
  }
  return stickers;
}

function buildSkewbPieces(): TwistyPieceSpec[] {
  const pieces: TwistyPieceSpec[] = [];

  // 1. 6 diamond centers
  for (const cf of CUBE_FACES) {
    let faces = createBoxPolyhedron(-H, H, -H, H, -H, H);
    // Keep internal thickness from origin-offset 0.14 to outer face
    faces = clipPolyhedronByPlane(
      faces,
      [-cf.normal[0], -cf.normal[1], -cf.normal[2]],
      -INNER_CORE_CLEARANCE
    );
    for (const diag of DIAG_AXES) {
      const sgn = vecDot(cf.normal, diag.axis) >= 0 ? 1 : -1;
      faces = clipPolyhedronByPlane(
        faces,
        [-sgn * diag.axis[0], -sgn * diag.axis[1], -sgn * diag.axis[2]],
        -GAP
      );
    }

    const homePos = computePolyhedronCentroid(faces);
    const localFaces = translateFaces(faces, [
      -homePos[0],
      -homePos[1],
      -homePos[2],
    ]);
    pieces.push({
      id: `sk:center:${cf.face}`,
      kind: 'center',
      homePos,
      body: {
        kind: 'convex-polyhedron',
        bodyFaces: localFaces,
        stickerFaces: extractCubeStickers(localFaces),
      },
    });
  }

  // 2. 8 corners
  const signs: readonly (1 | -1)[] = [-1, 1];
  for (const sx of signs) {
    for (const sy of signs) {
      for (const sz of signs) {
        const sVec = vecNormalize([sx, sy, sz]);
        let faces = createBoxPolyhedron(-H, H, -H, H, -H, H);
        // Trim sharp inner apex near origin
        faces = clipPolyhedronByPlane(
          faces,
          [-sVec[0], -sVec[1], -sVec[2]],
          -INNER_CORE_CLEARANCE
        );
        for (const diag of DIAG_AXES) {
          const sgn = vecDot(sVec, diag.axis) >= 0 ? 1 : -1;
          faces = clipPolyhedronByPlane(
            faces,
            [-sgn * diag.axis[0], -sgn * diag.axis[1], -sgn * diag.axis[2]],
            -GAP
          );
        }

        const homePos = computePolyhedronCentroid(faces);
        const localFaces = translateFaces(faces, [
          -homePos[0],
          -homePos[1],
          -homePos[2],
        ]);
        pieces.push({
          id: `sk:corner:${sx},${sy},${sz}`,
          kind: 'corner',
          homePos,
          body: {
            kind: 'convex-polyhedron',
            bodyFaces: localFaces,
            stickerFaces: extractCubeStickers(localFaces),
          },
        });
      }
    }
  }

  return pieces;
}

const ANGLE_120 = (2 * Math.PI) / 3;

const moves: TwistyMove[] = DIAG_AXES.flatMap((d) => [
  {
    id: d.id,
    notation: d.id,
    axis: d.axis,
    angle: -ANGLE_120,
    layerGroup: `sk:${d.id}`,
    inverseId: `${d.id}'`,
    turns: 1,
    order: 3,
    durationMultiplier: 1.15,
  },
  {
    id: `${d.id}'`,
    notation: `${d.id}'`,
    axis: d.axis,
    angle: ANGLE_120,
    layerGroup: `sk:${d.id}`,
    inverseId: d.id,
    turns: 2,
    order: 3,
    durationMultiplier: 1.15,
  },
]);

const pieces = buildSkewbPieces();
const pieceMap = new Map(pieces.map((p) => [p.id, p] as const));
const moveMap = new Map(moves.map((m) => [m.id, m] as const));

export const SKEWB_DEFINITION: TwistyPuzzleDefinition = {
  id: 'skewb',
  label: 'SKEWB',
  shortTag: 'CORNER-AXIS',
  panelMeta: 'SKEWB // DIAGONAL',
  hudTitle: 'TACTICAL VISUALIZATION // SKEWB CORNER-AXIS',
  hudTitleCompact: 'SKEWB',
  solvedStatusLine: 'SKEWB MATRIX RESTORED · ALL 6 FACES & CENTERS ALIGNED',
  scrambledStatusLine: 'SCRAMBLE COMPLETE · READY FOR SKEWB SOLVE',
  readyStatusDetail: '14-PIECE DIAGONAL CORNER-AXIS MATRIX ONLINE',
  coreRadius: 0.42,
  scrambleLength: 12,
  pieces,
  pieceMap,
  moves,
  moveMap,
  scrambleMoveIds: moves.map((m) => m.id),
  isPieceAffected(piece, move) {
    return vecDot(piece.position, move.axis) > 0;
  },
};
