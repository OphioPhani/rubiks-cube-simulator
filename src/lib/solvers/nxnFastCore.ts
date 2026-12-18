import { Quaternion, Vector3 } from 'three';
import { FACE_COLORS, FACE_NORMALS, type Face } from '../cube';
import { applyTwistyMove, createSolvedTwistyState } from '../puzzles/genericEngine';
import type { TwistyMove, TwistyPieceState, TwistyPuzzleDefinition } from '../puzzles/types';
import { FACES } from './nxnReduction';

const FACE_TO_IDX = new Map<Face, number>(FACES.map((f, i) => [f, i]));
const COLOR_TO_IDX = new Map<string, number>(FACES.map((f, i) => [FACE_COLORS[f], i]));

const _q = new Quaternion();
const _v = new Vector3();

function snapGridCoord(val: number, spacing: number, maxCoord: number): number {
  return Math.round(val / spacing + maxCoord);
}

function getStickerWorldFaceIdx(
  piece: TwistyPieceState,
  localNormal: readonly [number, number, number]
): number {
  _q.set(piece.quat[0], piece.quat[1], piece.quat[2], piece.quat[3]);
  _v.set(localNormal[0], localNormal[1], localNormal[2]).applyQuaternion(_q);
  let best = 0;
  let bestDot = -2;
  for (let i = 0; i < FACES.length; i++) {
    const n = FACE_NORMALS[FACES[i]];
    const d = _v.x * n[0] + _v.y * n[1] + _v.z * n[2];
    if (d > bestDot) {
      bestDot = d;
      best = i;
    }
  }
  return best;
}

export function faceSlotIndex(
  faceIdx: number,
  gx: number,
  gy: number,
  gz: number,
  size: number
): { slot: number; u: number; v: number } {
  const f = FACES[faceIdx];
  let u = 0;
  let v = 0;
  if (f === 'U' || f === 'D') {
    u = gx;
    v = gz;
  } else if (f === 'R' || f === 'L') {
    u = gy;
    v = gz;
  } else {
    u = gx;
    v = gy;
  }
  return {
    slot: faceIdx * size * size + u * size + v,
    u,
    v,
  };
}

export interface FastEdgeSlot {
  edgeIdx: number;
  faceA: number;
  faceB: number;
  axisIdx: 0 | 1 | 2;
  /** Ordered facelet slots on faceA along the free axis (length N - 2). */
  slotsA: number[];
  /** Ordered facelet slots on faceB along the free axis (length N - 2). */
  slotsB: number[];
}

export interface NxNFastModel {
  size: number;
  spacing: number;
  maxCoord: number;
  faceletCount: number;
  solvedBoard: Uint8Array;
  moveIds: string[];
  moves: TwistyMove[];
  movePerms: Uint8Array[];
  invMoveIdx: Int32Array;
  moveAxis: Int8Array; // 0: U/D/E, 1: R/L/M, 2: F/B/S
  moveLayerGroup: string[];
  /** 1 if this move changes 24-wing permutation parity (quarter turn of a wing slice). */
  moveWingParity: Uint8Array;
  centerSlots: number[][];
  allCenterSlots: number[];
  fixedCenterSlot: number[];
  plusCenterSlots: number[][];
  xCenterSlots: number[][];
  /** For 5x5: centerRowBars[face] = [mid, outer0, outer1], each length 3. */
  centerRowBars: number[][][];
  /** For 5x5: centerColBars[face] = [mid, outer0, outer1], each length 3. */
  centerColBars: number[][][];
  edgeSlots: FastEdgeSlot[];
  /** Home wing piece id -> solved wing index (0..23 for 4x4, or all 2-sticker edges). */
  wingCoordKeyToIdx: Map<string, number>;
  wingPieceIdToHomeIdx: Map<string, number>;
}

const modelCache = new Map<string, NxNFastModel>();

function axisIndexFromMoveAxis(axis: readonly [number, number, number]): 0 | 1 | 2 {
  const ax = Math.abs(axis[0]);
  const ay = Math.abs(axis[1]);
  const az = Math.abs(axis[2]);
  if (ay >= ax && ay >= az) return 0; // Y axis (U/D/E)
  if (ax >= ay && ax >= az) return 1; // X axis (R/L/M)
  return 2; // Z axis (F/B/S)
}

