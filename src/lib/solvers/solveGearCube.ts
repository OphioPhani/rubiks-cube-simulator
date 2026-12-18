import {
  applyGearMove,
  applyGearMoves,
  createSolvedGearState,
  GEAR_CUBE_SPECS,
  GEAR_FACES,
  getGearPieceSpec,
  isGearSolved,
  type GearDir,
  type GearFace,
  type GearMove,
  type GearPieceState,
} from '../gearCube';
import { optimizeGearMoves } from './optimizeMoves';
import { bfsSolve, macroBfsSolve } from './search';
import type { SolverStageResult, StateSolveResult } from './types';

function quatKey(q: readonly [number, number, number, number]): string {
  let sign = 1;
  for (const c of q) {
    if (Math.abs(c) > 1e-4) {
      sign = c < 0 ? -1 : 1;
      break;
    }
  }
  return `${Math.round(q[0] * sign * 100)},${Math.round(q[1] * sign * 100)},${Math.round(q[2] * sign * 100)},${Math.round(q[3] * sign * 100)}`;
}

function pieceKey(p: GearPieceState): string {
  return `${p.position[0]},${p.position[1]},${p.position[2]}:${quatKey(p.quat)}`;
}

function fullGearKey(pieces: readonly GearPieceState[]): string {
  return pieces.map((p) => pieceKey(p)).join('|');
}

const SOLVED_GEAR = createSolvedGearState();
const CORNER_IDX = GEAR_CUBE_SPECS.map((s, i) =>
  s.kind === 'corner' ? i : -1
).filter((i) => i >= 0);
const CENTER_IDX = GEAR_CUBE_SPECS.map((s, i) =>
  s.kind === 'center' ? i : -1
).filter((i) => i >= 0);
const EDGE_IDX = GEAR_CUBE_SPECS.map((s, i) =>
  s.kind === 'edge' ? i : -1
).filter((i) => i >= 0);

const SOLVED_CORNER_KEYS = CORNER_IDX.map((i) => pieceKey(SOLVED_GEAR[i]));
const SOLVED_CENTER_KEYS = CENTER_IDX.map((i) => pieceKey(SOLVED_GEAR[i]));

// Canonical axis groups (U/D=0, R/L=1, F/B=2) to prune redundant commuting turns
const ALL_GEAR_MOVES: readonly GearMove[] = (
  [
    { face: 'U', dir: 1 },
    { face: 'U', dir: -1 },
    { face: 'D', dir: 1 },
    { face: 'D', dir: -1 },
    { face: 'R', dir: 1 },
    { face: 'R', dir: -1 },
    { face: 'L', dir: 1 },
    { face: 'L', dir: -1 },
    { face: 'F', dir: 1 },
    { face: 'F', dir: -1 },
    { face: 'B', dir: 1 },
    { face: 'B', dir: -1 },
  ] as const
);

function isGearRedundant(mi: number, lastMi: number): boolean {
  if (lastMi < 0) return false;
  // Immediate inverse
  if ((mi ^ 1) === lastMi) return true;
  // Opposite face canonical order: within same axis (mi>>2 === lastMi>>2), keep primary before secondary
  const f = mi >> 1;
  const lf = lastMi >> 1;
  if ((f >> 1) === (lf >> 1) && f !== lf && (f & 1) === 0) return true;
  return false;
}

// Lazy reverse BFS lookup table from solved Gear Cube (depth 5 => ~12k-18k states)
let cachedGearRev: Map<string, number> | null = null;
const SOLVED_GEAR_KEY = fullGearKey(SOLVED_GEAR);

function getGearReverseTable(): Map<string, number> {
  if (cachedGearRev) return cachedGearRev;

  const rev = new Map<string, number>();
  rev.set(SOLVED_GEAR_KEY, 0);

  const states: GearPieceState[][] = [SOLVED_GEAR];
  const lastMi: number[] = [-1];
  let head = 0;

  for (let depth = 1; depth <= 4; depth++) {
    const end = states.length;
    while (head < end) {
      const idx = head++;
      const cur = states[idx];
      const lm = lastMi[idx];

      for (let mi = 0; mi < 12; mi++) {
        // Applying mi forward reverses invMi from solved
        const invMi = mi ^ 1;
        if (lm >= 0 && isGearRedundant(mi, lm ^ 1)) continue;
        const nx = applyGearMove(cur, ALL_GEAR_MOVES[invMi]);
        const key = fullGearKey(nx);
        if (!rev.has(key)) {
          rev.set(key, (depth << 4) | mi);
          states.push(nx);
          lastMi.push(mi);
        }
      }
    }
  }

  cachedGearRev = rev;
  return cachedGearRev;
}

// Macro fallback tables (Cubelelo 4-stage method) kept solely as safety net for >=11 move scrambles
function mv(face: GearFace, dir: GearDir = 1): GearMove {
  return { face, dir };
}

const CENTER_MACROS: readonly (readonly GearMove[])[] = GEAR_FACES.map((f) => [
  mv(f, 1),
  mv(f, 1),
]);

