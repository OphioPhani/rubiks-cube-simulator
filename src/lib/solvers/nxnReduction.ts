import { Quaternion, Vector3 } from 'three';
import { FACE_COLORS, FACE_NORMALS, FACE_ROTATIONS, type Face } from '../cube';
import { normalToFace } from '../cubeMoves';
import type { CubieState, CubieSticker, Position } from '../cubeState';
import {
  applyTwistyMove,
  applyTwistyMoves,
  createSolvedTwistyState,
} from '../puzzles/genericEngine';
import type {
  TwistyMove,
  TwistyPieceSpec,
  TwistyPieceState,
  TwistyPuzzleDefinition,
} from '../puzzles/types';
import {
  bfsSolve,
  composeCubeRotation,
  parseTwistyMoves,
  rotateMoveNotationByQuat,
  type CubeRotationStep,
} from './search';

export const FACES: readonly Face[] = ['U', 'D', 'F', 'B', 'R', 'L'];
export const CENTER_SOLVE_ORDER: readonly Face[] = ['D', 'U', 'F', 'R', 'B', 'L'];

const _q = new Quaternion();
const _v = new Vector3();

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

const COLOR_HEX_TO_FACE = new Map<string, Face>(
  FACES.map((f) => [FACE_COLORS[f].toLowerCase(), f] as const)
);

export function colorToFace(colorHex: string): Face {
  const f = COLOR_HEX_TO_FACE.get(colorHex.toLowerCase());
  if (!f) throw new Error(`Unknown sticker color "${colorHex}"`);
  return f;
}

export function getRotatedStickerFace(
  p: TwistyPieceState,
  spec: TwistyPieceSpec,
  worldFace: Face
): Face | null {
  if (spec.body.kind !== 'rounded-box') return null;
  const targetN = FACE_NORMALS[worldFace];
  _q.set(p.quat[0], p.quat[1], p.quat[2], p.quat[3]);

  for (const s of spec.body.stickers) {
    _v.set(s.normal[0], s.normal[1], s.normal[2]).applyQuaternion(_q);
    if (
      _v.x * targetN[0] + _v.y * targetN[1] + _v.z * targetN[2] >
      0.985
    ) {
      return colorToFace(s.color);
    }
  }
  return null;
}

export function getPieceRotatedStickers(
  p: TwistyPieceState,
  spec: TwistyPieceSpec
): Array<{ worldFace: Face; colorFace: Face; color: string }> {
  if (spec.body.kind !== 'rounded-box') return [];
  _q.set(p.quat[0], p.quat[1], p.quat[2], p.quat[3]);
  const out: Array<{ worldFace: Face; colorFace: Face; color: string }> = [];

  for (const s of spec.body.stickers) {
    _v.set(s.normal[0], s.normal[1], s.normal[2]).applyQuaternion(_q);
    const rounded: [number, number, number] = [
      Math.round(_v.x),
      Math.round(_v.y),
      Math.round(_v.z),
    ];
    const wf = normalToFace(rounded);
    if (!wf) continue;
    out.push({
      worldFace: wf,
      colorFace: colorToFace(s.color),
      color: s.color,
    });
  }
  return out;
}

export function generateAllRotatedAlgorithms(
  def: TwistyPuzzleDefinition,
  baseNotations: readonly string[]
): TwistyMove[][] {
  const result: TwistyMove[][] = [];
  const seen = new Set<string>();

  for (const base of baseNotations) {
    for (const q of ALL_24_ROTATIONS) {
      const seq = parseTwistyMoves(def, rotateMoveNotationByQuat(base, q));
      const key = seq.map((m) => m.id).join(' ');
      if (!seen.has(key)) {
        seen.add(key);
        result.push(seq);
      }
    }
  }
  return result;
}

export interface CenterSlotInfo {
  slotKey: string;
  face: Face;
  isSolved: boolean;
  colorFace: Face;
}

