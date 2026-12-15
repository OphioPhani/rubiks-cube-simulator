import type { Cubie, CubieSticker, Face, Position } from './cube';
import { FACE_COLORS, FACE_NORMALS, FACE_ROTATIONS } from './cube';
import type { Move, Turn } from './cubeMoves';
import {
  composeMoves,
  isOnLayer,
  normalToFace,
  rotatePosition,
  rotateVector,
} from './cubeMoves';

export interface CubieState {
  id: string;
  position: Position;
  stickers: CubieSticker[];
}

export function createSolvedCubeState(): CubieState[] {
  const COORDS: (-1 | 0 | 1)[] = [-1, 0, 1];
  const FACES: Face[] = ['U', 'D', 'F', 'B', 'R', 'L'];

  const cubies: CubieState[] = [];

  for (const x of COORDS) {
    for (const y of COORDS) {
      for (const z of COORDS) {
        const position: Position = [x, y, z];
        const stickers: CubieSticker[] = [];

        for (const face of FACES) {
          if (!isOnLayer(face, x, y, z)) continue;

          const normal = FACE_NORMALS[face];
          stickers.push({
            face,
            color: FACE_COLORS[face],
            normal,
            rotation: [...FACE_ROTATIONS[face]] as [number, number, number],
            offset: [normal[0], normal[1], normal[2]],
          });
        }

        cubies.push({
          id: `${x},${y},${z}`,
          position,
          stickers,
        });
      }
    }
  }

  return cubies;
}

function rotateSticker(
  sticker: CubieSticker,
  face: Face,
  turn: Turn
): CubieSticker {
  const normal = rotateVector(sticker.normal, face, turn).map((v) => Math.round(v)) as [
    number,
    number,
    number
  ];

  const rotatedFace = normalToFace(normal);
  if (!rotatedFace) {
    throw new Error('Rotated sticker normal does not map to a valid face');
  }

  return {
    ...sticker,
    face: rotatedFace,
    color: sticker.color,
    normal,
    rotation: [...FACE_ROTATIONS[rotatedFace]] as [number, number, number],
    offset: [normal[0], normal[1], normal[2]],
  };
}

export function applyMove(cubies: CubieState[], move: Move): CubieState[] {
  const { face, turn } = move;
  return cubies.map((cubie) => {
    const [x, y, z] = cubie.position;
    const newPosition = rotatePosition([x, y, z], face, turn);

    if (newPosition[0] === x && newPosition[1] === y && newPosition[2] === z) {
      // Not on the rotating layer: position unchanged, stickers unchanged.
      return cubie;
    }

    return {
      ...cubie,
      position: newPosition,
      stickers: cubie.stickers.map((s) => rotateSticker(s, face, turn)),
    };
  });
}

export function applyMoves(cubies: CubieState[], moves: Move[]): CubieState[] {
  return moves.reduce((state, move) => applyMove(state, move), cubies);
}

export function isSolved(cubies: CubieState[]): boolean {
  return cubies.every((cubie) =>
    cubie.stickers.every((sticker) => sticker.color === FACE_COLORS[sticker.face])
  );
}

export function moveNotation(move: Move): string {
  return `${move.face}${move.turn === 2 ? '2' : move.turn === 3 ? "'" : ''}`;
}

export const moveToNotation = moveNotation;

export function scrambleToMoves(notation: string): Move[] {
  return notation.split(/\s+/).filter(Boolean).map((m) => {
    const face = m[0] as Face;
    const rest = m.slice(1);
    const turn: Turn = rest === '' ? 1 : rest === "'" ? 3 : 2;
    return { face, turn };
  });
}

export function getCubeStatusText(cubies: CubieState[]): 'Solved' | 'Scrambled' {
  return isSolved(cubies) ? 'Solved' : 'Scrambled';
}

export type { Cubie, CubieSticker, Move, Turn, Position, Face };
export { FACE_COLORS, FACE_NORMALS, composeMoves, isOnLayer };
