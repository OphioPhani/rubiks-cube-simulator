import { Quaternion, Vector3 } from 'three';
import {
  applyTwistyMove,
  applyTwistyMoves,
  cloneTwistyPieces,
  createSolvedTwistyState,
  isTwistySolved,
} from '../puzzles/genericEngine';
import { HELICOPTER_DEFINITION } from '../puzzles/helicopter';
import type { TwistyMove, TwistyPieceState } from '../puzzles/types';
import { optimizeTwistyMoves } from './optimizeMoves';
import { bfsSolve, macroBfsSolve } from './search';
import type { SolverStageResult, StateSolveResult } from './types';

const DEF = HELICOPTER_DEFINITION;
const _q = new Quaternion();
const _v = new Vector3();

const STANDARD_180_MOVES: readonly TwistyMove[] = DEF.scrambleMoveIds.map(
  (id) => DEF.moveMap.get(id)!
);
const R_FACE_CORNER_MOVES: readonly TwistyMove[] = ['UR', 'DR', 'FR', 'BR'].map(
  (id) => DEF.moveMap.get(id)!
);

const JUMBLE_MOVES: readonly TwistyMove[] = DEF.moves.filter(
  (m) => m.id.endsWith('+') || m.id.endsWith('-')
);

const CORNER_INDICES = DEF.pieces
  .map((p, i) => (p.kind === 'corner' ? i : -1))
  .filter((i) => i >= 0);

const PETAL_INDICES = DEF.pieces
  .map((p, i) => (p.kind === 'petal' ? i : -1))
  .filter((i) => i >= 0);

// Parallel edge-turn pairs on opposite faces commute
const PARALLEL_PAIR = (() => {
  const pair = new Int8Array(STANDARD_180_MOVES.length).fill(-1);
  for (let i = 0; i < STANDARD_180_MOVES.length; i++) {
    for (let j = i + 1; j < STANDARD_180_MOVES.length; j++) {
      const a = STANDARD_180_MOVES[i].axis;
      const b = STANDARD_180_MOVES[j].axis;
      if (Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) > 0.99) {
        pair[i] = j;
        pair[j] = i;
      }
    }
  }
  return pair;
})();

function isPieceAtHome(p: TwistyPieceState): boolean {
  const spec = DEF.pieceMap.get(p.id);
  if (!spec || spec.body.kind !== 'convex-polyhedron') return false;
  const dist = Math.hypot(
    p.position[0] - spec.homePos[0],
    p.position[1] - spec.homePos[1],
    p.position[2] - spec.homePos[2]
  );
  if (dist > 0.03) return false;
  _q.set(p.quat[0], p.quat[1], p.quat[2], p.quat[3]);
  for (const s of spec.body.stickerFaces) {
    _v.set(s.normal[0], s.normal[1], s.normal[2]).applyQuaternion(_q);
    if (
      _v.x * s.normal[0] + _v.y * s.normal[1] + _v.z * s.normal[2] <
      0.985
    ) {
      return false;
    }
  }
  return true;
}

function posKey(p: TwistyPieceState): string {
  return `${Math.round(p.position[0] * 25)},${Math.round(p.position[1] * 25)},${Math.round(p.position[2] * 25)}`;
}

function cornerKey(p: TwistyPieceState): string {
  const spec = DEF.pieceMap.get(p.id);
  if (!spec || spec.body.kind !== 'convex-polyhedron') return posKey(p);
  const first = spec.body.stickerFaces[0];
  _q.set(p.quat[0], p.quat[1], p.quat[2], p.quat[3]);
  _v.set(first.normal[0], first.normal[1], first.normal[2]).applyQuaternion(_q);
  return `${posKey(p)}:${Math.round(_v.x * 2)},${Math.round(_v.y * 2)},${Math.round(_v.z * 2)}`;
}

