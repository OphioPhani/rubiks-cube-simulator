import {
  applyTwistyMoves,
  cloneTwistyPieces,
  isTwistySolved,
} from '../puzzles/genericEngine';
import { RUBIK_4X4_DEFINITION } from '../puzzles/rubik4x4';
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
  getEdgeWingParityFromPieces,
  getNxNFastModel,
  getPairedEdgeMask,
  type NxNFastModel,
} from './nxnFastCore';
import {
  extractReduced3x3Cubies,
  FACES,
  findL2EOuterSetup,
  generateAllRotatedAlgorithms,
  inspectCentersByFace,
  inspectEdgesBySlot,
  map3x3MovesToTwisty,
  solveNxNCenterOrbit,
} from './nxnReduction';
import { optimizeTwistyMoves } from './optimizeMoves';
import { parseTwistyMoves } from './search';
import type { SolverStageResult, StateSolveResult } from './types';

const DEF = RUBIK_4X4_DEFINITION;
const SPACING = 0.68;
const MAX_COORD = 1.5;

const CENTER_COMM_4X4_STRS: readonly string[] = [
  "2R U 2R' U'",
  "U 2R U' 2R'",
  "2L' U' 2L U",
  "2R U2 2R' U2",
];

const L4E_BASE_STRS: readonly string[] = [
  "2U R U R' F R' F' R 2U'",
  "2U' L' U' L F' L F L' 2U",
  "2R U R U' 2R' F' U F U' 2R U' R' U 2R'",
  "R U R' 2U' R U' R' 2U",
  "2U R U' R' 2U' R U R'",
  "2U' R U R' 2U R U' R'",
  "2U R' U R 2U' R' U' R",
  "L' U' L 2U L' U L 2U'",
  "2U R U2 R' 2U' R U2 R'",
  "2U 2R' F R F' 2R 2U'",
  "2U R U' R' F' U2 F 2U'",
  "2U2 R2 F2 2U2 F2 R2 2U2",
];

const OLL_PARITY_4X4_STR = "2R2 B2 U2 2L U2 2R' U2 2R U2 F2 2R F2 2L' B2 2R2";
const PLL_PARITY_4X4_STR = '2R2 U2 2R2 Uw2 2R2 2U2';

const AXIS_CAP_FACES: readonly [number, number][] = [
  [0, 1], // U, D
  [4, 5], // R, L
  [2, 3], // F, B
];

interface CenterMacro4 {
  moves: number[];
  perm: Uint8Array;
  wingPar: number;
}

interface EdgeMacro4 {
  moves: number[];
  perm: Uint8Array;
  touchedMask: number;
}

interface Fast4x4Tables {
  model: NxNFastModel;
  moveIdToIdx: Map<string, number>;
  outerIndices: number[];
  nonOuterIndices: number[];
  outerByAxis: number[][];
  centerBarPairs: Array<[number, number]>[];
  edgeMacros: EdgeMacro4[];
  shortEdgeMacros: EdgeMacro4[];
  oneSetups: number[][];
  twoSetups: number[][];
  ollVariants: number[][];
  pllVariants: number[][];
}

let cachedTables: Fast4x4Tables | null = null;

