import { Quaternion, Vector3 } from 'three';
import {
  applyPyraminxMove,
  applyPyraminxMoves,
  createSolvedPyraminxState,
  invertPyraminxMove,
  isPyraminxSolved,
  MASTER_PYRAMINX_SPECS,
  PYRAMINX_AXES,
  PYRAMINX_FACE_NORMALS,
  type PyraminxDepth,
  type PyraminxMove,
  type PyraminxPieceState,
} from '../masterPyraminx';
import { optimizePyraminxMoves } from './optimizeMoves';
import { bfsSolve, macroBfsSolve } from './search';
import type { SolverStageResult, StateSolveResult } from './types';

const _q = new Quaternion();
const _v = new Vector3();

function cloneState(
  pieces: readonly PyraminxPieceState[]
): PyraminxPieceState[] {
  return pieces.map((p) => ({
    id: p.id,
    coords: [...p.coords] as [number, number, number, number],
    quat: [...p.quat] as [number, number, number, number],
  }));
}

function quatKey(q: readonly [number, number, number, number]): string {
  let sign = 1;
  for (const c of q) {
    if (Math.abs(c) > 1e-4) {
      sign = c < 0 ? -1 : 1;
      break;
    }
  }
  return `${Math.round(q[0] * sign * 50)},${Math.round(q[1] * sign * 50)},${Math.round(q[2] * sign * 50)},${Math.round(q[3] * sign * 50)}`;
}

function isPieceStickerSolved(p: PyraminxPieceState): boolean {
  const spec = MASTER_PYRAMINX_SPECS.find((s) => s.id === p.id)!;
  if (
    p.coords[0] !== spec.homeCoords[0] ||
    p.coords[1] !== spec.homeCoords[1] ||
    p.coords[2] !== spec.homeCoords[2] ||
    p.coords[3] !== spec.homeCoords[3]
  ) {
    return false;
  }
  _q.set(p.quat[0], p.quat[1], p.quat[2], p.quat[3]);
  for (const s of spec.outerStickers) {
    _v.set(s.normal[0], s.normal[1], s.normal[2]).applyQuaternion(_q);
    if (_v.dot(PYRAMINX_FACE_NORMALS[s.faceIndex]) < 0.985) {
      return false;
    }
  }
  return true;
}

function pieceKey(p: PyraminxPieceState): string {
  return `${p.coords.join(',')}:${quatKey(p.quat)}`;
}

function findIndices(
  pred: (id: string, coords: readonly number[]) => boolean
): number[] {
  return MASTER_PYRAMINX_SPECS.map((s, i) =>
    pred(s.id, s.homeCoords) ? i : -1
  ).filter((i) => i >= 0);
}

const TIP_INDICES = findIndices(
  (id, c) => id.startsWith('T:') && c.includes(3)
);
const AXIAL_INDICES = findIndices(
  (id, c) => id.startsWith('O:') && c.includes(2)
);
const FACE_CENTER_INDICES = findIndices(
  (id, c) => id.startsWith('T:') && c.filter((x) => x === 1).length === 3
);
const MID_EDGE_INDICES = findIndices(
  (id, c) =>
    id.startsWith('O:') && c.filter((x) => x === 1).length === 2
);
const WING_INDICES = findIndices(
  (id, c) => id.startsWith('T:') && c.includes(2) && c.includes(1)
);
const BOTTOM_MID_EDGE_INDICES = MID_EDGE_INDICES.filter(
  (i) => MASTER_PYRAMINX_SPECS[i].homeCoords[0] === 0
);

function movesForDepth(depth: PyraminxDepth): PyraminxMove[] {
  const list: PyraminxMove[] = [];
  for (const axis of PYRAMINX_AXES) {
    for (const dir of [1, -1] as const) {
      list.push({ axis, depth, dir });
    }
  }
  return list;
}

const MOVES_D1 = movesForDepth(1);
const MOVES_D2 = movesForDepth(2);
const MOVES_D3 = movesForDepth(3);

function s1CoreKey(st: readonly PyraminxPieceState[]): string {
  return (
    FACE_CENTER_INDICES.map((i) => st[i].coords.join(',')).join('|') +
    '#' +
    MID_EDGE_INDICES.map((i) => pieceKey(st[i])).join('|')
  );
}

const S1_REV_DEPTH = 5;
let cachedS1RevMap: Map<string, PyraminxMove[]> | null = null;

