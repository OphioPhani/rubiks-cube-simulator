import {
  applyTwistyMoves,
  cloneTwistyPieces,
  isTwistySolved,
} from '../puzzles/genericEngine';
import { RUBIK_5X5_DEFINITION } from '../puzzles/rubik5x5';
import type { TwistyMove, TwistyPieceState } from '../puzzles/types';
import { validateCubeState } from '../solver/cubeValidator';
import { cubieStateToModel } from '../solver/cubieModel';
import { solveKociemba } from '../solver/kociemba';
import {
  applyFastMove,
  applyFastMoveSeq,
  boardFromTwistyPieces,
  composePerms,
  countPairedEdgesFast,
  getNxNFastModel,
  getPairedEdgeMask,
  type NxNFastModel,
} from './nxnFastCore';
import {
  extractReduced3x3Cubies,
  findL2EOuterSetup,
  generateAllRotatedAlgorithms,
  inspectCentersByFace,
  inspectEdgesBySlot,
  map3x3MovesToTwisty,
  solveNxNCenterOrbit,
} from './nxnReduction';
import { optimizeTwistyMoves } from './optimizeMoves';
import type { SolverStageResult, StateSolveResult } from './types';

const DEF = RUBIK_5X5_DEFINITION;
const SPACING = 0.54;
const MAX_COORD = 2;

const AXIS_CAP_FACES: readonly [number, number][] = [
  [0, 1], // U, D
  [4, 5], // R, L
  [2, 3], // F, B
];

const L2C_BASE_ALGS_5X5: readonly string[] = [
  "2R U 2L' U' 2R' U 2L U'",
  "2R U' 2L' U 2R' U' 2L U",
  "2R U M' U' 2R' U M U'",
  "2R U' M' U 2R' U' M U",
  "M U 2R' U' M' U 2R U'",
  "M U' 2R' U M' U' 2R U",
  "2R U 2R' U 2R U2 2R'",
  "2R U' 2R' U' 2R U2 2R'",
  "M U M' U M U2 M'",
  "Rw U Rw' U Rw U2 Rw'",
  "2U B 2D' B' 2U' B 2D B'",
  "2U B' 2D' B 2U' B' 2D B",
  "2U B E' B' 2U' B E B'",
  "2U B' E' B 2U' B' E B",
  "2U B2 2D' B2 2U' B2 2D B2",
  "2U B2 E' B2 2U' B2 E B2",
];

const EXTRA_EDGE_ALGS_5X5: readonly string[] = [
  "2U R U R' F R' F' R 2U'",
  "2U' L' U' L F' L F L' 2U",
  "2D R U R' F R' F' R 2D'",
  "Uw' R U R' F R' F' R Uw",
  "2U R F' U R' F 2U'",
  "2U' L' F U' L F' 2U",
  "2U2 R2 F2 2U2 F2 R2 2U2",
  "2R U R U' 2R' F' U F U' 2R U' R' U 2R'",
  "2R2 B2 U2 2L U2 2R' U2 2R U2 F2 2R F2 2L' B2 2R2",
];

const PLUS_CENTER_COMM_STRS: readonly string[] = [
  "M' U M U'",
  "M U M' U'",
  "M U2 M' U2",
  "2U R 2U' R'",
];

const X_CENTER_COMM_STRS: readonly string[] = [
  "2R U 2L' U' 2R' U 2L U'",
  "2R U' 2L' U 2R' U' 2L U",
  "2R U 2R' U'",
  "2R U2 2R' U2",
];

interface CenterMacro5 {
  moves: number[];
  perm: Uint8Array;
}

interface EdgeMacro5 {
  moves: number[];
  perm: Uint8Array;
  touchedMask: number;
}

interface Fast5x5Tables {
  model: NxNFastModel;
  moveIdToIdx: Map<string, number>;
  outerIndices: number[];
  middleIndices: number[];
  singleSlices: number[];
  outerByAxis: number[][];
  l2cComms: CenterMacro5[];
  edgeMacros: EdgeMacro5[];
  shortEdgeMacros: EdgeMacro5[];
  oneSetups: number[][];
  twoSetups: number[][];
}

let cachedTables: Fast5x5Tables | null = null;

