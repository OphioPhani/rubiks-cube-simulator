import type { Move, Turn } from '../cubeMoves';
import type { GearDir, GearFace, GearMove } from '../gearCube';
import type { PyraminxAxis, PyraminxDepth, PyraminxMove } from '../masterPyraminx';
import type { TwistyMove, TwistyPuzzleDefinition } from '../puzzles/types';

// ---------------------------------------------------------------------------
// 3x3 Move Optimizer (opposite-face commutation + mod-4 merge)
// ---------------------------------------------------------------------------

const FACE_AXIS_3X3: Record<Move['face'], 0 | 1 | 2> = {
  U: 0,
  D: 0,
  F: 1,
  B: 1,
  R: 2,
  L: 2,
};

const AXIS_FACE_PAIR_3X3: ReadonlyArray<[Move['face'], Move['face']]> = [
  ['U', 'D'],
  ['F', 'B'],
  ['R', 'L'],
];

/**
 * Compresses any 3x3 move sequence by commuting contiguous opposite-face turns
 * (U/D, F/B, R/L) and merging turns on the same face modulo 4 until fixed point.
 */
export function optimize3x3Moves(moves: readonly Move[]): Move[] {
  let cur: Move[] = moves.map((m) => ({ ...m }));

  while (true) {
    const next: Move[] = [];
    let i = 0;

    while (i < cur.length) {
      const axis = FACE_AXIS_3X3[cur[i].face];
      const [faceA, faceB] = AXIS_FACE_PAIR_3X3[axis];
      let netA = 0;
      let netB = 0;

      while (i < cur.length && FACE_AXIS_3X3[cur[i].face] === axis) {
        if (cur[i].face === faceA) {
          netA = (netA + cur[i].turn) & 3;
        } else {
          netB = (netB + cur[i].turn) & 3;
        }
        i += 1;
      }

      if (netA !== 0) next.push({ face: faceA, turn: netA as Turn });
      if (netB !== 0) next.push({ face: faceB, turn: netB as Turn });
    }

    if (
      next.length === cur.length &&
      next.every((m, idx) => m.face === cur[idx].face && m.turn === cur[idx].turn)
    ) {
      return next;
    }
    cur = next;
  }
}

// ---------------------------------------------------------------------------
// Gear Cube Move Optimizer (opposite-face commutation + mod-12 merge)
// ---------------------------------------------------------------------------

const GEAR_AXIS: Record<GearFace, 0 | 1 | 2> = {
  U: 0,
  D: 0,
  R: 1,
  L: 1,
  F: 2,
  B: 2,
};

const GEAR_AXIS_PAIR: ReadonlyArray<[GearFace, GearFace]> = [
  ['U', 'D'],
  ['R', 'L'],
  ['F', 'B'],
];

function emitGearNet(face: GearFace, rawNet: number, out: GearMove[]): void {
  let net = ((rawNet % 12) + 12) % 12;
  if (net === 0) return;
  if (net > 6) net -= 12; // -5..6
  const dir: GearDir = net > 0 ? 1 : -1;
  const count = Math.abs(net);
  for (let k = 0; k < count; k++) {
    out.push({ face, dir });
  }
}

/**
 * Optimizes Gear Cube move sequences by commuting contiguous opposite-face
 * runs (U/D, R/L, F/B) and reducing each face turn count modulo 12 (the exact
 * full period of corners=2, belt/centers=4, edge-spin=6).
 */
export function optimizeGearMoves(moves: readonly GearMove[]): GearMove[] {
  let cur: GearMove[] = moves.map((m) => ({ ...m }));

  while (true) {
    const next: GearMove[] = [];
    let i = 0;

    while (i < cur.length) {
      const axis = GEAR_AXIS[cur[i].face];
      const [faceA, faceB] = GEAR_AXIS_PAIR[axis];
      let netA = 0;
      let netB = 0;

      while (i < cur.length && GEAR_AXIS[cur[i].face] === axis) {
        if (cur[i].face === faceA) {
          netA += cur[i].dir;
        } else {
          netB += cur[i].dir;
        }
        i += 1;
      }

      emitGearNet(faceA, netA, next);
      emitGearNet(faceB, netB, next);
    }

    if (
      next.length === cur.length &&
      next.every((m, idx) => m.face === cur[idx].face && m.dir === cur[idx].dir)
    ) {
      return next;
    }
    cur = next;
  }
}

