import type { Face, Position } from './cube';
import { FACE_NORMALS } from './cube';
import * as THREE from 'three';

export type Turn = 1 | 2 | 3;

export interface Move {
  face: Face;
  turn: Turn;
}

export const MOVE_FACES: Face[] = ['U', 'D', 'F', 'B', 'R', 'L'];

/** Clockwise rotation angle (degrees) when looking at the face from outside.
 *  Used by rotateVector in cubeState.ts to apply face turns. */
export const FACE_CW_ANGLE_DEGREES: Record<Face, number> = {
  U: 270,
  D: 270,
  F: 270,
  B: 270,
  R: 270,
  L: 270,
};

const TURN_LABELS: Record<Turn, '' | '2' | "'"> = {
  1: '',
  2: '2',
  3: "'",
};

export function parseMove(notation: string): Move {
  const face = notation[0] as Face;
  if (!MOVE_FACES.includes(face)) {
    throw new Error(`Invalid move face: ${face}`);
  }
  const rest = notation.slice(1);
  let turn: Turn;
  if (rest === '') {
    turn = 1;
  } else if (rest === "'") {
    turn = 3;
  } else if (rest === '2') {
    turn = 2;
  } else {
    throw new Error(`Invalid move notation: ${notation}`);
  }
  return { face, turn };
}

export function formatMove(move: Move): string {
  return `${move.face}${TURN_LABELS[move.turn]}`;
}

export function formatScramble(moves: Move[]): string {
  return moves.map(formatMove).join(' ');
}

export function getRotationAxis(face: Face): [number, number, number] {
  return FACE_NORMALS[face];
}

export function getRotationAngle(face: Face, turn: Turn): number {
  const angleDeg = (FACE_CW_ANGLE_DEGREES[face] * turn) % 360;
  return (angleDeg * Math.PI) / 180;
}

export function isOnLayer(face: Face, x: number, y: number, z: number): boolean {
  switch (face) {
    case 'U':
      return y === 1;
    case 'D':
      return y === -1;
    case 'F':
      return z === 1;
    case 'B':
      return z === -1;
    case 'R':
      return x === 1;
    case 'L':
      return x === -1;
  }
}

export function rotateVector(
  vector: [number, number, number],
  face: Face,
  turn: Turn
): [number, number, number] {
  const axis = new THREE.Vector3(...getRotationAxis(face));
  const angle = getRotationAngle(face, turn);
  const v = new THREE.Vector3(...vector);
  v.applyAxisAngle(axis, angle);
  return [v.x, v.y, v.z] as [number, number, number];
}

export function rotatePosition(
  position: Position,
  face: Face,
  turn: Turn
): Position {
  const [x, y, z] = position;
  if (!isOnLayer(face, x, y, z)) {
    return position;
  }
  const axis = new THREE.Vector3(...getRotationAxis(face));
  const angle = getRotationAngle(face, turn);

  // Pivot lies on the rotation axis at the layer's fixed coordinate.
  const pivot = new THREE.Vector3(
    face === 'R' ? 1 : face === 'L' ? -1 : 0,
    face === 'U' ? 1 : face === 'D' ? -1 : 0,
    face === 'F' ? 1 : face === 'B' ? -1 : 0
  );

  const v = new THREE.Vector3(x, y, z);
  v.sub(pivot).applyAxisAngle(axis, angle).add(pivot);

  return [
    Math.round(v.x) as -1 | 0 | 1,
    Math.round(v.y) as -1 | 0 | 1,
    Math.round(v.z) as -1 | 0 | 1,
  ];
}

export function invertMove(move: Move): Move {
  const inverseTurn: Record<Turn, Turn> = { 1: 3, 2: 2, 3: 1 };
  return { face: move.face, turn: inverseTurn[move.turn] };
}

export function composeMoves(a: Move, b: Move): Move | null {
  if (a.face !== b.face) return null;
  const total = a.turn + b.turn;
  const result = total % 4;
  if (result === 0) return null;
  if (result === 2) return { face: a.face, turn: 2 };
  return { face: a.face, turn: result as Turn };
}

export function normalToFace(
  normal: [number, number, number]
): Face | null {
  const [x, y, z] = normal.map((v) => Math.round(v));
  for (const face of MOVE_FACES) {
    const [nx, ny, nz] = FACE_NORMALS[face];
    if (nx === x && ny === y && nz === z) {
      return face;
    }
  }
  return null;
}