export function inspectCentersByFace(
  def: TwistyPuzzleDefinition,
  pieces: readonly TwistyPieceState[],
  spacing: number,
  maxCoord: number,
  centerKindFilter?: (homePos: readonly [number, number, number]) => boolean
): {
  allSolved: boolean;
  faces: Record<Face, CenterSlotInfo[]>;
  allCentersColorSolved: boolean;
} {
  const faces: Record<Face, CenterSlotInfo[]> = {
    U: [],
    D: [],
    F: [],
    B: [],
    R: [],
    L: [],
  };
  let allCentersColorSolved = true;

  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i];
    const spec = def.pieces[i];
    if (spec.kind !== 'center') continue;

    const gx = Math.round((p.position[0] / spacing) * 2) / 2;
    const gy = Math.round((p.position[1] / spacing) * 2) / 2;
    const gz = Math.round((p.position[2] / spacing) * 2) / 2;

    let onFace: Face = 'U';
    if (Math.abs(gy - maxCoord) < 0.05) onFace = 'U';
    else if (Math.abs(gy + maxCoord) < 0.05) onFace = 'D';
    else if (Math.abs(gx - maxCoord) < 0.05) onFace = 'R';
    else if (Math.abs(gx + maxCoord) < 0.05) onFace = 'L';
    else if (Math.abs(gz - maxCoord) < 0.05) onFace = 'F';
    else if (Math.abs(gz + maxCoord) < 0.05) onFace = 'B';

    const colorFace = getRotatedStickerFace(p, spec, onFace);
    if (!colorFace || colorFace !== onFace) {
      allCentersColorSolved = false;
    }
    if (!colorFace) continue;

    if (centerKindFilter && !centerKindFilter(spec.homePos)) {
      continue;
    }

    faces[onFace].push({
      slotKey: `${gx},${gy},${gz}`,
      face: onFace,
      isSolved: colorFace === onFace,
      colorFace,
    });
  }

  let allSolved = true;
  for (const f of FACES) {
    if (faces[f].some((s) => !s.isSolved)) {
      allSolved = false;
      break;
    }
  }

  return { allSolved, faces, allCentersColorSolved };
}

export interface CenterCommutatorEffect {
  moves: TwistyMove[];
  touchedFaces: Face[];
  singleTargetFace: Face | null;
  sourceFace: Face | null;
}

export function buildCenterCommutatorTable(
  def: TwistyPuzzleDefinition,
  baseAlgorithms: readonly string[],
  spacing: number,
  maxCoord: number,
  centerKindFilter?: (homePos: readonly [number, number, number]) => boolean
): TwistyMove[][] {
  const s0 = createSolvedTwistyState(def);
  const rawAlgs = generateAllRotatedAlgorithms(def, baseAlgorithms);
  const verified: TwistyMove[][] = [];
  const seenChanged = new Set<string>();

  for (const seq of rawAlgs) {
    const nx = applyTwistyMoves(def, s0, seq);
    const info = inspectCentersByFace(
      def,
      nx,
      spacing,
      maxCoord,
      centerKindFilter
    );
    const changedSlots: string[] = [];
    for (const f of FACES) {
      for (const s of info.faces[f]) {
        if (!s.isSolved) changedSlots.push(`${f}:${s.slotKey}`);
      }
    }
    changedSlots.sort();
    const k = changedSlots.join('|');
    if (changedSlots.length >= 2 && changedSlots.length <= 3 && !seenChanged.has(k)) {
      seenChanged.add(k);
      verified.push(seq);
    }
  }

  return verified;
}

const OUTER_FACE_TURNS: Readonly<Record<Face, readonly string[]>> = {
  U: ['U', 'U2', "U'"],
  D: ['D', 'D2', "D'"],
  R: ['R', 'R2', "R'"],
  L: ['L', 'L2', "L'"],
  F: ['F', 'F2', "F'"],
  B: ['B', 'B2', "B'"],
};

function getOuterTurnSeqs(
  def: TwistyPuzzleDefinition,
  face: Face
): TwistyMove[][] {
  return [[], ...OUTER_FACE_TURNS[face].map((t) => [def.moveMap.get(t)!])];
}

function getAdjacentFaces(f: Face): Face[] {
  const n = FACE_NORMALS[f];
  return FACES.filter((other) => {
    const on = FACE_NORMALS[other];
    return Math.abs(n[0] * on[0] + n[1] * on[1] + n[2] * on[2]) < 0.1;
  });
}

function invertSeq(def: TwistyPuzzleDefinition, seq: readonly TwistyMove[]): TwistyMove[] {
  const out: TwistyMove[] = [];
  for (let i = seq.length - 1; i >= 0; i--) {
    out.push(def.moveMap.get(seq[i].inverseId)!);
  }
  return out;
}