// ---------------------------------------------------------------------------
// Master Pyraminx Move Optimizer (co-axial depth commutation + mod-3 merge)
// ---------------------------------------------------------------------------

const PYRAMINX_AXIS_LIST: readonly PyraminxAxis[] = ['U', 'F', 'R', 'L'];
const PYRAMINX_DEPTH_LIST: readonly PyraminxDepth[] = [3, 2, 1];

/**
 * Optimizes Master Pyraminx moves by commuting contiguous turns around the same
 * tetrahedral vertex axis (depths 1, 2, 3 commute) and reducing each modulo 3.
 */
export function optimizePyraminxMoves(
  moves: readonly PyraminxMove[]
): PyraminxMove[] {
  let cur: PyraminxMove[] = moves.map((m) => ({ ...m }));

  while (true) {
    const next: PyraminxMove[] = [];
    let i = 0;

    while (i < cur.length) {
      const axis = cur[i].axis;
      const counts = [0, 0, 0, 0]; // indexed by depth 1..3

      while (i < cur.length && cur[i].axis === axis && PYRAMINX_AXIS_LIST.includes(axis)) {
        const step = cur[i].dir === 1 ? 1 : 2;
        counts[cur[i].depth] = (counts[cur[i].depth] + step) % 3;
        i += 1;
      }

      for (const depth of PYRAMINX_DEPTH_LIST) {
        const c = counts[depth];
        if (c === 1) {
          next.push({ axis, depth, dir: 1 });
        } else if (c === 2) {
          next.push({ axis, depth, dir: -1 });
        }
      }
    }

    if (
      next.length === cur.length &&
      next.every(
        (m, idx) =>
          m.axis === cur[idx].axis &&
          m.depth === cur[idx].depth &&
          m.dir === cur[idx].dir
      )
    ) {
      return next;
    }
    cur = next;
  }
}

// ---------------------------------------------------------------------------
// Twisty Puzzle Optimizer (NxN Exact Axis BFS, Helicopter, Skewb)
// ---------------------------------------------------------------------------

interface AxisOptimizerTable {
  axisIndex: 0 | 1 | 2;
  sliceCount: number;
  moveDelta: Map<string, readonly number[]>; // move.id -> per-slice quarter turns (0..3) around +e_axis
  shortestSeq: Map<number, TwistyMove[]>; // packed mod-4 slice code -> shortest TwistyMove[]
}

const cubicAxisCache = new Map<string, AxisOptimizerTable[]>();

function packSliceTurns(turns: readonly number[]): number {
  let code = 0;
  for (let i = 0; i < turns.length; i++) {
    code = (code << 2) | (turns[i] & 3);
  }
  return code;
}

function getMoveAxisIndex(move: TwistyMove): 0 | 1 | 2 | null {
  const ax = Math.abs(move.axis[0]);
  const ay = Math.abs(move.axis[1]);
  const az = Math.abs(move.axis[2]);
  if (ax > 0.999) return 0;
  if (ay > 0.999) return 1;
  if (az > 0.999) return 2;
  return null;
}

