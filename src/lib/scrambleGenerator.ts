import type { Move, Turn, Face } from './cubeState';
import { MOVE_FACES } from './cubeMoves';

const TURNS: Turn[] = [1, 2, 3];

export interface ScrambleResult {
  moves: Move[];
  notation: string;
}

export function randomFace(): Face {
  return MOVE_FACES[Math.floor(Math.random() * MOVE_FACES.length)];
}

export function randomTurn(): Turn {
  return TURNS[Math.floor(Math.random() * TURNS.length)];
}

export function generateScramble(options?: {
  minLength?: number;
  maxLength?: number;
  seed?: number;
}): ScrambleResult {
  const minLength = options?.minLength ?? 20;
  const maxLength = options?.maxLength ?? 25;
  const length =
    minLength + Math.floor(Math.random() * (maxLength - minLength + 1));

  const moves: Move[] = [];
  let lastFace: Face | null = null;

  for (let i = 0; i < length; i++) {
    let face: Face;
    do {
      face = randomFace();
    } while (MOVE_FACES.length > 1 && face === lastFace);
    const turn = randomTurn();
    moves.push({ face, turn });
    lastFace = face;
  }

  const notation = moves.map((m) => {
    const label = m.turn === 2 ? '2' : m.turn === 3 ? "'" : '';
    return `${m.face}${label}`;
  }).join(' ');

  return { moves, notation };
}