function permParity(perm: readonly number[]): number {
  const n = perm.length;
  const visited = new Uint8Array(n);
  let swaps = 0;
  for (let i = 0; i < n; i++) {
    if (visited[i]) continue;
    let cur = i;
    let len = 0;
    while (!visited[cur]) {
      visited[cur] = 1;
      cur = perm[cur];
      len++;
    }
    if (len > 1) swaps ^= (len - 1) & 1;
  }
  return swaps;
}

export function getEdgeWingParityFromPieces(
  model: NxNFastModel,
  pieces: readonly TwistyPieceState[]
): number {
  const n = model.wingPieceIdToHomeIdx.size;
  if (n === 0) return 0;
  const perm = new Array<number>(n).fill(0);
  for (const p of pieces) {
    const homeIdx = model.wingPieceIdToHomeIdx.get(p.id);
    if (homeIdx === undefined) continue;
    const gx = snapGridCoord(p.position[0], model.spacing, model.maxCoord);
    const gy = snapGridCoord(p.position[1], model.spacing, model.maxCoord);
    const gz = snapGridCoord(p.position[2], model.spacing, model.maxCoord);
    const curIdx = model.wingCoordKeyToIdx.get(`${gx},${gy},${gz}`);
    if (curIdx !== undefined) {
      perm[homeIdx] = curIdx;
    }
  }
  return permParity(perm);
}

