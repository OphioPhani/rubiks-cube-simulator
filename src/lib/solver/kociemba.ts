import type { Face, Move } from '../cubeState';
import { optimize3x3Moves } from '../solvers/optimizeMoves';
import type { CubieModel } from './cubieModel';
import {
  allMoves,
  applyMoveToModel,
  applyMovesToModel,
  cornerOrientationCoord,
  createSolvedCubieModel,
  edgeOrientationCoord,
  isModelSolved,
  phase2Moves,
  udSliceCoord,
} from './cubieModel';
import { epPrune } from './pruningTables';

export interface SolveResult {
  moves: Move[];
  notation: string;
  phase1Moves: number;
  phase2MovesCount: number;
  verified: boolean;
  ms: number;
}

export const ALL_KOCIEMBA_MOVES: Move[] = allMoves();
export const P2_KOCIEMBA_MOVES: Move[] = phase2Moves();
const NUM_ALL_MOVES = ALL_KOCIEMBA_MOVES.length; // 18
const NUM_P2_MOVES = P2_KOCIEMBA_MOVES.length; // 10

const FACE_ORDER: Record<Face, number> = {
  U: 0,
  D: 1,
  F: 2,
  B: 3,
  R: 4,
  L: 5,
};

export const ALL_MOVE_FACE_IDX = ALL_KOCIEMBA_MOVES.map((m) => FACE_ORDER[m.face]);
export const ALL_MOVE_TURN = ALL_KOCIEMBA_MOVES.map((m) => m.turn);
export const P2_MOVE_FACE_IDX = P2_KOCIEMBA_MOVES.map((m) => FACE_ORDER[m.face]);
export const P2_MOVE_TURN = P2_KOCIEMBA_MOVES.map((m) => m.turn);
export const P2_TO_ALL_IDX = P2_KOCIEMBA_MOVES.map((m) =>
  ALL_KOCIEMBA_MOVES.findIndex((x) => x.face === m.face && x.turn === m.turn)
);
export const SOLVED_UD_SLICE = udSliceCoord(createSolvedCubieModel()); // 494

const INFINITY = 1e9;
const DIVS_8 = [5040, 720, 120, 24, 6, 2, 1, 1] as const;
const DIVS_4 = [6, 2, 1, 1] as const;

export interface FastKociembaTables {
  coMove: Int32Array;
  eoMove: Int32Array;
  udMove: Int32Array;
  eoUdPrune: Uint8Array;
  coUdPrune: Uint8Array;
  cpMove: Uint16Array;
  ep8Move: Uint16Array;
  udPermMove: Uint8Array;
  cpUdPrune: Uint8Array;
  epPrune: Int32Array;
  allCpPerm: number[][];
  allEpPerm: number[][];
}

let cachedTables: FastKociembaTables | null = null;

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
    newEp[p] = chosen.has(p) ? udEdgeIds[udIdx++] : otherEdgeIds[otherIdx++];
  }
  model.ep = newEp;
  return model;
}

export function rank8Perm(arr: readonly number[]): number {
  let rank = 0;
  let usedMask = 0;
  for (let i = 0; i < 8; i++) {
    const v = arr[i];
    let smaller = 0;
    for (let j = 0; j < v; j++) {
      if ((usedMask & (1 << j)) === 0) smaller++;
    }
    rank = rank * (8 - i) + smaller;
    usedMask |= 1 << v;
  }
  return rank;
}

export function unrank8Perm(rank: number): number[] {
  const avail = [0, 1, 2, 3, 4, 5, 6, 7];
  const out = new Array<number>(8);
  let r = rank;
  for (let i = 0; i < 8; i++) {
    const idx = (r / DIVS_8[i]) | 0;
    r %= DIVS_8[i];
    out[i] = avail.splice(idx, 1)[0];
  }
  return out;
}

export function rank4Perm(a: number, b: number, c: number, d: number): number {
  const arr = [a, b, c, d];
  let rank = 0;
  let usedMask = 0;
  for (let i = 0; i < 4; i++) {
    const v = arr[i];
    let smaller = 0;
    for (let j = 0; j < v; j++) {
      if ((usedMask & (1 << j)) === 0) smaller++;
    }
    rank = rank * (4 - i) + smaller;
    usedMask |= 1 << v;
  }
  return rank;
}