function simplifyMoveIndices(seq: readonly number[]): number[] {
  const out = [...seq];
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i + 1 < out.length; i++) {
      if (out[i] === out[i + 1]) {
        out.splice(i, 2);
        changed = true;
        break;
      }
      if (PARALLEL_PAIR[out[i]] === out[i + 1] && out[i] > out[i + 1]) {
        const tmp = out[i];
        out[i] = out[i + 1];
        out[i + 1] = tmp;
        changed = true;
        break;
      }
    }
  }
  return out;
}

const FACT6 = [1, 1, 2, 6, 24, 120, 720] as const;
function rank6(arr: ArrayLike<number>): number {
  let r = 0;
  for (let i = 0; i < 6; i++) {
    let cnt = 0;
    for (let j = i + 1; j < 6; j++) if (arr[j] < arr[i]) cnt++;
    r += cnt * FACT6[5 - i];
  }
  return r;
}

interface PurePetalGenerator {
  moveIds: number[];
  perm: Uint8Array;
  firstMove: number;
  lastMove: number;
  tailPairSecond: number;
}

interface HelicopterFastTables {
  ckToCode: Map<string, number>[];
  cTrans: Uint8Array[][];
  cornerRev6: Map<number, number[]>;
  petalHomeSlot: Map<string, number>;
  orbits: number[][];
  orbSlotIdx: Int8Array;
  orbDist: Uint8Array[];
  generators: PurePetalGenerator[];
  swapMacros: TwistyMove[][];
  orbitCycles: TwistyMove[][][];
}

let cachedFastTables: HelicopterFastTables | null = null;