function getFast5x5Tables(): Fast5x5Tables {
  if (cachedTables) return cachedTables;

  const model = getNxNFastModel(DEF, SPACING, MAX_COORD);
  const moveIdToIdx = new Map<string, number>(model.moveIds.map((id, i) => [id, i]));

  const outerFaces = ['U', 'D', 'R', 'L', 'F', 'B'] as const;
  const outerIndices: number[] = [];
  const outerByAxis: number[][] = [[], [], []];
  for (const f of outerFaces) {
    const ax = f === 'U' || f === 'D' ? 0 : f === 'R' || f === 'L' ? 1 : 2;
    for (const suf of ['', "'", '2']) {
      const idx = moveIdToIdx.get(`${f}${suf}`)!;
      outerIndices.push(idx);
      outerByAxis[ax].push(idx);
    }
  }

  const middleIndices = ['M', 'E', 'S'].flatMap((p) =>
    ['', "'", '2'].map((s) => moveIdToIdx.get(`${p}${s}`)!)
  );
  const singleSlices = ['2U', '2D', '2R', '2L', '2F', '2B'].flatMap((p) =>
    ['', "'", '2'].map((s) => moveIdToIdx.get(`${p}${s}`)!)
  );

  const l2cComms: CenterMacro5[] = generateAllRotatedAlgorithms(DEF, L2C_BASE_ALGS_5X5).map((alg) => {
    const moves = alg.map((m) => moveIdToIdx.get(m.id)!);
    return { moves, perm: composePerms(model, moves) };
  });

  const edgeMacros: EdgeMacro5[] = [];
  const edgeSeen = new Set<string>();
  const tryAddEdgeMacro = (seq: number[]): void => {
    const perm = composePerms(model, seq);
    for (let i = 0; i < model.allCenterSlots.length; i++) {
      const cs = model.allCenterSlots[i];
      if (model.solvedBoard[perm[cs]] !== model.solvedBoard[cs]) return;
    }
    let touchedMask = 0;
    for (let e = 0; e < 12; e++) {
      const es = model.edgeSlots[e];
      if (es.slotsA.some((s) => perm[s] !== s) || es.slotsB.some((s) => perm[s] !== s)) {
        touchedMask |= 1 << e;
      }
    }
    if (touchedMask === 0) return;
    const key = model.edgeSlots
      .flatMap((e) => [...e.slotsA.map((s) => perm[s]), ...e.slotsB.map((s) => perm[s])])
      .join(',');
    if (edgeSeen.has(key)) return;
    edgeSeen.add(key);
    edgeMacros.push({ moves: seq, perm, touchedMask });
  };

  for (const s of singleSlices) {
    const sAx = model.moveAxis[s];
    const sInv = model.invMoveIdx[s];
    const capOuter = outerByAxis[sAx];
    const sideOuter = outerByAxis.filter((_, i) => i !== sAx).flat();
    for (const x of sideOuter) {
      const xInv = model.invMoveIdx[x];
      for (const y of capOuter) {
        tryAddEdgeMacro([s, x, y, xInv, sInv]);
      }
    }
  }

  for (const alg of generateAllRotatedAlgorithms(DEF, EXTRA_EDGE_ALGS_5X5)) {
    tryAddEdgeMacro(alg.map((m) => moveIdToIdx.get(m.id)!));
  }
  edgeMacros.sort((a, b) => a.moves.length - b.moves.length);
  const shortEdgeMacros = edgeMacros.filter((m) => m.moves.length <= 7);

  const oneSetups = outerIndices.map((m) => [m]);
  const twoSetups: number[][] = [];
  for (const m1 of outerIndices) {
    for (const m2 of outerIndices) {
      if (model.moveAxis[m1] !== model.moveAxis[m2]) {
        twoSetups.push([m1, m2]);
      }
    }
  }

  cachedTables = {
    model,
    moveIdToIdx,
    outerIndices,
    middleIndices,
    singleSlices,
    outerByAxis,
    l2cComms,
    edgeMacros,
    shortEdgeMacros,
    oneSetups,
    twoSetups,
  };
  return cachedTables;
}

const macroCache5 = new Map<string, CenterMacro5[]>();

function getMacros5(
  tables: Fast5x5Tables,
  lockedMask: number,
  includeTriggers: boolean,
  includeL2C: boolean
): CenterMacro5[] {
  const ck = `${lockedMask}:${includeTriggers ? 1 : 0}:${includeL2C ? 1 : 0}`;
  const cached = macroCache5.get(ck);
  if (cached) return cached;

  const { model, outerIndices, singleSlices, middleIndices, l2cComms } = tables;
  const locked: number[] = [...model.fixedCenterSlot];
  const unlocked: number[] = [];
  for (let f = 0; f < 6; f++) {
    if ((lockedMask & (1 << f)) !== 0) locked.push(...model.centerSlots[f]);
    else unlocked.push(...model.centerSlots[f]);
  }

  const res: CenterMacro5[] = [];
  const seen = new Set<string>();
  const tryAdd = (seq: number[], prePerm?: Uint8Array): void => {
    const perm = prePerm ?? composePerms(model, seq);
    for (let i = 0; i < locked.length; i++) {
      const s = locked[i];
      if (model.solvedBoard[perm[s]] !== model.solvedBoard[s]) return;
    }
    const eff = unlocked.map((s) => perm[s]);
    if (eff.every((v, i) => v === unlocked[i])) return;
    const key = eff.join(',');
    if (seen.has(key)) return;
    seen.add(key);
    res.push({ moves: seq, perm });
  };

  for (const m of outerIndices) tryAdd([m]);
  for (const m of singleSlices) tryAdd([m]);

  const trigSlices = includeTriggers ? [...singleSlices, ...middleIndices] : middleIndices;
  for (const s of trigSlices) {
    const sInv = model.invMoveIdx[s];
    const sAx = model.moveAxis[s];
    for (const x of outerIndices) {
      if (model.moveAxis[x] === sAx) continue;
      tryAdd([s, x, sInv]);
    }
  }

  if (includeL2C) {
    for (const c of l2cComms) tryAdd(c.moves, c.perm);
  }

  macroCache5.set(ck, res);
  return res;
}