/**
 * Solves a 4-piece center orbit (4x4 centers, 5x5 x-centers, or 5x5 +-centers)
 * sequentially across D -> U -> F -> R -> B -> L using verified 8-move commutators.
 */
export function solveNxNCenterOrbit(
  def: TwistyPuzzleDefinition,
  startPieces: TwistyPieceState[],
  commutators: readonly (readonly TwistyMove[])[],
  spacing: number,
  maxCoord: number,
  preserveCheck: (pieces: readonly TwistyPieceState[]) => boolean,
  centerKindFilter?: (homePos: readonly [number, number, number]) => boolean
): { pieces: TwistyPieceState[]; moves: TwistyMove[] } {
  let cur = startPieces;
  const moves: TwistyMove[] = [];
  const lockedFaces = new Set<Face>();

  // Pre-group commutators by which exact 2 faces they touch
  const commByFaces = new Map<string, TwistyMove[][]>();
  const s0 = createSolvedTwistyState(def);
  for (const comm of commutators) {
    const nx = applyTwistyMoves(def, s0, comm);
    const info = inspectCentersByFace(
      def,
      nx,
      spacing,
      maxCoord,
      centerKindFilter
    );
    const touched = FACES.filter((f) => info.faces[f].some((s) => !s.isSolved));
    if (touched.length !== 2) continue;
    for (const key of [
      `${touched[0]}->${touched[1]}`,
      `${touched[1]}->${touched[0]}`,
    ]) {
      const list = commByFaces.get(key) ?? [];
      list.push([...comm]);
      commByFaces.set(key, list);
    }
  }

  for (let fi = 0; fi < CENTER_SOLVE_ORDER.length - 1; fi++) {
    const targetFace = CENTER_SOLVE_ORDER[fi];
    const isLockedSafe = (st: readonly TwistyPieceState[]) => {
      if (!preserveCheck(st)) return false;
      const info = inspectCentersByFace(
        def,
        st,
        spacing,
        maxCoord,
        centerKindFilter
      );
      for (const lf of lockedFaces) {
        if (info.faces[lf].some((s) => !s.isSolved)) return false;
      }
      return true;
    };

    const targetTurns = getOuterTurnSeqs(def, targetFace);

    let guard = 0;
    while (guard < 24) {
      guard += 1;
      const info = inspectCentersByFace(
        def,
        cur,
        spacing,
        maxCoord,
        centerKindFilter
      );
      const solvedNow = info.faces[targetFace].filter((s) => s.isSolved).length;
      if (solvedNow === info.faces[targetFace].length) break;

      const unlockedAdj = getAdjacentFaces(targetFace).filter(
        (f) =>
          !lockedFaces.has(f) &&
          info.faces[f].some((s) => s.colorFace === targetFace)
      );

      let applied = false;
      // 1. Direct transfer from an unlocked adjacent face into targetFace
      for (const srcFace of unlockedAdj) {
        const comms = commByFaces.get(`${srcFace}->${targetFace}`) ?? [];
        const srcTurns = getOuterTurnSeqs(def, srcFace);
        for (const tSetup of targetTurns) {
          const tUndo = invertSeq(def, tSetup);
          for (const sSetup of srcTurns) {
            for (const comm of comms) {
              const cand = [...tSetup, ...sSetup, ...comm, ...tUndo];
              const nx = applyTwistyMoves(def, cur, cand);
              if (!isLockedSafe(nx)) continue;
              const nxInfo = inspectCentersByFace(
                def,
                nx,
                spacing,
                maxCoord,
                centerKindFilter
              );
              const nextSolved = nxInfo.faces[targetFace].filter(
                (s) => s.isSolved
              ).length;
              if (nextSolved > solvedNow) {
                cur = nx;
                moves.push(...cand);
                applied = true;
                break;
              }
            }
            if (applied) break;
          }
          if (applied) break;
        }
        if (applied) break;
      }

      if (applied) continue;

      // 2. Needed sticker sits on opposite unlocked face: bounce oppFace -> bridgeFace first
      const oppFace = FACES.find((f) => {
        if (lockedFaces.has(f) || f === targetFace) return false;
        const a = FACE_NORMALS[targetFace];
        const b = FACE_NORMALS[f];
        return a[0] * b[0] + a[1] * b[1] + a[2] * b[2] < -0.9;
      });
      if (!oppFace) break;

      const bridgeFaces = getAdjacentFaces(targetFace).filter(
        (f) => !lockedFaces.has(f)
      );
      let bounced = false;
      for (const bridge of bridgeFaces) {
        const comms = commByFaces.get(`${oppFace}->${bridge}`) ?? [];
        const oppTurns = getOuterTurnSeqs(def, oppFace);
        const bridgeTurns = getOuterTurnSeqs(def, bridge);
        for (const oSetup of oppTurns) {
          for (const bSetup of bridgeTurns) {
            for (const comm of comms) {
              const cand = [...oSetup, ...bSetup, ...comm];
              const nx = applyTwistyMoves(def, cur, cand);
              if (!isLockedSafe(nx)) continue;
              const nxInfo = inspectCentersByFace(
                def,
                nx,
                spacing,
                maxCoord,
                centerKindFilter
              );
              if (
                nxInfo.faces[targetFace].filter((s) => s.isSolved).length ===
                  solvedNow &&
                nxInfo.faces[bridge].some((s) => s.colorFace === targetFace)
              ) {
                cur = nx;
                moves.push(...cand);
                bounced = true;
                break;
              }
            }
            if (bounced) break;
          }
          if (bounced) break;
        }
        if (bounced) break;
      }

      if (!bounced) {
        throw new Error(
          `Unable to advance center solving for face ${targetFace} on ${def.id}`
        );
      }
    }

    lockedFaces.add(targetFace);
  }

  return { pieces: cur, moves };
}

