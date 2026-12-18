import { Quaternion, Vector3 } from 'three';
import {
  applyTwistyMove,
  applyTwistyMoves,
  cloneTwistyPieces,
  createSolvedTwistyState,
  isTwistySolved,
} from '../puzzles/genericEngine';
import { SKEWB_DEFINITION } from '../puzzles/skewb';
import type { TwistyMove, TwistyPieceState } from '../puzzles/types';
import { optimizeTwistyMoves } from './optimizeMoves';
import type { SolverStageResult, StateSolveResult } from './types';

const DEF = SKEWB_DEFINITION;
const _q = new Quaternion();
const _v = new Vector3();

const SKEWB_MOVES: readonly TwistyMove[] = DEF.moves; // 8 moves: 4 axes * 2 dirs

const CENTER_IDS = [
  'sk:center:U',
  'sk:center:D',
  'sk:center:F',
  'sk:center:B',
  'sk:center:R',
  'sk:center:L',
] as const;

const FREE_CORNER_IDS = [
  'sk:corner:-1,1,1',
  'sk:corner:1,1,-1',
  'sk:corner:1,-1,1',
  'sk:corner:-1,-1,-1',
] as const;

const AXIS_CORNER_IDS = [
  'sk:corner:1,1,1',
  'sk:corner:1,-1,-1',
  'sk:corner:-1,1,-1',
  'sk:corner:-1,-1,1',
] as const;

const DIVS_6 = [120, 24, 6, 2, 1, 1] as const;
const DIVS_4 = [6, 2, 1, 1] as const;

function rank6(arr: readonly number[]): number {
  let rank = 0;
  let mask = 0;
  for (let i = 0; i < 6; i++) {
    const v = arr[i];
    let sm = 0;
    for (let j = 0; j < v; j++) if ((mask & (1 << j)) === 0) sm++;
    rank = rank * (6 - i) + sm;
    mask |= 1 << v;
  }
  return rank;
}

function unrank6(rank: number): number[] {
  const avail = [0, 1, 2, 3, 4, 5];
  const out = new Array<number>(6);
  let r = rank;
  for (let i = 0; i < 6; i++) {
    const idx = (r / DIVS_6[i]) | 0;
    r %= DIVS_6[i];
    out[i] = avail.splice(idx, 1)[0];
  }
  return out;
}

function rank4(arr: readonly number[]): number {
  let rank = 0;
  let mask = 0;
  for (let i = 0; i < 4; i++) {
    const v = arr[i];
    let sm = 0;
    for (let j = 0; j < v; j++) if ((mask & (1 << j)) === 0) sm++;
    rank = rank * (4 - i) + sm;
    mask |= 1 << v;
  }
  return rank;
}

function unrank4(rank: number): number[] {
  const avail = [0, 1, 2, 3];
  const out = new Array<number>(4);
  let r = rank;
  for (let i = 0; i < 4; i++) {
    const idx = (r / DIVS_4[i]) | 0;
    r %= DIVS_4[i];
    out[i] = avail.splice(idx, 1)[0];
  }
  return out;
}

const CENTER_IDX = CENTER_IDS.map((id) => DEF.pieces.findIndex((p) => p.id === id));
const FREE_IDX = FREE_CORNER_IDS.map((id) => DEF.pieces.findIndex((p) => p.id === id));
const AXIS_IDX = AXIS_CORNER_IDS.map((id) => DEF.pieces.findIndex((p) => p.id === id));

function slotFromCenterPos(pos: readonly [number, number, number]): number {
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < 6; i++) {
    const hp = DEF.pieces[CENTER_IDX[i]].homePos;
    const d = Math.hypot(pos[0] - hp[0], pos[1] - hp[1], pos[2] - hp[2]);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
}

function slotFromFreePos(pos: readonly [number, number, number]): number {
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < 4; i++) {
    const hp = DEF.pieces[FREE_IDX[i]].homePos;
    const d = Math.hypot(pos[0] - hp[0], pos[1] - hp[1], pos[2] - hp[2]);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
}

function getCornerWorldYAxis(p: TwistyPieceState, specIdx: number): number {
  const spec = DEF.pieces[specIdx];
  if (spec.body.kind !== 'convex-polyhedron') return 0;
  // First sticker of corner has normal [0, sy, 0]? Check exact Y-normal sticker
  const ySticker = spec.body.stickerFaces.find((s) => Math.abs(s.normal[1]) > 0.9)!;
  _q.set(p.quat[0], p.quat[1], p.quat[2], p.quat[3]);
  _v.set(ySticker.normal[0], ySticker.normal[1], ySticker.normal[2]).applyQuaternion(_q);
  return Math.abs(_v.y) > 0.7 ? 0 : Math.abs(_v.x) > 0.7 ? 1 : 2;
}