function alignFixedCenters(
  tables: Fast5x5Tables,
  b0: Uint8Array
): { board: Uint8Array; moves: number[] } | null {
  const { model, middleIndices } = tables;
  const isGoal = (b: Uint8Array) => model.fixedCenterSlot.every((s, f) => b[s] === f);
  if (isGoal(b0)) return { board: b0, moves: [] };

  const key = (b: Uint8Array) => model.fixedCenterSlot.map((s) => b[s]).join('');
  const vis = new Set<string>([key(b0)]);
  const q: Array<{ board: Uint8Array; moves: number[] }> = [{ board: b0, moves: [] }];

  while (q.length > 0) {
    const cur = q.shift()!;
    for (const mi of middleIndices) {
      const nb = applyFastMove(cur.board, model.movePerms[mi]);
      const nm = [...cur.moves, mi];
      if (isGoal(nb)) return { board: nb, moves: nm };
      const k = key(nb);
      if (!vis.has(k)) {
        vis.add(k);
        q.push({ board: nb, moves: nm });
      }
    }
  }
  return null;
}

function countFaceBlocks5(
  model: NxNFastModel,
  b: Uint8Array,
  f: number,
  c: number
): { ok: number; bestMid: number; best2x3: number; fullBars: number } {
  let ok = 0;
  const slots = model.centerSlots[f];
  for (let i = 0; i < slots.length; i++) {
    if (b[slots[i]] === c) ok++;
  }
  const rBars = model.centerRowBars[f];
  const cBars = model.centerColBars[f];
  const r0 = (b[rBars[0][0]] === c ? 1 : 0) + (b[rBars[0][1]] === c ? 1 : 0) + (b[rBars[0][2]] === c ? 1 : 0);
  const r1 = (b[rBars[1][0]] === c ? 1 : 0) + (b[rBars[1][1]] === c ? 1 : 0) + (b[rBars[1][2]] === c ? 1 : 0);
  const r2 = (b[rBars[2][0]] === c ? 1 : 0) + (b[rBars[2][1]] === c ? 1 : 0) + (b[rBars[2][2]] === c ? 1 : 0);
  const c0 = (b[cBars[0][0]] === c ? 1 : 0) + (b[cBars[0][1]] === c ? 1 : 0) + (b[cBars[0][2]] === c ? 1 : 0);
  const c1 = (b[cBars[1][0]] === c ? 1 : 0) + (b[cBars[1][1]] === c ? 1 : 0) + (b[cBars[1][2]] === c ? 1 : 0);
  const c2 = (b[cBars[2][0]] === c ? 1 : 0) + (b[cBars[2][1]] === c ? 1 : 0) + (b[cBars[2][2]] === c ? 1 : 0);

  const bestMid = Math.max(r0, c0);
  const best2x3 = Math.max(r0 === 3 ? 3 + Math.max(r1, r2) : r0, c0 === 3 ? 3 + Math.max(c1, c2) : c0);
  const fullBars =
    (r0 === 3 ? 1 : 0) +
    (r1 === 3 ? 1 : 0) +
    (r2 === 3 ? 1 : 0) +
    (c0 === 3 ? 1 : 0) +
    (c1 === 3 ? 1 : 0) +
    (c2 === 3 ? 1 : 0);

  return { ok, bestMid, best2x3, fullBars };
}

function scoreExternalBars5(
  model: NxNFastModel,
  b: Uint8Array,
  unFaces: readonly number[],
  targetFace: number
): number {
  let pts = 0;
  for (let fi = 0; fi < unFaces.length; fi++) {
    const f = unFaces[fi];
    if (f === targetFace) continue;
    for (const bar of model.centerRowBars[f]) {
      const cnt =
        (b[bar[0]] === targetFace ? 1 : 0) +
        (b[bar[1]] === targetFace ? 1 : 0) +
        (b[bar[2]] === targetFace ? 1 : 0);
      if (cnt === 3) pts += 55;
      else if (cnt === 2 && b[bar[1]] === targetFace) pts += 22;
    }
    for (const bar of model.centerColBars[f]) {
      const cnt =
        (b[bar[0]] === targetFace ? 1 : 0) +
        (b[bar[1]] === targetFace ? 1 : 0) +
        (b[bar[2]] === targetFace ? 1 : 0);
      if (cnt === 3) pts += 55;
      else if (cnt === 2 && b[bar[1]] === targetFace) pts += 22;
    }
  }
  return pts;
}