function getHelicopterFastTables(): HelicopterFastTables {
  if (cachedFastTables) return cachedFastTables;

  const s0 = createSolvedTwistyState(DEF);

  // 1. Corner integer transition tables (8 corners x 24 states each)
  const ckToCode: Map<string, number>[] = [];
  const cTrans: Uint8Array[][] = [];
  for (let ci = 0; ci < 8; ci++) {
    const mp = new Map<string, number>();
    const q: TwistyPieceState[][] = [s0];
    const byCode: TwistyPieceState[][] = [s0];
    mp.set(cornerKey(s0[CORNER_INDICES[ci]]), 0);
    for (let h = 0; h < q.length; h++) {
      for (const mv of STANDARD_180_MOVES) {
        const nx = applyTwistyMove(DEF, q[h], mv);
        const k = cornerKey(nx[CORNER_INDICES[ci]]);
        if (!mp.has(k)) {
          const id = mp.size;
          mp.set(k, id);
          byCode[id] = nx;
          q.push(nx);
        }
      }
    }
    ckToCode.push(mp);

    const perMove: Uint8Array[] = [];
    for (let mi = 0; mi < 12; mi++) {
      const tbl = new Uint8Array(mp.size);
      for (let id = 0; id < mp.size; id++) {
        const nx = applyTwistyMove(DEF, byCode[id], STANDARD_180_MOVES[mi]);
        tbl[id] = mp.get(cornerKey(nx[CORNER_INDICES[ci]]))!;
      }
      perMove.push(tbl);
    }
    cTrans.push(perMove);
  }

  function stepCorner(packed: number, mi: number): number {
    const lo = packed % 1048576;
    const hi = (packed - lo) / 1048576;
    const nlo =
      cTrans[0][mi][lo & 31] |
      (cTrans[1][mi][(lo >> 5) & 31] << 5) |
      (cTrans[2][mi][(lo >> 10) & 31] << 10) |
      (cTrans[3][mi][(lo >> 15) & 31] << 15);
    const nhi =
      cTrans[4][mi][hi & 31] |
      (cTrans[5][mi][(hi >> 5) & 31] << 5) |
      (cTrans[6][mi][(hi >> 10) & 31] << 10) |
      (cTrans[7][mi][(hi >> 15) & 31] << 15);
    return nhi * 1048576 + nlo;
  }

  // Depth-6 reverse corner table (81,264 states)
  const cornerRev6 = new Map<number, number[]>();
  {
    const qP = [0];
    const qIds: number[][] = [[]];
    const qLf = [-1];
    cornerRev6.set(0, []);
    for (let h = 0; h < qP.length; h++) {
      const p = qP[h];
      const ids = qIds[h];
      const lf = qLf[h];
      if (ids.length >= 6) continue;
      for (let mi = 0; mi < 12; mi++) {
        if (mi === lf || (PARALLEL_PAIR[mi] === lf && mi < lf)) continue;
        const np = stepCorner(p, mi);
        if (!cornerRev6.has(np)) {
          const nids = [mi, ...ids];
          cornerRev6.set(np, nids);
          if (nids.length < 6) {
            qP.push(np);
            qIds.push(nids);
            qLf.push(mi);
          }
        }
      }
    }
  }

  // 2. Petal slots and 4 independent 6-petal orbits
  const petalHomeSlot = new Map<string, number>();
  PETAL_INDICES.forEach((pi, slot) => {
    petalHomeSlot.set(posKey(s0[pi]), slot);
  });

  const parent = Array.from({ length: 24 }, (_, i) => i);
  const find = (x: number): number => {
    while (parent[x] !== x) x = parent[x];
    return x;
  };
  for (const mv of STANDARD_180_MOVES) {
    const nx = applyTwistyMove(DEF, s0, mv);
    for (let i = 0; i < 24; i++) {
      const dst = petalHomeSlot.get(posKey(nx[PETAL_INDICES[i]]))!;
      const a = find(i);
      const b = find(dst);
      if (a !== b) parent[a] = b;
    }
  }
  const orbGroups = new Map<number, number[]>();
  for (let i = 0; i < 24; i++) {
    const r = find(i);
    const list = orbGroups.get(r);
    if (list) list.push(i);
    else orbGroups.set(r, [i]);
  }
  const orbits = [...orbGroups.values()];
  const orbSlotIdx = new Int8Array(24);
  for (const orb of orbits) {
    orb.forEach((s, li) => {
      orbSlotIdx[s] = li;
    });
  }

  // 3. All 96 pure-petal generators ((a b)^3 and c (a b)^3 c)
  const cornerSolvedKey = CORNER_INDICES.map((i) => cornerKey(s0[i])).join('|');
  const seenGen = new Set<string>();
  const identityKey = Array.from({ length: 24 }, (_, i) => i).join(',');
  const generators: PurePetalGenerator[] = [];

  const swapMacros: TwistyMove[][] = [];
  const seenSwapEffect = new Set<string>();
  const orbitCycles: TwistyMove[][][] = orbits.map(() => []);
  const seenOrbEffect = orbits.map(() => new Set<string>());

  const addGen = (ids: number[], isSwap6: boolean) => {
    const mvs = ids.map((i) => STANDARD_180_MOVES[i]);
    const nx = applyTwistyMoves(DEF, s0, mvs);
    if (CORNER_INDICES.map((i) => cornerKey(nx[i])).join('|') !== cornerSolvedKey) {
      return;
    }
    const perm = new Uint8Array(24);
    for (let i = 0; i < 24; i++) {
      perm[petalHomeSlot.get(posKey(nx[PETAL_INDICES[i]]))!] = i;
    }
    const k = perm.join(',');
    if (k === identityKey) return;

    if (!seenGen.has(k)) {
      seenGen.add(k);
      generators.push({
        moveIds: ids,
        perm,
        firstMove: ids[0],
        lastMove: ids[ids.length - 1],
        tailPairSecond: ids.length >= 2 ? ids[ids.length - 2] : -1,
      });
    }

    if (isSwap6 && !seenSwapEffect.has(k)) {
      seenSwapEffect.add(k);
      swapMacros.push(mvs);
    }

    const activeOrbits: number[] = [];
    for (let oi = 0; oi < orbits.length; oi++) {
      if (orbits[oi].some((s) => perm[s] !== s)) {
        activeOrbits.push(oi);
      }
    }
    if (activeOrbits.length === 1) {
      const oi = activeOrbits[0];
      if (!seenOrbEffect[oi].has(k)) {
        seenOrbEffect[oi].add(k);
        orbitCycles[oi].push(mvs);
      }
    }
  };

  for (let a = 0; a < 12; a++) {
    for (let b = 0; b < 12; b++) {
      if (a === b) continue;
      const seq6 = [a, b, a, b, a, b];
      addGen(seq6, true);
      for (let c = 0; c < 12; c++) {
        addGen([c, ...seq6, c], false);
      }
    }
  }

  // 4. Exact 720-entry per-orbit distance table
  const orbDist: Uint8Array[] = [];
  for (let oi = 0; oi < orbits.length; oi++) {
    const orb = orbits[oi];
    const dist = new Uint8Array(720).fill(255);
    const projPerms: Uint8Array[] = [];
    const seenP = new Set<string>();
    for (const gen of generators) {
      const sub = new Uint8Array(6);
      for (let li = 0; li < 6; li++) {
        sub[li] = orbSlotIdx[gen.perm[orb[li]]];
      }
      const pk = sub.join(',');
      if (pk !== '0,1,2,3,4,5' && !seenP.has(pk)) {
        seenP.add(pk);
        projPerms.push(sub);
      }
    }
    const q: Uint8Array[] = [new Uint8Array([0, 1, 2, 3, 4, 5])];
    dist[0] = 0;
    for (let h = 0; h < q.length; h++) {
      const cur = q[h];
      const d = dist[rank6(cur)] + 1;
      for (const pp of projPerms) {
        const nx = new Uint8Array(6);
        for (let li = 0; li < 6; li++) nx[li] = cur[pp[li]];
        const rk = rank6(nx);
        if (dist[rk] === 255) {
          dist[rk] = d;
          q.push(nx);
        }
      }
    }
    orbDist.push(dist);
  }

  cachedFastTables = {
    ckToCode,
    cTrans,
    cornerRev6,
    petalHomeSlot,
    orbits,
    orbSlotIdx,
    orbDist,
    generators,
    swapMacros,
    orbitCycles,
  };
  return cachedFastTables;
}

