import type { Face, Move } from '../cubeState';
import { composeMoves } from '../cubeMoves';
import type { CubieModel } from './cubieModel';
import {
  allMoves,
  applyMoveToModel,
  applyMovesToModel,
  cornerOrientationCoord,
  cornerPermutationCoord,
  createSolvedCubieModel,
  edgeOrientationCoord,
  edgePermutationCoord,
  isModelSolved,
  phase2Moves,
  udSliceCoord,
} from './cubieModel';
import { coPrune, cpPrune, eoPrune, epPrune, udPrune } from './pruningTables';

export interface SolveResult {
  moves: Move[];
  notation: string;
  phase1Moves: number;
  phase2MovesCount: number;
  verified: boolean;
  ms: number;
}

const ALL_MOVES: Move[] = allMoves();
const P2_MOVES: Move[] = phase2Moves();
const NUM_ALL_MOVES = ALL_MOVES.length; // 18
const NUM_P2_MOVES = P2_MOVES.length; // 10

const FACE_ORDER: Record<Face, number> = {
  U: 0,
  D: 1,
  F: 2,
  B: 3,
  R: 4,
  L: 5,
};

const ALL_MOVE_FACE_IDX = ALL_MOVES.map((m) => FACE_ORDER[m.face]);
const P2_MOVE_FACE_IDX = P2_MOVES.map((m) => FACE_ORDER[m.face]);
const SOLVED_UD_SLICE = udSliceCoord(createSolvedCubieModel()); // 494

const INFINITY = 1e9;

interface SolverTables {
  coMove: Int32Array;
  eoMove: Int32Array;
  udMove: Int32Array;
  p2CornerPerm: number[][];
  p2EdgePerm: number[][];
}

let cachedTables: SolverTables | null = null;

function nCr(n: number, r: number): number {
  if (r < 0 || r > n) return 0;
  if (r === 0 || r === n) return 1;
  const k = Math.min(r, n - r);
  let res = 1;
  for (let i = 1; i <= k; i++) {
    res = (res * (n - i + 1)) / i;
  }
  return res;
}

function combinatorialUnrank(rank: number, n: number, k: number): number[] {
  const chosen: number[] = [];
  let remaining = rank;
  for (let i = 0; i < k; i++) {
    const start = i === 0 ? 0 : chosen[i - 1] + 1;
    for (let p = start; p < n; p++) {
      const c = nCr(n - p - 1, k - i - 1);
      if (remaining < c) {
        chosen.push(p);
        break;
      }
      remaining -= c;
    }
  }
  return chosen;
}

function decodeCornerOrientation(coord: number): CubieModel {
  const model = createSolvedCubieModel();
  let v = coord;
  let sum = 0;
  for (let i = 6; i >= 0; i--) {
    model.co[i] = v % 3;
    sum += model.co[i];
    v = Math.floor(v / 3);
  }
  model.co[7] = (3 - (sum % 3)) % 3;
  return model;
}

function decodeEdgeOrientation(coord: number): CubieModel {
  const model = createSolvedCubieModel();
  let v = coord;
  let sum = 0;
  for (let i = 10; i >= 0; i--) {
    model.eo[i] = v % 2;
    sum += model.eo[i];
    v = Math.floor(v / 2);
  }
  model.eo[11] = sum % 2;
  return model;
}

function decodeUdSlice(coord: number): CubieModel {
  const model = createSolvedCubieModel();
  const udEdgeIds = [8, 9, 10, 11];
  const otherEdgeIds = [0, 1, 2, 3, 4, 5, 6, 7];
  const chosen = new Set(combinatorialUnrank(coord, 12, 4));
  const newEp = model.ep.slice();
  let udIdx = 0;
  let otherIdx = 0;
  for (let p = 0; p < 12; p++) {
    if (chosen.has(p)) {
      newEp[p] = udEdgeIds[udIdx++];
    } else {
      newEp[p] = otherEdgeIds[otherIdx++];
    }
  }
  model.ep = newEp;
  return model;
}

