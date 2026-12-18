import { Quaternion, Vector3 } from 'three';
import { FACE_NORMALS, type Face } from '../cube';
import type { TwistyMove, TwistyPuzzleDefinition } from '../puzzles/types';

export interface BfsSolveOptions<TState, TMove> {
  start: TState;
  moves: readonly TMove[];
  apply: (state: TState, move: TMove) => TState;
  keyOf: (state: TState) => string;
  isGoal: (state: TState) => boolean;
  maxStates?: number;
  groupOf?: (move: TMove) => string;
}

export function bfsSolve<TState, TMove>(
  options: BfsSolveOptions<TState, TMove>
): TMove[] | null {
  const {
    start,
    moves,
    apply,
    keyOf,
    isGoal,
    maxStates = 150000,
    groupOf,
  } = options;

  if (isGoal(start)) return [];

  const startKey = keyOf(start);
  const visited = new Set<string>([startKey]);
  const parentIdx: number[] = [-1];
  const parentMove: (TMove | null)[] = [null];
  const parentGroup: (string | null)[] = [null];
  const states: TState[] = [start];

  let head = 0;
  while (head < states.length) {
    const curState = states[head];
    const lastGroup = parentGroup[head];

    for (let i = 0; i < moves.length; i++) {
      const move = moves[i];
      const grp = groupOf ? groupOf(move) : null;
      if (grp !== null && grp === lastGroup) continue;

      const nextState = apply(curState, move);
      const nextKey = keyOf(nextState);
      if (visited.has(nextKey)) continue;

      const nextIdx = states.length;
      visited.add(nextKey);
      parentIdx.push(head);
      parentMove.push(move);
      parentGroup.push(grp);
      states.push(nextState);

      if (isGoal(nextState)) {
        const path: TMove[] = [];
        let cursor = nextIdx;
        while (cursor > 0) {
          const mv = parentMove[cursor];
          if (mv !== null) path.push(mv);
          cursor = parentIdx[cursor];
        }
        path.reverse();
        return path;
      }

      if (visited.size >= maxStates) {
        return null;
      }
    }
    head += 1;
  }

  return null;
}

export interface MacroBfsSolveOptions<TState, TMove> {
  start: TState;
  macros: readonly (readonly TMove[])[];
  apply: (state: TState, moves: readonly TMove[]) => TState;
  keyOf: (state: TState) => string;
  isGoal: (state: TState) => boolean;
  maxStates?: number;
}

export function macroBfsSolve<TState, TMove>(
  options: MacroBfsSolveOptions<TState, TMove>
): TMove[] | null {
  const {
    start,
    macros,
    apply,
    keyOf,
    isGoal,
    maxStates = 100000,
  } = options;

  if (isGoal(start)) return [];

  const startKey = keyOf(start);
  const visited = new Set<string>([startKey]);
  const parentIdx: number[] = [-1];
  const parentMacro: (readonly TMove[] | null)[] = [null];
  const states: TState[] = [start];

  let head = 0;
  while (head < states.length) {
    const curState = states[head];
    for (let i = 0; i < macros.length; i++) {
      const macro = macros[i];
      const nextState = apply(curState, macro);
      const nextKey = keyOf(nextState);
      if (visited.has(nextKey)) continue;

      const nextIdx = states.length;
      visited.add(nextKey);
      parentIdx.push(head);
      parentMacro.push(macro);
      states.push(nextState);

      if (isGoal(nextState)) {
        const chunks: (readonly TMove[])[] = [];
        let cursor = nextIdx;
        while (cursor > 0) {
          const mac = parentMacro[cursor];
          if (mac !== null) chunks.push(mac);
          cursor = parentIdx[cursor];
        }
        chunks.reverse();
        const out: TMove[] = [];
        for (const c of chunks) {
          for (const mv of c) out.push(mv);
        }
        return out;
      }

      if (visited.size >= maxStates) {
        return null;
      }
    }
    head += 1;
  }

  return null;
}

