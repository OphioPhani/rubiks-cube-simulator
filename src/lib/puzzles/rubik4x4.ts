import {
  areNxNStickersColorSolved,
  buildNxNCubicPieces,
  buildQuarterTurnMoveGroup,
  OUTER_FACE_LAYERS,
  type CubicLayerSpec,
} from './cubicMoves';
import type { TwistyMove, TwistyPieceSpec, TwistyPuzzleDefinition } from './types';

const COORDS = [-1.5, -0.5, 0.5, 1.5] as const;
const SPACING = 0.68; // Outer face at 1.5*0.68 + 0.3225 = 1.3425, corner radius 2.325 < 2.65
const BOX_SIZE = 0.645;
const BOX_RADIUS = 0.065;
const STICKER_SIZE = 0.495;
const STICKER_RADIUS = 0.065;

const pieces: TwistyPieceSpec[] = buildNxNCubicPieces({
  coords: COORDS,
  spacing: SPACING,
  boxSize: BOX_SIZE,
  boxRadius: BOX_RADIUS,
  stickerSize: STICKER_SIZE,
  stickerCornerRadius: STICKER_RADIUS,
  idPrefix: 'r4',
});

const layerSpecs: CubicLayerSpec[] = [];
const layerPredicates = new Map<
  string,
  (pos: readonly [number, number, number]) => boolean
>();

for (const faceLayer of OUTER_FACE_LAYERS) {
  // 1. Outer layer: ±1.5 * spacing -> threshold 1.0 * spacing (16 pieces)
  const outerGroup = `r4:${faceLayer.prefix}`;
  layerSpecs.push({
    prefix: faceLayer.prefix,
    axis: faceLayer.axis,
    layerGroup: outerGroup,
  });
  layerPredicates.set(
    outerGroup,
    (pos) => pos[faceLayer.axisIndex] * faceLayer.sign > SPACING
  );

  // 2. Wide 2-layer turn: > 0 on face hemisphere (28 pieces)
  const widePrefix = `${faceLayer.prefix}w`;
  const wideGroup = `r4:${widePrefix}`;
  layerSpecs.push({
    prefix: widePrefix,
    axis: faceLayer.axis,
    layerGroup: wideGroup,
  });
  layerPredicates.set(
    wideGroup,
    (pos) => pos[faceLayer.axisIndex] * faceLayer.sign > 0
  );

  // 3. Inner slice: 0 < coord < 1.0 * spacing on face hemisphere (12 pieces)
  const slicePrefix = `2${faceLayer.prefix}`;
  const sliceGroup = `r4:${slicePrefix}`;
  layerSpecs.push({
    prefix: slicePrefix,
    axis: faceLayer.axis,
    layerGroup: sliceGroup,
  });
  layerPredicates.set(sliceGroup, (pos) => {
    const projected = pos[faceLayer.axisIndex] * faceLayer.sign;
    return projected > 0 && projected < SPACING;
  });
}

const moves: TwistyMove[] = buildQuarterTurnMoveGroup(layerSpecs);
const pieceMap = new Map(pieces.map((p) => [p.id, p] as const));
const moveMap = new Map(moves.map((m) => [m.id, m] as const));

// Scramble using outer turns + Uw/Rw/Fw + inner slices (2U/2R/2F) for rich 4x4 permutations
const scramblePrefixes = new Set([
  'U',
  'D',
  'R',
  'L',
  'F',
  'B',
  'Uw',
  'Rw',
  'Fw',
  '2U',
  '2R',
  '2F',
]);
const scrambleMoveIds = moves
  .filter((m) => scramblePrefixes.has(m.layerGroup.slice(3)))
  .map((m) => m.id);

export const RUBIK_4X4_DEFINITION: TwistyPuzzleDefinition = {
  id: 'rubik-4x4',
  label: "4X4 RUBIK'S CUBE",
  shortTag: '4×4×4 REV',
  panelMeta: '4×4×4 // REVENGE',
  hudTitle: "TACTICAL VISUALIZATION // 4×4×4 RUBIK'S CUBE",
  hudTitleCompact: '4×4×4 CUBE',
  solvedStatusLine: '4×4×4 MATRIX RESTORED · ALL CENTERS & WINGS ALIGNED',
  scrambledStatusLine: 'SCRAMBLE COMPLETE · READY FOR 4×4×4 SOLVE',
  readyStatusDetail: '56-PIECE REVENGE ARCHITECTURE ONLINE',
  coreRadius: 0.96,
  scrambleLength: 22,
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
    return areNxNStickersColorSolved(pieceMap, currentPieces, 1.5 * SPACING);
  },
};