function getFast4x4Tables(): Fast4x4Tables {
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
  const outerSet = new Set(outerIndices);
  const nonOuterIndices = model.moves.map((_, i) => i).filter((i) => !outerSet.has(i));

  const centerBarPairs: Array<[number, number]>[] = model.centerSlots.map((s) => [
    [s[0], s[1]],
    [s[2], s[3]],
    [s[0], s[2]],
    [s[1], s[3]],
  ]);

  const edgeMacros: EdgeMacro4[] = [];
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

  // All 5-move center-preserving wing 3-cycles: S X Y X' S'
  const singleSlices = ['2U', '2D', '2R', '2L', '2F', '2B'].flatMap((p) =>
    ['', "'", '2'].map((s) => moveIdToIdx.get(`${p}${s}`)!)
  );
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

  for (const alg of generateAllRotatedAlgorithms(DEF, L4E_BASE_STRS)) {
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

  const ollVariants = generateAllRotatedAlgorithms(DEF, [OLL_PARITY_4X4_STR]).map((alg) =>
    alg.map((m) => moveIdToIdx.get(m.id)!)
  );
  const pllVariants = generateAllRotatedAlgorithms(DEF, [PLL_PARITY_4X4_STR]).map((alg) =>
    alg.map((m) => moveIdToIdx.get(m.id)!)
  );

  cachedTables = {
    model,
    moveIdToIdx,
    outerIndices,
    nonOuterIndices,
    outerByAxis,
    centerBarPairs,
    edgeMacros,
    shortEdgeMacros,
    oneSetups,
    twoSetups,
    ollVariants,
    pllVariants,
  };
  return cachedTables;
}

const centerMacroCache = new Map<number, CenterMacro4[]>();

function getCenterMacros(tables: Fast4x4Tables, lockedMask: number): CenterMacro4[] {
  const cached = centerMacroCache.get(lockedMask);
  if (cached) return cached;

  const { model, nonOuterIndices, outerIndices } = tables;
  const locked: number[] = [];
  const unlocked: number[] = [];
  for (let f = 0; f < 6; f++) {
    if ((lockedMask & (1 << f)) !== 0) locked.push(...model.centerSlots[f]);
    else unlocked.push(...model.centerSlots[f]);
  }

  const res: CenterMacro4[] = [];
  const seen = new Set<string>();

  const tryAdd = (seq: number[]): void => {
    const perm = composePerms(model, seq);
    for (let i = 0; i < locked.length; i++) {
      const s = locked[i];
      if (model.solvedBoard[perm[s]] !== model.solvedBoard[s]) return;
    }
    let wingPar = 0;
    for (let i = 0; i < seq.length; i++) wingPar ^= model.moveWingParity[seq[i]];

    let sameCenter = true;
    const effParts = new Array<number>(unlocked.length);
    for (let i = 0; i < unlocked.length; i++) {
      const s = unlocked[i];
      effParts[i] = perm[s];
      if (perm[s] !== s) sameCenter = false;
    }
    if (sameCenter && wingPar === 0) return;

    const key = `${effParts.join(',')}:${wingPar}`;
    if (seen.has(key)) return;
    seen.add(key);
    res.push({ moves: seq, perm, wingPar });
  };

  for (let m = 0; m < model.moves.length; m++) tryAdd([m]);
  if (lockedMask !== 0) {
    for (const s of nonOuterIndices) {
      const sInv = model.invMoveIdx[s];
      const sAx = model.moveAxis[s];
      for (const x of outerIndices) {
        if (model.moveAxis[x] === sAx) continue;
        tryAdd([s, x, sInv]);
      }
    }
  }

  centerMacroCache.set(lockedMask, res);
  return res;
}

function tailDelta(
  tables: Fast4x4Tables,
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

function beamCenterFace(
  tables: Fast4x4Tables,
  startBoard: Uint8Array,
  startPar: number,
  targetFace: number,
  lockedMask: number,
  reqZeroPar: boolean,
  maxDepth: number,
  beamWidth: number
): { board: Uint8Array; par: number; moves: number[] } | null {
  const { model, centerBarPairs } = tables;
  const macros = getCenterMacros(tables, lockedMask);
  const tSlots = model.centerSlots[targetFace];
  const unFaces: number[] = [];
  const unSlots: number[] = [];
  for (let f = 0; f < 6; f++) {
    if ((lockedMask & (1 << f)) === 0) {
      unFaces.push(f);
      unSlots.push(...model.centerSlots[f]);
    }
  }

  const countOk = (b: Uint8Array): number => {
    let ok = 0;
    for (let i = 0; i < tSlots.length; i++) {
      if (b[tSlots[i]] === targetFace) ok++;
    }
    return ok;
  };

  if (countOk(startBoard) === 4 && (!reqZeroPar || startPar === 0)) {
    return { board: startBoard, par: startPar, moves: [] };
  }

  const scoreBoard = (b: Uint8Array, p: number, len: number): number => {
    const ok = countOk(b);
    let bars = 0;
    for (let fi = 0; fi < unFaces.length; fi++) {
      const f = unFaces[fi];
      const pairs = centerBarPairs[f];
      const weight = f === targetFace ? 2 : 1;
      for (let pi = 0; pi < pairs.length; pi++) {
        const [a, c] = pairs[pi];
        if (b[a] === targetFace && b[c] === targetFace) bars += weight;
      }
    }
    return ok * 100 + bars * 32 - len * 8 - (reqZeroPar && ok === 4 ? p * 60 : 0);
  };

  const hashOf = (b: Uint8Array, p: number): string => {
    let s = p ? '1:' : '0:';
    for (let i = 0; i < unSlots.length; i++) {
      s += b[unSlots[i]] === targetFace ? '1' : '0';
    }
    return s;
  };

  const visited = new Set<string>([hashOf(startBoard, startPar)]);
  let beam = [
    {
      board: startBoard,
      par: startPar,
      moves: [] as number[],
      score: scoreBoard(startBoard, startPar, 0),
    },
  ];
  let bestGoal: { board: Uint8Array; par: number; moves: number[] } | null = null;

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
        const nb = applyFastMove(node.board, mac.perm);
        const np = node.par ^ mac.wingPar;
        const ok = countOk(nb);
        const nm = [...node.moves, ...mac.moves];
        if (ok === 4 && (!reqZeroPar || np === 0)) {
          if (!bestGoal || nm.length < bestGoal.moves.length) {
            bestGoal = { board: nb, par: np, moves: nm };
          }
          continue;
        }
        const k = hashOf(nb, np);
        if (visited.has(k)) continue;
        const sc = scoreBoard(nb, np, nm.length);
        const ex = next.get(k);
        if (!ex || sc > ex.score) {
          next.set(k, { board: nb, par: np, moves: nm, score: sc });
        }
      }
    }
    if (bestGoal) return bestGoal;
    if (next.size === 0) break;
    const sorted = Array.from(next.values()).sort((a, b) => b.score - a.score);
    beam = sorted.slice(0, beamWidth);
    for (const n of beam) visited.add(hashOf(n.board, n.par));
  }

  return bestGoal;
}