function beamFace5(
  tables: Fast5x5Tables,
  b0: Uint8Array,
  targetFace: number,
  lockedMask: number,
  goalFn: (b: Uint8Array) => boolean,
  scoreFn: (b: Uint8Array, len: number) => number,
  maxDepth: number,
  beamWidth: number,
  includeTriggers: boolean,
  includeL2C: boolean
): { board: Uint8Array; moves: number[] } | null {
  if (goalFn(b0)) return { board: b0, moves: [] };
  const { model } = tables;
  const macros = getMacros5(tables, lockedMask, includeTriggers, includeL2C);
  const unSlots: number[] = [];
  for (let f = 0; f < 6; f++) {
    if ((lockedMask & (1 << f)) === 0) unSlots.push(...model.centerSlots[f]);
  }
  const h = (b: Uint8Array): string => {
    let s = '';
    for (let i = 0; i < unSlots.length; i++) {
      s += b[unSlots[i]] === targetFace ? '1' : '0';
    }
    return s;
  };

  const vis = new Set<string>([h(b0)]);
  let beam = [{ board: b0, moves: [] as number[], score: scoreFn(b0, 0) }];
  let bestGoal: { board: Uint8Array; moves: number[] } | null = null;
  const tmp = new Uint8Array(model.faceletCount);
  tmp.set(b0);

  for (let d = 0; d < maxDepth; d++) {
    const next = new Map<string, (typeof beam)[0]>();
    for (let bi = 0; bi < beam.length; bi++) {
      const node = beam[bi];
      const prevM = node.moves.length > 0 ? node.moves[node.moves.length - 1] : -1;
      for (let mi = 0; mi < macros.length; mi++) {
        const mac = macros[mi];
        if (
          mac.moves.length === 1 &&
          prevM >= 0 &&
          model.moveLayerGroup[mac.moves[0]] === model.moveLayerGroup[prevM]
        ) {
          continue;
        }
        const nmLen = node.moves.length + mac.moves.length;
        if (bestGoal && nmLen >= bestGoal.moves.length) continue;

        const perm = mac.perm;
        for (let i = 0; i < unSlots.length; i++) {
          const us = unSlots[i];
          tmp[us] = node.board[perm[us]];
        }

        if (goalFn(tmp)) {
          bestGoal = {
            board: applyFastMove(node.board, perm),
            moves: [...node.moves, ...mac.moves],
          };
          continue;
        }

        const k = h(tmp);
        if (vis.has(k)) continue;
        const sc = scoreFn(tmp, nmLen);
        const ex = next.get(k);
        if (!ex || sc > ex.score) {
          next.set(k, {
            board: applyFastMove(node.board, perm),
            moves: [...node.moves, ...mac.moves],
            score: sc,
          });
        }
      }
    }
    if (bestGoal) return bestGoal;
    if (next.size === 0) break;
    beam = Array.from(next.values())
      .sort((a, b) => b.score - a.score)
      .slice(0, beamWidth);
    for (const n of beam) vis.add(h(n.board));
  }
  return bestGoal;
}

function solveSingleFace5(
  tables: Fast5x5Tables,
  b0: Uint8Array,
  f: number,
  lockedMask: number
): { board: Uint8Array; moves: number[] } | null {
  const { model } = tables;
  const unFaces = [0, 1, 2, 3, 4, 5].filter((x) => (lockedMask & (1 << x)) === 0);
  const needTrig = lockedMask !== 0;

  const p0 = beamFace5(
    tables,
    b0,
    f,
    lockedMask,
    (b) => countFaceBlocks5(model, b, f, f).bestMid === 3,
    (b, len) => {
      const st = countFaceBlocks5(model, b, f, f);
      return st.bestMid * 150 + st.ok * 30 - len * 16;
    },
    5,
    40,
    needTrig,
    false
  );
  if (!p0) return null;

  const p1 = beamFace5(
    tables,
    p0.board,
    f,
    lockedMask,
    (b) => countFaceBlocks5(model, b, f, f).best2x3 >= 6,
    (b, len) => {
      const st = countFaceBlocks5(model, b, f, f);
      return (
        st.best2x3 * 130 +
        st.ok * 35 +
        st.fullBars * 45 +
        scoreExternalBars5(model, b, unFaces, f) -
        len * 16
      );
    },
    8,
    50,
    needTrig,
    false
  );
  if (!p1) return null;

  const scoreP2 = (b: Uint8Array, len: number): number => {
    const st = countFaceBlocks5(model, b, f, f);
    return (
      st.ok * 120 +
      st.best2x3 * 60 +
      st.fullBars * 50 +
      scoreExternalBars5(model, b, unFaces, f) -
      len * 16
    );
  };

  const p2 = beamFace5(
    tables,
    p1.board,
    f,
    lockedMask,
    (b) => countFaceBlocks5(model, b, f, f).ok === 9,
    scoreP2,
    9,
    50,
    true,
    false
  );
  if (!p2) return null;

  return { board: p2.board, moves: [...p0.moves, ...p1.moves, ...p2.moves] };
}

function solveL2C5(
  tables: Fast5x5Tables,
  b0: Uint8Array,
  f5: number,
  f6: number,
  locked4: number
): { board: Uint8Array; moves: number[] } | null {
  const { model, outerIndices } = tables;
  const countOk = (b: Uint8Array): number => {
    let ok = 0;
    for (const s of model.centerSlots[f5]) if (b[s] === f5) ok++;
    for (const s of model.centerSlots[f6]) if (b[s] === f6) ok++;
    return ok;
  };

  let cur = b0;
  const moves: number[] = [];
  const p1 = beamFace5(
    tables,
    cur,
    f5,
    locked4,
    (b) => countFaceBlocks5(model, b, f5, f5).best2x3 >= 6 || countOk(b) === 18,
    (b, len) => {
      const st5 = countFaceBlocks5(model, b, f5, f5);
      const st6 = countFaceBlocks5(model, b, f6, f6);
      return (
        st5.best2x3 * 110 +
        (st5.ok + st6.ok) * 50 +
        (st5.fullBars + st6.fullBars) * 35 -
        len * 14
      );
    },
    7,
    50,
    true,
    false
  );
  if (p1) {
    cur = p1.board;
    moves.push(...p1.moves);
  }
  if (countOk(cur) === 18) return { board: cur, moves };

  const p2 = beamFace5(
    tables,
    cur,
    f5,
    locked4,
    (b) => countOk(b) === 18,
    (b, len) => countOk(b) * 200 - len * 12,
    10,
    65,
    true,
    true
  );
  if (p2) return { board: p2.board, moves: [...moves, ...p2.moves] };

  // Deterministic greedy L2C commutator polish
  const macros = getMacros5(tables, locked4, true, true);
  const fChars = ['U', 'D', 'F', 'B', 'R', 'L'] as const;
  const f5Outer = outerIndices.filter((m) => model.moveIds[m][0] === fChars[f5]);
  const f6Outer = outerIndices.filter((m) => model.moveIds[m][0] === fChars[f6]);
  const alignSetups: number[][] = [[]];
  for (const a of f5Outer) alignSetups.push([a]);
  for (const b of f6Outer) alignSetups.push([b]);
  for (const a of f5Outer) {
    for (const b of f6Outer) alignSetups.push([a, b]);
  }

  for (let g = 0; g < 10; g++) {
    const curOk = countOk(cur);
    if (curOk === 18) return { board: cur, moves };
    let bestSeq: number[] | null = null;
    let bestB: Uint8Array | null = null;
    let bestOk = curOk;
    for (const st of alignSetups) {
      const sb = st.length > 0 ? applyFastMoveSeq(cur, model, st) : cur;
      for (const mac of macros) {
        if (mac.moves.length === 1) continue;
        const nb = applyFastMove(sb, mac.perm);
        const ok = countOk(nb);
        if (
          ok > bestOk ||
          (ok === bestOk && ok > curOk && bestSeq && st.length + mac.moves.length < bestSeq.length)
        ) {
          bestOk = ok;
          bestSeq = [...st, ...mac.moves];
          bestB = nb;
        }
      }
      if (bestOk === 18) break;
    }
    if (!bestSeq || !bestB) break;
    cur = bestB;
    moves.push(...bestSeq);
  }

  return countOk(cur) === 18 ? { board: cur, moves } : null;
}

