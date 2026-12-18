import { Matrix4, Quaternion, Vector3 } from 'three';
import { FACE_COLORS, FACE_NORMALS, FACE_ROTATIONS, type Face } from '../cube';
import { isOnLayer, normalToFace } from '../cubeMoves';
import type { CubieState, CubieSticker, Position } from '../cubeState';
import {
  applyTwistyMoves,
  cloneTwistyPieces,
  isTwistySolved,
} from '../puzzles/genericEngine';
import { MASTERMORPHIX_DEFINITION } from '../puzzles/mastermorphix';
import type { TwistyMove, TwistyPieceState } from '../puzzles/types';
import {
  cornerOrientationCoord,
  cubieStateToModel,
  edgeOrientationCoord,
  udSliceCoord,
  type CubieModel,
} from '../solver/cubieModel';
import {
  ALL_KOCIEMBA_MOVES,
  ALL_MOVE_FACE_IDX,
  ALL_MOVE_TURN,
  getFastKociembaTables,
  P2_MOVE_FACE_IDX,
  P2_MOVE_TURN,
  P2_TO_ALL_IDX,
  rank4Perm,
  rank8Perm,
  SOLVED_UD_SLICE,
  solveKociemba,
  type FastKociembaTables,
} from '../solver/kociemba';
import { optimizeTwistyMoves } from './optimizeMoves';
import {
  composeCubeRotation,
  macroBfsSolve,
  parseTwistyMoves,
  rotateMoveNotationByQuat,
  type CubeRotationStep,
} from './search';
import type { SolverStageResult, StateSolveResult } from './types';

const DEF = MASTERMORPHIX_DEFINITION;
const FACES: readonly Face[] = ['U', 'D', 'F', 'B', 'R', 'L'];
const CENTER_IDS: Record<Face, string> = {
  U: 'mm:0,1,0',
  D: 'mm:0,-1,0',
  F: 'mm:0,0,1',
  B: 'mm:0,0,-1',
  R: 'mm:1,0,0',
  L: 'mm:-1,0,0',
};

// Congruent 3-edge color groups and 1-sticker flat corners in CubieModel indices
const EDGE_GROUPS = [
  [6, 7, 10], // Yellow (-1,-1,-1): DL, DB, BL
  [1, 2, 9], // Blue (-1,1,1): UF, UL, FL
  [4, 5, 8], // Red (1,-1,1): DR, DF, FR
  [0, 3, 11], // Green (1,1,-1): UR, UB, BR
] as const;

// Edge orientation parity bit when rotating an edge within its congruent 3-edge group
const EDGE_TAG = [1, 0, 1, 0, 1, 0, 1, 0, 0, 0, 0, 0] as const;
const FLAT_CORNERS = [1, 3, 4, 6] as const; // UFL, UBR, DFR, DBL
const PERMS3 = [
  [0, 1, 2, 0],
  [1, 2, 0, 0],
  [2, 0, 1, 0],
  [0, 2, 1, 1],
  [1, 0, 2, 1],
  [2, 1, 0, 1],
] as const;

const LAYER_CUT = 0.33; // CUT = 0.24 * 1.38 = 0.3312

const ALL_FI = new Int8Array(ALL_MOVE_FACE_IDX);
const ALL_TR = new Int8Array(ALL_MOVE_TURN);
const P2_FI = new Int8Array(P2_MOVE_FACE_IDX);
const P2_TR = new Int8Array(P2_MOVE_TURN);
// P2 moves order: 0:U, 1:U2, 2:U', 3:D, 4:D2, 5:D', 6:R2, 7:L2, 8:F2, 9:B2
const P2_INV = new Int8Array([2, 1, 0, 5, 4, 3, 6, 7, 8, 9]);

const REDUNDANT = new Uint8Array(7 * 6);
for (let lf = 0; lf < 6; lf++) {
  for (let fi = 0; fi < 6; fi++) {
    const opp =
      lf === 0 ? 1 : lf === 1 ? 0 : lf === 2 ? 3 : lf === 3 ? 2 : lf === 4 ? 5 : 4;
    if (fi === lf || (fi === opp && fi < lf)) {
      REDUNDANT[(lf + 1) * 6 + fi] = 1;
    }
  }
}

const _q = new Quaternion();
const _v = new Vector3();

function snapCoord(x: number): -1 | 0 | 1 {
  if (x > LAYER_CUT) return 1;
  if (x < -LAYER_CUT) return -1;
  return 0;
}