function solveL2CBfs(
  tables: Fast4x4Tables,
  startBoard: Uint8Array,
  f5: number,
  f6: number,
  locked4: number
): { board: Uint8Array; moves: number[] } | null {
  const { model } = tables;
  const macros = getCenterMacros(tables, locked4);
  const s5 = model.centerSlots[f5];
  const s6 = model.centerSlots[f6];
  const isGoal = (b: Uint8Array) => s5.every((s) => b[s] === f5) && s6.every((s) => b[s] === f6);
  if (isGoal(startBoard)) return { board: startBoard, moves: [] };

  const keyOf = (b: Uint8Array) =>
    s5.map((s) => (b[s] === f5 ? '1' : '0')).join('') +
    s6.map((s) => (b[s] === f6 ? '1' : '0')).join('');

  const bestLen = new Map<string, number>([[keyOf(startBoard), 0]]);
  const queue: Array<{ board: Uint8Array; moves: number[]; len: number }> = [
    { board: startBoard, moves: [], len: 0 },
  ];

  while (queue.length > 0) {
    queue.sort((a, b) => a.len - b.len);
    const cur = queue.shift()!;
    if (isGoal(cur.board)) return { board: cur.board, moves: cur.moves };
    if (cur.len > (bestLen.get(keyOf(cur.board)) ?? 999)) continue;
    for (let mi = 0; mi < macros.length; mi++) {
      const mac = macros[mi];
      const nb = applyFastMove(cur.board, mac.perm);
      const nl = cur.len + mac.moves.length;
      const k = keyOf(nb);
      if (nl < (bestLen.get(k) ?? 999)) {
        bestLen.set(k, nl);
        queue.push({ board: nb, moves: [...cur.moves, ...mac.moves], len: nl });
      }
    }
  }
  return null;
}