function getTables(): SolverTables {
  if (cachedTables) return cachedTables;

  const coMove = new Int32Array(2187 * NUM_ALL_MOVES);
  for (let c = 0; c < 2187; c++) {
    const m = decodeCornerOrientation(c);
    const base = c * NUM_ALL_MOVES;
    for (let mi = 0; mi < NUM_ALL_MOVES; mi++) {
      coMove[base + mi] = cornerOrientationCoord(applyMoveToModel(m, ALL_MOVES[mi]));
    }
  }

  const eoMove = new Int32Array(2048 * NUM_ALL_MOVES);
  for (let c = 0; c < 2048; c++) {
    const m = decodeEdgeOrientation(c);
    const base = c * NUM_ALL_MOVES;
    for (let mi = 0; mi < NUM_ALL_MOVES; mi++) {
      eoMove[base + mi] = edgeOrientationCoord(applyMoveToModel(m, ALL_MOVES[mi]));
    }
  }

  const udMove = new Int32Array(495 * NUM_ALL_MOVES);
  for (let c = 0; c < 495; c++) {
    const m = decodeUdSlice(c);
    const base = c * NUM_ALL_MOVES;
    for (let mi = 0; mi < NUM_ALL_MOVES; mi++) {
      udMove[base + mi] = udSliceCoord(applyMoveToModel(m, ALL_MOVES[mi]));
    }
  }

  const solved = createSolvedCubieModel();
  const p2CornerPerm: number[][] = [];
  const p2EdgePerm: number[][] = [];
  for (let mi = 0; mi < NUM_P2_MOVES; mi++) {
    const after = applyMoveToModel(solved, P2_MOVES[mi]);
    p2CornerPerm.push(after.cp);
    p2EdgePerm.push(after.ep);
  }

  cachedTables = { coMove, eoMove, udMove, p2CornerPerm, p2EdgePerm };
  return cachedTables;
}

function isRedundantFace(faceIdx: number, lastFaceIdx: number): boolean {
  if (lastFaceIdx < 0) return false;
  if (faceIdx === lastFaceIdx) return true;
  // Canonical ordering for commuting opposite faces: U before D, F before B, R before L
  return lastFaceIdx === faceIdx + 1 && faceIdx % 2 === 0;
}

function phase1Search(
  co: number,
  eo: number,
  ud: number,
  g: number,
  bound: number,
  lastFaceIdx: number,
  path: number[],
  tables: SolverTables
): number {
  const h = Math.max(coPrune[co], eoPrune[eo], udPrune[ud]);
  const f = g + h;
  if (f > bound) return f;
  if (co === 0 && eo === 0 && ud === SOLVED_UD_SLICE) {
    return -1; // Found
  }

  let minNext = INFINITY;
  const coBase = co * NUM_ALL_MOVES;
  const eoBase = eo * NUM_ALL_MOVES;
  const udBase = ud * NUM_ALL_MOVES;

  for (let mi = 0; mi < NUM_ALL_MOVES; mi++) {
    const faceIdx = ALL_MOVE_FACE_IDX[mi];
    if (isRedundantFace(faceIdx, lastFaceIdx)) continue;

    path.push(mi);
    const res = phase1Search(
      tables.coMove[coBase + mi],
      tables.eoMove[eoBase + mi],
      tables.udMove[udBase + mi],
      g + 1,
      bound,
      faceIdx,
      path,
      tables
    );
    if (res === -1) return -1;
    if (res < minNext) minNext = res;
    path.pop();
  }

  return minNext;
}

function solvePhase1(model: CubieModel, tables: SolverTables): Move[] | null {
  const co = cornerOrientationCoord(model);
  const eo = edgeOrientationCoord(model);
  const ud = udSliceCoord(model);

  if (co === 0 && eo === 0 && ud === SOLVED_UD_SLICE) {
    return [];
  }

  const maxDepth = 12;
  let bound = Math.max(coPrune[co], eoPrune[eo], udPrune[ud]);
  const path: number[] = [];

  while (bound <= maxDepth) {
    path.length = 0;
    const res = phase1Search(co, eo, ud, 0, bound, -1, path, tables);
    if (res === -1) {
      return path.map((mi) => ALL_MOVES[mi]);
    }
    if (res >= INFINITY) return null;
    bound = res;
  }
  return null;
}

function rankCornerPerm(cp: number[]): number {
  let rank = 0;
  let usedMask = 0;
  for (let i = 0; i < 8; i++) {
    const v = cp[i];
    let smaller = 0;
    for (let j = 0; j < v; j++) {
      if ((usedMask & (1 << j)) === 0) smaller++;
    }
    rank = rank * (8 - i) + smaller;
    usedMask |= 1 << v;
  }
  return rank;
}

