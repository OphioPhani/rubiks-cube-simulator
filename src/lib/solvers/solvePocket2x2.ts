import { Quaternion, Vector3 } from 'three';
import {
  applyTwistyMove,
  applyTwistyMoves,
  cloneTwistyPieces,
  createSolvedTwistyState,
  isTwistySolved,
} from '../puzzles/genericEngine';
import { POCKET_2X2_DEFINITION } from '../puzzles/pocket2x2';
import type { TwistyMove, TwistyPieceState } from '../puzzles/types';
import { optimizeTwistyMoves } from './optimizeMoves';
import { composeCubeRotation, type CubeRotationStep } from './search';
import type { SolverStageResult, StateSolveResult } from './types';

const DEF = POCKET_2X2_DEFINITION;

// Fix DBL corner (p2:-0.5,-0.5,-0.5, index 0) and search over <U, R, F>
const URF_MOVE_IDS = ['U', "U'", 'U2', 'R', "R'", 'R2', 'F', "F'", 'F2'] as const;
const OPP_TWIN_IDS = ['D', "D'", 'D2', 'L', "L'", 'L2', 'B', "B'", 'B2'] as const;
const URF_MOVES: readonly TwistyMove[] = URF_MOVE_IDS.map((id) => DEF.moveMap.get(id)!);
const OPP_MOVES: readonly TwistyMove[] = OPP_TWIN_IDS.map((id) => DEF.moveMap.get(id)!);
const ALL_2X2_MOVES: readonly TwistyMove[] = DEF.moves;

const DBL_PIECE_ID = 'p2:-0.5,-0.5,-0.5';