interface PrecomputedEdgeMacros {
  posMacros: GearMove[][];
  spinMacros: GearMove[][];
}

let cachedEdgeMacros: PrecomputedEdgeMacros | null = null;
function getGearEdgeMacros(): PrecomputedEdgeMacros {
  if (cachedEdgeMacros) return cachedEdgeMacros;

  const isCornersAndCentersSolved = (st: GearPieceState[]): boolean =>
    CORNER_IDX.every((idx, k) => pieceKey(st[idx]) === SOLVED_CORNER_KEYS[k]) &&
    CENTER_IDX.every((idx, k) => pieceKey(st[idx]) === SOLVED_CENTER_KEYS[k]);

  const posMacros: GearMove[][] = [];
  const spinMacros: GearMove[][] = [];

  for (const a of GEAR_FACES) {
    for (const da of [1, -1] as const) {
      spinMacros.push([mv(a, da), mv(a, da), mv(a, da), mv(a, da)]);
    }
    for (const b of GEAR_FACES) {
      if (a === b) continue;
      for (const da of [1, -1] as const) {
        for (const db of [1, -1] as const) {
          const s1 = [mv(a, da), mv(a, da), mv(b, db), mv(a, da), mv(a, da), mv(b, db)];
          const r1 = applyGearMoves(SOLVED_GEAR, s1);
          if (isCornersAndCentersSolved(r1)) {
            const movedPos = EDGE_IDX.some(
              (i) =>
                r1[i].position[0] !== SOLVED_GEAR[i].position[0] ||
                r1[i].position[1] !== SOLVED_GEAR[i].position[1] ||
                r1[i].position[2] !== SOLVED_GEAR[i].position[2]
            );
            if (movedPos) posMacros.push(s1);
            else if (!isGearSolved(r1)) spinMacros.push(s1);
          }

          const s2 = [mv(a, da), mv(a, da), mv(b, db), mv(b, db)];
          const r2 = applyGearMoves(SOLVED_GEAR, s2);
          if (isCornersAndCentersSolved(r2) && !isGearSolved(r2)) {
            const movedPos = EDGE_IDX.some(
              (i) =>
                r2[i].position[0] !== SOLVED_GEAR[i].position[0] ||
                r2[i].position[1] !== SOLVED_GEAR[i].position[1] ||
                r2[i].position[2] !== SOLVED_GEAR[i].position[2]
            );
            if (movedPos) posMacros.push(s2);
            else spinMacros.push(s2);
          }
        }
      }
    }
  }

  cachedEdgeMacros = { posMacros, spinMacros };
  return cachedEdgeMacros;
}

function solveGearCubeFallback(curStart: GearPieceState[], t0: number): StateSolveResult<GearMove> {
  let cur = curStart;
  const allMoves: GearMove[] = [];
  const stages: SolverStageResult[] = [];

  const s1 = bfsSolve<GearPieceState[], GearMove>({
    start: cur,
    moves: ALL_GEAR_MOVES,
    apply: applyGearMove,
    keyOf: (st) => CORNER_IDX.map((i) => pieceKey(st[i])).join('|'),
    isGoal: (st) =>
      CORNER_IDX.every((idx, k) => pieceKey(st[idx]) === SOLVED_CORNER_KEYS[k]),
    maxStates: 2000,
  });
  if (!s1) {
    return {
      moves: [],
      stages,
      verified: false,
      ms: performance.now() - t0,
      error: 'Gear Cube Stage 1 (Corners) failed',
    };
  }
  cur = applyGearMoves(cur, s1);
  allMoves.push(...s1);
  stages.push({ name: 'Corners', moveCount: s1.length });

  const s2 = macroBfsSolve<GearPieceState[], GearMove>({
    start: cur,
    macros: CENTER_MACROS,
    apply: applyGearMoves,
    keyOf: (st) => CENTER_IDX.map((i) => pieceKey(st[i])).join('|'),
    isGoal: (st) =>
      CENTER_IDX.every((idx, k) => pieceKey(st[idx]) === SOLVED_CENTER_KEYS[k]),
    maxStates: 1000,
  });
  if (!s2) {
    return {
      moves: [],
      stages,
      verified: false,
      ms: performance.now() - t0,
      error: 'Gear Cube Stage 2 (Centres) failed',
    };
  }
  cur = applyGearMoves(cur, s2);
  allMoves.push(...s2);
  stages.push({ name: 'Centres', moveCount: s2.length });

  const { posMacros, spinMacros } = getGearEdgeMacros();
  const edgePosKey = (st: GearPieceState[]) =>
    EDGE_IDX.map((i) => st[i].position.join(',')).join('|');
  const areAllEdgesAtHomePos = (st: GearPieceState[]) =>
    EDGE_IDX.every((i) => {
      const home = getGearPieceSpec(st[i].id).homePosition;
      return (
        st[i].position[0] === home[0] &&
        st[i].position[1] === home[1] &&
        st[i].position[2] === home[2]
      );
    });

  const s3 = macroBfsSolve<GearPieceState[], GearMove>({
    start: cur,
    macros: posMacros,
    apply: applyGearMoves,
    keyOf: edgePosKey,
    isGoal: areAllEdgesAtHomePos,
    maxStates: 2000,
  });
  if (!s3) {
    return {
      moves: [],
      stages,
      verified: false,
      ms: performance.now() - t0,
      error: 'Gear Cube Stage 3 (Edge Gears) failed',
    };
  }
  cur = applyGearMoves(cur, s3);
  allMoves.push(...s3);
  stages.push({ name: 'Edge Gears', moveCount: s3.length });

  const s4 = macroBfsSolve<GearPieceState[], GearMove>({
    start: cur,
    macros: spinMacros,
    apply: applyGearMoves,
    keyOf: (st) => EDGE_IDX.map((i) => pieceKey(st[i])).join('|'),
    isGoal: isGearSolved,
    maxStates: 4000,
  });
  if (!s4) {
    return {
      moves: [],
      stages,
      verified: false,
      ms: performance.now() - t0,
      error: 'Gear Cube Stage 4 (Gear Alignment) failed',
    };
  }
  cur = applyGearMoves(cur, s4);
  allMoves.push(...s4);
  stages.push({ name: 'Gear Alignment', moveCount: s4.length });

  const optimized = optimizeGearMoves(allMoves);
  const verified = isGearSolved(applyGearMoves(curStart, optimized));
  return {
    moves: optimized,
    stages,
    verified,
    ms: Math.max(0.1, performance.now() - t0),
    error: verified ? undefined : 'Gear Cube solution failed verification',
  };
}