function encodeSkewbState(pieces: readonly TwistyPieceState[]): number {
  const centerPerm = new Array<number>(6);
  for (let i = 0; i < 6; i++) {
    const slot = slotFromCenterPos(pieces[CENTER_IDX[i]].position);
    centerPerm[slot] = i;
  }

  const freePerm = new Array<number>(4);
  const freeOri = new Array<number>(4);
  for (let i = 0; i < 4; i++) {
    const p = pieces[FREE_IDX[i]];
    const slot = slotFromFreePos(p.position);
    freePerm[slot] = i;
    freeOri[slot] = getCornerWorldYAxis(p, FREE_IDX[i]);
  }

  let axisCode = 0;
  for (let i = 0; i < 4; i++) {
    axisCode = axisCode * 3 + getCornerWorldYAxis(pieces[AXIS_IDX[i]], AXIS_IDX[i]);
  }

  let freeOriCode = 0;
  for (let i = 0; i < 4; i++) {
    freeOriCode = freeOriCode * 3 + freeOri[i];
  }

  const cRank = rank6(centerPerm);
  const fRank = rank4(freePerm);
  return ((cRank * 24 + fRank) * 81 + freeOriCode) * 81 + axisCode;
}

interface SkewbTables {
  centerMove: Uint16Array; // 720 * 8
  freePermMove: Uint8Array; // 24 * 8
  freeOriMove: Uint8Array; // 81 * 8
  axisOriMove: Uint8Array; // 81 * 8
  revTable: Map<number, number>; // state -> (depth << 4) | forwardMoveIdx
  solvedCode: number;
}

let cachedSkewbTables: SkewbTables | null = null;

function getSkewbTables(): SkewbTables {
  if (cachedSkewbTables) return cachedSkewbTables;

  const s0 = createSolvedTwistyState(DEF);
  const solvedCode = encodeSkewbState(s0);

  // Extract slot permutations and axis orientation mappings directly from DEF
  const cSlotPerm: number[][] = [];
  const fSlotPerm: number[][] = [];
  const fAffectedDst: boolean[][] = [];
  const aAffected: boolean[][] = [];
  const moveAxisMap: number[][] = [];

  for (let mi = 0; mi < 8; mi++) {
    const mv = SKEWB_MOVES[mi];
    const after = applyTwistyMove(DEF, s0, mv);

    const cp = new Array<number>(6);
    for (let i = 0; i < 6; i++) {
      cp[slotFromCenterPos(after[CENTER_IDX[i]].position)] = i;
    }
    cSlotPerm.push(cp);

    const fp = new Array<number>(4);
    const fAff = new Array<boolean>(4).fill(false);
    for (let i = 0; i < 4; i++) {
      const dst = slotFromFreePos(after[FREE_IDX[i]].position);
      fp[dst] = i;
      if (DEF.isPieceAffected(s0[FREE_IDX[i]], mv)) fAff[dst] = true;
    }
    fSlotPerm.push(fp);
    fAffectedDst.push(fAff);

    aAffected.push(AXIS_IDX.map((idx) => DEF.isPieceAffected(s0[idx], mv)));

    const rotQ = new Quaternion().setFromAxisAngle(
      new Vector3(mv.axis[0], mv.axis[1], mv.axis[2]),
      mv.angle
    );
    moveAxisMap.push(
      [0, 1, 2].map((axIdx) => {
        if (axIdx === 0) _v.set(0, 1, 0);
        else if (axIdx === 1) _v.set(1, 0, 0);
        else _v.set(0, 0, 1);
        _v.applyQuaternion(rotQ);
        return Math.abs(_v.y) > 0.7 ? 0 : Math.abs(_v.x) > 0.7 ? 1 : 2;
      })
    );
  }

  const centerMove = new Uint16Array(720 * 8);
  const tmp6 = new Array<number>(6);
  for (let r = 0; r < 720; r++) {
    const perm = unrank6(r);
    const base = r * 8;
    for (let mi = 0; mi < 8; mi++) {
      const sp = cSlotPerm[mi];
      for (let d = 0; d < 6; d++) tmp6[d] = perm[sp[d]];
      centerMove[base + mi] = rank6(tmp6);
    }
  }

  const freePermMove = new Uint8Array(24 * 8);
  const tmp4 = new Array<number>(4);
  for (let r = 0; r < 24; r++) {
    const perm = unrank4(r);
    const base = r * 8;
    for (let mi = 0; mi < 8; mi++) {
      const sp = fSlotPerm[mi];
      for (let d = 0; d < 4; d++) tmp4[d] = perm[sp[d]];
      freePermMove[base + mi] = rank4(tmp4);
    }
  }

  const freeOriMove = new Uint8Array(81 * 8);
  const axisOriMove = new Uint8Array(81 * 8);
  const digits = new Array<number>(4);
  for (let c = 0; c < 81; c++) {
    let t = c;
    for (let i = 3; i >= 0; i--) {
      digits[i] = t % 3;
      t = (t / 3) | 0;
    }
    const base = c * 8;
    for (let mi = 0; mi < 8; mi++) {
      const sp = fSlotPerm[mi];
      const fAff = fAffectedDst[mi];
      const aAff = aAffected[mi];
      const axMap = moveAxisMap[mi];
      let fCode = 0;
      let aCode = 0;
      for (let d = 0; d < 4; d++) {
        const fo = digits[sp[d]];
        fCode = fCode * 3 + (fAff[d] ? axMap[fo] : fo);
        const ao = digits[d];
        aCode = aCode * 3 + (aAff[d] ? axMap[ao] : ao);
      }
      freeOriMove[base + mi] = fCode;
      axisOriMove[base + mi] = aCode;
    }
  }

  const stepSkewb = (code: number, mi: number): number => {
    const axisOri = code % 81;
    let rem = (code - axisOri) / 81;
    const freeOri = rem % 81;
    rem = (rem - freeOri) / 81;
    const fRank = rem % 24;
    const cRank = (rem - fRank) / 24;
    return (
      ((centerMove[cRank * 8 + mi] * 24 + freePermMove[fRank * 8 + mi]) * 81 +
        freeOriMove[freeOri * 8 + mi]) *
        81 +
      axisOriMove[axisOri * 8 + mi]
    );
  };

  // Depth-5 reverse lookup table from solved (~12k entries, < 5ms)
  const revTable = new Map<number, number>();
  revTable.set(solvedCode, 0);
  const qState: number[] = [solvedCode];
  const qLastAxis: number[] = [-1];
  let qHead = 0;

  for (let depth = 1; depth <= 5; depth++) {
    const end = qState.length;
    while (qHead < end) {
      const st = qState[qHead];
      const la = qLastAxis[qHead];
      qHead += 1;

      for (let mi = 0; mi < 8; mi++) {
        const ax = mi >> 1;
        if (ax === la) continue;
        const invMi = mi ^ 1;
        const ns = stepSkewb(st, invMi);
        if (!revTable.has(ns)) {
          revTable.set(ns, (depth << 4) | mi);
          qState.push(ns);
          qLastAxis.push(ax);
        }
      }
    }
  }

  cachedSkewbTables = {
    centerMove,
    freePermMove,
    freeOriMove,
    axisOriMove,
    revTable,
    solvedCode,
  };
  return cachedSkewbTables;
}