function packCorners(
  st: readonly TwistyPieceState[],
  tables: HelicopterFastTables
): number {
  let lo = 0;
  let hi = 0;
  for (let i = 0; i < 4; i++) {
    lo |= tables.ckToCode[i].get(cornerKey(st[CORNER_INDICES[i]]))! << (i * 5);
  }
  for (let i = 0; i < 4; i++) {
    hi |=
      tables.ckToCode[i + 4].get(cornerKey(st[CORNER_INDICES[i + 4]]))! <<
      (i * 5);
  }
  return hi * 1048576 + lo;
}

function stepCornerPacked(
  packed: number,
  mi: number,
  cTrans: Uint8Array[][]
): number {
  const lo = packed % 1048576;
  const hi = (packed - lo) / 1048576;
  const nlo =
    cTrans[0][mi][lo & 31] |
    (cTrans[1][mi][(lo >> 5) & 31] << 5) |
    (cTrans[2][mi][(lo >> 10) & 31] << 10) |
    (cTrans[3][mi][(lo >> 15) & 31] << 15);
  const nhi =
    cTrans[4][mi][hi & 31] |
    (cTrans[5][mi][(hi >> 5) & 31] << 5) |
    (cTrans[6][mi][(hi >> 10) & 31] << 10) |
    (cTrans[7][mi][(hi >> 15) & 31] << 15);
  return nhi * 1048576 + nlo;
}

function getPetalPerm(
  st: readonly TwistyPieceState[],
  petalHomeSlot: Map<string, number>
): Uint8Array {
  const p = new Uint8Array(24);
  for (let i = 0; i < 24; i++) {
    p[petalHomeSlot.get(posKey(st[PETAL_INDICES[i]]))!] = i;
  }
  return p;
}

function petalHeuristicAndCode(
  p: Uint8Array,
  tables: HelicopterFastTables
): { h: number; code: number } {
  let h = 0;
  let code = 0;
  const { orbits, orbSlotIdx, orbDist } = tables;
  for (let oi = 0; oi < 4; oi++) {
    const orb = orbits[oi];
    const rk = rank6([
      orbSlotIdx[p[orb[0]]],
      orbSlotIdx[p[orb[1]]],
      orbSlotIdx[p[orb[2]]],
      orbSlotIdx[p[orb[3]]],
      orbSlotIdx[p[orb[4]]],
      orbSlotIdx[p[orb[5]]],
    ]);
    h += orbDist[oi][rk];
    code = code * 720 + rk;
  }
  return { h, code };
}