export interface EdgeSlotGroup {
  edgeKey: string;
  faceA: Face;
  faceB: Face;
  slots: Array<{
    slotCoord: [number, number, number];
    pieceIndex: number;
    colorA: Face;
    colorB: Face;
  }>;
}

export function inspectEdgesBySlot(
  def: TwistyPuzzleDefinition,
  pieces: readonly TwistyPieceState[],
  spacing: number,
  maxCoord: number,
  isWingPred?: (homePos: readonly [number, number, number]) => boolean
): {
  edges: EdgeSlotGroup[];
  pairedCount: number;
  matchingWingCount: number;
} {
  const map = new Map<string, EdgeSlotGroup>();

  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i];
    const spec = def.pieces[i];
    if (spec.kind !== 'edge') continue;
    if (isWingPred && !isWingPred(spec.homePos)) continue;

    const gx = Math.round((p.position[0] / spacing) * 2) / 2;
    const gy = Math.round((p.position[1] / spacing) * 2) / 2;
    const gz = Math.round((p.position[2] / spacing) * 2) / 2;

    const outerFaces: Face[] = [];
    if (Math.abs(gy - maxCoord) < 0.05) outerFaces.push('U');
    else if (Math.abs(gy + maxCoord) < 0.05) outerFaces.push('D');
    if (Math.abs(gx - maxCoord) < 0.05) outerFaces.push('R');
    else if (Math.abs(gx + maxCoord) < 0.05) outerFaces.push('L');
    if (Math.abs(gz - maxCoord) < 0.05) outerFaces.push('F');
    else if (Math.abs(gz + maxCoord) < 0.05) outerFaces.push('B');
    if (outerFaces.length !== 2) continue;

    const [faceA, faceB] = outerFaces;
    const colorA = getRotatedStickerFace(p, spec, faceA);
    const colorB = getRotatedStickerFace(p, spec, faceB);
    if (!colorA || !colorB) continue;

    const edgeKey = `${faceA}${faceB}`;
    let group = map.get(edgeKey);
    if (!group) {
      group = { edgeKey, faceA, faceB, slots: [] };
      map.set(edgeKey, group);
    }
    group.slots.push({
      slotCoord: [gx, gy, gz],
      pieceIndex: i,
      colorA,
      colorB,
    });
  }

  const edges = [...map.values()];
  let pairedCount = 0;
  let matchingWingCount = 0;

  for (const e of edges) {
    if (e.slots.length === 0) continue;
    const s0 = e.slots[0];
    const allMatch = e.slots.every(
      (s) => s.colorA === s0.colorA && s.colorB === s0.colorB
    );
    if (allMatch) pairedCount += 1;

    // Count wings matching the most frequent (or midge-anchored) signature
    const counts = new Map<string, number>();
    for (const s of e.slots) {
      const k = `${s.colorA}:${s.colorB}`;
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    let best = 0;
    for (const v of counts.values()) if (v > best) best = v;
    matchingWingCount += best - 1;
  }

  return { edges, pairedCount, matchingWingCount };
}