function getS1ReverseTable(): Map<string, PyraminxMove[]> {
  if (cachedS1RevMap) return cachedS1RevMap;
  const p0 = createSolvedPyraminxState();
  const revMap = new Map<string, PyraminxMove[]>();
  const q: Array<{
    st: PyraminxPieceState[];
    path: PyraminxMove[];
    lastAxis: string;
  }> = [{ st: p0, path: [], lastAxis: '' }];
  revMap.set(s1CoreKey(p0), []);

  let head = 0;
  while (head < q.length) {
    const cur = q[head++];
    if (cur.path.length >= S1_REV_DEPTH) continue;
    for (const mv of MOVES_D3) {
      if (mv.axis === cur.lastAxis) continue;
      const nx = applyPyraminxMove(cur.st, mv);
      const k = s1CoreKey(nx);
      if (!revMap.has(k)) {
        const npath = [invertPyraminxMove(mv), ...cur.path];
        revMap.set(k, npath);
        q.push({ st: nx, path: npath, lastAxis: mv.axis });
      }
    }
  }

  cachedS1RevMap = revMap;
  return revMap;
}

let cachedMidEdgeMacros: PyraminxMove[][] | null = null;
function getPureMidEdgeMacros(): PyraminxMove[][] {
  if (cachedMidEdgeMacros) return cachedMidEdgeMacros;
  const p0 = createSolvedPyraminxState();
  const isFCFixed = (st: readonly PyraminxPieceState[]) =>
    FACE_CENTER_INDICES.every((i) => pieceKey(st[i]) === pieceKey(p0[i]));
  const midKey = (st: readonly PyraminxPieceState[]) =>
    MID_EDGE_INDICES.map((i) => pieceKey(st[i])).join('|');
  const solvedMidKey = midKey(p0);

  const out: PyraminxMove[][] = [];
  const seen = new Set<string>();

  for (const a of MOVES_D3) {
    for (const b of MOVES_D3) {
      if (a.axis === b.axis) continue;
      for (const c of MOVES_D3) {
        if (b.axis === c.axis || a.axis === c.axis) continue;
        const seq = [a, b, c, a, b, c];
        const nx = applyPyraminxMoves(p0, seq);
        if (!isFCFixed(nx)) continue;
        const k = midKey(nx);
        if (k !== solvedMidKey && !seen.has(k)) {
          seen.add(k);
          out.push(seq);
        }
      }
    }
  }

  cachedMidEdgeMacros = out;
  return out;
}

interface PureWingMacro {
  moves: PyraminxMove[];
  nextPieceAtSlot: Int8Array;
}

const HOME_WING_COORD_TO_SLOT = (() => {
  const m = new Map<string, number>();
  WING_INDICES.forEach((wi, slot) => {
    m.set(MASTER_PYRAMINX_SPECS[wi].homeCoords.join(','), slot);
  });
  return m;
})();

function getWingPerm(st: readonly PyraminxPieceState[]): number[] {
  const perm = new Array<number>(12);
  for (let i = 0; i < 12; i++) {
    const slot = HOME_WING_COORD_TO_SLOT.get(st[WING_INDICES[i]].coords.join(','))!;
    perm[slot] = i;
  }
  return perm;
}

let cachedWingMacros: PureWingMacro[] | null = null;
function getPureWingMacros(): PureWingMacro[] {
  if (cachedWingMacros) return cachedWingMacros;

  const p0 = createSolvedPyraminxState();
  const nonWings = [
    ...FACE_CENTER_INDICES,
    ...AXIAL_INDICES,
    ...MID_EDGE_INDICES,
  ];
  const nonWingsKey = (st: readonly PyraminxPieceState[]) =>
    nonWings.map((i) => pieceKey(st[i])).join('|');
  const solvedNonWings = nonWingsKey(p0);

  const out: PureWingMacro[] = [];
  const seenEffect = new Set<string>();
  const identityKey = '0,1,2,3,4,5,6,7,8,9,10,11';

  const addIfPureWing = (seq: PyraminxMove[]) => {
    const nx = applyPyraminxMoves(p0, seq);
    if (nonWingsKey(nx) !== solvedNonWings) return;
    const perm = getWingPerm(nx);
    const ek = perm.join(',');
    if (ek !== identityKey && !seenEffect.has(ek)) {
      seenEffect.add(ek);
      out.push({ moves: seq, nextPieceAtSlot: new Int8Array(perm) });
    }
  };

  const all23 = [...MOVES_D2, ...MOVES_D3];
  for (const m1 of MOVES_D3) {
    for (const m2 of all23) {
      if (m1.axis === m2.axis) continue;
      addIfPureWing([m1, m2, invertPyraminxMove(m1), invertPyraminxMove(m2)]);
    }
  }

  const slices: Array<[PyraminxMove, PyraminxMove]> = PYRAMINX_AXES.flatMap(
    (axis): Array<[PyraminxMove, PyraminxMove]> => [
      [
        { axis, depth: 3, dir: 1 },
        { axis, depth: 2, dir: -1 },
      ],
      [
        { axis, depth: 3, dir: -1 },
        { axis, depth: 2, dir: 1 },
      ],
    ]
  );

  for (const [sa, sb] of slices) {
    for (const m2 of MOVES_D2) {
      if (sa.axis === m2.axis) continue;
      addIfPureWing([
        sa,
        sb,
        m2,
        invertPyraminxMove(sb),
        invertPyraminxMove(sa),
        invertPyraminxMove(m2),
      ]);
    }
  }

  cachedWingMacros = out;
  return out;
}