function isCanonicalCentersSolved(model: NxNFastModel, board: Uint8Array): boolean {
  for (let f = 0; f < 6; f++) {
    const slots = model.centerSlots[f];
    for (let i = 0; i < slots.length; i++) {
      if (board[slots[i]] !== f) return false;
    }
  }
  return true;
}

function solveCentersCanonical4x4(
  tables: Fast4x4Tables,
  pieces: readonly TwistyPieceState[]
): { board: Uint8Array; moves: TwistyMove[] } {
  const { model, moveIdToIdx } = tables;
  const b0 = boardFromTwistyPieces(model, DEF, pieces);
  const p0 = getEdgeWingParityFromPieces(model, pieces);

  if (isCanonicalCentersSolved(model, b0)) {
    return { board: b0, moves: [] };
  }

  let bestOptMoves: TwistyMove[] | null = null;
  let bestBoard: Uint8Array | null = null;

  const trySearch = (requireZeroPar: boolean): void => {
    for (let ax = 0; ax < 3; ax++) {
      const [f1, f2] = AXIS_CAP_FACES[ax];
      const s1 = beamCenterFace(tables, b0, p0, f1, 0, false, 8, 70);
      if (!s1) continue;
      const s2 = beamCenterFace(tables, s1.board, s1.par, f2, 1 << f1, false, 9, 80);
      if (!s2) continue;

      const locked12 = (1 << f1) | (1 << f2);
      const remFaces = [0, 1, 2, 3, 4, 5].filter((f) => f !== f1 && f !== f2);
      remFaces.sort(
        (a, b) =>
          model.centerSlots[b].filter((s) => s2.board[s] === b).length -
          model.centerSlots[a].filter((s) => s2.board[s] === a).length
      );

      for (let i = 0; i < remFaces.length; i++) {
        if (i >= 2 && bestOptMoves) break;
        const f3 = remFaces[i];
        const s3 = beamCenterFace(tables, s2.board, s2.par, f3, locked12, requireZeroPar, 10, 100);
        if (!s3) continue;

        const locked123 = locked12 | (1 << f3);
        const adjToF3 = remFaces.filter((f) => f !== f3 && f !== (f3 ^ 1));
        for (const f4 of adjToF3) {
          const s4 = beamCenterFace(
            tables,
            s3.board,
            s3.par,
            f4,
            locked123,
            requireZeroPar,
            9,
            90
          );
          if (!s4) continue;

          const locked4 = locked123 | (1 << f4);
          const last2 = [0, 1, 2, 3, 4, 5].filter((f) => (locked4 & (1 << f)) === 0);
          const s5 = solveL2CBfs(tables, s4.board, last2[0], last2[1], locked4);
          if (!s5) continue;

          const opt = optimizeTwistyMoves(
            DEF,
            [...s1.moves, ...s2.moves, ...s3.moves, ...s4.moves, ...s5.moves].map(
              (idx) => model.moves[idx]
            )
          );
          if (!bestOptMoves || opt.length < bestOptMoves.length) {
            bestOptMoves = opt;
            bestBoard = s5.board;
          }
        }
      }
    }
  };

  trySearch(true);
  if (!bestOptMoves) {
    trySearch(false);
  }

  if (bestOptMoves && bestBoard && isCanonicalCentersSolved(model, bestBoard)) {
    return { board: bestBoard, moves: bestOptMoves };
  }

  // Final orbit commutator safety fallback (fixed canonical frame)
  const comm4x4 = generateAllRotatedAlgorithms(DEF, CENTER_COMM_4X4_STRS);
  const centerRes = solveNxNCenterOrbit(
    DEF,
    cloneTwistyPieces(pieces),
    comm4x4,
    SPACING,
    MAX_COORD,
    () => true,
    (homePos) => homePos.filter((c) => Math.abs(c) < 0.7 * SPACING).length === 2
  );
  void moveIdToIdx;
  return {
    board: boardFromTwistyPieces(model, DEF, centerRes.pieces),
    moves: centerRes.moves,
  };
}