function isCanonicalCentersSolved5(model: NxNFastModel, board: Uint8Array): boolean {
  for (let f = 0; f < 6; f++) {
    for (const s of model.centerSlots[f]) {
      if (board[s] !== f) return false;
    }
  }
  return true;
}

function solveCenters5x5Fast(
  tables: Fast5x5Tables,
  pieces: readonly TwistyPieceState[]
): { board: Uint8Array; moves: TwistyMove[] } {
  const { model } = tables;
  const b0 = boardFromTwistyPieces(model, DEF, pieces);
  if (isCanonicalCentersSolved5(model, b0)) {
    return { board: b0, moves: [] };
  }

  const s0 = alignFixedCenters(tables, b0);
  if (s0) {
    let bestOpt: TwistyMove[] | null = null;
    let bestBoard: Uint8Array | null = null;

    const axisOrder = [0, 1, 2].sort((a, b) => {
      const [a1, a2] = AXIS_CAP_FACES[a];
      const [b1, b2] = AXIS_CAP_FACES[b];
      const scoreB =
        countFaceBlocks5(model, s0.board, b1, b1).ok +
        countFaceBlocks5(model, s0.board, b2, b2).ok;
      const scoreA =
        countFaceBlocks5(model, s0.board, a1, a1).ok +
        countFaceBlocks5(model, s0.board, a2, a2).ok;
      return scoreB - scoreA;
    });

    for (let oi = 0; oi < axisOrder.length; oi++) {
      if (oi >= 2 && bestOpt) break;
      const ax = axisOrder[oi];
      const [f1, f2] = AXIS_CAP_FACES[ax];
      const r1 = solveSingleFace5(tables, s0.board, f1, 0);
      if (!r1) continue;
      const r2 = solveSingleFace5(tables, r1.board, f2, 1 << f1);
      if (!r2) continue;

      const lock12 = (1 << f1) | (1 << f2);
      const rem = [0, 1, 2, 3, 4, 5].filter((f) => f !== f1 && f !== f2);
      rem.sort(
        (a, b) =>
          countFaceBlocks5(model, r2.board, b, b).ok - countFaceBlocks5(model, r2.board, a, a).ok
      );
      const f3 = rem[0];
      const r3 = solveSingleFace5(tables, r2.board, f3, lock12);
      if (!r3) continue;

      const lock123 = lock12 | (1 << f3);
      const adj = rem.filter((f) => f !== f3 && f !== (f3 ^ 1));
      adj.sort(
        (a, b) =>
          countFaceBlocks5(model, r3.board, b, b).ok - countFaceBlocks5(model, r3.board, a, a).ok
      );
      for (let ai = 0; ai < adj.length; ai++) {
        if (ai > 0 && bestOpt && bestOpt.length <= 60) break;
        const f4 = adj[ai];
        const r4 = solveSingleFace5(tables, r3.board, f4, lock123);
        if (!r4) continue;
        const lock4 = lock123 | (1 << f4);
        const last2 = [0, 1, 2, 3, 4, 5].filter((f) => (lock4 & (1 << f)) === 0);
        const r5 = solveL2C5(tables, r4.board, last2[0], last2[1], lock4);
        if (!r5) continue;

        const opt = optimizeTwistyMoves(
          DEF,
          [...s0.moves, ...r1.moves, ...r2.moves, ...r3.moves, ...r4.moves, ...r5.moves].map(
            (idx) => model.moves[idx]
          )
        );
        if (!bestOpt || opt.length < bestOpt.length) {
          bestOpt = opt;
          bestBoard = r5.board;
        }
      }
    }

    if (bestOpt && bestBoard && isCanonicalCentersSolved5(model, bestBoard)) {
      return { board: bestBoard, moves: bestOpt };
    }
  }

  // Fallback to orbit commutators if beam ever misses
  let current = cloneTwistyPieces(pieces);
  const allCenterMoves: TwistyMove[] = [];
  const prefixM = s0 ? s0.moves.map((idx) => model.moves[idx]) : [];
  current = applyTwistyMoves(DEF, current, prefixM);
  allCenterMoves.push(...prefixM);

  const plusComms = generateAllRotatedAlgorithms(DEF, PLUS_CENTER_COMM_STRS);
  const xComms = generateAllRotatedAlgorithms(DEF, X_CENTER_COMM_STRS);

  const isFixedHome = (hp: readonly [number, number, number]) =>
    hp.filter((c) => Math.abs(c) < 0.05).length === 2;
  const isPlusHome = (hp: readonly [number, number, number]) =>
    hp.filter((c) => Math.abs(c) < 0.05).length === 1 &&
    hp.filter((c) => Math.abs(Math.abs(c) - SPACING) < 0.1).length === 1;
  const isXHome = (hp: readonly [number, number, number]) =>
    hp.filter((c) => Math.abs(Math.abs(c) - SPACING) < 0.1).length === 2;

  const plusRes = solveNxNCenterOrbit(
    DEF,
    current,
    plusComms,
    SPACING,
    MAX_COORD,
    () => true,
    isPlusHome
  );
  current = plusRes.pieces;
  allCenterMoves.push(...plusRes.moves);

  const xRes = solveNxNCenterOrbit(
    DEF,
    current,
    xComms,
    SPACING,
    MAX_COORD,
    (st) =>
      inspectCentersByFace(
        DEF,
        st,
        SPACING,
        MAX_COORD,
        (hp) => isFixedHome(hp) || isPlusHome(hp)
      ).allSolved,
    isXHome
  );
  allCenterMoves.push(...xRes.moves);

  return {
    board: boardFromTwistyPieces(model, DEF, xRes.pieces),
    moves: allCenterMoves,
  };
}