/**
 * Extracts virtual 3x3 CubieState[] from a reduced 4x4 or 5x5 whose centers
 * and edge wings/treadges are already paired.
 */
export function extractReduced3x3Cubies(
  def: TwistyPuzzleDefinition,
  pieces: readonly TwistyPieceState[],
  spacing: number,
  maxCoord: number
): CubieState[] {
  const cubies: CubieState[] = [];

  const to3x3Stickers = (
    p: TwistyPieceState,
    spec: TwistyPieceSpec
  ): CubieSticker[] => {
    const raw = getPieceRotatedStickers(p, spec);
    return raw.map((s) => {
      const normal = [...FACE_NORMALS[s.worldFace]] as [number, number, number];
      return {
        face: s.worldFace,
        color: s.color,
        normal,
        rotation: [...FACE_ROTATIONS[s.worldFace]] as [number, number, number],
        offset: normal,
      };
    });
  };

  // 1. 8 corners
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i];
    const spec = def.pieces[i];
    if (spec.kind !== 'corner') continue;

    const pos: Position = [
      p.position[0] > 0 ? 1 : -1,
      p.position[1] > 0 ? 1 : -1,
      p.position[2] > 0 ? 1 : -1,
    ];
    const stickers = to3x3Stickers(p, spec);
    // Home id derived from sticker colors matching solved faces
    const hx = stickers.some((s) => s.color === FACE_COLORS.R) ? 1 : -1;
    const hy = stickers.some((s) => s.color === FACE_COLORS.U) ? 1 : -1;
    const hz = stickers.some((s) => s.color === FACE_COLORS.F) ? 1 : -1;
    cubies.push({
      id: `${hx},${hy},${hz}`,
      position: pos,
      stickers,
    });
  }

  // 2. 12 reduced edges (use one canonical representative piece per edge slot)
  const edgeInfo = inspectEdgesBySlot(def, pieces, spacing, maxCoord);
  for (const grp of edgeInfo.edges) {
    const rep = grp.slots[0];
    if (!rep) continue;
    const p = pieces[rep.pieceIndex];
    const spec = def.pieces[rep.pieceIndex];
    const pos: Position = [
      Math.abs(rep.slotCoord[0]) === maxCoord
        ? rep.slotCoord[0] > 0
          ? 1
          : -1
        : 0,
      Math.abs(rep.slotCoord[1]) === maxCoord
        ? rep.slotCoord[1] > 0
          ? 1
          : -1
        : 0,
      Math.abs(rep.slotCoord[2]) === maxCoord
        ? rep.slotCoord[2] > 0
          ? 1
          : -1
        : 0,
    ];
    const stickers = to3x3Stickers(p, spec);
    const hx = stickers.some((s) => s.color === FACE_COLORS.R)
      ? 1
      : stickers.some((s) => s.color === FACE_COLORS.L)
        ? -1
        : 0;
    const hy = stickers.some((s) => s.color === FACE_COLORS.U)
      ? 1
      : stickers.some((s) => s.color === FACE_COLORS.D)
        ? -1
        : 0;
    const hz = stickers.some((s) => s.color === FACE_COLORS.F)
      ? 1
      : stickers.some((s) => s.color === FACE_COLORS.B)
        ? -1
        : 0;
    cubies.push({
      id: `${hx},${hy},${hz}`,
      position: pos,
      stickers,
    });
  }

  // 3. 6 virtual solved centers + core (0,0,0)
  for (const face of FACES) {
    const fn = FACE_NORMALS[face];
    const pos: Position = [fn[0] as -1|0|1, fn[1] as -1|0|1, fn[2] as -1|0|1];
    cubies.push({
      id: `${pos[0]},${pos[1]},${pos[2]}`,
      position: pos,
      stickers: [
        {
          face,
          color: FACE_COLORS[face],
          normal: fn,
          rotation: [...FACE_ROTATIONS[face]] as [number, number, number],
          offset: fn,
        },
      ],
    });
  }

  cubies.push({ id: '0,0,0', position: [0, 0, 0], stickers: [] });
  return cubies;
}