function unrank4Perm(rank: number): [number, number, number, number] {
  const avail = [0, 1, 2, 3];
  const out = [0, 0, 0, 0];
  let r = rank;
  for (let i = 0; i < 4; i++) {
    const idx = (r / DIVS_4[i]) | 0;
    r %= DIVS_4[i];
    out[i] = avail.splice(idx, 1)[0];
  }
  return out as [number, number, number, number];
}

function buildPhase12DPrune(
  sizeA: number,
  moveA: Int32Array,
  udMove: Int32Array
): Uint8Array {
  const size = sizeA * 495;
  const dist = new Uint8Array(size).fill(255);
  const q = new Int32Array(size);
  let head = 0;
  let tail = 0;
  dist[SOLVED_UD_SLICE] = 0;
  q[tail++] = SOLVED_UD_SLICE;

  while (head < tail) {
    const idx = q[head++];
    const a = (idx / 495) | 0;
    const u = idx - a * 495;
    const d = dist[idx] + 1;
    const aBase = a * NUM_ALL_MOVES;
    const uBase = u * NUM_ALL_MOVES;

    for (let mi = 0; mi < NUM_ALL_MOVES; mi++) {
      const nidx = moveA[aBase + mi] * 495 + udMove[uBase + mi];
      if (dist[nidx] === 255) {
        dist[nidx] = d;
        q[tail++] = nidx;
      }
    }
  }
  return dist;
}

export function getFastKociembaTables(): FastKociembaTables {
  if (cachedTables) return cachedTables;

  const coMove = new Int32Array(2187 * NUM_ALL_MOVES);
  for (let c = 0; c < 2187; c++) {
    const m = decodeCornerOrientation(c);
    const base = c * NUM_ALL_MOVES;
    for (let mi = 0; mi < NUM_ALL_MOVES; mi++) {
      coMove[base + mi] = cornerOrientationCoord(
        applyMoveToModel(m, ALL_KOCIEMBA_MOVES[mi])
      );
    }
  }

  const eoMove = new Int32Array(2048 * NUM_ALL_MOVES);
  for (let c = 0; c < 2048; c++) {
    const m = decodeEdgeOrientation(c);
    const base = c * NUM_ALL_MOVES;
    for (let mi = 0; mi < NUM_ALL_MOVES; mi++) {
      eoMove[base + mi] = edgeOrientationCoord(
        applyMoveToModel(m, ALL_KOCIEMBA_MOVES[mi])
      );
    }
  }

  const udMove = new Int32Array(495 * NUM_ALL_MOVES);
  for (let c = 0; c < 495; c++) {
    const m = decodeUdSlice(c);
    const base = c * NUM_ALL_MOVES;
    for (let mi = 0; mi < NUM_ALL_MOVES; mi++) {
      udMove[base + mi] = udSliceCoord(applyMoveToModel(m, ALL_KOCIEMBA_MOVES[mi]));
    }
  }

  const eoUdPrune = buildPhase12DPrune(2048, eoMove, udMove);
  const coUdPrune = buildPhase12DPrune(2187, coMove, udMove);

  const solved = createSolvedCubieModel();
  const allCpPerm = ALL_KOCIEMBA_MOVES.map(
    (mv) => applyMoveToModel(solved, mv).cp
  );
  const allEpPerm = ALL_KOCIEMBA_MOVES.map(
    (mv) => applyMoveToModel(solved, mv).ep
  );
  const p2CpPerm = P2_KOCIEMBA_MOVES.map(
    (mv) => applyMoveToModel(solved, mv).cp
  );
  const p2EpPerm = P2_KOCIEMBA_MOVES.map(
    (mv) => applyMoveToModel(solved, mv).ep
  );

  const cpMove = new Uint16Array(40320 * NUM_P2_MOVES);
  const ep8Move = new Uint16Array(40320 * NUM_P2_MOVES);
  const tmpC = new Array<number>(8);
  const tmpE = new Array<number>(8);
  for (let r = 0; r < 40320; r++) {
    const perm = unrank8Perm(r);
    const base = r * NUM_P2_MOVES;
    for (let mi = 0; mi < NUM_P2_MOVES; mi++) {
      const cP = p2CpPerm[mi];
      const eP = p2EpPerm[mi];
      for (let q = 0; q < 8; q++) {
        tmpC[q] = perm[cP[q]];
        tmpE[q] = perm[eP[q]];
      }
      cpMove[base + mi] = rank8Perm(tmpC);
      ep8Move[base + mi] = rank8Perm(tmpE);
    }
  }

  const udPermMove = new Uint8Array(24 * NUM_P2_MOVES);
  for (let r = 0; r < 24; r++) {
    const perm = unrank4Perm(r);
    const base = r * NUM_P2_MOVES;
    for (let mi = 0; mi < NUM_P2_MOVES; mi++) {
      const eP = p2EpPerm[mi];
      udPermMove[base + mi] = rank4Perm(
        perm[eP[8] - 8],
        perm[eP[9] - 8],
        perm[eP[10] - 8],
        perm[eP[11] - 8]
      );
    }
  }

  const cpUdPrune = new Uint8Array(40320 * 24).fill(255);
  {
    const q = new Int32Array(40320 * 24);
    let head = 0;
    let tail = 0;
    cpUdPrune[0] = 0;
    q[tail++] = 0;

    while (head < tail) {
      const idx = q[head++];
      const cp = (idx / 24) | 0;
      const u = idx - cp * 24;
      const d = cpUdPrune[idx] + 1;
      const cpBase = cp * NUM_P2_MOVES;
      const uBase = u * NUM_P2_MOVES;

      for (let mi = 0; mi < NUM_P2_MOVES; mi++) {
        const nidx = cpMove[cpBase + mi] * 24 + udPermMove[uBase + mi];
        if (cpUdPrune[nidx] === 255) {
          cpUdPrune[nidx] = d;
          q[tail++] = nidx;
        }
      }
    }
  }

  cachedTables = {
    coMove,
    eoMove,
    udMove,
    eoUdPrune,
    coUdPrune,
    cpMove,
    ep8Move,
    udPermMove,
    cpUdPrune,
    epPrune,
    allCpPerm,
    allEpPerm,
  };
  return cachedTables;
}