function buildCubicAxisTables(def: TwistyPuzzleDefinition): AxisOptimizerTable[] {
  const cached = cubicAxisCache.get(def.id);
  if (cached) return cached;

  const tables: AxisOptimizerTable[] = [];

  for (const axisIndex of [0, 1, 2] as const) {
    // Cluster pieces into rigid slice classes using their exact move-incidence signature.
    // This handles both grid-aligned cubes (2x2, 4x4, 5x5) and tetrahedral shape-mods (Mastermorphix).
    const axisMoves = def.moves.filter((m) => getMoveAxisIndex(m) === axisIndex);
    const sigToSample = new Map<
      string,
      {
        id: string;
        position: [number, number, number];
        quat: [number, number, number, number];
      }
    >();

    for (const piece of def.pieces) {
      const dummyState = {
        id: piece.id,
        position: piece.homePos,
        quat: [0, 0, 0, 1] as [number, number, number, number],
      };
      let any = false;
      let sig = '';
      for (const m of axisMoves) {
        if (def.isPieceAffected(dummyState, m)) {
          sig += '1';
          any = true;
        } else {
          sig += '0';
        }
      }
      if (any && !sigToSample.has(sig)) {
        sigToSample.set(sig, dummyState);
      }
    }

    const sampleBySlice = [...sigToSample.values()];
    const sliceCount = sampleBySlice.length;

    const moveDelta = new Map<string, readonly number[]>();
    const moveEffects: Array<{ move: TwistyMove; delta: number[] }> = [];

    for (const mv of axisMoves) {
      const rawQ = Math.round(
        (mv.angle * mv.axis[axisIndex]) / (Math.PI / 2)
      );
      const qMod4 = ((rawQ % 4) + 4) % 4;
      const delta = sampleBySlice.map((sample) =>
        def.isPieceAffected(sample, mv) ? qMod4 : 0
      );
      moveDelta.set(mv.id, delta);
      moveEffects.push({ move: mv, delta });
    }

    // Order moves so single outer face turns appear first on ties, then double/wide/slice
    const sortedEffects = [...moveEffects].sort((a, b) => {
      const isDoubleA = a.move.notation.endsWith('2') ? 1 : 0;
      const isDoubleB = b.move.notation.endsWith('2') ? 1 : 0;
      if (isDoubleA !== isDoubleB) return isDoubleA - isDoubleB;
      return a.move.notation.length - b.move.notation.length;
    });

    // Exact BFS over (Z/4Z)^sliceCount (16 for 2x2/MM, 256 for 4x4, 1024 for 5x5)
    const shortestSeq = new Map<number, TwistyMove[]>();
    shortestSeq.set(0, []);
    const queue: number[] = [0];
    let head = 0;

    while (head < queue.length) {
      const code = queue[head++];
      const curSeq = shortestSeq.get(code)!;

      // Unpack current vector
      const vec = new Array<number>(sliceCount);
      let tmp = code;
      for (let s = sliceCount - 1; s >= 0; s--) {
        vec[s] = tmp & 3;
        tmp >>= 2;
      }

      for (const eff of sortedEffects) {
        let nextCode = 0;
        for (let s = 0; s < sliceCount; s++) {
          nextCode = (nextCode << 2) | ((vec[s] + eff.delta[s]) & 3);
        }
        if (!shortestSeq.has(nextCode)) {
          shortestSeq.set(nextCode, [...curSeq, eff.move]);
          queue.push(nextCode);
        }
      }
    }

    tables.push({ axisIndex, sliceCount, moveDelta, shortestSeq });
  }

  cubicAxisCache.set(def.id, tables);
  return tables;
}

function optimizeCubicTwistyMoves(
  def: TwistyPuzzleDefinition,
  moves: readonly TwistyMove[]
): TwistyMove[] {
  const tables = buildCubicAxisTables(def);
  let cur: TwistyMove[] = [...moves];

  while (true) {
    const next: TwistyMove[] = [];
    let i = 0;

    while (i < cur.length) {
      const axIdx = getMoveAxisIndex(cur[i]);
      if (axIdx === null) {
        next.push(cur[i]);
        i += 1;
        continue;
      }

      const tbl = tables[axIdx];
      const vec = new Array<number>(tbl.sliceCount).fill(0);

      while (i < cur.length && getMoveAxisIndex(cur[i]) === axIdx) {
        const delta = tbl.moveDelta.get(cur[i].id);
        if (!delta) break;
        for (let s = 0; s < tbl.sliceCount; s++) {
          vec[s] = (vec[s] + delta[s]) & 3;
        }
        i += 1;
      }

      const code = packSliceTurns(vec);
      const best = tbl.shortestSeq.get(code);
      if (best) {
        for (const m of best) next.push(m);
      } else {
        throw new Error(`Unreachable axial slice vector ${code} on ${def.id}`);
      }
    }

    if (
      next.length === cur.length &&
      next.every((m, idx) => m.id === cur[idx].id)
    ) {
      return next;
    }
    cur = next;
  }
}