/**
 * State-driven Skewb solver using exact Bidirectional BFS over the 4 diagonal
 * corner axes (optimal <= 11 moves).
 */
export function solveSkewbState(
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

  const tables = getSkewbTables();
  const startCode = encodeSkewbState(cur);

  const stepSkewb = (code: number, mi: number): number => {
    const axisOri = code % 81;
    let rem = (code - axisOri) / 81;
    const freeOri = rem % 81;
    rem = (rem - freeOri) / 81;
    const fRank = rem % 24;
    const cRank = (rem - fRank) / 24;
    return (
      ((tables.centerMove[cRank * 8 + mi] * 24 +
        tables.freePermMove[fRank * 8 + mi]) *
        81 +
        tables.freeOriMove[freeOri * 8 + mi]) *
        81 +
      tables.axisOriMove[axisOri * 8 + mi]
    );
  };

  let fwdMoves: number[] = [];
  let meetCode = -1;

  if (tables.revTable.has(startCode)) {
    meetCode = startCode;
  } else {
    const visited = new Set<number>([startCode]);
    const qState: number[] = [startCode];
    const qParent: number[] = [-1];
    const qMove: number[] = [-1];
    const qLastAxis: number[] = [-1];
    let head = 0;

    outer: for (let depth = 1; depth <= 6; depth++) {
      const end = qState.length;
      while (head < end) {
        const idx = head++;
        const st = qState[idx];
        const la = qLastAxis[idx];

        for (let mi = 0; mi < 8; mi++) {
          const ax = mi >> 1;
          if (ax === la) continue;
          const ns = stepSkewb(st, mi);
          if (visited.has(ns)) continue;

          const nIdx = qState.length;
          visited.add(ns);
          qState.push(ns);
          qParent.push(idx);
          qMove.push(mi);
          qLastAxis.push(ax);

          if (tables.revTable.has(ns)) {
            const path: number[] = [];
            let p = nIdx;
            while (p > 0) {
              path.push(qMove[p]);
              p = qParent[p];
            }
            path.reverse();
            fwdMoves = path;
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
      error: 'Skewb Bidirectional BFS failed to reach solved state',
    };
  }

  const revMoves: number[] = [];
  let cursor = meetCode;
  while (cursor !== tables.solvedCode) {
    const packed = tables.revTable.get(cursor)!;
    const mi = packed & 15;
    revMoves.push(mi);
    cursor = stepSkewb(cursor, mi);
  }

  const rawMoves = [...fwdMoves, ...revMoves].map((mi) => SKEWB_MOVES[mi]);
  const optimized = optimizeTwistyMoves(DEF, rawMoves);
  const verified = isTwistySolved(DEF, applyTwistyMoves(DEF, cur, optimized));

  const stages: SolverStageResult[] = [
    { name: 'Bidirectional Corner-Axis Search', moveCount: fwdMoves.length },
    { name: 'Meet-in-the-Middle Merge', moveCount: revMoves.length },
  ];

  return {
    moves: optimized,
    stages,
    verified,
    ms: Math.max(0.1, performance.now() - t0),
    error: verified ? undefined : 'Skewb optimal solution failed verification',
  };
}