function toVirtualCubieState(pieces: readonly TwistyPieceState[]): CubieState[] {
  const cubies: CubieState[] = [];

  for (const p of pieces) {
    const [, coordsStr] = p.id.split(':');
    const [hx, hy, hz] = coordsStr.split(',').map(Number) as [
      -1 | 0 | 1,
      -1 | 0 | 1,
      -1 | 0 | 1,
    ];
    const pos: Position = [
      snapCoord(p.position[0]),
      snapCoord(p.position[1]),
      snapCoord(p.position[2]),
    ];

    _q.set(p.quat[0], p.quat[1], p.quat[2], p.quat[3]);

    const stickers: CubieSticker[] = [];
    for (const homeFace of FACES) {
      if (!isOnLayer(homeFace, hx, hy, hz)) continue;
      const homeN = FACE_NORMALS[homeFace];
      _v.set(homeN[0], homeN[1], homeN[2]).applyQuaternion(_q);
      const rounded: [number, number, number] = [
        Math.round(_v.x),
        Math.round(_v.y),
        Math.round(_v.z),
      ];
      const curFace = normalToFace(rounded);
      if (!curFace) {
        throw new Error(
          `Mastermorphix piece ${p.id} orientation does not align with 3x3 axes`
        );
      }
      stickers.push({
        face: curFace,
        color: FACE_COLORS[homeFace],
        normal: rounded,
        rotation: [...FACE_ROTATIONS[curFace]] as [number, number, number],
        offset: [rounded[0], rounded[1], rounded[2]],
      });
    }

    cubies.push({
      id: `${hx},${hy},${hz}`,
      position: pos,
      stickers,
    });
  }

  cubies.push({
    id: '0,0,0',
    position: [0, 0, 0],
    stickers: [],
  });

  return cubies;
}

function getCenterTwists(pieces: readonly TwistyPieceState[]): number[] {
  return FACES.map((face) => {
    const piece = pieces.find((p) => p.id === CENTER_IDS[face]);
    if (!piece) return 0;
    const axis = FACE_NORMALS[face];
    const refVec: [number, number, number] =
      Math.abs(axis[1]) > 0.5 ? [1, 0, 0] : [0, 1, 0];
    _q.set(piece.quat[0], piece.quat[1], piece.quat[2], piece.quat[3]);
    _v.set(refVec[0], refVec[1], refVec[2]).applyQuaternion(_q);

    for (let k = 0; k < 4; k++) {
      const testQ = new Quaternion().setFromAxisAngle(
        new Vector3(axis[0], axis[1], axis[2]),
        (-k * Math.PI) / 2
      );
      const rv = new Vector3(refVec[0], refVec[1], refVec[2]).applyQuaternion(
        testQ
      );
      if (_v.dot(rv) > 0.98) return k;
    }
    return 0;
  });
}

function packP2Center(
  tU: number,
  tD: number,
  tF: number,
  tB: number,
  tR: number,
  tL: number
): number {
  return (
    (tU & 3) |
    ((tD & 3) << 2) |
    (((tF >> 1) & 1) << 4) |
    (((tB >> 1) & 1) << 5) |
    (((tR >> 1) & 1) << 6) |
    (((tL >> 1) & 1) << 7)
  );
}

function applyP2Center(c: number, mi: number): number {
  const fi = P2_FI[mi];
  const turn = P2_TR[mi];
  if (fi === 0) return (c & ~3) | (((c & 3) + turn) & 3);
  if (fi === 1) return (c & ~12) | (((((c >> 2) & 3) + turn) & 3) << 2);
  return c ^ (1 << (fi + 2));
}

const REV_DEPTH = 6;
const HT_BITS = 18; // 262,144 slots for ~24,000 G1 states (<10% load)
const HT_SIZE = 1 << HT_BITS;
const HT_MASK = HT_SIZE - 1;

interface MastermorphixSuperTables {
  udOddPrune: Uint8Array; // 495 * 16
  epUdPrune: Uint8Array; // 40320 * 24
  cpSidePrune: Uint8Array; // 40320 * 16
  cpUdCPrune: Uint8Array; // 40320 * 16
  epSidePrune: Uint8Array; // 40320 * 16
  epUdCPrune: Uint8Array; // 40320 * 16
  udCPrune: Uint8Array; // 24 * 256
  htLo: Int32Array;
  htHi: Uint16Array;
  htVal: Int32Array;
}

let cachedMMTables: MastermorphixSuperTables | null = null;