const HELICOPTER_PARALLEL_PAIRS: Readonly<Record<string, [string, string, number]>> = {
  UF: ['UF', 'DB', 0],
  DB: ['UF', 'DB', 0],
  UR: ['UR', 'DL', 1],
  DL: ['UR', 'DL', 1],
  UB: ['UB', 'DF', 2],
  DF: ['UB', 'DF', 2],
  UL: ['UL', 'DR', 3],
  DR: ['UL', 'DR', 3],
  FR: ['FR', 'BL', 4],
  BL: ['FR', 'BL', 4],
  FL: ['FL', 'BR', 5],
  BR: ['FL', 'BR', 5],
};

function optimizeHelicopterMoves(
  def: TwistyPuzzleDefinition,
  moves: readonly TwistyMove[]
): TwistyMove[] {
  let cur: TwistyMove[] = [...moves];

  while (true) {
    const next: TwistyMove[] = [];
    let i = 0;

    while (i < cur.length) {
      const m = cur[i];
      const pairInfo = HELICOPTER_PARALLEL_PAIRS[m.id];

      if (!pairInfo) {
        // Jumbled + / - turn: cancel immediate inverse
        const top = next[next.length - 1];
        if (top && top.inverseId === m.id) {
          next.pop();
        } else {
          next.push(m);
        }
        i += 1;
        continue;
      }

      const [idA, idB, pairIdx] = pairInfo;
      let parA = 0;
      let parB = 0;

      while (
        i < cur.length &&
        HELICOPTER_PARALLEL_PAIRS[cur[i].id]?.[2] === pairIdx
      ) {
        if (cur[i].id === idA) parA ^= 1;
        else parB ^= 1;
        i += 1;
      }

      if (parA === 1) next.push(def.moveMap.get(idA)!);
      if (parB === 1) next.push(def.moveMap.get(idB)!);
    }

    if (
      next.length === cur.length &&
      next.every((m, idx) => m.id === cur[idx].id)
    ) {
      return next;
    }
    cur = next;
  }
}

function optimizeSkewbMoves(
  def: TwistyPuzzleDefinition,
  moves: readonly TwistyMove[]
): TwistyMove[] {
  let cur: TwistyMove[] = [...moves];

  while (true) {
    const next: TwistyMove[] = [];
    for (const m of cur) {
      const top = next[next.length - 1];
      if (!top) {
        next.push(m);
        continue;
      }
      if (m.id === top.inverseId) {
        next.pop();
        continue;
      }
      if (
        top.layerGroup === m.layerGroup &&
        top.order !== undefined &&
        top.turns !== undefined &&
        m.turns !== undefined
      ) {
        const combined = (((top.turns + m.turns) % top.order) + top.order) % top.order;
        next.pop();
        if (combined !== 0) {
          const rep = def.moves.find(
            (c) => c.layerGroup === top.layerGroup && c.turns === combined
          );
          next.push(rep ?? top);
        }
        continue;
      }
      next.push(m);
    }

    if (
      next.length === cur.length &&
      next.every((m, idx) => m.id === cur[idx].id)
    ) {
      return next;
    }
    cur = next;
  }
}

/**
 * Shared post-processing optimizer for all TwistyPuzzleDefinition modes.
 * Performs exact coaxial layer reduction on cubic N×N puzzles, opposite-edge
 * commutation + order-2 cancellation on Helicopter Cube, and mod-3 merging on Skewb.
 */
export function optimizeTwistyMoves(
  def: TwistyPuzzleDefinition,
  moves: readonly TwistyMove[]
): TwistyMove[] {
  if (moves.length <= 1) return [...moves];
  if (def.id === 'helicopter') {
    return optimizeHelicopterMoves(def, moves);
  }
  if (def.id === 'skewb') {
    return optimizeSkewbMoves(def, moves);
  }
  return optimizeCubicTwistyMoves(def, moves);
}
