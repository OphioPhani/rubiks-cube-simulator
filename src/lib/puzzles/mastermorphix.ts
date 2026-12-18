import { Quaternion, Vector3 } from 'three';
import {
  buildQuarterTurnMoveGroup,
  OUTER_FACE_LAYERS,
} from './cubicMoves';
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

// Inscribed regular tetrahedron inside [-L, L]^3 with 3x3 slice planes at ±CUT
const L = 1.38;
const CUT = 0.24 * L; // 0.3312 -> well-proportioned center/edge/corner pieces
const GAP = 0.014;
const SQRT3 = Math.sqrt(3);
const PLANE_D = L / SQRT3;
const PILLOW_MAX_R = L * SQRT3;
const PILLOW_CLAMP_R = 2.34; // strictly < 2.65 AxisRings3D clearance
const PILLOW_STRENGTH = 0.28;

const TETRA_FACES: readonly { normal: Vec3; color: string }[] = [
  { normal: vecNormalize([-1, -1, -1]), color: '#facc15' }, // Yellow
  { normal: vecNormalize([-1, 1, 1]), color: '#2563eb' }, // Blue
  { normal: vecNormalize([1, -1, 1]), color: '#dc2626' }, // Red
  { normal: vecNormalize([1, 1, -1]), color: '#16a34a' }, // Green
];

function getSliceBounds(idx: -1 | 0 | 1): [number, number] {
  if (idx === -1) return [-L, -CUT - GAP];
  if (idx === 0) return [-CUT + GAP, CUT - GAP];
  return [CUT + GAP, L];
}

function buildMastermorphixPieces(): TwistyPieceSpec[] {
  const pieces: TwistyPieceSpec[] = [];
  const coords: readonly (-1 | 0 | 1)[] = [-1, 0, 1];

  for (const ix of coords) {
    for (const iy of coords) {
      for (const iz of coords) {
        if (ix === 0 && iy === 0 && iz === 0) continue;

        const [xMin, xMax] = getSliceBounds(ix);
        const [yMin, yMax] = getSliceBounds(iy);
        const [zMin, zMax] = getSliceBounds(iz);

        let faces = createBoxPolyhedron(xMin, xMax, yMin, yMax, zMin, zMax);
        for (const tf of TETRA_FACES) {
          faces = clipPolyhedronByPlane(faces, tf.normal, PLANE_D);
        }

        if (faces.length < 4) continue;

        const homePos = computePolyhedronCentroid(faces);
        const negHome: Vec3 = [-homePos[0], -homePos[1], -homePos[2]];
        const localFaces = translateFaces(faces, negHome);

        const stickerFaces: Array<
          PolygonFace & { color: string; extrudeDepth?: number; bevelThickness?: number }
        > = [];

        for (const face of localFaces) {
          for (const tf of TETRA_FACES) {
            if (vecDot(face.normal, tf.normal) > 0.985) {
              const inset = insetPolygon(face, 0.052, 0.012);
              stickerFaces.push({
                ...inset,
                color: tf.color,
              });
              break;
            }
          }
        }

        const kind =
          stickerFaces.length >= 3
            ? 'tetra-corner'
            : stickerFaces.length === 2
              ? 'edge-kite'
              : stickerFaces.length === 1
                ? 'flat-center'
                : 'internal';

        pieces.push({
          id: `mm:${ix},${iy},${iz}`,
          kind,
          homePos,
          body: {
            kind: 'convex-polyhedron',
            bodyFaces: localFaces,
            stickerFaces,
            pillow: {
              homePos,
              subdivisions: 4,
              strength: PILLOW_STRENGTH,
              maxRadius: PILLOW_MAX_R,
              clampRadius: PILLOW_CLAMP_R,
            },
          },
        });
      }
    }
  }

  return pieces;
}

const pieces = buildMastermorphixPieces();
const moves: TwistyMove[] = buildQuarterTurnMoveGroup(
  OUTER_FACE_LAYERS.map((l) => ({
    prefix: l.prefix,
    axis: l.axis,
    layerGroup: `mm:${l.prefix}`,
  }))
);

const pieceMap = new Map(pieces.map((p) => [p.id, p] as const));
const moveMap = new Map(moves.map((m) => [m.id, m] as const));

const TETRA_NORMAL_BY_COLOR = new Map<string, Vec3>(
  TETRA_FACES.map((tf) => [tf.color.toLowerCase(), tf.normal] as const)
);
const FIXED_HOME_PIECE_IDS = new Set(
  pieces
    .filter((p) => {
      if (p.kind === 'tetra-corner' || p.kind === 'edge-kite') return true;
      const [, coordsStr] = p.id.split(':');
      const coords = coordsStr.split(',').map(Number);
      return coords.every((c) => c !== 0);
    })
    .map((p) => p.id)
);
const _mmQuat = new Quaternion();
const _mmVec = new Vector3();

function isMastermorphixVisuallySolved(
  currentPieces: readonly TwistyPieceState[]
): boolean {
  if (currentPieces.length !== pieces.length) return false;
  for (const p of currentPieces) {
    const spec = pieceMap.get(p.id);
    if (!spec || spec.body.kind !== 'convex-polyhedron') return false;

    if (FIXED_HOME_PIECE_IDS.has(p.id)) {
      const dist = Math.hypot(
        p.position[0] - spec.homePos[0],
        p.position[1] - spec.homePos[1],
        p.position[2] - spec.homePos[2]
      );
      if (dist > 0.03) return false;
    }

    _mmQuat.set(p.quat[0], p.quat[1], p.quat[2], p.quat[3]);
    for (const s of spec.body.stickerFaces) {
      const target = TETRA_NORMAL_BY_COLOR.get(s.color.toLowerCase());
      if (!target) return false;
      _mmVec.set(s.normal[0], s.normal[1], s.normal[2]).applyQuaternion(_mmQuat);
      if (
        _mmVec.x * target[0] + _mmVec.y * target[1] + _mmVec.z * target[2] <
        0.985
      ) {
        return false;
      }
    }
  }
  return true;
}

const LAYER_PREDICATES = new Map<
  string,
  (pos: readonly [number, number, number]) => boolean
>(
  OUTER_FACE_LAYERS.map((l) => [
    `mm:${l.prefix}`,
    (pos) => pos[l.axisIndex] * l.sign > CUT,
  ])
);

export const MASTERMORPHIX_DEFINITION: TwistyPuzzleDefinition = {
  id: 'mastermorphix',
  label: 'MASTERMORPHIX',
  shortTag: '3×3 MORPH',
  panelMeta: 'TETRA // MORPHIX',
  hudTitle: 'TACTICAL VISUALIZATION // MASTERMORPHIX PILLOWED 3×3',
  hudTitleCompact: 'MASTERMORPHIX',
  solvedStatusLine: 'MORPHIX TETRA RESTORED · ALL 4 FACES ALIGNED',
  scrambledStatusLine: 'SCRAMBLE COMPLETE · READY FOR MASTERMORPHIX SOLVE',
  readyStatusDetail: 'PILLOWED 3×3 TETRA SHAPE-MOD ONLINE',
  coreRadius: 0.28,
  scrambleLength: 18,
  pieces,
  pieceMap,
  moves,
  moveMap,
  scrambleMoveIds: moves.map((m) => m.id),
  isSolved: isMastermorphixVisuallySolved,
  isPieceAffected(piece, move) {
    const pred = LAYER_PREDICATES.get(move.layerGroup);
    return pred ? pred(piece.position) : false;
  },
};
