import { FACE_NORMALS } from '../cube';
import {
  areNxNStickersColorSolved,
  buildNxNCubicPieces,
  buildQuarterTurnMoveGroup,
  OUTER_FACE_LAYERS,
  type CubicLayerSpec,
} from './cubicMoves';
import type { TwistyMove, TwistyPieceSpec, TwistyPuzzleDefinition } from './types';

const COORDS = [-2, -1, 0, 1, 2] as const;
const SPACING = 0.54; // Outer face at 2*0.54 + 0.256 = 1.336, corner radius 2.314 < 2.65
const BOX_SIZE = 0.512;
const BOX_RADIUS = 0.05;
const STICKER_SIZE = 0.39;
const STICKER_RADIUS = 0.05;

const pieces: TwistyPieceSpec[] = buildNxNCubicPieces({
  coords: COORDS,
  spacing: SPACING,
  boxSize: BOX_SIZE,
  boxRadius: BOX_RADIUS,
  stickerSize: STICKER_SIZE,
  stickerCornerRadius: STICKER_RADIUS,
  idPrefix: 'r5',
});

const layerSpecs: CubicLayerSpec[] = [];
const layerPredicates = new Map<
  string,
  (pos: readonly [number, number, number]) => boolean
>();

for (const faceLayer of OUTER_FACE_LAYERS) {
  // 1. Outer layer: +2 * spacing -> > 1.5 * spacing (25 pieces)
  const outerGroup = `r5:${faceLayer.prefix}`;
  layerSpecs.push({
    prefix: faceLayer.prefix,
    axis: faceLayer.axis,
    layerGroup: outerGroup,
  });
  layerPredicates.set(
    outerGroup,
    (pos) => pos[faceLayer.axisIndex] * faceLayer.sign > 1.5 * SPACING
  );

  // 2. Wide 2-layer turn: >= +1 * spacing -> > 0.5 * spacing (41 pieces)
  const widePrefix = `${faceLayer.prefix}w`;
  const wideGroup = `r5:${widePrefix}`;
  layerSpecs.push({
    prefix: widePrefix,
    axis: faceLayer.axis,
    layerGroup: wideGroup,
  });
  layerPredicates.set(
    wideGroup,
    (pos) => pos[faceLayer.axisIndex] * faceLayer.sign > 0.5 * SPACING
  );

  // 3. Inner slice: +1 * spacing -> 0.5 * spacing < p < 1.5 * spacing (16 pieces)
  const slicePrefix = `2${faceLayer.prefix}`;
  const sliceGroup = `r5:${slicePrefix}`;
  layerSpecs.push({
    prefix: slicePrefix,
    axis: faceLayer.axis,
    layerGroup: sliceGroup,
  });
  layerPredicates.set(sliceGroup, (pos) => {
    const projected = pos[faceLayer.axisIndex] * faceLayer.sign;
    return projected > 0.5 * SPACING && projected < 1.5 * SPACING;
  });
}

// Middle slices: M (like L around [-1,0,0]), E (like D around [0,-1,0]), S (like F around [0,0,1])
const middleSpecs: Array<{
  prefix: string;
  axis: [number, number, number];
  axisIndex: 0 | 1 | 2;
}> = [
  { prefix: 'M', axis: FACE_NORMALS.L, axisIndex: 0 },
  { prefix: 'E', axis: FACE_NORMALS.D, axisIndex: 1 },
  { prefix: 'S', axis: FACE_NORMALS.F, axisIndex: 2 },
];
for (const m of middleSpecs) {
  const group = `r5:${m.prefix}`;
  layerSpecs.push({ prefix: m.prefix, axis: m.axis, layerGroup: group });
  layerPredicates.set(
    group,
    (pos) => Math.abs(pos[m.axisIndex]) < 0.5 * SPACING
  );
}

const moves: TwistyMove[] = buildQuarterTurnMoveGroup(layerSpecs);
const pieceMap = new Map(pieces.map((p) => [p.id, p] as const));
const moveMap = new Map(moves.map((m) => [m.id, m] as const));

const scramblePrefixes = new Set([
  'U',
  'D',
  'R',
  'L',
  'F',
  'B',
  'Uw',
  'Dw',
  'Rw',
  'Lw',
  'Fw',
  'Bw',
  '2U',
  '2R',
  '2F',
  'M',
  'E',
]);
const scrambleMoveIds = moves
  .filter((m) => scramblePrefixes.has(m.layerGroup.slice(3)))
  .map((m) => m.id);

export const RUBIK_5X5_DEFINITION: TwistyPuzzleDefinition = {
  id: 'rubik-5x5',
  label: "5X5 RUBIK'S CUBE",
  shortTag: '5×5×5 PROF',
  panelMeta: '5×5×5 // PROFESSOR',
  hudTitle: "TACTICAL VISUALIZATION // 5×5×5 RUBIK'S CUBE",
  hudTitleCompact: '5×5×5 CUBE',
  solvedStatusLine: '5×5×5 MATRIX RESTORED · ALL 98 OUTER PIECES ALIGNED',
  scrambledStatusLine: 'SCRAMBLE COMPLETE · READY FOR 5×5×5 SOLVE',
  readyStatusDetail: "98-PIECE PROFESSOR'S CUBE MATRIX ONLINE",
  coreRadius: 0.98,
  scrambleLength: 26,
  pieces,
  pieceMap,
  moves,
  moveMap,
  scrambleMoveIds,
  isPieceAffected(piece, move) {
    const pred = layerPredicates.get(move.layerGroup);
    return pred ? pred(piece.position) : false;
  },
  isSolved(currentPieces) {
    return areNxNStickersColorSolved(pieceMap, currentPieces, 2 * SPACING);
  },
};