function pair4x4EdgesFast(
  tables: Fast4x4Tables,
  startPieces: readonly TwistyPieceState[],
  centerBoard: Uint8Array,
  priorCenterMoves: readonly TwistyMove[]
): TwistyMove[] {
  const { model, moveIdToIdx, edgeMacros, shortEdgeMacros, oneSetups, twoSetups } = tables;
  if (countPairedEdgesFast(model, centerBoard) === 12) return [];

  const prefixIdx = priorCenterMoves.map((m) => moveIdToIdx.get(m.id)!);
  const valOf = (b: Uint8Array): number => countPairedEdgesFast(model, b) * 100;
  const MAX_VAL = 1200;

  let beam: Array<{ board: Uint8Array; moves: number[]; effLen: number; val: number }> = [
    { board: centerBoard, moves: [], effLen: 0, val: valOf(centerBoard) },
  ];
  let bestDone: { board: Uint8Array; moves: number[]; effLen: number } | null = null;

  for (let step = 0; step < 14; step++) {
    const nextList: typeof beam = [];
    for (const node of beam) {
      if (node.val >= MAX_VAL) {
        if (!bestDone || node.effLen < bestDone.effLen) bestDone = node;
        continue;
      }

      const prevAll = node.moves.length >= 4 ? node.moves : [...prefixIdx.slice(-4), ...node.moves];
      const curVal = node.val;
      const unMask0 = (~getPairedEdgeMask(model, node.board)) & 0xfff;
      const cands: Array<{
        seq: number[];
        board: Uint8Array;
        effDelta: number;
        gain: number;
        eff: number;
      }> = [];

      // 0-setup across all edge macros
      for (let mi = 0; mi < edgeMacros.length; mi++) {
        const mac = edgeMacros[mi];
        if ((mac.touchedMask & unMask0) === 0) continue;
        const mb = applyFastMove(node.board, mac.perm);
        const gain = valOf(mb) - curVal;
        if (gain <= 0) continue;
        const effDelta = Math.max(1, tailDelta(tables, prevAll, mac.moves));
        cands.push({ seq: mac.moves, board: mb, effDelta, gain, eff: gain / effDelta });
      }

      // 1-setup NO UNDO across 5-7 move macros (outer moves preserve all centers & paired edges)
      const topDirectEff = cands.reduce((mx, c) => Math.max(mx, c.eff), 0);
      if (topDirectEff < 25) {
        for (let si = 0; si < oneSetups.length; si++) {
          const mSt = oneSetups[si][0];
          const sb = applyFastMove(node.board, model.movePerms[mSt]);
          const unMask = (~getPairedEdgeMask(model, sb)) & 0xfff;
          for (let mi = 0; mi < shortEdgeMacros.length; mi++) {
            const mac = shortEdgeMacros[mi];
            if ((mac.touchedMask & unMask) === 0) continue;
            const mb = applyFastMove(sb, mac.perm);
            const gain = valOf(mb) - curVal;
            if (gain <= 0) continue;
            const seq = [mSt, ...mac.moves];
            const effDelta = Math.max(1, tailDelta(tables, prevAll, seq));
            cands.push({ seq, board: mb, effDelta, gain, eff: gain / effDelta });
          }
        }
      }

      // Fallback 1-setup NO UNDO all edge macros
      if (cands.length === 0) {
        for (let si = 0; si < oneSetups.length; si++) {
          const mSt = oneSetups[si][0];
          const sb = applyFastMove(node.board, model.movePerms[mSt]);
          const unMask = (~getPairedEdgeMask(model, sb)) & 0xfff;
          for (let mi = 0; mi < edgeMacros.length; mi++) {
            const mac = edgeMacros[mi];
            if ((mac.touchedMask & unMask) === 0) continue;
            const mb = applyFastMove(sb, mac.perm);
            const gain = valOf(mb) - curVal;
            if (gain <= 0) continue;
            const seq = [mSt, ...mac.moves];
            const effDelta = Math.max(1, tailDelta(tables, prevAll, seq));
            cands.push({ seq, board: mb, effDelta, gain, eff: gain / effDelta });
          }
        }
      }

      // Fallback 2-setup NO UNDO
      if (cands.length === 0) {
        outer2: for (let si = 0; si < twoSetups.length; si++) {
          const st = twoSetups[si];
          const sb = applyFastMoveSeq(node.board, model, st);
          const unMask = (~getPairedEdgeMask(model, sb)) & 0xfff;
          for (let mi = 0; mi < edgeMacros.length; mi++) {
            const mac = edgeMacros[mi];
            if ((mac.touchedMask & unMask) === 0) continue;
            const mb = applyFastMove(sb, mac.perm);
            const gain = valOf(mb) - curVal;
            if (gain <= 0) continue;
            const seq = [...st, ...mac.moves];
            const effDelta = Math.max(1, tailDelta(tables, prevAll, seq));
            cands.push({ seq, board: mb, effDelta, gain, eff: gain / effDelta });
            break outer2;
          }
        }
      }

      cands.sort((a, b) => b.eff - a.eff || b.gain - a.gain);
      for (const c of cands.slice(0, 3)) {
        const nextNode = {
          board: c.board,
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

    nextList.sort((a, b) => b.val - b.effLen * 18 - (a.val - a.effLen * 18));
    const seen = new Set<string>();
    beam = [];
    for (const n of nextList) {
      const k = model.edgeSlots
        .map((e) => e.slotsA.map((s) => n.board[s]).join('') + e.slotsB.map((s) => n.board[s]).join(''))
        .join('');
      if (seen.has(k)) continue;
      seen.add(k);
      beam.push(n);
      if (beam.length >= 6) break;
    }
  }

  const chosenNode = bestDone ?? beam[0];
  if (chosenNode && countPairedEdgesFast(model, chosenNode.board) === 12) {
    return chosenNode.moves.map((idx) => model.moves[idx]);
  }

  // Deterministic fallback via real piece state + findL2EOuterSetup
  let current = [...startPieces];
  const fallback: TwistyMove[] = chosenNode
    ? chosenNode.moves.map((idx) => model.moves[idx])
    : [];
  if (fallback.length > 0) {
    current = applyTwistyMoves(DEF, current, fallback);
  }

  const allMacros = edgeMacros.map((mac) => mac.moves.map((idx) => model.moves[idx]));
  const score4x4Edges = (st: readonly TwistyPieceState[]): number => {
    const cInfo = inspectCentersByFace(DEF, st, SPACING, MAX_COORD);
    if (!cInfo.allCentersColorSolved) return -1;
    return inspectEdgesBySlot(DEF, st, SPACING, MAX_COORD).pairedCount;
  };

  for (let guard = 0; guard < 24; guard++) {
    const edgeInfo = inspectEdgesBySlot(DEF, current, SPACING, MAX_COORD);
    if (edgeInfo.pairedCount === 12) break;

    let chosen: TwistyMove[] | null = null;
    let bestPaired = edgeInfo.pairedCount;
    for (const alg of allMacros) {
      const after = applyTwistyMoves(DEF, current, alg);
      const sc = score4x4Edges(after);
      if (sc > bestPaired) {
        bestPaired = sc;
        chosen = alg;
      }
    }
    if (!chosen) {
      chosen = findL2EOuterSetup(
        DEF,
        current,
        SPACING,
        MAX_COORD,
        allMacros,
        score4x4Edges,
        edgeInfo.pairedCount,
        2000
      );
    }
    if (!chosen || chosen.length === 0) break;
    fallback.push(...chosen);
    current = applyTwistyMoves(DEF, current, chosen);
  }

  return fallback;
}

function solveReduced3x3Kociemba4x4(
  tables: Fast4x4Tables,
  startPieces: readonly TwistyPieceState[],
  priorMoves: readonly TwistyMove[]
): TwistyMove[] {
  let current = applyTwistyMoves(DEF, startPieces, priorMoves);
  const stage3Moves: TwistyMove[] = [];

  let cubies = extractReduced3x3Cubies(DEF, current, SPACING, MAX_COORD);
  let val = validateCubeState(cubies);

  if (!val.valid && val.error?.includes('edge orientation sum')) {
    let bestVariant: TwistyMove[] | null = null;
    let bestLen = Infinity;
    for (const varIdx of tables.ollVariants) {
      const algMoves = varIdx.map((idx) => tables.model.moves[idx]);
      const testOpt = optimizeTwistyMoves(DEF, [...priorMoves, ...algMoves]);
      if (testOpt.length < bestLen) {
        bestLen = testOpt.length;
        bestVariant = algMoves;
      }
    }
    const chosenOll = bestVariant ?? parseTwistyMoves(DEF, OLL_PARITY_4X4_STR);
    stage3Moves.push(...chosenOll);
    current = applyTwistyMoves(DEF, current, chosenOll);
    cubies = extractReduced3x3Cubies(DEF, current, SPACING, MAX_COORD);
    val = validateCubeState(cubies);
  }

  if (!val.valid && val.error?.includes('parity mismatch')) {
    let bestVariant: TwistyMove[] | null = null;
    let bestLen = Infinity;
    for (const varIdx of tables.pllVariants) {
      const algMoves = varIdx.map((idx) => tables.model.moves[idx]);
      const testOpt = optimizeTwistyMoves(DEF, [...priorMoves, ...stage3Moves, ...algMoves]);
      if (testOpt.length < bestLen) {
        bestLen = testOpt.length;
        bestVariant = algMoves;
      }
    }
    const chosenPll = bestVariant ?? parseTwistyMoves(DEF, PLL_PARITY_4X4_STR);
    stage3Moves.push(...chosenPll);
    current = applyTwistyMoves(DEF, current, chosenPll);
    cubies = extractReduced3x3Cubies(DEF, current, SPACING, MAX_COORD);
    val = validateCubeState(cubies);
  }

  if (val.valid) {
    const kociemba = solveKociemba(cubieStateToModel(cubies));
    if (kociemba) {
      stage3Moves.push(...map3x3MovesToTwisty(DEF, kociemba.moves));
    }
  }

  void FACES;
  return stage3Moves;
}

export function solveRubik4x4State(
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

  const tables = getFast4x4Tables();
  const stages: SolverStageResult[] = [];

  try {
    const { board: centerBoard, moves: centerMoves } = solveCentersCanonical4x4(tables, cur);
    stages.push({ name: 'Centres', moveCount: centerMoves.length });

    const afterCentersPieces = applyTwistyMoves(DEF, cur, centerMoves);
    const edgeMoves = pair4x4EdgesFast(tables, afterCentersPieces, centerBoard, centerMoves);
    stages.push({ name: 'Edge Pairing', moveCount: edgeMoves.length });

    const pre3x3Moves = [...centerMoves, ...edgeMoves];
    const stage3Moves = solveReduced3x3Kociemba4x4(tables, cur, pre3x3Moves);
    stages.push({ name: '3x3 Stage', moveCount: stage3Moves.length });

    const optimized = optimizeTwistyMoves(DEF, [...pre3x3Moves, ...stage3Moves]);
    const finalPieces = applyTwistyMoves(DEF, cur, optimized);
    const verified = isTwistySolved(DEF, finalPieces);

    return {
      moves: optimized,
      stages,
      verified,
      ms: Math.max(0.1, performance.now() - t0),
      error: verified ? undefined : '4x4 solution failed verification',
    };
  } catch (err) {
    return {
      moves: [],
      stages,
      verified: false,
      ms: Math.max(0.1, performance.now() - t0),
      error: err instanceof Error ? err.message : '4x4 reduction solver error',
    };
  }
}