export function getNxNFastModel(
  def: TwistyPuzzleDefinition,
  spacing: number,
  maxCoord: number
): NxNFastModel {
  const size = Math.round(maxCoord * 2) + 1;
  const cacheKey = `${def.id}:${size}:${spacing}`;
  const cached = modelCache.get(cacheKey);
  if (cached) return cached;

  const faceletCount = 6 * size * size;
  const solvedPieces = createSolvedTwistyState(def);
  const solvedBoard = new Uint8Array(faceletCount);
  const solvedKeyToSlot = new Map<string, number>();

  for (const p of solvedPieces) {
    const spec = def.pieceMap.get(p.id);
    if (!spec || spec.body.kind !== 'rounded-box') continue;
    const gx = snapGridCoord(p.position[0], spacing, maxCoord);
    const gy = snapGridCoord(p.position[1], spacing, maxCoord);
    const gz = snapGridCoord(p.position[2], spacing, maxCoord);

    for (let si = 0; si < spec.body.stickers.length; si++) {
      const st = spec.body.stickers[si];
      const fIdx = getStickerWorldFaceIdx(p, st.normal);
      const { slot } = faceSlotIndex(fIdx, gx, gy, gz, size);
      solvedBoard[slot] = COLOR_TO_IDX.get(st.color) ?? fIdx;
      solvedKeyToSlot.set(`${p.id}:${si}`, slot);
    }
  }

  // Wing piece mapping (for N=4 outer wing parity: pieces with 2 stickers whose grid coord has 1 non-boundary axis;
  // Wait: on 5x5 we only want outer wing pieces with 2 stickers where that free axis != 2, which also uniquely identify wing orbit!)
  const wingCoordKeyToIdx = new Map<string, number>();
  const wingPieceIdToHomeIdx = new Map<string, number>();
  for (const p of solvedPieces) {
    const spec = def.pieceMap.get(p.id);
    if (!spec || spec.body.kind !== 'rounded-box') continue;
    if (spec.body.stickers.length !== 2) continue;
    const gx = snapGridCoord(p.position[0], spacing, maxCoord);
    const gy = snapGridCoord(p.position[1], spacing, maxCoord);
    const gz = snapGridCoord(p.position[2], spacing, maxCoord);
    // On 5x5 exclude the middle edge (where the interior coordinate is 2)
    if (size === 5 && (gx === 2 || gy === 2 || gz === 2)) continue;
    const idx = wingPieceIdToHomeIdx.size;
    wingCoordKeyToIdx.set(`${gx},${gy},${gz}`, idx);
    wingPieceIdToHomeIdx.set(p.id, idx);
  }

  const moves = [...def.moves];
  const moveIds = moves.map((m) => m.id);
  const moveIdToIdx = new Map<string, number>(moveIds.map((id, i) => [id, i]));
  const movePerms: Uint8Array[] = [];
  const moveWingParity = new Uint8Array(moves.length);
  const moveAxis = new Int8Array(moves.length);
  const moveLayerGroup: string[] = [];

  for (let mi = 0; mi < moves.length; mi++) {
    const m = moves[mi];
    const perm = new Uint8Array(faceletCount);
    const after = applyTwistyMove(def, solvedPieces, m);

    for (const p of after) {
      const spec = def.pieceMap.get(p.id);
      if (!spec || spec.body.kind !== 'rounded-box') continue;
      const gx = snapGridCoord(p.position[0], spacing, maxCoord);
      const gy = snapGridCoord(p.position[1], spacing, maxCoord);
      const gz = snapGridCoord(p.position[2], spacing, maxCoord);

      for (let si = 0; si < spec.body.stickers.length; si++) {
        const st = spec.body.stickers[si];
        const fIdx = getStickerWorldFaceIdx(p, st.normal);
        const { slot: destSlot } = faceSlotIndex(fIdx, gx, gy, gz, size);
        const srcSlot = solvedKeyToSlot.get(`${p.id}:${si}`)!;
        // forward convention: nextBoard[destSlot] = board[srcSlot], so perm[destSlot] = srcSlot
        perm[destSlot] = srcSlot;
      }
    }

    movePerms.push(perm);
    moveAxis[mi] = axisIndexFromMoveAxis(m.axis);
    moveLayerGroup.push(m.layerGroup);
    if (wingPieceIdToHomeIdx.size > 0) {
      // Check parity using a temporary object shape compatible with getEdgeWingParityFromPieces
      const n = wingPieceIdToHomeIdx.size;
      const wPerm = new Array<number>(n).fill(0);
      for (const p of after) {
        const homeIdx = wingPieceIdToHomeIdx.get(p.id);
        if (homeIdx === undefined) continue;
        const gx = snapGridCoord(p.position[0], spacing, maxCoord);
        const gy = snapGridCoord(p.position[1], spacing, maxCoord);
        const gz = snapGridCoord(p.position[2], spacing, maxCoord);
        const curIdx = wingCoordKeyToIdx.get(`${gx},${gy},${gz}`);
        if (curIdx !== undefined) wPerm[homeIdx] = curIdx;
      }
      moveWingParity[mi] = permParity(wPerm);
    }
  }

  const invMoveIdx = new Int32Array(moves.length);
  for (let mi = 0; mi < moves.length; mi++) {
    const id = moves[mi].id;
    let invId = id;
    if (id.endsWith("'")) invId = id.slice(0, -1);
    else if (!id.endsWith('2')) invId = `${id}'`;
    invMoveIdx[mi] = moveIdToIdx.get(invId) ?? mi;
  }

  // Center slots
  const centerSlots: number[][] = Array.from({ length: 6 }, () => []);
  const allCenterSlots: number[] = [];
  const fixedCenterSlot: number[] = new Array(6).fill(-1);
  const plusCenterSlots: number[][] = Array.from({ length: 6 }, () => []);
  const xCenterSlots: number[][] = Array.from({ length: 6 }, () => []);
  const centerRowBars: number[][][] = Array.from({ length: 6 }, () => [[], [], []]);
  const centerColBars: number[][][] = Array.from({ length: 6 }, () => [[], [], []]);

  const mid = (size - 1) / 2;
  for (let fIdx = 0; fIdx < 6; fIdx++) {
    for (let u = 1; u < size - 1; u++) {
      for (let v = 1; v < size - 1; v++) {
        const slot = fIdx * size * size + u * size + v;
        centerSlots[fIdx].push(slot);
        allCenterSlots.push(slot);
        if (size === 5) {
          if (u === 2 && v === 2) fixedCenterSlot[fIdx] = slot;
          else if (u === 2 || v === 2) plusCenterSlots[fIdx].push(slot);
          else xCenterSlots[fIdx].push(slot);
        }
      }
    }
    if (size === 5) {
      // Bars along u (fixed u, v=1..3) and along v (fixed v, u=1..3)
      // Order: [mid, outer0, outer1]
      const uOrder = [2, 1, 3];
      for (let bi = 0; bi < 3; bi++) {
        const u = uOrder[bi];
        centerRowBars[fIdx][bi] = [
          fIdx * size * size + u * size + 1,
          fIdx * size * size + u * size + 2,
          fIdx * size * size + u * size + 3,
        ];
      }
      const vOrder = [2, 1, 3];
      for (let bi = 0; bi < 3; bi++) {
        const v = vOrder[bi];
        centerColBars[fIdx][bi] = [
          fIdx * size * size + 1 * size + v,
          fIdx * size * size + 2 * size + v,
          fIdx * size * size + 3 * size + v,
        ];
      }
    }
  }
  void mid;

  // Edge slots (12 cube edges)
  const edgeSpecs: Array<{
    fA: Face;
    fB: Face;
    fixedCoord: { gx?: number; gy?: number; gz?: number };
    axisIdx: 0 | 1 | 2;
  }> = [
    { fA: 'U', fB: 'F', fixedCoord: { gy: size - 1, gz: size - 1 }, axisIdx: 0 },
    { fA: 'U', fB: 'R', fixedCoord: { gx: size - 1, gy: size - 1 }, axisIdx: 2 },
    { fA: 'U', fB: 'B', fixedCoord: { gy: size - 1, gz: 0 }, axisIdx: 0 },
    { fA: 'U', fB: 'L', fixedCoord: { gx: 0, gy: size - 1 }, axisIdx: 2 },
    { fA: 'D', fB: 'F', fixedCoord: { gy: 0, gz: size - 1 }, axisIdx: 0 },
    { fA: 'D', fB: 'R', fixedCoord: { gx: size - 1, gy: 0 }, axisIdx: 2 },
    { fA: 'D', fB: 'B', fixedCoord: { gy: 0, gz: 0 }, axisIdx: 0 },
    { fA: 'D', fB: 'L', fixedCoord: { gx: 0, gy: 0 }, axisIdx: 2 },
    { fA: 'F', fB: 'R', fixedCoord: { gx: size - 1, gz: size - 1 }, axisIdx: 1 },
    { fA: 'F', fB: 'L', fixedCoord: { gx: 0, gz: size - 1 }, axisIdx: 1 },
    { fA: 'B', fB: 'R', fixedCoord: { gx: size - 1, gz: 0 }, axisIdx: 1 },
    { fA: 'B', fB: 'L', fixedCoord: { gx: 0, gz: 0 }, axisIdx: 1 },
  ];

  const edgeSlots: FastEdgeSlot[] = edgeSpecs.map((es, edgeIdx) => {
    const faceA = FACE_TO_IDX.get(es.fA)!;
    const faceB = FACE_TO_IDX.get(es.fB)!;
    const slotsA: number[] = [];
    const slotsB: number[] = [];
    for (let c = 1; c < size - 1; c++) {
      const gx = es.fixedCoord.gx ?? c;
      const gy = es.fixedCoord.gy ?? c;
      const gz = es.fixedCoord.gz ?? c;
      slotsA.push(faceSlotIndex(faceA, gx, gy, gz, size).slot);
      slotsB.push(faceSlotIndex(faceB, gx, gy, gz, size).slot);
    }
    return {
      edgeIdx,
      faceA,
      faceB,
      axisIdx: es.axisIdx,
      slotsA,
      slotsB,
    };
  });

  const model: NxNFastModel = {
    size,
    spacing,
    maxCoord,
    faceletCount,
    solvedBoard,
    moveIds,
    moves,
    movePerms,
    invMoveIdx,
    moveAxis,
    moveLayerGroup,
    moveWingParity,
    centerSlots,
    allCenterSlots,
    fixedCenterSlot,
    plusCenterSlots,
    xCenterSlots,
    centerRowBars,
    centerColBars,
    edgeSlots,
    wingCoordKeyToIdx,
    wingPieceIdToHomeIdx,
  };

  modelCache.set(cacheKey, model);
  return model;
}