function solveStage1JointBiBfs(start: readonly PyraminxPieceState[]): PyraminxMove[] | null {
  const revMap = getS1ReverseTable();
  const startK = s1CoreKey(start);
  const direct = revMap.get(startK);
  if (direct) return [...direct];

  const vis = new Set<string>([startK]);
  const q: Array<{
    st: PyraminxPieceState[];
    path: PyraminxMove[];
    lastAxis: string;
  }> = [{ st: cloneState(start), path: [], lastAxis: '' }];

  let head = 0;
  while (head < q.length && q.length < 35000) {
    const cur = q[head++];
    if (cur.path.length >= 6) break;
    for (const mv of MOVES_D3) {
      if (mv.axis === cur.lastAxis) continue;
      const nx = applyPyraminxMove(cur.st, mv);
      const k = s1CoreKey(nx);
      const rev = revMap.get(k);
      if (rev) {
        return [...cur.path, mv, ...rev];
      }
      if (!vis.has(k)) {
        vis.add(k);
        q.push({
          st: nx,
          path: [...cur.path, mv],
          lastAxis: mv.axis,
        });
      }
    }
  }

  return null;
}

function scoreWingPerm(perm: readonly number[], rawMoveLen: number): number {
  let solved = 0;
  let cycles = 0;
  const seen = new Uint8Array(12);
  for (let i = 0; i < 12; i++) {
    if (perm[i] === i) {
      solved++;
      seen[i] = 1;
    } else if (!seen[i]) {
      cycles++;
      let x = i;
      while (!seen[x]) {
        seen[x] = 1;
        x = perm[x];
      }
    }
  }
  if (solved === 12) return 1e6 - rawMoveLen;
  return solved * 20 - cycles * 4 - rawMoveLen * 1.5;
}

function solveWingsBeam(
  startWings: number[],
  prefixMoves: readonly PyraminxMove[],
  macros: readonly PureWingMacro[],
  beamWidth = 180,
  maxDepth = 12
): PyraminxMove[] | null {
  if (startWings.every((v, i) => v === i)) return [];

  let beam = [
    {
      perm: startWings,
      moves: [] as PyraminxMove[],
      score: scoreWingPerm(startWings, 0),
    },
  ];

  for (let depth = 0; depth < maxDepth; depth++) {
    const nextMap = new Map<
      string,
      { perm: number[]; moves: PyraminxMove[]; score: number }
    >();
    let bestSolvedMoves: PyraminxMove[] | null = null;
    let bestSolvedOptLen = 1e9;

    for (const node of beam) {
      for (const mac of macros) {
        const nperm = new Array<number>(12);
        const np = mac.nextPieceAtSlot;
        for (let j = 0; j < 12; j++) {
          nperm[j] = node.perm[np[j]];
        }
        const nmoves = [...node.moves, ...mac.moves];
        const solved = nperm.every((v, idx) => v === idx);
        if (solved) {
          const optLen = optimizePyraminxMoves([...prefixMoves, ...nmoves]).length;
          if (optLen < bestSolvedOptLen) {
            bestSolvedOptLen = optLen;
            bestSolvedMoves = nmoves;
          }
          continue;
        }
        const sc = scoreWingPerm(nperm, nmoves.length);
        const k = nperm.join(',');
        const prev = nextMap.get(k);
        if (!prev || sc > prev.score) {
          nextMap.set(k, { perm: nperm, moves: nmoves, score: sc });
        }
      }
    }

    if (bestSolvedMoves) {
      return bestSolvedMoves;
    }

    const candidates = [...nextMap.values()].sort((a, b) => b.score - a.score);
    if (candidates.length === 0) break;
    beam = candidates.slice(0, beamWidth);
  }

  return null;
}

/**
 * State-driven Master Pyraminx solver:
 *   Stage 1: Face Centres & Middle Edges via Joint Bidirectional BFS (depth=3)
 *   Stage 2: Axial Centres (depth=2) & Tips (depth=1)
 *   Stage 3: Outer Edge Wings via 12-wing integer Beam Search over pure-wing commutators
 */
