import type { CubieState, CubieSticker, Face, Move, Turn } from '../cubeState';
import { FACE_COLORS } from '../cube';
import { formatMove, parseMove } from '../cubeMoves';

/* ------------------------------------------------------------------ */
/*  Vector helpers                                                    */
/* ------------------------------------------------------------------ */

type Vec = [number, number, number];

const AXIS_X: Vec = [1, 0, 0];
const AXIS_Y: Vec = [0, 1, 0];
const AXIS_Z: Vec = [0, 0, 1];

function rotateVec(v: Vec, axis: Vec, angleDeg: number): Vec {
  const x = v[0],
    y = v[1],
    z = v[2];
  const ax = axis[0],
    ay = axis[1],
    az = axis[2];

  // Determine sign of each axis component (±1 or 0)
  const sx = ax === 1 ? 1 : ax === -1 ? -1 : 0;
  const sy = ay === 1 ? 1 : ay === -1 ? -1 : 0;
  const sz = az === 1 ? 1 : az === -1 ? -1 : 0;

  // Right-hand rule positive rotation around the given axis
  if (angleDeg === 90) {
    if (sx !== 0) return [x, sx * -z, sx * y];
    if (sy !== 0) return [sy * z, y, sy * -x];
    if (sz !== 0) return [sz * -y, sz * x, z];
  }
  if (angleDeg === 180) {
    if (sx !== 0) return [x, -y, -z];
    if (sy !== 0) return [-x, y, -z];
    if (sz !== 0) return [-x, -y, z];
  }
  if (angleDeg === 270) {
    if (sx !== 0) return [x, sx * z, sx * -y];
    if (sy !== 0) return [sy * -z, y, sy * x];
    if (sz !== 0) return [sz * y, sz * -x, z];
  }
  throw new Error(`Unsupported rotation`);
}

function vecEquals(a: Vec, b: Vec): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

/* ------------------------------------------------------------------ */
/*  Geometric definitions                                             */
/* ------------------------------------------------------------------ */

const CORNER_POS: Vec[] = [
  [1, 1, 1],
  [-1, 1, 1],
  [-1, 1, -1],
  [1, 1, -1],
  [1, -1, 1],
  [-1, -1, 1],
  [-1, -1, -1],
  [1, -1, -1],
];

const EDGE_POS: Vec[] = [
  [1, 1, 0],
  [0, 1, 1],
  [-1, 1, 0],
  [0, 1, -1],
  [1, -1, 0],
  [0, -1, 1],
  [-1, -1, 0],
  [0, -1, -1],
  [1, 0, 1],
  [-1, 0, 1],
  [-1, 0, -1],
  [1, 0, -1],
];

const CORNER_NORMALS: Vec[][] = [
  [[0, 1, 0], [1, 0, 0], [0, 0, 1]],
  [[0, 1, 0], [0, 0, 1], [-1, 0, 0]],
  [[0, 1, 0], [-1, 0, 0], [0, 0, -1]],
  [[0, 1, 0], [0, 0, -1], [1, 0, 0]],
  [[0, -1, 0], [0, 0, 1], [1, 0, 0]],
  [[0, -1, 0], [-1, 0, 0], [0, 0, 1]],
  [[0, -1, 0], [0, 0, -1], [-1, 0, 0]],
  [[0, -1, 0], [1, 0, 0], [0, 0, -1]],
];

const EDGE_NORMALS: Vec[][] = [
  [[0, 1, 0], [1, 0, 0]],
  [[0, 1, 0], [0, 0, 1]],
  [[0, 1, 0], [-1, 0, 0]],
  [[0, 1, 0], [0, 0, -1]],
  [[0, -1, 0], [1, 0, 0]],
  [[0, -1, 0], [0, 0, 1]],
  [[0, -1, 0], [-1, 0, 0]],
  [[0, -1, 0], [0, 0, -1]],
  [[0, 0, 1], [1, 0, 0]],
  [[0, 0, 1], [-1, 0, 0]],
  [[0, 0, -1], [-1, 0, 0]],
  [[0, 0, -1], [1, 0, 0]],
];

export function posToCornerIndex(v: Vec): number {
  for (let i = 0; i < CORNER_POS.length; i++) {
    if (vecEquals(CORNER_POS[i], v)) return i;
  }
  throw new Error(`No corner at [${v[0]},${v[1]},${v[2]}]`);
}