export function boardFromTwistyPieces(
  model: NxNFastModel,
  def: TwistyPuzzleDefinition,
  pieces: readonly TwistyPieceState[]
): Uint8Array {
  const board = new Uint8Array(model.faceletCount);
  for (const p of pieces) {
    const spec = def.pieceMap.get(p.id);
    if (!spec || spec.body.kind !== 'rounded-box') continue;
    const gx = snapGridCoord(p.position[0], model.spacing, model.maxCoord);
    const gy = snapGridCoord(p.position[1], model.spacing, model.maxCoord);
    const gz = snapGridCoord(p.position[2], model.spacing, model.maxCoord);

    for (const st of spec.body.stickers) {
      const fIdx = getStickerWorldFaceIdx(p, st.normal);
      const { slot } = faceSlotIndex(fIdx, gx, gy, gz, model.size);
      board[slot] = COLOR_TO_IDX.get(st.color) ?? fIdx;
    }
  }
  return board;
}

export function applyFastMove(
  board: Uint8Array,
  perm: Uint8Array
): Uint8Array {
  const next = new Uint8Array(board.length);
  for (let i = 0; i < board.length; i++) {
    next[i] = board[perm[i]];
  }
  return next;
}

export function applyFastMoveSeq(
  board: Uint8Array,
  model: NxNFastModel,
  seq: readonly number[]
): Uint8Array {
  let cur = board;
  for (let i = 0; i < seq.length; i++) {
    cur = applyFastMove(cur, model.movePerms[seq[i]]);
  }
  return cur;
}