export function getCycleAndL2EMacros(
  def: TwistyPuzzleDefinition,
  sliceLayer: 'Uw' | '2U'
): {
  wingCycles: TwistyMove[][];
  l2eFlips: TwistyMove[][];
} {
  const wingCycles = generateAllRotatedAlgorithms(def, [
    "R U' R' 2U R U R' 2U'",
    "R U R' 2U R U' R' 2U'",
  ]);
  const l2eFlips = generateAllRotatedAlgorithms(def, [
    `${sliceLayer}' R U R' F R' F' R ${sliceLayer}`,
    `${sliceLayer} R U R' F R' F' R ${sliceLayer}'`,
  ]);
  return { wingCycles, l2eFlips };
}

export function map3x3MovesToTwisty(
  def: TwistyPuzzleDefinition,
  moves: readonly { face: Face; turn: 1 | 2 | 3 }[]
): TwistyMove[] {
  return moves.map((mv) => {
    const tok = `${mv.face}${mv.turn === 2 ? '2' : mv.turn === 3 ? "'" : ''}`;
    const found = def.moveMap.get(tok);
    if (!found) throw new Error(`Missing outer move "${tok}" on ${def.id}`);
    return found;
  });
}

export function getMacroTouchedEdgeKeys(
  def: TwistyPuzzleDefinition,
  macro: readonly TwistyMove[],
  spacing: number,
  maxCoord: number
): Set<string> {
  const solved = createSolvedTwistyState(def);
  const after = applyTwistyMoves(def, solved, macro);
  const eSolved = inspectEdgesBySlot(def, solved, spacing, maxCoord);
  const eAfter = inspectEdgesBySlot(def, after, spacing, maxCoord);
  const touched = new Set<string>();
  for (let i = 0; i < eSolved.edges.length; i++) {
    const a = eSolved.edges[i];
    const b = eAfter.edges[i];
    const same = a.slots.every(
      (s, si) =>
        b.slots[si] &&
        s.colorA === b.slots[si].colorA &&
        s.colorB === b.slots[si].colorB
    );
    if (!same) touched.add(a.edgeKey);
  }
  return touched;
}

export function findL2EOuterSetup(
  def: TwistyPuzzleDefinition,
  startPieces: TwistyPieceState[],
  spacing: number,
  maxCoord: number,
  canonicalMacros: readonly TwistyMove[][],
  scoreFn: (st: readonly TwistyPieceState[]) => number,
  minScoreExclusive: number,
  maxStates = 2500
): TwistyMove[] | null {
  const outerMoves: TwistyMove[] = FACES.flatMap((f) => [
    def.moveMap.get(f)!,
    def.moveMap.get(`${f}'`)!,
    def.moveMap.get(`${f}2`)!,
  ]);

  let winningMacro: TwistyMove[] | null = null;

  const setup = bfsSolve<TwistyPieceState[], TwistyMove>({
    start: startPieces,
    moves: outerMoves,
    apply: (st, mv) => applyTwistyMove(def, st, mv),
    keyOf: (st) => {
      const eInfo = inspectEdgesBySlot(def, st, spacing, maxCoord);
      return eInfo.edges
        .filter((e) => {
          const s0 = e.slots[0];
          return (
            !s0 ||
            !e.slots.every(
              (s) => s.colorA === s0.colorA && s.colorB === s0.colorB
            )
          );
        })
        .map(
          (e) =>
            `${e.edgeKey}:${e.slots.map((s) => `${s.colorA}${s.colorB}`).join(',')}`
        )
        .sort()
        .join('|');
    },
    isGoal: (st) => {
      for (const macro of canonicalMacros) {
        const nx = applyTwistyMoves(def, st, macro);
        if (scoreFn(nx) > minScoreExclusive) {
          winningMacro = macro;
          return true;
        }
      }
      return false;
    },
    groupOf: (mv) => mv.layerGroup,
    maxStates,
  });

  if (!setup || !winningMacro) return null;

  const undo: TwistyMove[] = [];
  for (let i = setup.length - 1; i >= 0; i--) {
    undo.push(def.moveMap.get(setup[i].inverseId)!);
  }
  return [...setup, ...(winningMacro as TwistyMove[]), ...undo];
}