function tailDelta(
  tables: Fast5x5Tables,
  prevMoves: readonly number[],
  nextSeq: readonly number[]
): number {
  const { model, moveIdToIdx } = tables;
  const tailStart = Math.max(0, prevMoves.length - 4);
  const tail = prevMoves.slice(tailStart);
  const combined = [...tail, ...nextSeq];

  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < combined.length - 1; i++) {
      const a = combined[i];
      const axA = model.moveAxis[a];
      const grpA = model.moveLayerGroup[a];
      for (let j = i + 1; j < combined.length; j++) {
        const b = combined[j];
        if (model.moveAxis[b] !== axA) break;
        if (model.moveLayerGroup[b] === grpA) {
          if (b === model.invMoveIdx[a]) {
            combined.splice(j, 1);
            combined.splice(i, 1);
          } else {
            combined.splice(j, 1);
            const qOf = (id: string) => (id.endsWith('2') ? 2 : id.endsWith("'") ? 3 : 1);
            const prefix = model.moveIds[a].replace(/['2]$/, '');
            const sum = (qOf(model.moveIds[a]) + qOf(model.moveIds[b])) & 3;
            if (sum === 0) {
              combined.splice(i, 1);
            } else {
              const suf = sum === 2 ? '2' : sum === 3 ? "'" : '';
              combined[i] = moveIdToIdx.get(`${prefix}${suf}`)!;
            }
          }
          changed = true;
          break;
        }
      }
      if (changed) break;
    }
  }
  return combined.length - tail.length;
}

function score5Edges(
  model: NxNFastModel,
  b: Uint8Array
): { treadges: number; wingMatches: number } {
  let treadges = 0;
  let wingMatches = 0;
  for (let e = 0; e < 12; e++) {
    const es = model.edgeSlots[e];
    const mA = b[es.slotsA[1]];
    const mB = b[es.slotsB[1]];
    const w0 = b[es.slotsA[0]] === mA && b[es.slotsB[0]] === mB ? 1 : 0;
    const w2 = b[es.slotsA[2]] === mA && b[es.slotsB[2]] === mB ? 1 : 0;
    wingMatches += w0 + w2;
    if (w0 && w2) treadges++;
  }
  return { treadges, wingMatches };
}

function score5EdgesAfterPerm(
  model: NxNFastModel,
  src: Uint8Array,
  perm: Uint8Array
): number {
  let treadges = 0;
  let wingMatches = 0;
  for (let e = 0; e < 12; e++) {
    const es = model.edgeSlots[e];
    const mA = src[perm[es.slotsA[1]]];
    const mB = src[perm[es.slotsB[1]]];
    const w0 =
      src[perm[es.slotsA[0]]] === mA && src[perm[es.slotsB[0]]] === mB ? 1 : 0;
    const w2 =
      src[perm[es.slotsA[2]]] === mA && src[perm[es.slotsB[2]]] === mB ? 1 : 0;
    wingMatches += w0 + w2;
    if (w0 && w2) treadges++;
  }
  return treadges * 100 + wingMatches * 55;
}