function htHash(lo: number, hi: number): number {
  let h = (lo ^ Math.imul(hi, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
  return (h ^ (h >>> 16)) & HT_MASK;
}

function htGet(
  htLo: Int32Array,
  htHi: Uint16Array,
  htVal: Int32Array,
  lo: number,
  hi: number
): number {
  let slot = htHash(lo, hi);
  while (true) {
    const cur = htLo[slot];
    if (cur === -1) return -1;
    if (cur === lo && htHi[slot] === hi) return htVal[slot];
    slot = (slot + 1) & HT_MASK;
  }
}

function buildMaskPrune(
  n: number,
  moveTbl: Uint16Array | Uint8Array | Int32Array,
  moveStride: number,
  maskBits: number,
  stepMask: (m: number, mi: number) => number,
  startIdx: number
): Uint8Array {
  const sz = n << maskBits;
  const dist = new Uint8Array(sz).fill(255);
  const q = new Int32Array(sz);
  let h = 0;
  let t = 0;
  dist[startIdx] = 0;
  q[t++] = startIdx;
  const maskAll = (1 << maskBits) - 1;
  while (h < t) {
    const idx = q[h++];
    const a = idx >> maskBits;
    const m = idx & maskAll;
    const d = dist[idx] + 1;
    const base = a * moveStride;
    for (let mi = 0; mi < moveStride; mi++) {
      const ni = (moveTbl[base + mi] << maskBits) | stepMask(m, mi);
      if (dist[ni] === 255) {
        dist[ni] = d;
        q[t++] = ni;
      }
    }
  }
  return dist;
}

function getMMTables(kTables: FastKociembaTables): MastermorphixSuperTables {
  if (cachedMMTables) return cachedMMTables;

  const { cpMove, ep8Move, udPermMove, udMove } = kTables;

  const epUdPrune = new Uint8Array(40320 * 24).fill(255);
  {
    const q = new Int32Array(40320 * 24);
    let h = 0;
    let t = 0;
    epUdPrune[0] = 0;
    q[t++] = 0;
    while (h < t) {
      const idx = q[h++];
      const ep = (idx / 24) | 0;
      const u = idx % 24;
      const d = epUdPrune[idx] + 1;
      for (let mi = 0; mi < 10; mi++) {
        const ni = ep8Move[ep * 10 + mi] * 24 + udPermMove[u * 10 + mi];
        if (epUdPrune[ni] === 255) {
          epUdPrune[ni] = d;
          q[t++] = ni;
        }
      }
    }
  }

  const udOddPrune = buildMaskPrune(
    495,
    udMove,
    18,
    4,
    (m, mi) => {
      const fi = ALL_FI[mi];
      return fi >= 2 && (ALL_TR[mi] & 1) ? m ^ (1 << (fi - 2)) : m;
    },
    SOLVED_UD_SLICE << 4
  );

  const cpSidePrune = buildMaskPrune(
    40320,
    cpMove,
    10,
    4,
    (m, mi) => {
      const fi = P2_FI[mi];
      return fi >= 2 ? m ^ (1 << (fi - 2)) : m;
    },
    0
  );

  const cpUdCPrune = buildMaskPrune(
    40320,
    cpMove,
    10,
    4,
    (m, mi) => applyP2Center(m, mi) & 15,
    0
  );

  const epSidePrune = buildMaskPrune(
    40320,
    ep8Move,
    10,
    4,
    (m, mi) => {
      const fi = P2_FI[mi];
      return fi >= 2 ? m ^ (1 << (fi - 2)) : m;
    },
    0
  );

  const epUdCPrune = buildMaskPrune(
    40320,
    ep8Move,
    10,
    4,
    (m, mi) => applyP2Center(m, mi) & 15,
    0
  );

  const udCPrune = buildMaskPrune(
    24,
    udPermMove,
    10,
    8,
    (m, mi) => applyP2Center(m, mi),
    0
  );

  const htLo = new Int32Array(HT_SIZE).fill(-1);
  const htHi = new Uint16Array(HT_SIZE);
  const htVal = new Int32Array(HT_SIZE);

  function htPut(lo: number, hi: number, val: number): boolean {
    let slot = htHash(lo, hi);
    while (true) {
      const cur = htLo[slot];
      if (cur === -1) {
        htLo[slot] = lo;
        htHi[slot] = hi;
        htVal[slot] = val;
        return true;
      }
      if (cur === lo && htHi[slot] === hi) return false;
      slot = (slot + 1) & HT_MASK;
    }
  }

  {
    const MAX_Q = 26000;
    const qCp = new Uint16Array(MAX_Q);
    const qEp = new Uint16Array(MAX_Q);
    const qU = new Uint8Array(MAX_Q);
    const qC = new Uint8Array(MAX_Q);
    const qLf = new Int8Array(MAX_Q);
    const qVal = new Int32Array(MAX_Q);
    let head = 0;
    let tail = 0;
    htPut(0, 0, 0);
    qCp[tail] = 0;
    qEp[tail] = 0;
    qU[tail] = 0;
    qC[tail] = 0;
    qLf[tail] = -1;
    qVal[tail] = 0;
    tail++;

    while (head < tail) {
      const cp = qCp[head];
      const ep = qEp[head];
      const u = qU[head];
      const c = qC[head];
      const lf = qLf[head];
      const val = qVal[head];
      head++;
      const len = val & 15;
      if (len >= REV_DEPTH) continue;
      const redBase = (lf + 1) * 6;
      const cpB = cp * 10;
      const epB = ep * 10;
      const uB = u * 10;
      for (let mi = 0; mi < 10; mi++) {
        const fi = P2_FI[mi];
        if (REDUNDANT[redBase + fi]) continue;
        const ncp = cpMove[cpB + mi];
        const nep = ep8Move[epB + mi];
        const nu = udPermMove[uB + mi];
        const nc = applyP2Center(c, mi);
        const lo = (ncp * 24 + nu) * 256 + nc;
        const nval = ((val & ~15) << 4) | (P2_INV[mi] << 4) | (len + 1);
        if (htPut(lo, nep, nval)) {
          if (len + 1 < REV_DEPTH && tail < MAX_Q) {
            qCp[tail] = ncp;
            qEp[tail] = nep;
            qU[tail] = nu;
            qC[tail] = nc;
            qLf[tail] = fi;
            qVal[tail] = nval;
            tail++;
          }
        }
      }
    }
  }

  cachedMMTables = {
    udOddPrune,
    epUdPrune,
    cpSidePrune,
    cpUdCPrune,
    epSidePrune,
    epUdCPrune,
    udCPrune,
    htLo,
    htHi,
    htVal,
  };
  return cachedMMTables;
}

interface MMModelVariant {
  cp: number[];
  ep: number[];
  co0: number;
  eo0: number;
  ud0: number;
  lb: number;
}

function buildDiverseMMModels(
  base: CubieModel,
  mask0: number,
  kTables: FastKociembaTables,
  mmTables: MastermorphixSuperTables,
  maxModels = 192
): MMModelVariant[] {
  const flatPos: number[] = [];
  for (let i = 0; i < 8; i++) {
    if ((FLAT_CORNERS as readonly number[]).includes(base.cp[i])) {
      flatPos.push(i);
    }
  }

  const edgeCands: Array<{
    ep: number[];
    eo0: number;
    ud0: number;
    baseLb: number;
  }> = [];
  const remap = new Int8Array(12);

  for (let p0 = 0; p0 < 6; p0++) {
    const a0 = PERMS3[p0];
    for (let p1 = 0; p1 < 6; p1++) {
      const a1 = PERMS3[p1];
      for (let p2 = 0; p2 < 6; p2++) {
        const a2 = PERMS3[p2];
        const par012 = a0[3] ^ a1[3] ^ a2[3];
        for (let p3 = 0; p3 < 6; p3++) {
          const a3 = PERMS3[p3];
          if ((par012 ^ a3[3]) !== 0) continue; // Exact even edge-relabeling parity
          const ps = [a0, a1, a2, a3];
          for (let gi = 0; gi < 4; gi++) {
            const g = EDGE_GROUPS[gi];
            const a = ps[gi];
            remap[g[0]] = g[a[0]];
            remap[g[1]] = g[a[1]];
            remap[g[2]] = g[a[2]];
          }
          const ep = new Array<number>(12);
          const eo = new Array<number>(12);
          for (let i = 0; i < 12; i++) {
            const oldId = base.ep[i];
            const newId = remap[oldId];
            ep[i] = newId;
            eo[i] = base.eo[i] ^ EDGE_TAG[oldId] ^ EDGE_TAG[newId];
          }
          const eo0 = edgeOrientationCoord({
            cp: base.cp,
            co: base.co,
            ep,
            eo,
          });
          const ud0 = udSliceCoord({
            cp: base.cp,
            co: base.co,
            ep,
            eo,
          });
          const baseLb = Math.max(
            kTables.eoUdPrune[eo0 * 495 + ud0],
            mmTables.udOddPrune[(ud0 << 4) | mask0]
          );
          edgeCands.push({ ep, eo0, ud0, baseLb });
        }
      }
    }
  }

  edgeCands.sort((a, b) => a.baseLb - b.baseLb);
  const topEdges = edgeCands.slice(0, maxModels);

  const models: MMModelVariant[] = [];
  for (const ec of topEdges) {
    let bestCo = -1;
    let bestLb = 99;
    for (let d0 = 0; d0 < 3; d0++) {
      for (let d1 = 0; d1 < 3; d1++) {
        for (let d2 = 0; d2 < 3; d2++) {
          const d3 = (6 - d0 - d1 - d2) % 3;
          const co = base.co.slice();
          co[flatPos[0]] = (co[flatPos[0]] + d0) % 3;
          co[flatPos[1]] = (co[flatPos[1]] + d1) % 3;
          co[flatPos[2]] = (co[flatPos[2]] + d2) % 3;
          co[flatPos[3]] = (co[flatPos[3]] + d3) % 3;
          const co0 = cornerOrientationCoord({
            cp: base.cp,
            co,
            ep: ec.ep,
            eo: base.eo,
          });
          const lb = Math.max(
            ec.baseLb,
            kTables.coUdPrune[co0 * 495 + ec.ud0]
          );
          if (lb < bestLb) {
            bestLb = lb;
            bestCo = co0;
          }
        }
      }
    }
    models.push({
      cp: base.cp,
      ep: ec.ep,
      co0: bestCo,
      eo0: ec.eo0,
      ud0: ec.ud0,
      lb: bestLb,
    });
  }

  return models.sort((a, b) => a.lb - b.lb);
}

// Legacy fallback tables for guaranteed completeness on rare extreme timeouts
const ALL_24_ROTATIONS: readonly Quaternion[] = (() => {
  const dirs: readonly CubeRotationStep[][] = [
    [],
    ['y'],
    ['y2'],
    ["y'"],
    ['x'],
    ['x', 'y'],
    ['x', 'y2'],
    ['x', "y'"],
    ["x'"],
    ["x'", 'y'],
    ["x'", 'y2'],
    ["x'", "y'"],
    ['x2'],
    ['x2', 'y'],
    ['x2', 'y2'],
    ['x2', "y'"],
    ['z'],
    ['z', 'y'],
    ['z', 'y2'],
    ['z', "y'"],
    ["z'"],
    ["z'", 'y'],
    ["z'", 'y2'],
    ["z'", "y'"],
  ];
  return dirs.map(composeCubeRotation);
})();

const BASE_U_180 = Array(5).fill("R U R' U").join(' ');
const BASE_FR_90 = "R' L F R L' U' D B' F R' B F' U D'";

let cachedCenter180ByFace: Map<Face, TwistyMove[]> | null = null;
let cachedCenter90Macros: TwistyMove[][] | null = null;

function getCenterAlignmentTables(): {
  single180: Map<Face, TwistyMove[]>;
  pair90: TwistyMove[][];
} {
  if (cachedCenter180ByFace && cachedCenter90Macros) {
    return {
      single180: cachedCenter180ByFace,
      pair90: cachedCenter90Macros,
    };
  }

  const single180 = new Map<Face, TwistyMove[]>();
  const s0 = DEF.pieces.map((p) => ({
    id: p.id,
    position: [...p.homePos] as [number, number, number],
    quat: [0, 0, 0, 1] as [number, number, number, number],
  }));

  for (const q of ALL_24_ROTATIONS) {
    const seq = parseTwistyMoves(DEF, rotateMoveNotationByQuat(BASE_U_180, q));
    const nx = applyTwistyMoves(DEF, s0, seq);
    const twisted = FACES.filter(
      (f) => getCenterTwists(nx)[FACES.indexOf(f)] === 2
    );
    if (twisted.length === 1 && !single180.has(twisted[0])) {
      single180.set(twisted[0], seq);
    }
  }

  const pair90: TwistyMove[][] = [];
  const seenPairKey = new Set<string>();
  for (const q of ALL_24_ROTATIONS) {
    const seq = parseTwistyMoves(DEF, rotateMoveNotationByQuat(BASE_FR_90, q));
    const nx = applyTwistyMoves(DEF, s0, seq);
    const key = getCenterTwists(nx).join('');
    if (!seenPairKey.has(key)) {
      seenPairKey.add(key);
      pair90.push(seq);
    }
  }

  cachedCenter180ByFace = single180;
  cachedCenter90Macros = pair90;
  return { single180, pair90 };
}

function toMMMove(mv: { face: Face; turn: 1 | 2 | 3 }): TwistyMove {
  const tok = `${mv.face}${mv.turn === 2 ? '2' : mv.turn === 3 ? "'" : ''}`;
  const found = DEF.moveMap.get(tok);
  if (!found) throw new Error(`Missing Mastermorphix move "${tok}"`);
  return found;
}

const TETRA_ROT_120 = new Quaternion().setFromRotationMatrix(
  new Matrix4().makeBasis(
    new Vector3(0, 1, 0),
    new Vector3(0, 0, 1),
    new Vector3(1, 0, 0)
  )
);
const TETRA_ROT_240 = TETRA_ROT_120.clone().invert();
const TETRA_ID = new Quaternion();

function conjugateMMState(
  pieces: readonly TwistyPieceState[],
  q: Quaternion
): TwistyPieceState[] {
  const qInv = q.clone().invert();
  const pq = new Quaternion();
  const pv = new Vector3();
  return pieces.map((p) => {
    const [, coordsStr] = p.id.split(':');
    const [hx, hy, hz] = coordsStr.split(',').map(Number);
    pv.set(hx, hy, hz).applyQuaternion(q);
    const nhx = Math.round(pv.x);
    const nhy = Math.round(pv.y);
    const nhz = Math.round(pv.z);
    pv.set(p.position[0], p.position[1], p.position[2]).applyQuaternion(q);
    pq.set(p.quat[0], p.quat[1], p.quat[2], p.quat[3]);
    pq.premultiply(q).multiply(qInv);
    return {
      id: `mm:${nhx},${nhy},${nhz}`,
      position: [pv.x, pv.y, pv.z],
      quat: [pq.x, pq.y, pq.z, pq.w],
    };
  });
}

function runSupercubeSearchOnState(
  statePieces: readonly TwistyPieceState[],
  kTables: FastKociembaTables,
  mmTables: MastermorphixSuperTables,
  timeNoSolMs: number,
  timeWithSolMs: number
): { moves: TwistyMove[]; p1Len: number } | null {
  const tSearchStart = performance.now();

  const startTwists = getCenterTwists(statePieces);
  const baseCubies = toVirtualCubieState(statePieces);
  const baseModel = cubieStateToModel(baseCubies);
  const mask0 =
    (startTwists[2] & 1) |
    ((startTwists[3] & 1) << 1) |
    ((startTwists[4] & 1) << 2) |
    ((startTwists[5] & 1) << 3);

  const models = buildDiverseMMModels(baseModel, mask0, kTables, mmTables, 200);

  const {
    coMove,
    eoMove,
    udMove,
    eoUdPrune,
    coUdPrune,
    cpMove,
    ep8Move,
    udPermMove,
    cpUdPrune,
    allCpPerm,
    allEpPerm,
  } = kTables;
  const {
    udOddPrune,
    epUdPrune,
    cpSidePrune,
    cpUdCPrune,
    epSidePrune,
    epUdCPrune,
    udCPrune,
    htLo,
    htHi,
    htVal,
  } = mmTables;

  const cpTmp1 = new Int8Array(8);
  const cpTmp2 = new Int8Array(8);
  const epTmp1 = new Int8Array(12);
  const epTmp2 = new Int8Array(12);
  const p1 = new Int8Array(14);
  const p2Path = new Int8Array(18);

  let bestSol: number[] | null = null;
  let bestLen = 28;
  let bestP1Len = 0;

  let curRv = models[0];
  let rvHits = 0;
  let timedOut = false;
  let p1Nodes = 0;
  let p2Nodes = 0;
  let p2Limit = 0;
  let p2TailVal = -1;
  let p2FoundLen = 0;

  const TARGET_LEN = 21;

  function dfs2(
    cp: number,
    ep: number,
    u: number,
    c: number,
    gg: number,
    bound: number,
    lff: number
  ): number {
    if (++p2Nodes > p2Limit) return 1e9;
    const rem = bound - gg;
    if (rem <= REV_DEPTH) {
      const hit = htGet(htLo, htHi, htVal, (cp * 24 + u) * 256 + c, ep);
      if (hit !== -1 && (hit & 15) <= rem) {
        p2TailVal = hit;
        p2FoundLen = gg;
        return -1;
      }
      if (rem === REV_DEPTH) return bound + 1;
    }
    const hh = Math.max(
      cpUdPrune[cp * 24 + u],
      epUdPrune[ep * 24 + u],
      cpSidePrune[(cp << 4) | (c >> 4)],
      cpUdCPrune[(cp << 4) | (c & 15)],
      epSidePrune[(ep << 4) | (c >> 4)],
      epUdCPrune[(ep << 4) | (c & 15)],
      udCPrune[(u << 8) | c]
    );
    if (gg + hh > bound) return gg + hh;

    let minNext = 1e9;
    const redBase = (lff + 1) * 6;
    const cpB = cp * 10;
    const epB = ep * 10;
    const uB = u * 10;
    for (let mi = 0; mi < 10; mi++) {
      const fi = P2_FI[mi];
      if (REDUNDANT[redBase + fi]) continue;
      p2Path[gg] = mi;
      const r = dfs2(
        cpMove[cpB + mi],
        ep8Move[epB + mi],
        udPermMove[uB + mi],
        applyP2Center(c, mi),
        gg + 1,
        bound,
        fi
      );
      if (r === -1) return -1;
      if (r < minNext) minNext = r;
      if (p2Nodes > p2Limit) return 1e9;
    }
    return minNext;
  }

  function dfs1(
    co: number,
    eo: number,
    ud: number,
    mask: number,
    g: number,
    bound: number,
    lf: number
  ): boolean {
    if ((++p1Nodes & 8191) === 0) {
      const elapsed = performance.now() - tSearchStart;
      if (elapsed > (bestSol ? timeWithSolMs : timeNoSolMs)) {
        timedOut = true;
        return true;
      }
    }
    if (g === bound) {
      if (co === 0 && eo === 0 && ud === SOLVED_UD_SLICE && mask === 0) {
        rvHits++;
        let cA = cpTmp1;
        let cB = cpTmp2;
        let eA = epTmp1;
        let eB = epTmp2;
        for (let i = 0; i < 8; i++) cA[i] = curRv.cp[i];
        for (let i = 0; i < 12; i++) eA[i] = curRv.ep[i];
        const tw = [
          startTwists[0],
          startTwists[1],
          startTwists[2],
          startTwists[3],
          startTwists[4],
          startTwists[5],
        ];
        for (let k = 0; k < g; k++) {
          const mv = p1[k];
          const cP = allCpPerm[mv];
          const eP = allEpPerm[mv];
          for (let q = 0; q < 8; q++) cB[q] = cA[cP[q]];
          for (let q = 0; q < 12; q++) eB[q] = eA[eP[q]];
          const tC = cA;
          cA = cB;
          cB = tC;
          const tE = eA;
          eA = eB;
          eB = tE;
          const f = ALL_FI[mv];
          tw[f] = (tw[f] + ALL_TR[mv]) & 3;
        }
        const cp0 = rank8Perm(cA as unknown as number[]);
        const ep0 = rank8Perm(eA as unknown as number[]);
        const u0 = rank4Perm(
          eA[8] - 8,
          eA[9] - 8,
          eA[10] - 8,
          eA[11] - 8
        );
        const c0 = packP2Center(tw[0], tw[1], tw[2], tw[3], tw[4], tw[5]);
        const maxP2 = Math.min(18, bestLen - 1 - g);
        if (maxP2 >= 0) {
          const quickHit = htGet(
            htLo,
            htHi,
            htVal,
            (cp0 * 24 + u0) * 256 + c0,
            ep0
          );
          if (quickHit !== -1 && (quickHit & 15) <= maxP2) {
            const sol: number[] = [];
            for (let k = 0; k < g; k++) sol.push(p1[k]);
            const tLen = quickHit & 15;
            let tv = quickHit >> 4;
            for (let k = 0; k < tLen; k++) {
              sol.push(P2_TO_ALL_IDX[tv & 15]);
              tv >>= 4;
            }
            if (sol.length < bestLen) {
              bestSol = sol;
              bestLen = sol.length;
              bestP1Len = g;
            }
            if (
              bestLen <= TARGET_LEN ||
              performance.now() - tSearchStart > timeWithSolMs
            ) {
              return true;
            }
          } else {
            const h0 = Math.max(
              cpUdPrune[cp0 * 24 + u0],
              epUdPrune[ep0 * 24 + u0],
              cpSidePrune[(cp0 << 4) | (c0 >> 4)],
              cpUdCPrune[(cp0 << 4) | (c0 & 15)],
              epSidePrune[(ep0 << 4) | (c0 >> 4)],
              epUdCPrune[(ep0 << 4) | (c0 & 15)],
              udCPrune[(u0 << 8) | c0]
            );
            const hCap =
              bestSol !== null
                ? 11
                : performance.now() - tSearchStart > timeNoSolMs * 0.5
                  ? 14
                  : 12;
            if (h0 <= Math.min(maxP2, hCap)) {
              p2Nodes = 0;
              p2Limit = bestSol ? 2500 : 7500;
              for (let b = Math.max(h0, REV_DEPTH + 1); b <= maxP2; b++) {
                p2TailVal = -1;
                const r = dfs2(cp0, ep0, u0, c0, 0, b, lf);
                if (r === -1) {
                  const sol: number[] = [];
                  for (let k = 0; k < g; k++) sol.push(p1[k]);
                  for (let k = 0; k < p2FoundLen; k++) {
                    sol.push(P2_TO_ALL_IDX[p2Path[k]]);
                  }
                  const tLen = p2TailVal & 15;
                  let tv = p2TailVal >> 4;
                  for (let k = 0; k < tLen; k++) {
                    sol.push(P2_TO_ALL_IDX[tv & 15]);
                    tv >>= 4;
                  }
                  if (sol.length < bestLen) {
                    bestSol = sol;
                    bestLen = sol.length;
                    bestP1Len = g;
                  }
                  if (
                    bestLen <= TARGET_LEN ||
                    performance.now() - tSearchStart > timeNoSolMs * 0.5
                  ) {
                    return true;
                  }
                  break;
                }
                if (r >= 1e9) break;
              }
            }
          }
        }
        if (rvHits >= 80) return true;
      }
      return false;
    }

    const coB = co * 18;
    const eoB = eo * 18;
    const udB = ud * 18;
    const rem = bound - g - 1;
    const redBase = (lf + 1) * 6;
    for (let mi = 0; mi < 18; mi++) {
      const fi = ALL_FI[mi];
      if (REDUNDANT[redBase + fi]) continue;
      const nud = udMove[udB + mi];
      const nm = fi >= 2 && (ALL_TR[mi] & 1) ? mask ^ (1 << (fi - 2)) : mask;
      if (udOddPrune[(nud << 4) | nm] > rem) continue;
      const neo = eoMove[eoB + mi];
      if (eoUdPrune[neo * 495 + nud] > rem) continue;
      const nco = coMove[coB + mi];
      if (coUdPrune[nco * 495 + nud] > rem) continue;
      p1[g] = mi;
      if (dfs1(nco, neo, nud, nm, g + 1, bound, fi)) return true;
    }
    return false;
  }

  for (let depth = models[0]?.lb ?? 0; depth <= 11; depth++) {
    if (bestSol && depth >= bestLen - 4) break;
    if (performance.now() - tSearchStart > (bestSol ? timeWithSolMs : timeNoSolMs)) {
      break;
    }

    for (const rv of models) {
      if (rv.lb > depth) continue;
      if (performance.now() - tSearchStart > (bestSol ? timeWithSolMs : timeNoSolMs)) {
        break;
      }

      curRv = rv;
      rvHits = 0;
      timedOut = false;
      dfs1(rv.co0, rv.eo0, rv.ud0, mask0, 0, depth, -1);
      if (
        timedOut ||
        (bestSol &&
          (bestLen <= TARGET_LEN ||
            performance.now() - tSearchStart > timeWithSolMs))
      ) {
        break;
      }
    }
    if (
      bestSol &&
      (bestLen <= TARGET_LEN || performance.now() - tSearchStart > timeWithSolMs)
    ) {
      break;
    }
  }

  if (!bestSol) return null;
  return {
    moves: (bestSol as number[]).map((i) => toMMMove(ALL_KOCIEMBA_MOVES[i])),
    p1Len: bestP1Len,
  };
}

/**
 * State-driven Mastermorphix solver using Supercube-aware Kociemba search
 * across Mastermorphix's congruent 3-edge / flat-corner symmetries (<= 20-25 moves),
 * with Kociemba + center-commutator fallback for 100% completeness.
 */
export function solveMastermorphixState(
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

  const kTables = getFastKociembaTables();
  const mmTables = getMMTables(kTables);

  // Try UD-axis first (340ms max if unsolved, 130ms max refinement), then A4 120°/240° symmetries
  const axes: Array<{ q: Quaternion; noSolMs: number; withSolMs: number }> = [
    { q: TETRA_ID, noSolMs: 360, withSolMs: 130 },
    { q: TETRA_ROT_120, noSolMs: 320, withSolMs: 80 },
    { q: TETRA_ROT_240, noSolMs: 320, withSolMs: 80 },
  ];

  for (const { q, noSolMs, withSolMs } of axes) {
    const rotPieces = q === TETRA_ID ? cur : conjugateMMState(cur, q);
    const res = runSupercubeSearchOnState(
      rotPieces,
      kTables,
      mmTables,
      noSolMs,
      withSolMs
    );
    if (!res) continue;

    const invQ = q.clone().invert();
    const unrotMoves =
      q === TETRA_ID
        ? res.moves
        : parseTwistyMoves(
            DEF,
            rotateMoveNotationByQuat(
              res.moves.map((m) => m.notation).join(' '),
              invQ
            )
          );
    const optimized = optimizeTwistyMoves(DEF, unrotMoves);
    const verified = isTwistySolved(DEF, applyTwistyMoves(DEF, cur, optimized));
    if (verified) {
      const p1Applied = Math.min(res.p1Len, optimized.length);
      return {
        moves: optimized,
        stages: [
          { name: 'Supercube Kociemba Phase 1', moveCount: p1Applied },
          {
            name: 'Supercube Kociemba Phase 2',
            moveCount: optimized.length - p1Applied,
          },
        ],
        verified: true,
        ms: Math.max(0.1, performance.now() - t0),
      };
    }
  }

  // Fallback: standard fast Kociemba (~20 moves) + compact center twist alignment
  const baseCubies = toVirtualCubieState(cur);
  const baseModel = cubieStateToModel(baseCubies);
  const resK = solveKociemba(baseModel);
  if (!resK) {
    return {
      moves: [],
      stages: [],
      verified: false,
      ms: performance.now() - t0,
      error: 'Mastermorphix Kociemba fallback failed',
    };
  }

  let fallbackState = applyTwistyMoves(DEF, cur, resK.moves.map(toMMMove));
  const fallbackMoves: TwistyMove[] = resK.moves.map(toMMMove);
  const stages: SolverStageResult[] = [
    { name: 'Kociemba 3x3 Phase', moveCount: fallbackMoves.length },
  ];

  const { single180, pair90 } = getCenterAlignmentTables();
  let alignCount = 0;
  const oddKey = (st: readonly TwistyPieceState[]) =>
    getCenterTwists(st)
      .map((k) => k & 1)
      .join('');

  if (oddKey(fallbackState) !== '000000') {
    const pFix = macroBfsSolve<TwistyPieceState[], TwistyMove>({
      start: fallbackState,
      macros: pair90,
      apply: (st, mvs) => applyTwistyMoves(DEF, st, mvs),
      keyOf: oddKey,
      isGoal: (st) => oddKey(st) === '000000',
      maxStates: 128,
    });
    if (pFix) {
      fallbackState = applyTwistyMoves(DEF, fallbackState, pFix);
      fallbackMoves.push(...pFix);
      alignCount += pFix.length;
    }
  }

  const finalTwists = getCenterTwists(fallbackState);
  for (let fi = 0; fi < 6; fi++) {
    if (finalTwists[fi] === 2) {
      const twSeq = single180.get(FACES[fi]);
      if (twSeq) {
        fallbackState = applyTwistyMoves(DEF, fallbackState, twSeq);
        fallbackMoves.push(...twSeq);
        alignCount += twSeq.length;
      }
    }
  }

  stages.push({ name: 'Center Orientation Alignment', moveCount: alignCount });
  const optimized = optimizeTwistyMoves(DEF, fallbackMoves);
  const verified = isTwistySolved(DEF, applyTwistyMoves(DEF, cur, optimized));

  return {
    moves: optimized,
    stages,
    verified,
    ms: Math.max(0.1, performance.now() - t0),
    error: verified ? undefined : 'Mastermorphix solution failed verification',
  };
}