export function isRedundantFace(faceIdx: number, lastFaceIdx: number): boolean {
  if (lastFaceIdx < 0) return false;
  if (faceIdx === lastFaceIdx) return true;
  // Canonical ordering for commuting opposite faces: U before D, F before B, R before L
  return lastFaceIdx === faceIdx + 1 && faceIdx % 2 === 0;
}

function solveFastPhase2(
  cpArr: readonly number[],
  epArr: readonly number[],
  maxDepth: number,
  lastFaceIdx: number,
  tables: FastKociembaTables,
  nodeBudget = INFINITY
): number[] | null {
  const cp0 = rank8Perm(cpArr);
  const ep80 = rank8Perm(epArr);
  const u0 = rank4Perm(epArr[8] - 8, epArr[9] - 8, epArr[10] - 8, epArr[11] - 8);
  const h0 = Math.max(
    tables.cpUdPrune[cp0 * 24 + u0],
    tables.epPrune[u0 * 40320 + ep80]
  );
  if (h0 > maxDepth) return null;
  if (cp0 === 0 && ep80 === 0 && u0 === 0) return [];

  const path: number[] = [];
  let nodes = 0;

  function dfs(
    cp: number,
    ep8: number,
    u: number,
    g: number,
    bound: number,
    lf: number
  ): number {
    if (++nodes > nodeBudget) return INFINITY;
    const h = Math.max(
      tables.cpUdPrune[cp * 24 + u],
      tables.epPrune[u * 40320 + ep8]
    );
    const f = g + h;
    if (f > bound) return f;
    if (cp === 0 && ep8 === 0 && u === 0) return -1;

    let minNext = INFINITY;
    const cpBase = cp * NUM_P2_MOVES;
    const epBase = ep8 * NUM_P2_MOVES;
    const uBase = u * NUM_P2_MOVES;

    for (let mi = 0; mi < NUM_P2_MOVES; mi++) {
      const fi = P2_MOVE_FACE_IDX[mi];
      if (isRedundantFace(fi, lf)) continue;
      path.push(mi);
      const res = dfs(
        tables.cpMove[cpBase + mi],
        tables.ep8Move[epBase + mi],
        tables.udPermMove[uBase + mi],
        g + 1,
        bound,
        fi
      );
      if (res === -1) return -1;
      if (res < minNext) minNext = res;
      path.pop();
      if (nodes > nodeBudget) return INFINITY;
    }

    return minNext;
  }

  let bound = h0;
  while (bound <= maxDepth) {
    path.length = 0;
    const res = dfs(cp0, ep80, u0, 0, bound, lastFaceIdx);
    if (res === -1) return [...path];
    if (res >= INFINITY) return null;
    bound = res;
  }
  return null;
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

  const tables = getFastKociembaTables();
  const co0 = cornerOrientationCoord(model);
  const eo0 = edgeOrientationCoord(model);
  const ud0 = udSliceCoord(model);

  const cpStack: number[][] = Array.from({ length: 16 }, () => new Array<number>(8));
  const epStack: number[][] = Array.from({ length: 16 }, () => new Array<number>(12));
  for (let i = 0; i < 8; i++) cpStack[0][i] = model.cp[i];
  for (let i = 0; i < 12; i++) epStack[0][i] = model.ep[i];

  let bestP1Len = 0;
  let bestP2Len = 0;
  let bestMoves: Move[] | null = null;
  let bestLen = 99;
  const p1Path: number[] = [];

  const minDepth = Math.max(
    tables.eoUdPrune[eo0 * 495 + ud0],
    tables.coUdPrune[co0 * 495 + ud0]
  );

  const TARGET_OPTIMAL_LEN = 19;
  const TIME_BUDGET_MS = 45;

  function dfsPhase1(
    co: number,
    eo: number,
    ud: number,
    g: number,
    bound: number,
    lf: number
  ): boolean {
    if (g === bound) {
      if (co === 0 && eo === 0 && ud === SOLVED_UD_SLICE) {
        const maxP2 = Math.min(bestMoves ? bestLen - 1 - g : 18, 18);
        const p2 = solveFastPhase2(
          cpStack[g],
          epStack[g],
          maxP2,
          lf,
          tables,
          bestMoves ? 25000 : INFINITY
        );
        if (p2 !== null) {
          const raw: Move[] = [
            ...p1Path.map((i) => ALL_KOCIEMBA_MOVES[i]),
            ...p2.map((i) => P2_KOCIEMBA_MOVES[i]),
          ];
          const opt = optimize3x3Moves(raw);
          if (opt.length < bestLen) {
            bestMoves = opt;
            bestLen = opt.length;
            bestP1Len = p1Path.length;
            bestP2Len = p2.length;
          }
          if (bestLen <= TARGET_OPTIMAL_LEN) return true;
        }
        if (bestMoves && performance.now() - startTime >= TIME_BUDGET_MS) {
          return true;
        }
      }
      return false;
    }

    const curCp = cpStack[g];
    const nxtCp = cpStack[g + 1];
    const curEp = epStack[g];
    const nxtEp = epStack[g + 1];
    const coBase = co * NUM_ALL_MOVES;
    const eoBase = eo * NUM_ALL_MOVES;
    const udBase = ud * NUM_ALL_MOVES;

    for (let mi = 0; mi < NUM_ALL_MOVES; mi++) {
      const fi = ALL_MOVE_FACE_IDX[mi];
      if (isRedundantFace(fi, lf)) continue;

      const nco = tables.coMove[coBase + mi];
      const neo = tables.eoMove[eoBase + mi];
      const nud = tables.udMove[udBase + mi];
      const nh = Math.max(
        tables.eoUdPrune[neo * 495 + nud],
        tables.coUdPrune[nco * 495 + nud]
      );
      if (g + 1 + nh > bound) continue;

      const cP = tables.allCpPerm[mi];
      const eP = tables.allEpPerm[mi];
      for (let q = 0; q < 8; q++) nxtCp[q] = curCp[cP[q]];
      for (let q = 0; q < 12; q++) nxtEp[q] = curEp[eP[q]];

      p1Path.push(mi);
      const stop = dfsPhase1(nco, neo, nud, g + 1, bound, fi);
      p1Path.pop();
      if (stop) return true;
    }
    return false;
  }

  for (let depth = minDepth; depth <= 12; depth++) {
    if (bestMoves && depth >= bestLen) break;
    if (bestMoves && performance.now() - startTime >= TIME_BUDGET_MS) break;
    p1Path.length = 0;
    if (dfsPhase1(co0, eo0, ud0, 0, depth, -1)) break;
  }

  if (!bestMoves) {
    return null;
  }

  const finalModel = applyMovesToModel(model, bestMoves);
  if (!isModelSolved(finalModel)) {
    return null;
  }

  const endTime = performance.now();
  return {
    moves: bestMoves,
    notation: (bestMoves as Move[])
      .map((m) => {
        const t = m.turn === 2 ? '2' : m.turn === 3 ? "'" : '';
        return `${m.face}${t}`;
      })
      .join(' '),
    phase1Moves: bestP1Len,
    phase2MovesCount: bestP2Len,
    verified: false,
    ms: endTime - startTime,
  };
}