function solveEdges5x5Fast(
  tables: Fast5x5Tables,
  startPieces: readonly TwistyPieceState[],
  centerBoard: Uint8Array,
  priorCenterMoves: readonly TwistyMove[]
): TwistyMove[] {
  const { model, moveIdToIdx, edgeMacros, shortEdgeMacros, oneSetups, twoSetups } = tables;
  if (countPairedEdgesFast(model, centerBoard) === 12) return [];

  const prefixIdx = priorCenterMoves.map((m) => moveIdToIdx.get(m.id)!);
  const valOf = (bd: Uint8Array): number => {
    const s = score5Edges(model, bd);
    return s.treadges * 100 + s.wingMatches * 55;
  };
  const MAX_VAL = 12 * 100 + 24 * 55;

  let beam: Array<{ board: Uint8Array; moves: number[]; effLen: number; val: number }> = [
    { board: centerBoard, moves: [], effLen: 0, val: valOf(centerBoard) },
  ];
  let bestDone: { board: Uint8Array; moves: number[]; effLen: number } | null = null;

  for (let step = 0; step < 24; step++) {
    const nextList: typeof beam = [];
    for (let bi = 0; bi < beam.length; bi++) {
      const node = beam[bi];
      if (node.val >= MAX_VAL) {
        if (!bestDone || node.effLen < bestDone.effLen) bestDone = node;
        continue;
      }

      const prevAll = node.moves.length >= 4 ? node.moves : [...prefixIdx.slice(-4), ...node.moves];
      const curVal = node.val;
      const unMask0 = (~getPairedEdgeMask(model, node.board)) & 0xfff;
      const cands: Array<{
        seq: number[];
        srcBoard: Uint8Array;
        perm: Uint8Array;
        effDelta: number;
        gain: number;
        eff: number;
      }> = [];

      // 0-setup across all macros (zero allocation)
      for (let mi = 0; mi < edgeMacros.length; mi++) {
        const mac = edgeMacros[mi];
        if ((mac.touchedMask & unMask0) === 0) continue;
        const gain = score5EdgesAfterPerm(model, node.board, mac.perm) - curVal;
        if (gain <= 0) continue;
        const effDelta = Math.max(1, tailDelta(tables, prevAll, mac.moves));
        cands.push({
          seq: mac.moves,
          srcBoard: node.board,
          perm: mac.perm,
          effDelta,
          gain,
          eff: gain / effDelta,
        });
      }

      // 1-setup NO UNDO across short (5-7 move) macros (zero inner-loop board allocation!)
      const topDirectEff = cands.reduce((mx, c) => Math.max(mx, c.eff), 0);
      if (topDirectEff < 75) {
        for (let si = 0; si < oneSetups.length; si++) {
          const mSt = oneSetups[si][0];
          const sb = applyFastMove(node.board, model.movePerms[mSt]);
          const unMask = (~getPairedEdgeMask(model, sb)) & 0xfff;
          for (let mi = 0; mi < shortEdgeMacros.length; mi++) {
            const mac = shortEdgeMacros[mi];
            if ((mac.touchedMask & unMask) === 0) continue;
            const gain = score5EdgesAfterPerm(model, sb, mac.perm) - curVal;
            if (gain <= 0) continue;
            const seq = [mSt, ...mac.moves];
            const effDelta = Math.max(1, tailDelta(tables, prevAll, seq));
            cands.push({
              seq,
              srcBoard: sb,
              perm: mac.perm,
              effDelta,
              gain,
              eff: gain / effDelta,
            });
          }
        }
      }

      // Fallback 1-setup NO UNDO all macros
      if (cands.length === 0) {
        for (let si = 0; si < oneSetups.length; si++) {
          const mSt = oneSetups[si][0];
          const sb = applyFastMove(node.board, model.movePerms[mSt]);
          const unMask = (~getPairedEdgeMask(model, sb)) & 0xfff;
          for (let mi = 0; mi < edgeMacros.length; mi++) {
            const mac = edgeMacros[mi];
            if ((mac.touchedMask & unMask) === 0) continue;
            const gain = score5EdgesAfterPerm(model, sb, mac.perm) - curVal;
            if (gain <= 0) continue;
            const seq = [mSt, ...mac.moves];
            const effDelta = Math.max(1, tailDelta(tables, prevAll, seq));
            cands.push({
              seq,
              srcBoard: sb,
              perm: mac.perm,
              effDelta,
              gain,
              eff: gain / effDelta,
            });
          }
        }
      }

      // Fallback 2-setup NO UNDO all macros
      if (cands.length === 0) {
        outer2: for (let si = 0; si < twoSetups.length; si++) {
          const st = twoSetups[si];
          const sb = applyFastMoveSeq(node.board, model, st);
          const unMask = (~getPairedEdgeMask(model, sb)) & 0xfff;
          for (let mi = 0; mi < edgeMacros.length; mi++) {
            const mac = edgeMacros[mi];
            if ((mac.touchedMask & unMask) === 0) continue;
            const gain = score5EdgesAfterPerm(model, sb, mac.perm) - curVal;
            if (gain <= 0) continue;
            const seq = [...st, ...mac.moves];
            const effDelta = Math.max(1, tailDelta(tables, prevAll, seq));
            cands.push({
              seq,
              srcBoard: sb,
              perm: mac.perm,
              effDelta,
              gain,
              eff: gain / effDelta,
            });
            break outer2;
          }
        }
      }

      cands.sort((a, b) => b.eff - a.eff || b.gain - a.gain);
      for (const c of cands.slice(0, 3)) {
        const nextBoard = applyFastMove(c.srcBoard, c.perm);
        const nextNode = {
          board: nextBoard,
          moves: [...node.moves, ...c.seq],
          effLen: node.effLen + c.effDelta,
          val: curVal + c.gain,
        };
        if (nextNode.val >= MAX_VAL) {
          if (!bestDone || nextNode.effLen < bestDone.effLen) bestDone = nextNode;
        } else {
          nextList.push(nextNode);
        }
      }
    }

    if (bestDone && nextList.every((n) => n.effLen >= bestDone!.effLen)) break;
    if (nextList.length === 0) break;

    nextList.sort((a, b) => b.val - b.effLen * 36 - (a.val - a.effLen * 36));
    const seen = new Set<string>();
    beam = [];
    for (const n of nextList) {
      const k = model.edgeSlots
        .map((e) => e.slotsA.map((s) => n.board[s]).join('') + e.slotsB.map((s) => n.board[s]).join(''))
        .join('');
      if (seen.has(k)) continue;
      seen.add(k);
      beam.push(n);
      if (beam.length >= 8) break;
    }
  }

  const chosenNode = bestDone ?? beam[0];
  if (chosenNode && countPairedEdgesFast(model, chosenNode.board) === 12) {
    return chosenNode.moves.map((idx) => model.moves[idx]);
  }

  // Deterministic safety fallback via findL2EOuterSetup on real pieces
  let current = [...startPieces];
  const fallback = chosenNode ? chosenNode.moves.map((idx) => model.moves[idx]) : [];
  if (fallback.length > 0) {
    current = applyTwistyMoves(DEF, current, fallback);
  }
  const allMacros = edgeMacros.map((mac) => mac.moves.map((idx) => model.moves[idx]));
  const scoreRealEdges = (st: readonly TwistyPieceState[]): number => {
    const cInfo = inspectCentersByFace(DEF, st, SPACING, MAX_COORD);
    if (!cInfo.allCentersColorSolved) return -1;
    const eInfo = inspectEdgesBySlot(DEF, st, SPACING, MAX_COORD);
    let wings = 0;
    for (const grp of eInfo.edges) {
      const midge = grp.slots.find((s) => s.slotCoord.some((c) => Math.abs(c) < 0.05));
      if (!midge) continue;
      for (const s of grp.slots) {
        if (s !== midge && s.colorA === midge.colorA && s.colorB === midge.colorB) wings++;
      }
    }
    return eInfo.pairedCount * 100 + wings;
  };

  for (let guard = 0; guard < 24; guard++) {
    const eInfo = inspectEdgesBySlot(DEF, current, SPACING, MAX_COORD);
    if (eInfo.pairedCount === 12) break;
    const curScore = scoreRealEdges(current);
    const chosen = findL2EOuterSetup(
      DEF,
      current,
      SPACING,
      MAX_COORD,
      allMacros,
      scoreRealEdges,
      curScore,
      2500
    );
    if (!chosen || chosen.length === 0) break;
    fallback.push(...chosen);
    current = applyTwistyMoves(DEF, current, chosen);
  }

  return fallback;
}