function orbitParityBit(
  pieces: readonly TwistyPieceState[],
  orbit: readonly number[]
): 0 | 1 {
  const homeKeys = orbit.map((i) => {
    const hp = DEF.pieces[i].homePos;
    return `${Math.round(hp[0] * 25)},${Math.round(hp[1] * 25)},${Math.round(hp[2] * 25)}`;
  });
  const keyToSlot = new Map<string, number>();
  homeKeys.forEach((k, idx) => keyToSlot.set(k, idx));

  const perm = orbit.map((pieceIdx) => keyToSlot.get(posKey(pieces[pieceIdx]))!);
  const visited = new Uint8Array(perm.length);
  let swaps = 0;
  for (let i = 0; i < perm.length; i++) {
    if (visited[i]) continue;
    let len = 0;
    let x = i;
    while (!visited[x]) {
      visited[x] = 1;
      len += 1;
      x = perm[x];
    }
    swaps += len - 1;
  }
  return (swaps & 1) as 0 | 1;
}

function isAllOnStandardPlanes(pieces: readonly TwistyPieceState[]): boolean {
  for (const p of pieces) {
    const x = p.position[0];
    const y = p.position[1];
    const z = p.position[2];
    if (
      Math.abs(x) < 0.02 ||
      Math.abs(y) < 0.02 ||
      Math.abs(z) < 0.02 ||
      Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) > 1.25
    ) {
      return false;
    }
  }
  return true;
}

function unjumbleHelicopter(
  pieces: readonly TwistyPieceState[]
): TwistyMove[] | null {
  if (isAllOnStandardPlanes(pieces)) return [];
  const res = bfsSolve<TwistyPieceState[], TwistyMove>({
    start: cloneTwistyPieces(pieces),
    moves: JUMBLE_MOVES,
    apply: (st, mv) => applyTwistyMove(DEF, st, mv),
    keyOf: (st) => st.map(posKey).join('|'),
    isGoal: isAllOnStandardPlanes,
    maxStates: 25000,
  });
  return res;
}

function solveCornersFallback(start: readonly TwistyPieceState[]): number[] | null {
  let cur = cloneTwistyPieces(start);
  const outIds: number[] = [];
  const placedCorners: number[] = [];

  for (let k = 0; k < 4; k++) {
    const cIdx = CORNER_INDICES[k];
    const check = [...placedCorners, cIdx];
    const sub = bfsSolve<TwistyPieceState[], TwistyMove>({
      start: cur,
      moves: STANDARD_180_MOVES,
      apply: (st, mv) => applyTwistyMove(DEF, st, mv),
      keyOf: (st) => check.map((i) => cornerKey(st[i])).join('|'),
      isGoal: (st) => check.every((i) => isPieceAtHome(st[i])),
      groupOf: (mv) => mv.layerGroup,
      maxStates: 30000,
    });
    if (!sub) return null;
    cur = applyTwistyMoves(DEF, cur, sub);
    for (const m of sub) outIds.push(STANDARD_180_MOVES.indexOf(m));
    placedCorners.push(cIdx);
  }

  const last4Sub =
    bfsSolve<TwistyPieceState[], TwistyMove>({
      start: cur,
      moves: R_FACE_CORNER_MOVES,
      apply: (st, mv) => applyTwistyMove(DEF, st, mv),
      keyOf: (st) => CORNER_INDICES.slice(4).map((i) => cornerKey(st[i])).join('|'),
      isGoal: (st) => CORNER_INDICES.every((i) => isPieceAtHome(st[i])),
      groupOf: (mv) => mv.layerGroup,
      maxStates: 5000,
    }) ??
    bfsSolve<TwistyPieceState[], TwistyMove>({
      start: cur,
      moves: STANDARD_180_MOVES,
      apply: (st, mv) => applyTwistyMove(DEF, st, mv),
      keyOf: (st) => CORNER_INDICES.map((i) => cornerKey(st[i])).join('|'),
      isGoal: (st) => CORNER_INDICES.every((i) => isPieceAtHome(st[i])),
      groupOf: (mv) => mv.layerGroup,
      maxStates: 100000,
    });
  if (!last4Sub) return null;
  for (const m of last4Sub) outIds.push(STANDARD_180_MOVES.indexOf(m));
  return outIds;
}

