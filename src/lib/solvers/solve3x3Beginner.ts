import { FACE_COLORS, type Face } from '../cube';
import { composeMoves, parseMove, type Move, type Turn } from '../cubeMoves';
import { applyMove, applyMoves, isSolved, type CubieState } from '../cubeState';
import { bfsSolve, macroBfsSolve, rotate3x3Notation } from './search';
import type { SolverStageResult, StateSolveResult } from './types';

const FACES: readonly Face[] = ['U', 'D', 'R', 'L', 'F', 'B'];
const TURNS: readonly Turn[] = [1, 2, 3];

const ALL_18_MOVES: readonly Move[] = FACES.flatMap((face) =>
  TURNS.map((turn) => ({ face, turn }))
);

function parseSeq(notation: string): Move[] {
  return notation
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(parseMove);
}

const U_ROTATIONS: readonly ('y' | 'y2' | "y'")[] = ['y', 'y2', "y'"];
function allYRotations(base: string): Move[][] {
  return [
    parseSeq(base),
    ...U_ROTATIONS.map((rot) => parseSeq(rotate3x3Notation(base, rot))),
  ];
}

const U_ADJUST: readonly Move[][] = [['U'], ["U'"], ['U2']].map((s) =>
  s.map(parseMove)
);

const CORNER_TRIGGERS: readonly Move[][] = [
  ...allYRotations("R U R'"),
  ...allYRotations("R U' R'"),
  ...allYRotations("F' U' F"),
  ...allYRotations("F' U F"),
];

const MIDDLE_EDGE_MACROS: readonly Move[][] = [
  ...allYRotations("U R U' R' U' F' U F"),
  ...allYRotations("U' F' U F U R U' R'"),
];

const EO_CROSS_MACROS: readonly Move[][] = [
  ...U_ADJUST,
  parseSeq("F R U R' U' F'"),
];

const CO_SUNE_MACROS: readonly Move[][] = [
  ...U_ADJUST,
  parseSeq("R U R' U R U2 R'"),
];

const PLL_MACROS: readonly Move[][] = [
  ...U_ADJUST,
  parseSeq("R U' R U R U R U' R' U' R2"), // Ua-perm
  parseSeq("R U R' U' R' F R2 U' R' U' R U R' F'"), // T-perm
  parseSeq("F R U' R' U' R U R' F' R U R' U' R' F R F'"), // Y-perm
];

function cubieMatchesHome(c: CubieState): boolean {
  const [hx, hy, hz] = c.id.split(',').map(Number);
  if (
    c.position[0] !== hx ||
    c.position[1] !== hy ||
    c.position[2] !== hz
  ) {
    return false;
  }
  return c.stickers.every((s) => s.color === FACE_COLORS[s.face]);
}

function cubieKey(c: CubieState): string {
  const pos = `${c.position[0]},${c.position[1]},${c.position[2]}`;
  const up = c.stickers.find((s) => s.color === FACE_COLORS.U);
  if (up) return `${pos}:U${up.face}`;
  const down = c.stickers.find((s) => s.color === FACE_COLORS.D);
  if (down) return `${pos}:D${down.face}`;
  const first = c.stickers[0];
  return first ? `${pos}:${first.face}` : pos;
}

function findCubie(state: readonly CubieState[], id: string): CubieState {
  const found = state.find((c) => c.id === id);
  if (!found) {
    throw new Error(`Missing cubie "${id}" in state`);
  }
  return found;
}

export function simplify3x3Moves(moves: readonly Move[]): Move[] {
  const stack: Move[] = [];
  for (const move of moves) {
    const top = stack[stack.length - 1];
    if (top && top.face === move.face) {
      const merged = composeMoves(top, move);
      stack.pop();
      if (merged) stack.push(merged);
    } else {
      stack.push(move);
    }
  }
  return stack;
}