/**
 * Fast Reduction 5x5 solver:
 *   Stage 1: Canonical 3-bar + L2C commutator Center Solver
 *   Stage 2: No-undo cancellation-aware 5-move + L2E + Wing Parity Edge Pairing
 *   Stage 3: 3x3 Kociemba final phase + global move optimization
 */
export function solveRubik5x5State(
  pieces: readonly TwistyPieceState[]
): StateSolveResult<TwistyMove> {
  const t0 = performance.now();
  const cur = cloneTwistyPieces(pieces);

  if (isTwistySolved(DEF, cur)) {
    return {
      moves: [],
      stages: [],
      verified: true,
      ms: Math.max(0.1, performance.now() - t0),
    };
  }

  const tables = getFast5x5Tables();
  const stages: SolverStageResult[] = [];

  try {
    const { board: centerBoard, moves: centerMoves } = solveCenters5x5Fast(tables, cur);
    stages.push({ name: 'Centres', moveCount: centerMoves.length });

    const afterCenters = applyTwistyMoves(DEF, cur, centerMoves);
    const edgeMoves = solveEdges5x5Fast(tables, afterCenters, centerBoard, centerMoves);
    stages.push({ name: 'Edge Pairing', moveCount: edgeMoves.length });

    const pre3x3Moves = [...centerMoves, ...edgeMoves];
    const reducedPieces = applyTwistyMoves(DEF, cur, pre3x3Moves);
    const cubies = extractReduced3x3Cubies(DEF, reducedPieces, SPACING, MAX_COORD);
    const validation = validateCubeState(cubies);
    if (!validation.valid) {
      return {
        moves: [],
        stages,
        verified: false,
        ms: Math.max(0.1, performance.now() - t0),
        error: `Reduced 5x5 state invalid: ${validation.error}`,
      };
    }

    const res3 = solveKociemba(cubieStateToModel(cubies));
    if (!res3) {
      return {
        moves: [],
        stages,
        verified: false,
        ms: Math.max(0.1, performance.now() - t0),
        error: '5x5 Stage 3 (Kociemba) failed',
      };
    }

    const outerMoves = map3x3MovesToTwisty(DEF, res3.moves);
    stages.push({ name: '3x3 Stage', moveCount: outerMoves.length });

    const optimized = optimizeTwistyMoves(DEF, [...pre3x3Moves, ...outerMoves]);
    const finalPieces = applyTwistyMoves(DEF, cur, optimized);
    const verified = isTwistySolved(DEF, finalPieces);

    return {
      moves: optimized,
      stages,
      verified,
      ms: Math.max(0.1, performance.now() - t0),
      error: verified ? undefined : '5x5 solution failed verification',
    };
  } catch (err) {
    return {
      moves: [],
      stages,
      verified: false,
      ms: Math.max(0.1, performance.now() - t0),
      error: err instanceof Error ? err.message : '5x5 reduction solver error',
    };
  }
}