const ROTATION_STEPS: readonly CubeRotationStep[][] = [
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

const CUBE_ROTS: readonly Quaternion[] = ROTATION_STEPS.map(composeCubeRotation);
const CUBE_INV_ROTS: readonly Quaternion[] = CUBE_ROTS.map((q) =>
  q.clone().invert()
);

// Precompute corner slots (0..7) mapped from DEF.pieces home positions
const PIECE_IDX_BY_ID = new Map(DEF.pieces.map((p, i) => [p.id, i] as const));
const PIECE_Y_HOME_SIGN: readonly (1 | -1)[] = DEF.pieces.map((p) =>
  p.homePos[1] > 0 ? 1 : -1
);

function posToSlot(pos: readonly [number, number, number]): number {
  return (pos[0] > 0 ? 1 : 0) | (pos[1] > 0 ? 2 : 0) | (pos[2] > 0 ? 4 : 0);
}

// Verify DBL is at slot 0; build slotByPieceIdx
const SLOT_TO_HOME_PIECE = new Array<number>(8);
for (let i = 0; i < 8; i++) {
  SLOT_TO_HOME_PIECE[posToSlot(DEF.pieces[i].homePos)] = i;
}

const DIVS_7 = [720, 120, 24, 6, 2, 1, 1] as const;

function rank7(arr: readonly number[]): number {
  let rank = 0;
  let mask = 0;
  for (let i = 0; i < 7; i++) {
    const v = arr[i];
    let sm = 0;
    for (let j = 0; j < v; j++) if ((mask & (1 << j)) === 0) sm++;
    rank = rank * (7 - i) + sm;
    mask |= 1 << v;
  }
  return rank;
}

function unrank7(rank: number): number[] {
  const avail = [0, 1, 2, 3, 4, 5, 6];
  const out = new Array<number>(7);
  let r = rank;
  for (let i = 0; i < 7; i++) {
    const idx = (r / DIVS_7[i]) | 0;
    r %= DIVS_7[i];
    out[i] = avail.splice(idx, 1)[0];
  }
  return out;
}

function quatToRotIdx(q: Quaternion): number {
  for (let i = 0; i < 24; i++) {
    const c = CUBE_ROTS[i];
    if (Math.abs(q.x * c.x + q.y * c.y + q.z * c.z + q.w * c.w) > 0.99) {
      return i;
    }
  }
  throw new Error('Quaternion does not align with cube rotation group');
}

const _q = new Quaternion();
const _v = new Vector3();

/**
 * Extracts normalized (DBL fixed at slot 0, quat=I) 7-corner permutation & orientation
 * along with the starting cube frame rotation index q0 in 0..23.
 */
function encode2x2State(pieces: readonly TwistyPieceState[]): {
  code: number;
  q0: number;
} {
  const dbl = pieces.find((p) => p.id === DBL_PIECE_ID);
  if (!dbl) throw new Error('Missing DBL corner on 2x2');
  const dblQ = new Quaternion(dbl.quat[0], dbl.quat[1], dbl.quat[2], dbl.quat[3]);
  const q0 = quatToRotIdx(dblQ);
  const invQ = CUBE_INV_ROTS[q0];

  const slotToRelIdx = new Array<number>(7);
  const slotOri = new Array<number>(7);

  for (const p of pieces) {
    if (p.id === DBL_PIECE_ID) continue;
    const rawIdx = PIECE_IDX_BY_ID.get(p.id)!;
    // Map piece index relative to non-DBL ordering 0..6
    const pieceHomeSlot = posToSlot(DEF.pieces[rawIdx].homePos);
    const relPiece = pieceHomeSlot - 1; // since DBL is slot 0, slots 1..7 map to 0..6

    _v.set(p.position[0], p.position[1], p.position[2]).applyQuaternion(invQ);
    const curSlot = posToSlot([_v.x, _v.y, _v.z]);
    if (curSlot === 0) throw new Error('Normalized 2x2 collided with DBL slot 0');

    _q.set(p.quat[0], p.quat[1], p.quat[2], p.quat[3]).premultiply(invQ);
    _v.set(0, PIECE_Y_HOME_SIGN[rawIdx], 0).applyQuaternion(_q);

    // Axis of corner's Y sticker: 0=Y, 1=X, 2=Z
    const ori =
      Math.abs(_v.y) > 0.7 ? 0 : Math.abs(_v.x) > 0.7 ? 1 : 2;

    slotToRelIdx[curSlot - 1] = relPiece;
    slotOri[curSlot - 1] = ori;
  }

  const cp = rank7(slotToRelIdx);
  let co = 0;
  for (let i = 0; i < 7; i++) {
    co = co * 3 + slotOri[i];
  }
  return { code: cp * 2187 + co, q0 };
}

interface Pocket2x2Tables {
  cpMove: Uint16Array; // 5040 * 9
  coMove: Uint16Array; // 2187 * 9
  revTable: Map<number, number>; // stateCode -> (depth << 12) | firstMoveIdx (for depth 1..5)
  oppRotIdx: number[]; // oppRotIdx[mi] = cube rotation produced by applying OPP_MOVES[mi]
  multRot: number[][]; // 24x24 group multiplication table
  worldUrfMove: TwistyMove[][]; // worldUrfMove[q][mi] = URF[mi] conjugated by CUBE_ROTS[q]
  worldOppMove: TwistyMove[][]; // worldOppMove[q][mi] = OPP[mi] conjugated by CUBE_ROTS[q]
  rotAlignSeq: TwistyMove[][]; // rotAlignSeq[q] = shortest whole-cube rotation pairs from q -> 0
  solvedCode: number;
}

let cachedTables: Pocket2x2Tables | null = null;

function getPocket2x2Tables(): Pocket2x2Tables {
  if (cachedTables) return cachedTables;

  const s0 = createSolvedTwistyState(DEF);
  const { code: solvedCode } = encode2x2State(s0);

  // Determine exact slot permutation & axis-ori permutation for each of the 9 <U, R, F> moves
  const moveSlotPerm: number[][] = [];
  const moveAxisMap: number[][] = []; // moveAxisMap[mi][srcAxis] = dstAxis (0:Y, 1:X, 2:Z)

  for (let mi = 0; mi < 9; mi++) {
    const mv = URF_MOVES[mi];
    const after = applyTwistyMove(DEF, s0, mv);
    const slotPerm = new Array<number>(7);

    // after[pieceIdx] moved from home slot -> new slot
    for (let s = 1; s < 8; s++) {
      const homePieceIdx = SLOT_TO_HOME_PIECE[s];
      const moved = after[homePieceIdx];
      const dstSlot = posToSlot(moved.position);
      // pull model: new[dstSlot - 1] = old[s - 1]
      slotPerm[dstSlot - 1] = s - 1;
    }
    moveSlotPerm.push(slotPerm);

    // How does mv.axis / mv.angle rotate the 3 world coordinate axes {Y=0, X=1, Z=2}?
    const rotQ = new Quaternion().setFromAxisAngle(
      new Vector3(mv.axis[0], mv.axis[1], mv.axis[2]),
      mv.angle
    );
    const axisMap = [0, 1, 2].map((axIdx) => {
      if (axIdx === 0) _v.set(0, 1, 0);
      else if (axIdx === 1) _v.set(1, 0, 0);
      else _v.set(0, 0, 1);
      _v.applyQuaternion(rotQ);
      return Math.abs(_v.y) > 0.7 ? 0 : Math.abs(_v.x) > 0.7 ? 1 : 2;
    });
    moveAxisMap.push(axisMap);
  }

  // Track which slots 1..7 move on each of the 9 moves
  const moveAffectedDstSlot = URF_MOVES.map((mv) => {
    const aff = new Array<boolean>(7).fill(false);
    for (let s = 1; s < 8; s++) {
      const pIdx = SLOT_TO_HOME_PIECE[s];
      if (DEF.isPieceAffected(s0[pIdx], mv)) {
        const after = applyTwistyMove(DEF, s0, mv)[pIdx];
        aff[posToSlot(after.position) - 1] = true;
      }
    }
    return aff;
  });

  // Build cpMove[5040 * 9]
  const cpMove = new Uint16Array(5040 * 9);
  const tmpP = new Array<number>(7);
  for (let r = 0; r < 5040; r++) {
    const perm = unrank7(r);
    const base = r * 9;
    for (let mi = 0; mi < 9; mi++) {
      const sp = moveSlotPerm[mi];
      for (let d = 0; d < 7; d++) tmpP[d] = perm[sp[d]];
      cpMove[base + mi] = rank7(tmpP);
    }
  }

  // Build coMove[2187 * 9]
  const coMove = new Uint16Array(2187 * 9);
  const curOri = new Array<number>(7);
  const nxtOri = new Array<number>(7);
  for (let c = 0; c < 2187; c++) {
    let tmp = c;
    for (let i = 6; i >= 0; i--) {
      curOri[i] = tmp % 3;
      tmp = (tmp / 3) | 0;
    }
    const base = c * 9;
    for (let mi = 0; mi < 9; mi++) {
      const sp = moveSlotPerm[mi];
      const axMap = moveAxisMap[mi];
      const aff = moveAffectedDstSlot[mi];
      let code = 0;
      for (let d = 0; d < 7; d++) {
        const srcOri = curOri[sp[d]];
        nxtOri[d] = aff[d] ? axMap[srcOri] : srcOri;
        code = code * 3 + nxtOri[d];
      }
      coMove[base + mi] = code;
    }
  }

  // Build depth-5 reverse table from solved using URF_MOVES
  const stepState = (code: number, mi: number): number => {
    const cp = (code / 2187) | 0;
    const co = code - cp * 2187;
    return cpMove[cp * 9 + mi] * 2187 + coMove[co * 9 + mi];
  };

  const revTable = new Map<number, number>();
  revTable.set(solvedCode, 0);
  const frontierStates: number[] = [solvedCode];
  const frontierLastFace: number[] = [-1];
  let qHead = 0;

  for (let depth = 1; depth <= 5; depth++) {
    const levelEnd = frontierStates.length;
    while (qHead < levelEnd) {
      const s = frontierStates[qHead];
      const lf = frontierLastFace[qHead];
      qHead += 1;

      for (let mi = 0; mi < 9; mi++) {
        const faceGrp = (mi / 3) | 0;
        if (faceGrp === lf) continue;
        // Applying mi forward to get s from prevState means prevState = apply(s, inv(mi))?
        // Actually in reverse BFS starting from solved: applying inv(mi) moves outward from solved!
        // To move back from that reached state toward solved, the forward move to take is mi!
        const invMi =
          mi % 3 === 0 ? mi + 1 : mi % 3 === 1 ? mi - 1 : mi;
        const ns = stepState(s, invMi);
        if (!revTable.has(ns)) {
          revTable.set(ns, (depth << 4) | mi);
          frontierStates.push(ns);
          frontierLastFace.push(faceGrp);
        }
      }
    }
  }

  // Precompute frame rotation delta & 24x24 multiplication table
  const oppRotIdx: number[] = [];
  for (let mi = 0; mi < 9; mi++) {
    const opp = OPP_MOVES[mi];
    const dbl = applyTwistyMove(DEF, s0, opp).find((p) => p.id === DBL_PIECE_ID)!;
    oppRotIdx.push(
      quatToRotIdx(new Quaternion(dbl.quat[0], dbl.quat[1], dbl.quat[2], dbl.quat[3]))
    );
  }

  const multRot: number[][] = Array.from({ length: 24 }, () => new Array<number>(24));
  const tmpMult = new Quaternion();
  for (let a = 0; a < 24; a++) {
    for (let b = 0; b < 24; b++) {
      tmpMult.multiplyQuaternions(CUBE_ROTS[a], CUBE_ROTS[b]);
      multRot[a][b] = quatToRotIdx(tmpMult);
    }
  }

  // Conjugate any move mv by CUBE_ROTS[q]: rotate mv.axis by CUBE_ROTS[q] and find matching TwistyMove
  const findRotatedMove = (mv: TwistyMove, rotIdx: number): TwistyMove => {
    _v.set(mv.axis[0], mv.axis[1], mv.axis[2]).applyQuaternion(CUBE_ROTS[rotIdx]);
    for (const cand of ALL_2X2_MOVES) {
      const dot = _v.x * cand.axis[0] + _v.y * cand.axis[1] + _v.z * cand.axis[2];
      if (dot > 0.99 && Math.abs(cand.angle - mv.angle) < 1e-4) return cand;
    }
    throw new Error(`No rotated 2x2 move found for ${mv.id} under q=${rotIdx}`);
  };

  const worldUrfMove: TwistyMove[][] = Array.from({ length: 24 }, (_, q) =>
    URF_MOVES.map((mv) => findRotatedMove(mv, q))
  );
  const worldOppMove: TwistyMove[][] = Array.from({ length: 24 }, (_, q) =>
    OPP_MOVES.map((mv) => findRotatedMove(mv, q))
  );

  // Precompute shortest whole-cube reorientation pairs mapping q -> 0 (note left/right invariance on solved cube)
  const rotAlignSeq: TwistyMove[][] = Array.from({ length: 24 }, () => []);
  const rotVisited = new Uint8Array(24);
  const rotQ: number[] = [0];
  rotVisited[0] = 1;
  let rh = 0;
  while (rh < rotQ.length) {
    const curQ = rotQ[rh++];
    // Going from curQ -> 0 is stored at rotAlignSeq[curQ].
    // If curQ is reached, test every whole-cube rotation pair [worldUrf[0][inv], worldOpp[0][mi]] on solved DBL
    for (let mi = 0; mi < 9; mi++) {
      // Wait: applying (invUrf, opp) moves frame q -> q * oppRotIdx[mi], so to undo from nextQ -> curQ apply invPair!
      const invUrfIdx = mi % 3 === 0 ? mi + 1 : mi % 3 === 1 ? mi - 1 : mi;
      const pair = [URF_MOVES[invUrfIdx], OPP_MOVES[mi]];
      const nq = multRot[curQ][oppRotIdx[mi]];
      if (!rotVisited[nq]) {
        rotVisited[nq] = 1;
        const invPair = pair
          .slice()
          .reverse()
          .map((m) => DEF.moveMap.get(m.inverseId)!);
        rotAlignSeq[nq] = [...invPair, ...rotAlignSeq[curQ]];
        rotQ.push(nq);
      }
    }
  }

  cachedTables = {
    cpMove,
    coMove,
    revTable,
    oppRotIdx,
    multRot,
    worldUrfMove,
    worldOppMove,
    rotAlignSeq,
    solvedCode,
  };
  return cachedTables;
}

/**
 * Resolves global cube frame rotation to Q=0 using zero extra moves where possible
 * by substituting U/R/F turns with their opposite-face twins D'/L'/B'.
 */
function alignToWorldFrame(
  startPieces: readonly TwistyPieceState[],
  urfIdxs: readonly number[],
  q0: number,
  tables: Pocket2x2Tables
): TwistyMove[] {
  const n = urfIdxs.length;
  // DP: reach[step][q] = { prevQ, useOpp }
  const reach: Array<Array<{ prevQ: number; useOpp: boolean } | null>> =
    Array.from({ length: n + 1 }, () => new Array(24).fill(null));
  reach[0][q0] = { prevQ: -1, useOpp: false };

  for (let step = 0; step < n; step++) {
    const mi = urfIdxs[step];
    const oppDelta = tables.oppRotIdx[mi];
    for (let q = 0; q < 24; q++) {
      if (!reach[step][q]) continue;
      // Applying worldUrfMove[q][mi] preserves body frame q
      if (!reach[step + 1][q]) {
        reach[step + 1][q] = { prevQ: q, useOpp: false };
      }
      // Applying worldOppMove[q][mi] updates body frame q -> multRot[q][oppDelta]
      const nq = tables.multRot[q][oppDelta];
      if (!reach[step + 1][nq]) {
        reach[step + 1][nq] = { prevQ: q, useOpp: true };
      }
    }
  }

  let endQ = -1;
  if (reach[n][0]) {
    endQ = 0;
  } else {
    let bestExtra = 99;
    for (let q = 0; q < 24; q++) {
      if (!reach[n][q]) continue;
      const seqLen = tables.rotAlignSeq[q].length;
      if (seqLen < bestExtra) {
        bestExtra = seqLen;
        endQ = q;
      }
    }
  }

  const moves: TwistyMove[] = new Array(n);
  let curQ = endQ;
  for (let step = n - 1; step >= 0; step--) {
    const entry = reach[step + 1][curQ]!;
    const prevQ = entry.prevQ;
    moves[step] = entry.useOpp
      ? tables.worldOppMove[prevQ][urfIdxs[step]]
      : tables.worldUrfMove[prevQ][urfIdxs[step]];
    curQ = prevQ;
  }

  if (endQ !== 0) {
    // Check actual final DBL orientation and append shortest frame alignment
    const testAfter = applyTwistyMoves(DEF, startPieces, moves);
    const dbl = testAfter.find((p) => p.id === DBL_PIECE_ID)!;
    const remQ = quatToRotIdx(
      new Quaternion(dbl.quat[0], dbl.quat[1], dbl.quat[2], dbl.quat[3])
    );
    if (remQ !== 0) {
      moves.push(...tables.rotAlignSeq[remQ]);
    }
  }

  return moves;
}

/**
 * State-driven 2x2 Pocket Cube solver using exact Bidirectional BFS on <U, R, F>
 * (<= 11 moves HTM optimal) with zero-overhead opposite-face frame alignment.
 */
export function solvePocket2x2State(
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

  const tables = getPocket2x2Tables();
  const { code: startCode, q0 } = encode2x2State(cur);

  const stepState = (code: number, mi: number): number => {
    const cp = (code / 2187) | 0;
    const co = code - cp * 2187;
    return tables.cpMove[cp * 9 + mi] * 2187 + tables.coMove[co * 9 + mi];
  };

  let fwdIdxs: number[] = [];
  let meetCode = -1;

  if (tables.revTable.has(startCode)) {
    meetCode = startCode;
  } else {
    // Forward BFS up to depth 6 (covers all states <= 11 HTM!)
    const visited = new Set<number>([startCode]);
    const qState: number[] = [startCode];
    const qParent: number[] = [-1];
    const qMove: number[] = [-1];
    const qLastFace: number[] = [-1];
    let head = 0;

    outer: for (let depth = 1; depth <= 6; depth++) {
      const levelEnd = qState.length;
      while (head < levelEnd) {
        const idx = head++;
        const st = qState[idx];
        const lf = qLastFace[idx];

        for (let mi = 0; mi < 9; mi++) {
          const faceGrp = (mi / 3) | 0;
          if (faceGrp === lf) continue;
          const ns = stepState(st, mi);
          if (visited.has(ns)) continue;

          const nIdx = qState.length;
          visited.add(ns);
          qState.push(ns);
          qParent.push(idx);
          qMove.push(mi);
          qLastFace.push(faceGrp);

          if (tables.revTable.has(ns)) {
            const path: number[] = [];
            let p = nIdx;
            while (p > 0) {
              path.push(qMove[p]);
              p = qParent[p];
            }
            path.reverse();
            fwdIdxs = path;
            meetCode = ns;
            break outer;
          }
        }
      }
    }
  }

  if (meetCode < 0) {
    return {
      moves: [],
      stages: [],
      verified: false,
      ms: performance.now() - t0,
      error: '2x2 Bidirectional BFS did not reach reverse table',
    };
  }

  // Reconstruct reverse half from meetCode -> solved
  const revIdxs: number[] = [];
  let cursor = meetCode;
  while (cursor !== tables.solvedCode) {
    const packed = tables.revTable.get(cursor)!;
    const mi = packed & 15;
    revIdxs.push(mi);
    cursor = stepState(cursor, mi);
  }

  const allUrfIdxs = [...fwdIdxs, ...revIdxs];
  const alignedMoves = alignToWorldFrame(cur, allUrfIdxs, q0, tables);
  const optimized = optimizeTwistyMoves(DEF, alignedMoves);
  const verified = isTwistySolved(DEF, applyTwistyMoves(DEF, cur, optimized));

  const stages: SolverStageResult[] = [
    { name: 'Optimal Corner Search', moveCount: fwdIdxs.length },
    { name: 'Reverse Meet & Align', moveCount: Math.max(0, optimized.length - fwdIdxs.length) },
  ];

  return {
    moves: optimized,
    stages,
    verified,
    ms: Math.max(0.1, performance.now() - t0),
    error: verified ? undefined : '2x2 optimal solver failed verification',
  };
}