/**
 * State-driven Gear Cube solver using Bidirectional BFS over the coupled gear
 * state space (optimal <= 12-18 moves) with Cubelelo 4-stage macro fallback.
 */
export function solveGearCubeState(
  pieces: readonly GearPieceState[]
): StateSolveResult<GearMove> {
  const t0 = performance.now();
  const cur = pieces.map((p) => ({
    id: p.id,
    position: [...p.position] as [number, number, number],
    quat: [...p.quat] as [number, number, number, number],
  }));

  if (isGearSolved(cur)) {
    return {
      moves: [],
      stages: [],
      verified: true,
      ms: Math.max(0.1, performance.now() - t0),
    };
  }

  const revTable = getGearReverseTable();
  const startKey = fullGearKey(cur);

  let fwdMoves: GearMove[] = [];
  let meetState: GearPieceState[] | null = null;
  let meetKey = '';

  if (revTable.has(startKey)) {
    meetState = cur;
    meetKey = startKey;
  } else {
    const visited = new Set<string>([startKey]);
    const states: GearPieceState[][] = [cur];
    const parents: number[] = [-1];
    const moveIdx: number[] = [-1];
    let head = 0;

    outer: for (let depth = 1; depth <= 5; depth++) {
      const end = states.length;
      while (head < end) {
        const idx = head++;
        const st = states[idx];
        const lm = moveIdx[idx];

        for (let mi = 0; mi < 12; mi++) {
          if (isGearRedundant(mi, lm)) continue;
          const mvObj = ALL_GEAR_MOVES[mi];
          const nx = applyGearMove(st, mvObj);
          const k = fullGearKey(nx);
          if (visited.has(k)) continue;

          const nIdx = states.length;
          visited.add(k);
          states.push(nx);
          parents.push(idx);
          moveIdx.push(mi);

          if (revTable.has(k)) {
            const path: GearMove[] = [];
            let p = nIdx;
            while (p > 0) {
              path.push(ALL_GEAR_MOVES[moveIdx[p]]);
              p = parents[p];
            }
            path.reverse();
            fwdMoves = path;
            meetState = nx;
            meetKey = k;
            break outer;
          }

          if (visited.size > 35000) break outer;
        }
      }
    }
  }

  if (meetState && meetKey) {
    const revMoves: GearMove[] = [];
    let cursorState = meetState;
    let cursorKey = meetKey;
    while (cursorKey !== SOLVED_GEAR_KEY) {
      const packed = revTable.get(cursorKey)!;
      const mi = packed & 15;
      const stepMv = ALL_GEAR_MOVES[mi];
      revMoves.push(stepMv);
      cursorState = applyGearMove(cursorState, stepMv);
      cursorKey = fullGearKey(cursorState);
    }

    const optimized = optimizeGearMoves([...fwdMoves, ...revMoves]);
    const verified = isGearSolved(applyGearMoves(cur, optimized));
    if (verified) {
      return {
        moves: optimized,
        stages: [
          { name: 'Coupled Gear Bidirectional Search', moveCount: fwdMoves.length },
          { name: 'Gear Tooth Phase Lock', moveCount: revMoves.length },
        ],
        verified: true,
        ms: Math.max(0.1, performance.now() - t0),
      };
    }
  }

  // Fallback for deeper Gear Cube states: 4-stage macro solver + optimizer
  return solveGearCubeFallback(cur, t0);
}