export function solve3x3Beginner(
  cubies: readonly CubieState[]
): StateSolveResult<Move> {
  const t0 = performance.now();
  let cur: CubieState[] = cubies.map((c) => ({
    id: c.id,
    position: [...c.position] as [ -1|0|1, -1|0|1, -1|0|1 ],
    stickers: c.stickers.map((s) => ({ ...s })),
  }));

  if (isSolved(cur)) {
    return {
      moves: [],
      stages: [],
      verified: true,
      ms: Math.max(0.1, performance.now() - t0),
    };
  }

  const allMoves: Move[] = [];
  const stages: SolverStageResult[] = [];

  // Stage 1: First Layer (D Cross + D Corners)
  let stage1Count = 0;
  const dEdgeIds = ['0,-1,1', '1,-1,0', '0,-1,-1', '-1,-1,0'];
  const solvedIds: string[] = [];

  for (const targetId of dEdgeIds) {
    const checkIds = [...solvedIds, targetId];
    const sub = bfsSolve<CubieState[], Move>({
      start: cur,
      moves: ALL_18_MOVES,
      apply: (st, mv) => applyMove(st, mv),
      keyOf: (st) => checkIds.map((id) => cubieKey(findCubie(st, id))).join('|'),
      isGoal: (st) => checkIds.every((id) => cubieMatchesHome(findCubie(st, id))),
      groupOf: (mv) => mv.face,
      maxStates: 60000,
    });
    if (!sub) {
      return {
        moves: [],
        stages,
        verified: false,
        ms: performance.now() - t0,
        error: `Stage 1 D-cross failed on ${targetId}`,
      };
    }
    cur = applyMoves(cur, sub);
    allMoves.push(...sub);
    stage1Count += sub.length;
    solvedIds.push(targetId);
  }

  const dCornerIds = ['1,-1,1', '-1,-1,1', '1,-1,-1', '-1,-1,-1'];
  for (const targetId of dCornerIds) {
    const checkIds = [...solvedIds, targetId];
    const sub = macroBfsSolve<CubieState[], Move>({
      start: cur,
      macros: CORNER_TRIGGERS.concat(U_ADJUST),
      apply: (st, mvs) => applyMoves(st, [...mvs]),
      keyOf: (st) => checkIds.map((id) => cubieKey(findCubie(st, id))).join('|'),
      isGoal: (st) => checkIds.every((id) => cubieMatchesHome(findCubie(st, id))),
      maxStates: 40000,
    });
    if (!sub) {
      return {
        moves: [],
        stages,
        verified: false,
        ms: performance.now() - t0,
        error: `Stage 1 D-corner failed on ${targetId}`,
      };
    }
    cur = applyMoves(cur, sub);
    allMoves.push(...sub);
    stage1Count += sub.length;
    solvedIds.push(targetId);
  }
  stages.push({ name: 'First Layer', moveCount: stage1Count });

  // Stage 2: Middle Layer (E-slice edges)
  let stage2Count = 0;
  const eEdgeIds = ['1,0,1', '-1,0,1', '1,0,-1', '-1,0,-1'];
  const dAndECheck = (st: readonly CubieState[], checkIds: readonly string[]) =>
    checkIds.map((id) => cubieKey(findCubie(st, id))).join('|');

  for (const targetId of eEdgeIds) {
    const checkIds = [...solvedIds, targetId];
    const sub = macroBfsSolve<CubieState[], Move>({
      start: cur,
      macros: U_ADJUST.concat(MIDDLE_EDGE_MACROS),
      apply: (st, mvs) => applyMoves(st, [...mvs]),
      keyOf: (st) => dAndECheck(st, checkIds),
      isGoal: (st) => checkIds.every((id) => cubieMatchesHome(findCubie(st, id))),
      maxStates: 40000,
    });
    if (!sub) {
      return {
        moves: [],
        stages,
        verified: false,
        ms: performance.now() - t0,
        error: `Stage 2 middle layer failed on ${targetId}`,
      };
    }
    cur = applyMoves(cur, sub);
    allMoves.push(...sub);
    stage2Count += sub.length;
    solvedIds.push(targetId);
  }
  stages.push({ name: 'Middle Layer', moveCount: stage2Count });

  // Stage 3: Last Layer (Orient U-cross + Orient U-corners + Permute U-layer)
  let stage3Count = 0;
  const uEdgeIds = ['0,1,1', '1,1,0', '0,1,-1', '-1,1,0'];
  const uCornerIds = ['1,1,1', '-1,1,1', '1,1,-1', '-1,1,-1'];
  const isUOriented = (c: CubieState): boolean => {
    const s = c.stickers.find((st) => st.color === FACE_COLORS.U);
    return s !== undefined && s.normal[1] === 1;
  };
  const uCrossKey = (st: readonly CubieState[]) =>
    uEdgeIds
      .map((id) => (isUOriented(findCubie(st, id)) ? '1' : '0'))
      .join('') +
    ':' +
    uEdgeIds.map((id) => findCubie(st, id).position.join(',')).join('|');

  const eoPath = macroBfsSolve<CubieState[], Move>({
    start: cur,
    macros: EO_CROSS_MACROS,
    apply: (st, mvs) => applyMoves(st, [...mvs]),
    keyOf: uCrossKey,
    isGoal: (st) => uEdgeIds.every((id) => isUOriented(findCubie(st, id))),
    maxStates: 20000,
  });
  if (!eoPath) {
    return {
      moves: [],
      stages,
      verified: false,
      ms: performance.now() - t0,
      error: 'Stage 3 OLL cross failed',
    };
  }
  cur = applyMoves(cur, eoPath);
  allMoves.push(...eoPath);
  stage3Count += eoPath.length;

  const coKey = (st: readonly CubieState[]) =>
    uCornerIds
      .map((id) => {
        const c = findCubie(st, id);
        const s = c.stickers.find((stk) => stk.color === FACE_COLORS.U)!;
        return `${c.position.join(',')}:${s.face}`;
      })
      .sort()
      .join('|');

  const coPath = macroBfsSolve<CubieState[], Move>({
    start: cur,
    macros: CO_SUNE_MACROS,
    apply: (st, mvs) => applyMoves(st, [...mvs]),
    keyOf: coKey,
    isGoal: (st) => uCornerIds.every((id) => isUOriented(findCubie(st, id))),
    maxStates: 20000,
  });
  if (!coPath) {
    return {
      moves: [],
      stages,
      verified: false,
      ms: performance.now() - t0,
      error: 'Stage 3 OLL corners failed',
    };
  }
  cur = applyMoves(cur, coPath);
  allMoves.push(...coPath);
  stage3Count += coPath.length;

  const pllPath = macroBfsSolve<CubieState[], Move>({
    start: cur,
    macros: PLL_MACROS,
    apply: (st, mvs) => applyMoves(st, [...mvs]),
    keyOf: (st) =>
      [...uEdgeIds, ...uCornerIds]
        .map((id) => cubieKey(findCubie(st, id)))
        .join('|'),
    isGoal: (st) => isSolved(st),
    maxStates: 30000,
  });
  if (!pllPath) {
    return {
      moves: [],
      stages,
      verified: false,
      ms: performance.now() - t0,
      error: 'Stage 3 PLL permutation failed',
    };
  }
  cur = applyMoves(cur, pllPath);
  allMoves.push(...pllPath);
  stage3Count += pllPath.length;
  stages.push({ name: 'Last Layer', moveCount: stage3Count });

  const simplified = simplify3x3Moves(allMoves);
  const verified = isSolved(cur);

  return {
    moves: simplified,
    stages,
    verified,
    ms: Math.max(0.1, performance.now() - t0),
    error: verified ? undefined : '3x3 Beginner solver verification failed',
  };
}
