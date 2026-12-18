import {
  buildNxNCubicPieces,
  buildQuarterTurnMoveGroup,
  OUTER_FACE_LAYERS,
} from './cubicMoves';
import type { TwistyMove, TwistyPieceSpec, TwistyPuzzleDefinition } from './types';

const COORDS = [-0.5, 0.5] as const;
const SPACING = 1.24; // Centers at ±0.62, outer faces at ±1.22, corner radius 1.22*sqrt(3)=2.11 < 2.65
const BOX_SIZE = 1.2;
const BOX_RADIUS = 0.1;
const STICKER_SIZE = 0.94;
const STICKER_RADIUS = 0.11;

const pieces: TwistyPieceSpec[] = buildNxNCubicPieces({
  coords: COORDS,
  spacing: SPACING,
  boxSize: BOX_SIZE,
  boxRadius: BOX_RADIUS,
  stickerSize: STICKER_SIZE,
  stickerCornerRadius: STICKER_RADIUS,
  idPrefix: 'p2',
});

const moves: TwistyMove[] = buildQuarterTurnMoveGroup(
  OUTER_FACE_LAYERS.map((l) => ({
    prefix: l.prefix,
    axis: l.axis,
    layerGroup: `p2:${l.prefix}`,
  }))
);

const pieceMap = new Map(pieces.map((p) => [p.id, p] as const));
const moveMap = new Map(moves.map((m) => [m.id, m] as const));

const LAYER_PREDICATES = new Map<string, (pos: readonly [number, number, number]) => boolean>(
  OUTER_FACE_LAYERS.map((l) => [
    `p2:${l.prefix}`,
    (pos) => pos[l.axisIndex] * l.sign > 0,
  ])
);

export const POCKET_2X2_DEFINITION: TwistyPuzzleDefinition = {
  id: 'pocket-2x2',
  label: '2X2 POCKET CUBE',
  shortTag: '2×2×2 POCKET',
  panelMeta: '2×2×2 // POCKET',
  hudTitle: 'TACTICAL VISUALIZATION // 2×2×2 POCKET CUBE',
  hudTitleCompact: '2×2×2 POCKET',
  solvedStatusLine: 'POCKET MATRIX RESTORED · ALL 6 FACES VERIFIED SOLVED',
  scrambledStatusLine: 'SCRAMBLE COMPLETE · READY FOR 2×2×2 SOLVE',
  readyStatusDetail: '8 CORNER CLUSTER MATRIX ONLINE',
  coreRadius: 0.72,
  scrambleLength: 11,
  pieces,
  pieceMap,
  moves,
  moveMap,
  scrambleMoveIds: moves.map((m) => m.id),
  isPieceAffected(piece, move) {
    const pred = LAYER_PREDICATES.get(move.layerGroup);
    return pred ? pred(piece.position) : false;
  },
};