function rankPhase2EdgePerm(ep: number[]): number {
  let udRank = 0;
  let udMask = 0;
  for (let i = 8; i < 12; i++) {
    const v = ep[i] - 8;
    let smaller = 0;
    for (let j = 0; j < v; j++) {
      if ((udMask & (1 << j)) === 0) smaller++;
    }
    udRank = udRank * (12 - i) + smaller;
    udMask |= 1 << v;
  }

  let otherRank = 0;
  let otherMask = 0;
  for (let i = 0; i < 8; i++) {
    const v = ep[i];
    let smaller = 0;
    for (let j = 0; j < v; j++) {
      if ((otherMask & (1 << j)) === 0) smaller++;
    }
    otherRank = otherRank * (8 - i) + smaller;
    otherMask |= 1 << v;
  }

  return udRank * 40320 + otherRank;
}

function phase2Search(
  cp: number[],
  ep: number[],
  g: number,
  bound: number,
  lastFaceIdx: number,
  path: number[],
  tables: SolverTables
): number {
  const cpRank = rankCornerPerm(cp);
  const epRank = rankPhase2EdgePerm(ep);
  const h = Math.max(cpPrune[cpRank], epPrune[epRank]);
  const f = g + h;
  if (f > bound) return f;
  if (cpRank === 0 && epRank === 0) {
    return -1; // Found
  }

  let minNext = INFINITY;
  const nextCp = new Array<number>(8);
  const nextEp = new Array<number>(12);

  for (let mi = 0; mi < NUM_P2_MOVES; mi++) {
    const faceIdx = P2_MOVE_FACE_IDX[mi];
    if (isRedundantFace(faceIdx, lastFaceIdx)) continue;

    const cPerm = tables.p2CornerPerm[mi];
    const ePerm = tables.p2EdgePerm[mi];
    for (let q = 0; q < 8; q++) nextCp[q] = cp[cPerm[q]];
    for (let q = 0; q < 12; q++) nextEp[q] = ep[ePerm[q]];

    path.push(mi);
    const res = phase2Search(
      nextCp,
      nextEp,
      g + 1,
      bound,
      faceIdx,
      path,
      tables
    );
    if (res === -1) return -1;
    if (res < minNext) minNext = res;
    path.pop();
  }

  return minNext;
}

function solvePhase2(model: CubieModel, tables: SolverTables): Move[] | null {
  if (isModelSolved(model)) {
    return [];
  }

  const cpRank = cornerPermutationCoord(model);
  const epRank = edgePermutationCoord(model);
  const maxDepth = 18;
  let bound = Math.max(cpPrune[cpRank], epPrune[epRank]);
  const path: number[] = [];

  while (bound <= maxDepth) {
    path.length = 0;
    const res = phase2Search(model.cp, model.ep, 0, bound, -1, path, tables);
    if (res === -1) {
      return path.map((mi) => P2_MOVES[mi]);
    }
    if (res >= INFINITY) return null;
    bound = res;
  }
  return null;
}

function simplifyMoveSequence(moves: Move[]): Move[] {
  const simplified: Move[] = [];
  for (const move of moves) {
    const prev = simplified[simplified.length - 1];
    if (prev && prev.face === move.face) {
      simplified.pop();
      const combined = composeMoves(prev, move);
      if (combined) {
        simplified.push(combined);
      }
    } else {
      simplified.push(move);
    }
  }
  return simplified;
}

export function solveKociemba(model: CubieModel): SolveResult | null {
  const startTime = performance.now();
  if (isModelSolved(model)) {
    return {
      moves: [],
      notation: '',
      phase1Moves: 0,
      phase2MovesCount: 0,
      verified: false,
      ms: 0,
    };
  }

  const tables = getTables();

  const p1Moves = solvePhase1(model, tables);
  if (!p1Moves) return null;

  const p1Model = applyMovesToModel(model, p1Moves);
  if (
    cornerOrientationCoord(p1Model) !== 0 ||
    edgeOrientationCoord(p1Model) !== 0 ||
    udSliceCoord(p1Model) !== SOLVED_UD_SLICE
  ) {
    return null;
  }

  const p2Moves = solvePhase2(p1Model, tables);
  if (!p2Moves) return null;

  const allMovesSeq = simplifyMoveSequence([...p1Moves, ...p2Moves]);

  const finalModel = applyMovesToModel(model, allMovesSeq);
  if (!isModelSolved(finalModel)) {
    return null;
  }

  const endTime = performance.now();
  return {
    moves: allMovesSeq,
    notation: allMovesSeq
      .map((m) => {
        const t = m.turn === 2 ? '2' : m.turn === 3 ? "'" : '';
        return `${m.face}${t}`;
      })
      .join(' '),
    phase1Moves: p1Moves.length,
    phase2MovesCount: p2Moves.length,
    verified: false,
    ms: endTime - startTime,
  };
}