/**
 * State-driven Helicopter Cube solver:
 *   - Unjumble guard if any edge is partially turned
 *   - Stage 1: Exact 8-Corner Integer Bi-BFS collecting shortest exits ranked by petal heuristic
 *   - Stage 2: 24-Petal Heuristic Beam Search over 96 pure-petal generators (with orbit-BFS fallback)
 */
export function solveHelicopterState(
  pieces: readonly TwistyPieceState[]
): StateSolveResult<TwistyMove> {
  const t0 = performance.now();
  let cur = cloneTwistyPieces(pieces);

  if (isTwistySolved(DEF, cur)) {
    return {
      moves: [],
      stages: [],
      verified: true,
      ms: Math.max(0.1, performance.now() - t0),
    };
  }

  const tables = getHelicopterFastTables();
  const stages: SolverStageResult[] = [];

  const unjumble = unjumbleHelicopter(cur);
  if (unjumble === null) {
    return {
      moves: [],
      stages,
      verified: false,
      ms: performance.now() - t0,
      error: 'Helicopter Cube is in an unrecoverable jumbled shape',
    };
  }
  if (unjumble.length > 0) {
    cur = applyTwistyMoves(DEF, cur, unjumble);
  }

  // Stage 1: Exact 8-corner Bi-BFS (forward up to depth 7, reverse depth 6 -> covers <= 13 moves)
  const p0 = packCorners(cur, tables);
  const rawExits: number[][] = [];
  if (tables.cornerRev6.has(p0)) {
    rawExits.push([...tables.cornerRev6.get(p0)!]);
  }
  const vis = new Set<number>([p0]);
  const fqP = [p0];
  const fqIds: number[][] = [[]];
  const fqLf = [-1];
  let minDepth = rawExits.length > 0 ? rawExits[0].length : 99;

  for (let h = 0; h < fqP.length && fqP.length < 180000; h++) {
    const p = fqP[h];
    const ids = fqIds[h];
    const lf = fqLf[h];
    if (ids.length + 7 > minDepth + 1 || ids.length >= 8) break;
    if (rawExits.length >= 12 && ids.length + 6 > minDepth) break;

    for (let mi = 0; mi < 12; mi++) {
      if (mi === lf || (PARALLEL_PAIR[mi] === lf && mi < lf)) continue;
      const np = stepCornerPacked(p, mi, tables.cTrans);
      const rv = tables.cornerRev6.get(np);
      if (rv) {
        const tot = ids.length + 1 + rv.length;
        if (tot <= minDepth + 1) {
          if (tot < minDepth) minDepth = tot;
          rawExits.push([...ids, mi, ...rv]);
        }
      }
      if (ids.length < 7 && !vis.has(np)) {
        vis.add(np);
        fqP.push(np);
        fqIds.push([...ids, mi]);
        fqLf.push(mi);
      }
    }
  }

  if (rawExits.length === 0) {
    const fbIds = solveCornersFallback(cur);
    if (!fbIds) {
      return {
        moves: [],
        stages,
        verified: false,
        ms: performance.now() - t0,
        error: 'Helicopter Stage 1 (Corners First) failed',
      };
    }
    rawExits.push(fbIds);
  }

  const rankedExits = rawExits
    .map((ids) => {
      const sIds = simplifyMoveIndices(ids);
      const st = applyTwistyMoves(
        DEF,
        cur,
        sIds.map((i) => STANDARD_180_MOVES[i])
      );
      const pp = getPetalPerm(st, tables.petalHomeSlot);
      const { h, code } = petalHeuristicAndCode(pp, tables);
      return {
        ids: sIds,
        st,
        pp,
        h,
        code,
        rankScore: sIds.length + h * 5,
      };
    })
    .sort((a, b) => a.rankScore - b.rankScore)
    .slice(0, 3);

  // Stage 2: 24-Petal Heuristic Beam Search with O(1) incremental cancellation scoring
  interface BeamNode {
    pp: Uint8Array;
    chain: Array<{ parent: BeamNode | null; genIdx: number }>;
    tailPrev: number;
    tailLast: number;
    estLen: number;
    score: number;
    baseIds: number[];
    node: { parent: null; genIdx: number } | { parent: unknown; genIdx: number };
  }

  interface FastBeamNode {
    pp: Uint8Array;
    parent: FastBeamNode | null;
    genIdx: number;
    lastMove: number;
    prevMove: number;
    estLen: number;
    score: number;
  }

  const reconstructIds = (baseIds: number[], node: FastBeamNode): number[] => {
    const stack: number[] = [];
    let c: FastBeamNode | null = node;
    while (c && c.genIdx >= 0) {
      stack.push(c.genIdx);
      c = c.parent;
    }
    const out = [...baseIds];
    for (let i = stack.length - 1; i >= 0; i--) {
      out.push(...tables.generators[stack[i]].moveIds);
    }
    return simplifyMoveIndices(out);
  };

  void (0 as unknown as BeamNode);

  let bestSolutionMoves: TwistyMove[] | null = null;
  let bestCornerLen = rankedExits[0].ids.length;
  let bestPetalLen = 0;

  for (let ei = 0; ei < rankedExits.length; ei++) {
    const rx = rankedExits[ei];
    if (rx.code === 0) {
      const mvs = [...unjumble, ...rx.ids.map((i) => STANDARD_180_MOVES[i])];
      if (!bestSolutionMoves || mvs.length < bestSolutionMoves.length) {
        bestSolutionMoves = mvs;
        bestCornerLen = rx.ids.length;
        bestPetalLen = 0;
      }
      break;
    }

    if (ei > 0 && bestSolutionMoves && bestSolutionMoves.length <= 48) break;
    if (ei > 0 && performance.now() - t0 > 320) break;

    const bLast = rx.ids.length >= 1 ? rx.ids[rx.ids.length - 1] : -1;
    const bPrev = rx.ids.length >= 2 ? rx.ids[rx.ids.length - 2] : -1;
    const initNode: FastBeamNode = {
      pp: rx.pp,
      parent: null,
      genIdx: -1,
      lastMove: bLast,
      prevMove: bPrev,
      estLen: rx.ids.length,
      score: -(rx.h * 120 + rx.ids.length),
    };
    let beam: FastBeamNode[] = [initNode];

    let exitSolvedIds: number[] | null = null;
    for (let depth = 0; depth < 12; depth++) {
      const nextMap = new Map<number, FastBeamNode>();
      let depthSolIds: number[] | null = null;

      for (const node of beam) {
        for (let gi = 0; gi < tables.generators.length; gi++) {
          const gen = tables.generators[gi];
          const np = new Uint8Array(24);
          const gp = gen.perm;
          const npp = node.pp;
          for (let j = 0; j < 24; j++) np[j] = npp[gp[j]];

          // Estimate O(1) junction cancellation
          let cancel = 0;
          if (node.lastMove === gen.firstMove) cancel = 2;
          else if (
            PARALLEL_PAIR[node.lastMove] === gen.firstMove &&
            node.prevMove === gen.firstMove
          ) {
            cancel = 2;
          }
          const estLen = node.estLen + gen.moveIds.length - cancel;
          if (bestSolutionMoves && estLen - 4 >= bestSolutionMoves.length) {
            continue;
          }

          const { h, code } = petalHeuristicAndCode(np, tables);
          const child: FastBeamNode = {
            pp: np,
            parent: node,
            genIdx: gi,
            lastMove: gen.lastMove,
            prevMove: gen.tailPairSecond,
            estLen,
            score: -(h * 120 + estLen * 1.4),
          };

          if (code === 0) {
            const fullIds = reconstructIds(rx.ids, child);
            if (!depthSolIds || fullIds.length < depthSolIds.length) {
              depthSolIds = fullIds;
            }
            continue;
          }

          const prev = nextMap.get(code);
          if (!prev || child.score > prev.score) {
            nextMap.set(code, child);
          }
        }
      }

      if (depthSolIds) {
        exitSolvedIds = depthSolIds;
        break;
      }

      const cands = [...nextMap.values()].sort((a, b) => b.score - a.score);
      if (cands.length === 0) break;
      beam = cands.slice(0, 140);
    }

    if (exitSolvedIds) {
      const mvs = [...unjumble, ...exitSolvedIds.map((i) => STANDARD_180_MOVES[i])];
      if (!bestSolutionMoves || mvs.length < bestSolutionMoves.length) {
        bestSolutionMoves = mvs;
        bestCornerLen = rx.ids.length;
        bestPetalLen = Math.max(0, exitSolvedIds.length - rx.ids.length);
      }
    }
  }

  // Fallback to orbit-by-orbit macro BFS only if beam missed
  if (!bestSolutionMoves) {
    const rx = rankedExits[0];
    let fbState = rx.st;
    const fbMoves: TwistyMove[] = [
      ...unjumble,
      ...rx.ids.map((i) => STANDARD_180_MOVES[i]),
    ];
    let fbPetalCount = 0;

    const parityKey = (st: readonly TwistyPieceState[]) =>
      tables.orbits.map((orb) => orbitParityBit(st, orb)).join('');
    const parityFix = macroBfsSolve<TwistyPieceState[], TwistyMove>({
      start: fbState,
      macros: tables.swapMacros,
      apply: (st, mvs) => applyTwistyMoves(DEF, st, mvs),
      keyOf: parityKey,
      isGoal: (st) => parityKey(st) === '0000',
      maxStates: 64,
    });
    if (!parityFix) {
      return {
        moves: [],
        stages,
        verified: false,
        ms: performance.now() - t0,
        error: 'Helicopter Stage 2 (Centres parity) failed',
      };
    }
    fbState = applyTwistyMoves(DEF, fbState, parityFix);
    fbMoves.push(...parityFix);
    fbPetalCount += parityFix.length;

    for (let oi = 0; oi < tables.orbits.length; oi++) {
      const orb = tables.orbits[oi];
      const cycles = tables.orbitCycles[oi];
      const orbSolve = macroBfsSolve<TwistyPieceState[], TwistyMove>({
        start: fbState,
        macros: cycles,
        apply: (st, mvs) => applyTwistyMoves(DEF, st, mvs),
        keyOf: (st) => orb.map((i) => posKey(st[i])).join('|'),
        isGoal: (st) => orb.every((i) => isPieceAtHome(st[i])),
        maxStates: 1000,
      });
      if (!orbSolve) {
        return {
          moves: [],
          stages,
          verified: false,
          ms: performance.now() - t0,
          error: `Helicopter Stage 2 (Centres orbit ${oi}) failed`,
        };
      }
      fbState = applyTwistyMoves(DEF, fbState, orbSolve);
      fbMoves.push(...orbSolve);
      fbPetalCount += orbSolve.length;
    }

    bestSolutionMoves = fbMoves;
    bestCornerLen = rx.ids.length;
    bestPetalLen = fbPetalCount;
  }

  stages.push({ name: 'Corners First', moveCount: bestCornerLen });
  stages.push({ name: 'Centres', moveCount: bestPetalLen });
  stages.push({ name: 'Edge Alignment', moveCount: unjumble.length });

  const optimized = optimizeTwistyMoves(DEF, bestSolutionMoves);
  const verified = isTwistySolved(DEF, applyTwistyMoves(DEF, pieces, optimized));

  return {
    moves: optimized,
    stages,
    verified,
    ms: Math.max(0.1, performance.now() - t0),
    error: verified ? undefined : 'Helicopter Cube solution failed verification',
  };
}