export function composePerms(model: NxNFastModel, seq: readonly number[]): Uint8Array {
  const len = model.faceletCount;
  let perm = new Uint8Array(len);
  for (let i = 0; i < len; i++) perm[i] = i;

  for (let s = 0; s < seq.length; s++) {
    const mp = model.movePerms[seq[s]];
    const next = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      next[i] = perm[mp[i]];
    }
    perm = next;
  }
  return perm;
}

export function isCenterColorSolved(
  model: NxNFastModel,
  board: Uint8Array,
  faceIdx: number,
  colorIdx: number
): boolean {
  const slots = model.centerSlots[faceIdx];
  for (let i = 0; i < slots.length; i++) {
    if (board[slots[i]] !== colorIdx) return false;
  }
  return true;
}

export function isRightHandedColorFrame(
  cU: number,
  cF: number,
  cR: number
): boolean {
  const nU = FACE_NORMALS[FACES[cU]];
  const nF = FACE_NORMALS[FACES[cF]];
  const nR = FACE_NORMALS[FACES[cR]];
  const cx = nU[1] * nF[2] - nU[2] * nF[1];
  const cy = nU[2] * nF[0] - nU[0] * nF[2];
  const cz = nU[0] * nF[1] - nU[1] * nF[0];
  return cx * nR[0] + cy * nR[1] + cz * nR[2] > 0.5;
}

export function isAllCentersSolved(
  model: NxNFastModel,
  board: Uint8Array
): boolean {
  for (let f = 0; f < 6; f++) {
    const slots = model.centerSlots[f];
    const c = board[slots[0]];
    for (let i = 1; i < slots.length; i++) {
      if (board[slots[i]] !== c) return false;
    }
  }
  const c0 = board[model.centerSlots[0][0]];
  const c1 = board[model.centerSlots[1][0]];
  const c2 = board[model.centerSlots[2][0]];
  const c3 = board[model.centerSlots[3][0]];
  const c4 = board[model.centerSlots[4][0]];
  const c5 = board[model.centerSlots[5][0]];
  if ((c0 ^ 1) !== c1 || (c2 ^ 1) !== c3 || (c4 ^ 1) !== c5) return false;
  return isRightHandedColorFrame(c0, c2, c4);
}

export function countPairedEdgesFast(
  model: NxNFastModel,
  board: Uint8Array
): number {
  let paired = 0;
  for (let e = 0; e < 12; e++) {
    const es = model.edgeSlots[e];
    const cA = board[es.slotsA[0]];
    const cB = board[es.slotsB[0]];
    let ok = true;
    for (let k = 1; k < es.slotsA.length; k++) {
      if (board[es.slotsA[k]] !== cA || board[es.slotsB[k]] !== cB) {
        ok = false;
        break;
      }
    }
    if (ok) paired++;
  }
  return paired;
}

export function getPairedEdgeMask(
  model: NxNFastModel,
  board: Uint8Array
): number {
  let mask = 0;
  for (let e = 0; e < 12; e++) {
    const es = model.edgeSlots[e];
    const cA = board[es.slotsA[0]];
    const cB = board[es.slotsB[0]];
    let ok = true;
    for (let k = 1; k < es.slotsA.length; k++) {
      if (board[es.slotsA[k]] !== cA || board[es.slotsB[k]] !== cB) {
        ok = false;
        break;
      }
    }
    if (ok) mask |= 1 << e;
  }
  return mask;
}