export function parseTwistyMoves(
  def: TwistyPuzzleDefinition,
  notation: string
): TwistyMove[] {
  const tokens = notation.trim().split(/\s+/).filter(Boolean);
  return tokens.map((tok) => {
    const mv = def.moveMap.get(tok);
    if (!mv) {
      throw new Error(`Unknown ${def.id} move token "${tok}"`);
    }
    return mv;
  });
}

export type CubeRotationStep = 'y' | "y'" | 'y2' | 'x' | "x'" | 'x2' | 'z' | "z'" | 'z2';

const FACES: readonly Face[] = ['U', 'D', 'R', 'L', 'F', 'B'];
const MIDDLE_AXES: ReadonlyArray<{ token: 'M' | 'E' | 'S'; face: Face }> = [
  { token: 'M', face: 'L' },
  { token: 'E', face: 'D' },
  { token: 'S', face: 'F' },
];

function rotationQuatForStep(step: CubeRotationStep): Quaternion {
  const axisChar = step[0];
  const suffix = step.slice(1);
  const axisVec =
    axisChar === 'x'
      ? new Vector3(1, 0, 0)
      : axisChar === 'y'
        ? new Vector3(0, 1, 0)
        : new Vector3(0, 0, 1);
  const angle =
    suffix === '2' ? -Math.PI : suffix === "'" ? Math.PI / 2 : -Math.PI / 2;
  return new Quaternion().setFromAxisAngle(axisVec, angle);
}

function vectorToFace(v: Vector3): Face {
  for (const face of FACES) {
    const n = FACE_NORMALS[face];
    if (v.x * n[0] + v.y * n[1] + v.z * n[2] > 0.9) {
      return face;
    }
  }
  throw new Error('Rotated vector does not align with a cube face');
}

function flipSuffix(suffix: string): string {
  if (suffix === '2') return '2';
  if (suffix === "'") return '';
  return "'";
}

export function composeCubeRotation(steps: readonly CubeRotationStep[]): Quaternion {
  const q = new Quaternion();
  for (const step of steps) {
    q.premultiply(rotationQuatForStep(step));
  }
  return q.normalize();
}

export function rotateMoveNotationByQuat(
  notation: string,
  q: Quaternion
): string {
  const tokens = notation.trim().split(/\s+/).filter(Boolean);
  const tmp = new Vector3();

  return tokens
    .map((tok) => {
      let suffix = '';
      let base = tok;
      if (tok.endsWith("'") || tok.endsWith('2')) {
        suffix = tok[tok.length - 1];
        base = tok.slice(0, -1);
      }

      if (base === 'M' || base === 'E' || base === 'S') {
        const entry = MIDDLE_AXES.find((m) => m.token === base)!;
        const n = FACE_NORMALS[entry.face];
        tmp.set(n[0], n[1], n[2]).applyQuaternion(q);
        const mappedFace = vectorToFace(tmp);
        for (const cand of MIDDLE_AXES) {
          if (cand.face === mappedFace) {
            return `${cand.token}${suffix}`;
          }
          const opp = FACE_NORMALS[cand.face];
          if (
            tmp.x * -opp[0] + tmp.y * -opp[1] + tmp.z * -opp[2] >
            0.9
          ) {
            return `${cand.token}${flipSuffix(suffix)}`;
          }
        }
      }

      let layerPrefix = '';
      let layerSuffix = '';
      let faceChar = base;
      if (base.length === 2 && base[0] === '2') {
        layerPrefix = '2';
        faceChar = base[1];
      } else if (base.length === 2 && base[1] === 'w') {
        layerSuffix = 'w';
        faceChar = base[0];
      }

      const n = FACE_NORMALS[faceChar as Face];
      if (!n) {
        throw new Error(`Unsupported token in rotateMoveNotation: "${tok}"`);
      }
      tmp.set(n[0], n[1], n[2]).applyQuaternion(q);
      const newFace = vectorToFace(tmp);
      return `${layerPrefix}${newFace}${layerSuffix}${suffix}`;
    })
    .join(' ');
}

export function rotate3x3Notation(
  notation: string,
  rot: CubeRotationStep
): string {
  return rotateMoveNotationByQuat(notation, rotationQuatForStep(rot));
}