export function solveMasterPyraminxState(
  pieces: readonly PyraminxPieceState[]
): StateSolveResult<PyraminxMove> {
  const t0 = performance.now();
  let cur = cloneState(pieces);

  if (isPyraminxSolved(cur)) {
    return {
      moves: [],
      stages: [],
      verified: true,
      ms: Math.max(0.1, performance.now() - t0),
    };
  }

  const allMoves: PyraminxMove[] = [];
  const stages: SolverStageResult[] = [];

  // Stage 1: Joint Bidirectional BFS for 4 Face Centres + 6 Middle Edges
  let stage1Count = 0;
  const s1Joint = solveStage1JointBiBfs(cur);
  if (s1Joint) {
    cur = applyPyraminxMoves(cur, s1Joint);
    allMoves.push(...s1Joint);
    stage1Count = s1Joint.length;
  } else {
    const s1Fc = bfsSolve<PyraminxPieceState[], PyraminxMove>({
      start: cur,
      moves: MOVES_D3,
      apply: applyPyraminxMove,
      keyOf: (st) =>
        FACE_CENTER_INDICES.map((i) => st[i].coords.join(',')).join('|'),
      isGoal: (st) =>
        FACE_CENTER_INDICES.every((i) => isPieceStickerSolved(st[i])),
      groupOf: (m) => m.axis,
      maxStates: 500,
    });
    if (!s1Fc) {
      return {
        moves: [],
        stages,
        verified: false,
        ms: performance.now() - t0,
        error: 'Master Pyraminx Stage 1 (Face Centres) failed',
      };
    }
    cur = applyPyraminxMoves(cur, s1Fc);
    allMoves.push(...s1Fc);
    stage1Count += s1Fc.length;

    const midMacros = getPureMidEdgeMacros();
    const s1MidBottom = macroBfsSolve<PyraminxPieceState[], PyraminxMove>({
      start: cur,
      macros: midMacros,
      apply: applyPyraminxMoves,
      keyOf: (st) =>
        BOTTOM_MID_EDGE_INDICES.map((i) => pieceKey(st[i])).join('|'),
      isGoal: (st) =>
        BOTTOM_MID_EDGE_INDICES.every((i) => isPieceStickerSolved(st[i])),
      maxStates: 20000,
    });
    if (!s1MidBottom) {
      return {
        moves: [],
        stages,
        verified: false,
        ms: performance.now() - t0,
        error: 'Master Pyraminx Stage 1 (Bottom Middle Edges) failed',
      };
    }
    cur = applyPyraminxMoves(cur, s1MidBottom);
    allMoves.push(...s1MidBottom);
    stage1Count += s1MidBottom.length;

    const s1Mid = macroBfsSolve<PyraminxPieceState[], PyraminxMove>({
      start: cur,
      macros: midMacros,
      apply: applyPyraminxMoves,
      keyOf: (st) => MID_EDGE_INDICES.map((i) => pieceKey(st[i])).join('|'),
      isGoal: (st) =>
        MID_EDGE_INDICES.every((i) => isPieceStickerSolved(st[i])),
      maxStates: 20000,
    });
    if (!s1Mid) {
      return {
        moves: [],
        stages,
        verified: false,
        ms: performance.now() - t0,
        error: 'Master Pyraminx Stage 1 (Middle Edges) failed',
      };
    }
    cur = applyPyraminxMoves(cur, s1Mid);
    allMoves.push(...s1Mid);
    stage1Count += s1Mid.length;
  }
  stages.push({ name: 'Face Centres & Middle Edges', moveCount: stage1Count });

  // Stage 2: Axial Centres (depth=2) & Tips (depth=1)
  let stage2Count = 0;
  for (let ai = 0; ai < AXIAL_INDICES.length; ai++) {
    const axIdx = AXIAL_INDICES[ai];
    if (isPieceStickerSolved(cur[axIdx])) continue;
    const axis =
      PYRAMINX_AXES[
        MASTER_PYRAMINX_SPECS[axIdx].homeCoords.findIndex((c) => c === 2)
      ];
    for (const dir of [1, -1] as const) {
      const m = MOVES_D2.find((cand) => cand.axis === axis && cand.dir === dir)!;
      const test = applyPyraminxMove(cur, m);
      if (isPieceStickerSolved(test[axIdx])) {
        cur = test;
        allMoves.push(m);
        stage2Count += 1;
        break;
      }
    }
  }

  for (let ti = 0; ti < TIP_INDICES.length; ti++) {
    const tipIdx = TIP_INDICES[ti];
    if (isPieceStickerSolved(cur[tipIdx])) continue;
    const axis =
      PYRAMINX_AXES[
        MASTER_PYRAMINX_SPECS[tipIdx].homeCoords.findIndex((c) => c === 3)
      ];
    for (const dir of [1, -1] as const) {
      const m = MOVES_D1.find((cand) => cand.axis === axis && cand.dir === dir)!;
      const test = applyPyraminxMove(cur, m);
      if (isPieceStickerSolved(test[tipIdx])) {
        cur = test;
        allMoves.push(m);
        stage2Count += 1;
        break;
      }
    }
  }
  stages.push({ name: 'Axial Centres & Tips', moveCount: stage2Count });

  // Stage 3: Outer Edge Wings via 12-wing Beam Search (+ incremental BFS fallback)
  const wingMacros = getPureWingMacros();
  let stage3Count = 0;
  const beamMoves = solveWingsBeam(
    getWingPerm(cur),
    allMoves,
    wingMacros,
    180,
    12
  );

  if (beamMoves !== null) {
    const testAfterBeam = applyPyraminxMoves(cur, beamMoves);
    if (isPyraminxSolved(testAfterBeam)) {
      cur = testAfterBeam;
      allMoves.push(...beamMoves);
      stage3Count = beamMoves.length;
    } else {
      // Fallback to incremental BFS if any wing orientation ever differed
      const wingMacroSeqs = wingMacros.map((w) => w.moves);
      const solvedWings: number[] = [];
      for (let k = 0; k < WING_INDICES.length; k++) {
        const targetIdx = WING_INDICES[k];
        if (k < WING_INDICES.length - 3 && isPieceStickerSolved(cur[targetIdx])) {
          solvedWings.push(targetIdx);
          continue;
        }
        const targetSet =
          k >= WING_INDICES.length - 3 ? WING_INDICES : [...solvedWings, targetIdx];
        const sub = macroBfsSolve<PyraminxPieceState[], PyraminxMove>({
          start: cur,
          macros: wingMacroSeqs,
          apply: applyPyraminxMoves,
          keyOf: (st) => targetSet.map((i) => pieceKey(st[i])).join('|'),
          isGoal: (st) => targetSet.every((i) => isPieceStickerSolved(st[i])),
          maxStates: 25000,
        });
        if (!sub) {
          return {
            moves: [],
            stages,
            verified: false,
            ms: performance.now() - t0,
            error: `Master Pyraminx Stage 3 (Wing ${k}) failed`,
          };
        }
        cur = applyPyraminxMoves(cur, sub);
        allMoves.push(...sub);
        stage3Count += sub.length;
        if (k >= WING_INDICES.length - 3) break;
        solvedWings.push(targetIdx);
      }
    }
  } else {
    const wingMacroSeqs = wingMacros.map((w) => w.moves);
    const solvedWings: number[] = [];
    for (let k = 0; k < WING_INDICES.length; k++) {
      const targetIdx = WING_INDICES[k];
      if (k < WING_INDICES.length - 3 && isPieceStickerSolved(cur[targetIdx])) {
        solvedWings.push(targetIdx);
        continue;
      }
      const targetSet =
        k >= WING_INDICES.length - 3 ? WING_INDICES : [...solvedWings, targetIdx];
      const sub = macroBfsSolve<PyraminxPieceState[], PyraminxMove>({
        start: cur,
        macros: wingMacroSeqs,
        apply: applyPyraminxMoves,
        keyOf: (st) => targetSet.map((i) => pieceKey(st[i])).join('|'),
        isGoal: (st) => targetSet.every((i) => isPieceStickerSolved(st[i])),
        maxStates: 25000,
      });
      if (!sub) {
        return {
          moves: [],
          stages,
          verified: false,
          ms: performance.now() - t0,
          error: `Master Pyraminx Stage 3 (Wing ${k}) failed`,
        };
      }
      cur = applyPyraminxMoves(cur, sub);
      allMoves.push(...sub);
      stage3Count += sub.length;
      if (k >= WING_INDICES.length - 3) break;
      solvedWings.push(targetIdx);
    }
  }
  stages.push({ name: 'Outer Edge Wings', moveCount: stage3Count });

  const optimized = optimizePyraminxMoves(allMoves);
  const verified = isPyraminxSolved(applyPyraminxMoves(pieces, optimized));

  return {
    moves: optimized,
    stages,
    verified,
    ms: Math.max(0.1, performance.now() - t0),
    error: verified ? undefined : 'Master Pyraminx solution failed verification',
  };
}