export function posToEdgeIndex(v: Vec): number {
  for (let i = 0; i < EDGE_POS.length; i++) {
    if (vecEquals(EDGE_POS[i], v)) return i;
  }
  throw new Error(`No edge at [${v[0]},${v[1]},${v[2]}]`);
}

const FACE_AXIS: Record<Face, Vec> = {
  U: AXIS_Y,
  D: AXIS_Y,
  F: AXIS_Z,
  B: AXIS_Z,
  R: AXIS_X,
  L: AXIS_X,
};

const FACE_CW_ANGLE: Record<Face, number> = {
  U: 270,
  D: 90,
  F: 270,
  B: 90,
  R: 270,
  L: 90,
};

export function rotationForMove(move: Move): { axis: Vec; angle: number } {
  const axis = FACE_AXIS[move.face];
  const angle = (FACE_CW_ANGLE[move.face] * move.turn) % 360;
  return { axis, angle };
}

/* ------------------------------------------------------------------ */
/*  Cubie model                                                       */
/* ------------------------------------------------------------------ */

export interface CubieModel {
  cp: number[];
  co: number[];
  ep: number[];
  eo: number[];
}

export function createSolvedCubieModel(): CubieModel {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

export function cloneModel(m: CubieModel): CubieModel {
  return { cp: [...m.cp], co: [...m.co], ep: [...m.ep], eo: [...m.eo] };
}

function isOnLayer(face: Face, x: number, y: number, z: number): boolean {
  switch (face) {
    case 'U':
      return y === 1;
    case 'D':
      return y === -1;
    case 'F':
      return z === 1;
    case 'B':
      return z === -1;
    case 'R':
      return x === 1;
    case 'L':
      return x === -1;
  }
}

export function applyMoveToModel(model: CubieModel, move: Move): CubieModel {
  const { axis, angle } = rotationForMove(move);
  const next = cloneModel(model);

  const newCp = next.cp.slice();
  const newCo = next.co.slice();
  for (let p = 0; p < 8; p++) {
    const [x, y, z] = CORNER_POS[p];
    if (!isOnLayer(move.face, x, y, z)) continue;
    const newP = posToCornerIndex(rotateVec(CORNER_POS[p], axis, angle));
    const cubieId = model.cp[p];
    const ori = model.co[p];
    const udNormal = CORNER_NORMALS[p][ori];
    const rotatedUd = rotateVec(udNormal, axis, angle);
    const newNormals = CORNER_NORMALS[newP];
    let newOri = 0;
    for (let s = 0; s < 3; s++) {
      if (vecEquals(rotatedUd, newNormals[s])) {
        newOri = s;
        break;
      }
    }
    newCp[newP] = cubieId;
    newCo[newP] = newOri;
  }
  next.cp = newCp;
  next.co = newCo;

  const newEp = next.ep.slice();
  const newEo = next.eo.slice();
  for (let p = 0; p < 12; p++) {
    const [x, y, z] = EDGE_POS[p];
    if (!isOnLayer(move.face, x, y, z)) continue;
    const newP = posToEdgeIndex(rotateVec(EDGE_POS[p], axis, angle));
    const cubieId = model.ep[p];
    const ori = model.eo[p];
    const primaryNormal = EDGE_NORMALS[p][ori];
    const rotatedPrimary = rotateVec(primaryNormal, axis, angle);
    const newNormals = EDGE_NORMALS[newP];
    let newOri = 0;
    for (let s = 0; s < 2; s++) {
      if (vecEquals(rotatedPrimary, newNormals[s])) {
        newOri = s;
        break;
      }
    }
    newEp[newP] = cubieId;
    newEo[newP] = newOri;
  }
  next.ep = newEp;
  next.eo = newEo;

  return next;
}

export function applyMovesToModel(model: CubieModel, moves: Move[]): CubieModel {
  return moves.reduce((m, mv) => applyMoveToModel(m, mv), model);
}

/* ------------------------------------------------------------------ */
/*  Coordinates for Kociemba                                          */
/* ------------------------------------------------------------------ */

export function cornerOrientationCoord(model: CubieModel): number {
  let v = 0;
  for (let i = 0; i < 7; i++) v = v * 3 + model.co[i];
  return v;
}

export function edgeOrientationCoord(model: CubieModel): number {
  let v = 0;
  for (let i = 0; i < 11; i++) v = v * 2 + model.eo[i];
  return v;
}

const UD_SLICE_EDGE_IDS = new Set([8, 9, 10, 11]);

export function udSliceCoord(model: CubieModel): number {
  const positions: number[] = [];
  for (let p = 0; p < 12; p++) {
    if (UD_SLICE_EDGE_IDS.has(model.ep[p])) positions.push(p);
  }
  return combinatorialRank(positions, 12, 4);
}

export function combinatorialRank(c: number[], n: number, k: number): number {
  let rank = 0;
  let last = -1;
  for (let i = 0; i < k; i++) {
    for (let j = last + 1; j < c[i]; j++) {
      rank += nCr(n - j - 1, k - i - 1);
    }
    last = c[i];
  }
  return rank;
}

function nCr(n: number, r: number): number {
  if (r < 0 || r > n) return 0;
  if (r === 0 || r === n) return 1;
  r = Math.min(r, n - r);
  let res = 1;
  for (let i = 1; i <= r; i++) res = (res * (n - i + 1)) / i;
  return res;
}

export function cornerPermutationCoord(model: CubieModel): number {
  const perm = [...model.cp];
  let rank = 0;
  const used = new Array(8).fill(false);
  for (let i = 0; i < 8; i++) {
    const v = perm[i];
    let smaller = 0;
    for (let j = 0; j < v; j++) if (!used[j]) smaller++;
    rank = rank * (8 - i) + smaller;
    used[v] = true;
  }
  return rank;
}

export function edgePermutationCoord(model: CubieModel): number {
  const udPositions = [8, 9, 10, 11];
  const otherPositions = [0, 1, 2, 3, 4, 5, 6, 7];
  // Map edge IDs to local indices within their group
  const udLocalIndex: Record<number, number> = { 8: 0, 9: 1, 10: 2, 11: 3 };
  const udPerm = udPositions.map((p) => udLocalIndex[model.ep[p]]!);
  const otherPerm = otherPositions.map((p) => model.ep[p]);
  return permRank(udPerm) * 40320 + permRank(otherPerm);
}

function permRank(perm: number[]): number {
  const n = perm.length;
  let rank = 0;
  const used = new Array(n).fill(false);
  for (let i = 0; i < n; i++) {
    const v = perm[i];
    let smaller = 0;
    for (let j = 0; j < v; j++) if (!used[j]) smaller++;
    rank = rank * (n - i) + smaller;
    used[v] = true;
  }
  return rank;
}

/* ------------------------------------------------------------------ */
/*  Converter: CubieState[] -> CubieModel                             */
/* ------------------------------------------------------------------ */

const U_COLOR = FACE_COLORS.U;
const D_COLOR = FACE_COLORS.D;

function isUdColor(color: string): boolean {
  return color === U_COLOR || color === D_COLOR;
}

export function cubieStateToModel(cubies: CubieState[]): CubieModel {
  const model = createSolvedCubieModel();
  const posMap = new Map<string, CubieState>();
  for (const c of cubies) {
    posMap.set(`${c.position[0]},${c.position[1]},${c.position[2]}`, c);
  }

  // Color -> Face lookup
  const colorToFace: Record<string, Face> = {};
  for (const f of Object.keys(FACE_COLORS) as Face[]) {
    colorToFace[FACE_COLORS[f]] = f;
  }

  // Corner color sets (cubie ID -> sorted color faces)
  const cornerColorSets: Face[][] = [
    ['U', 'R', 'F'], // 0 URF
    ['U', 'F', 'L'], // 1 UFL
    ['U', 'L', 'B'], // 2 ULB
    ['U', 'B', 'R'], // 3 UBR
    ['D', 'F', 'R'], // 4 DFR
    ['D', 'L', 'F'], // 5 DFL
    ['D', 'B', 'L'], // 6 DBL
    ['D', 'R', 'B'], // 7 DBR
  ];

  // Edge color sets (cubie ID -> sorted color faces)
  const edgeColorSets: Face[][] = [
    ['U', 'R'], // 0 UR
    ['U', 'F'], // 1 UF
    ['U', 'L'], // 2 UL
    ['U', 'B'], // 3 UB
    ['D', 'R'], // 4 DR
    ['D', 'F'], // 5 DF
    ['D', 'L'], // 6 DL
    ['D', 'B'], // 7 DB
    ['F', 'R'], // 8 FR
    ['F', 'L'], // 9 FL
    ['B', 'L'], // 10 BL
    ['B', 'R'], // 11 BR
  ];

  // Corners
  for (let p = 0; p < 8; p++) {
    const [x, y, z] = CORNER_POS[p];
    const cubie = posMap.get(`${x},${y},${z}`);
    if (!cubie) throw new Error(`No cubie at corner [${x},${y},${z}]`);

    // Identify cubie by its sticker colors
    const cubieFaces = cubie.stickers.map((s) => colorToFace[s.color]).sort();
    let cubieId = -1;
    for (let i = 0; i < 8; i++) {
      const cs = [...cornerColorSets[i]].sort();
      if (cs[0] === cubieFaces[0] && cs[1] === cubieFaces[1] && cs[2] === cubieFaces[2]) {
        cubieId = i;
        break;
      }
    }
    if (cubieId === -1) throw new Error(`Cannot identify corner cubie at [${x},${y},${z}]`);
    model.cp[p] = cubieId;

    // Orientation: which slot does the U/D-colored sticker's normal match?
    const udSticker = cubie.stickers.find((s) => isUdColor(s.color));
    if (!udSticker) throw new Error('Corner missing U/D sticker');
    const udNormal: Vec = [
      Math.round(udSticker.normal[0]),
      Math.round(udSticker.normal[1]),
      Math.round(udSticker.normal[2]),
    ];
    const normals = CORNER_NORMALS[p];
    let ori = 0;
    for (let s = 0; s < 3; s++) {
      if (vecEquals(udNormal, normals[s])) {
        ori = s;
        break;
      }
    }
    model.co[p] = ori;
  }

  // Edges
  for (let p = 0; p < 12; p++) {
    const [x, y, z] = EDGE_POS[p];
    const cubie = posMap.get(`${x},${y},${z}`);
    if (!cubie) throw new Error(`No cubie at edge [${x},${y},${z}]`);

    // Identify cubie by its sticker colors
    const cubieFaces = cubie.stickers.map((s) => colorToFace[s.color]).sort();
    let cubieId = -1;
    for (let i = 0; i < 12; i++) {
      const cs = [...edgeColorSets[i]].sort();
      if (cs[0] === cubieFaces[0] && cs[1] === cubieFaces[1]) {
        cubieId = i;
        break;
      }
    }
    if (cubieId === -1) throw new Error(`Cannot identify edge cubie at [${x},${y},${z}]`);
    model.ep[p] = cubieId;

    // Orientation: determine which solved-face sticker is at normal slot 0
    const n0 = EDGE_NORMALS[p][0];

    let stickerAtSlot0: CubieSticker | undefined;
    for (const s of cubie.stickers) {
      if (vecEquals(s.normal, n0)) stickerAtSlot0 = s;
    }

    const [, faceB] = edgeColorSets[cubieId];
    const colorB = FACE_COLORS[faceB];

    let ori = 0;
    if (stickerAtSlot0 && stickerAtSlot0.color === colorB) {
      ori = 1; // faceB's sticker is at slot 0, so flipped
    }
    model.eo[p] = ori;
  }

  return model;
}

/* ------------------------------------------------------------------ */
/*  Utilities                                                         */
/* ------------------------------------------------------------------ */

export function isModelSolved(model: CubieModel): boolean {
  for (let i = 0; i < 8; i++) if (model.cp[i] !== i || model.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (model.ep[i] !== i || model.eo[i] !== 0) return false;
  return true;
}

export function allMoves(): Move[] {
  const faces: Face[] = ['U', 'D', 'F', 'B', 'R', 'L'];
  const turns: Turn[] = [1, 2, 3];
  const result: Move[] = [];
  for (const f of faces) for (const t of turns) result.push({ face: f, turn: t });
  return result;
}

export function phase2Moves(): Move[] {
  return [
    { face: 'U', turn: 1 },
    { face: 'U', turn: 2 },
    { face: 'U', turn: 3 },
    { face: 'D', turn: 1 },
    { face: 'D', turn: 2 },
    { face: 'D', turn: 3 },
    { face: 'R', turn: 2 },
    { face: 'L', turn: 2 },
    { face: 'F', turn: 2 },
    { face: 'B', turn: 2 },
  ];
}

export function moveToNotation(move: Move): string {
  return formatMove(move);
}

export function movesToNotation(moves: Move[]): string {
  return moves.map(moveToNotation).join(' ');
}

export function notationToMoves(notation: string): Move[] {
  return notation.split(/\s+/).filter(Boolean).map((m) => parseMove(m));
}
