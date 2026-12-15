// Self-contained pruning table precomputation (CommonJS, no TS imports)
// Precomputes all 5 Kociemba pruning tables and writes pruningTables.ts

const AXIS_X = [1, 0, 0];
const AXIS_Y = [0, 1, 0];
const AXIS_Z = [0, 0, 1];

function rotateVec(v, axis, angleDeg) {
  const x = v[0], y = v[1], z = v[2];
  const ax = axis[0], ay = axis[1], az = axis[2];
  const sx = ax === 1 ? 1 : ax === -1 ? -1 : 0;
  const sy = ay === 1 ? 1 : ay === -1 ? -1 : 0;
  const sz = az === 1 ? 1 : az === -1 ? -1 : 0;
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
  throw new Error('Unsupported rotation');
}

function vecEquals(a, b) {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

const CORNER_POS = [
  [1, 1, 1], [-1, 1, 1], [-1, 1, -1], [1, 1, -1],
  [1, -1, 1], [-1, -1, 1], [-1, -1, -1], [1, -1, -1],
];
const EDGE_POS = [
  [1, 1, 0], [0, 1, 1], [-1, 1, 0], [0, 1, -1],
  [1, -1, 0], [0, -1, 1], [-1, -1, 0], [0, -1, -1],
  [1, 0, 1], [-1, 0, 1], [-1, 0, -1], [1, 0, -1],
];
const CORNER_NORMALS = [
  [[0, 1, 0], [1, 0, 0], [0, 0, 1]],
  [[0, 1, 0], [0, 0, 1], [-1, 0, 0]],
  [[0, 1, 0], [-1, 0, 0], [0, 0, -1]],
  [[0, 1, 0], [0, 0, -1], [1, 0, 0]],
  [[0, -1, 0], [0, 0, 1], [1, 0, 0]],
  [[0, -1, 0], [-1, 0, 0], [0, 0, 1]],
  [[0, -1, 0], [0, 0, -1], [-1, 0, 0]],
  [[0, -1, 0], [1, 0, 0], [0, 0, -1]],
];
const EDGE_NORMALS = [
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
const FACE_AXIS = { U: AXIS_Y, D: AXIS_Y, F: AXIS_Z, B: AXIS_Z, R: AXIS_X, L: AXIS_X };
const FACE_CW_ANGLE = { U: 270, D: 90, F: 270, B: 90, R: 270, L: 90 };

function applyMoveToModel(model, move) {
  const axis = FACE_AXIS[move.face];
  const angle = (FACE_CW_ANGLE[move.face] * move.turn) % 360;
  const next = { cp: [...model.cp], co: [...model.co], ep: [...model.ep], eo: [...model.eo] };
  const newCp = next.cp.slice();
  const newCo = next.co.slice();
  for (let p = 0; p < 8; p++) {
    const [x, y, z] = CORNER_POS[p];
    let onLayer = false;
    switch (move.face) {
      case 'U': onLayer = y === 1; break;
      case 'D': onLayer = y === -1; break;
      case 'F': onLayer = z === 1; break;
      case 'B': onLayer = z === -1; break;
      case 'R': onLayer = x === 1; break;
      case 'L': onLayer = x === -1; break;
    }
    if (!onLayer) continue;
    const newP = posToCornerIndex(rotateVec(CORNER_POS[p], axis, angle));
    const cubieId = model.cp[p];
    const ori = model.co[p];
    const udNormal = CORNER_NORMALS[p][ori];
    const rotatedUd = rotateVec(udNormal, axis, angle);
    const newNormals = CORNER_NORMALS[newP];
    let newOri = 0;
    for (let s = 0; s < 3; s++) {
      if (vecEquals(rotatedUd, newNormals[s])) { newOri = s; break; }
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
    let onLayer = false;
    switch (move.face) {
      case 'U': onLayer = y === 1; break;
      case 'D': onLayer = y === -1; break;
      case 'F': onLayer = z === 1; break;
      case 'B': onLayer = z === -1; break;
      case 'R': onLayer = x === 1; break;
      case 'L': onLayer = x === -1; break;
    }
    if (!onLayer) continue;
    const newP = posToEdgeIndex(rotateVec(EDGE_POS[p], axis, angle));
    const cubieId = model.ep[p];
    const ori = model.eo[p];
    const primaryNormal = EDGE_NORMALS[p][ori];
    const rotatedPrimary = rotateVec(primaryNormal, axis, angle);
    const newNormals = EDGE_NORMALS[newP];
    let newOri = 0;
    for (let s = 0; s < 2; s++) {
      if (vecEquals(rotatedPrimary, newNormals[s])) { newOri = s; break; }
    }
    newEp[newP] = cubieId;
    newEo[newP] = newOri;
  }
  next.ep = newEp;
  next.eo = newEo;
  return next;
}

function posToCornerIndex(v) {
  for (let i = 0; i < 8; i++) if (vecEquals(CORNER_POS[i], v)) return i;
  throw new Error('No corner');
}
function posToEdgeIndex(v) {
  for (let i = 0; i < 12; i++) if (vecEquals(EDGE_POS[i], v)) return i;
  throw new Error('No edge');
}

function createSolvedCubieModel() {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

function cornerOrientationCoord(m) {
  let v = 0;
  for (let i = 0; i < 7; i++) v = v * 3 + m.co[i];
  return v;
}
function edgeOrientationCoord(m) {
  let v = 0;
  for (let i = 0; i < 11; i++) v = v * 2 + m.eo[i];
  return v;
}
function udSliceCoord(m) {
  const positions = [];
  for (let p = 0; p < 12; p++) if ([8, 9, 10, 11].includes(m.ep[p])) positions.push(p);
  return combinatorialRank(positions, 12, 4);
}
function cornerPermutationCoord(m) {
  const perm = [...m.cp];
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
function edgePermutationCoord(m) {
  const udPositions = [8, 9, 10, 11];
  const otherPositions = [0, 1, 2, 3, 4, 5, 6, 7];
  const udLocalIndex = { 8: 0, 9: 1, 10: 2, 11: 3 };
  const udPerm = udPositions.map((p) => udLocalIndex[m.ep[p]]);
  const otherPerm = otherPositions.map((p) => m.ep[p]);
  return permRank(udPerm) * 40320 + permRank(otherPerm);
}
function permRank(perm) {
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
function combinatorialRank(c, n, k) {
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
function nCr(n, r) {
  if (r < 0 || r > n) return 0;
  if (r === 0 || r === n) return 1;
  r = Math.min(r, n - r);
  let res = 1;
  for (let i = 1; i <= r; i++) res = (res * (n - i + 1)) / i;
  return res;
}

function buildMoveTable(size, decode, coordOf, moves) {
  const tables = [];
  for (let mi = 0; mi < moves.length; mi++) {
    const table = new Int32Array(size);
    for (let c = 0; c < size; c++) {
      const model = decode(c);
      const next = applyMoveToModel(model, moves[mi]);
      table[c] = coordOf(next);
    }
    tables.push(table);
  }
  return tables;
}

function bfsPrune(size, moveTables, startCoord) {
  const prune = new Int32Array(size);
  for (let i = 0; i < size; i++) prune[i] = -1;
  prune[startCoord] = 0;
  const queue = [startCoord];
  let head = 0;
  while (head < queue.length) {
    const c = queue[head++];
    const d = prune[c];
    for (let mi = 0; mi < moveTables.length; mi++) {
      const nc = moveTables[mi][c];
      if (prune[nc] === -1) {
        prune[nc] = d + 1;
        queue.push(nc);
      }
    }
  }
  return prune;
}

// Decode functions (same as cubieModel.ts but standalone)
function decodeCornerOrientation(coord) {
  const model = createSolvedCubieModel();
  let v = coord;
  let sum = 0;
  for (let i = 6; i >= 0; i--) {
    model.co[i] = v % 3;
    sum += model.co[i];
    v = Math.floor(v / 3);
  }
  model.co[7] = (3 - (sum % 3)) % 3;
  return model;
}
function decodeEdgeOrientation(coord) {
  const model = createSolvedCubieModel();
  let v = coord;
  let sum = 0;
  for (let i = 10; i >= 0; i--) {
    model.eo[i] = v % 2;
    sum += model.eo[i];
    v = Math.floor(v / 2);
  }
  model.eo[11] = sum % 2;
  return model;
}
function combinatorialUnrank(rank, n, k) {
  const chosen = [];
  let remaining = rank;
  for (let i = 0; i < k; i++) {
    for (let p = i === 0 ? 0 : chosen[i - 1] + 1; p < n; p++) {
      const c = nCr(n - p - 1, k - i - 1);
      if (remaining < c) { chosen.push(p); break; }
      remaining -= c;
    }
  }
  return chosen;
}
function decodeUdSlice(coord) {
  const model = createSolvedCubieModel();
  const udEdgeIds = [8, 9, 10, 11];
  const otherEdgeIds = [0, 1, 2, 3, 4, 5, 6, 7];
  const chosen = combinatorialUnrank(coord, 12, 4);
  const newEp = model.ep.slice();
  let udIdx = 0, otherIdx = 0;
  const chosenSet = new Set(chosen);
  for (let p = 0; p < 12; p++) {
    if (chosenSet.has(p)) newEp[p] = udEdgeIds[udIdx++];
    else newEp[p] = otherEdgeIds[otherIdx++];
  }
  model.ep = newEp;
  return model;
}
function factorial(n) {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}
function decodeCornerPermutation(coord) {
  const model = createSolvedCubieModel();
  const n = 8;
  let v = coord;
  const available = [0, 1, 2, 3, 4, 5, 6, 7];
  const newCp = [];
  for (let i = 0; i < n; i++) {
    const fact = factorial(n - i - 1);
    const index = Math.floor(v / fact);
    v = v % fact;
    newCp.push(available[index]);
    available.splice(index, 1);
  }
  model.cp = newCp;
  return model;
}
function unrankPermutation(rank, items) {
  const available = [...items];
  const result = [];
  let v = rank;
  for (let i = available.length - 1; i >= 0; i--) {
    const fact = factorial(i);
    const index = Math.floor(v / fact);
    v = v % fact;
    result.push(available[index]);
    available.splice(index, 1);
  }
  return result;
}
function decodeEdgePermutationPhase2(coord) {
  const model = createSolvedCubieModel();
  const udRank = Math.floor(coord / 40320);
  const otherRank = coord % 40320;
  const udPositions = [8, 9, 10, 11];
  const otherPositions = [0, 1, 2, 3, 4, 5, 6, 7];
  const udPerm = unrankPermutation(udRank, [8, 9, 10, 11]);
  const otherPerm = unrankPermutation(otherRank, [0, 1, 2, 3, 4, 5, 6, 7]);
  const newEp = model.ep.slice();
  for (let i = 0; i < 4; i++) newEp[udPositions[i]] = udPerm[i];
  for (let i = 0; i < 8; i++) newEp[otherPositions[i]] = otherPerm[i];
  model.ep = newEp;
  return model;
}

async function main() {
  const ALL_MOVES = [
    { face: 'U', turn: 1 }, { face: 'U', turn: 2 }, { face: 'U', turn: 3 },
    { face: 'D', turn: 1 }, { face: 'D', turn: 2 }, { face: 'D', turn: 3 },
    { face: 'F', turn: 1 }, { face: 'F', turn: 2 }, { face: 'F', turn: 3 },
    { face: 'B', turn: 1 }, { face: 'B', turn: 2 }, { face: 'B', turn: 3 },
    { face: 'R', turn: 1 }, { face: 'R', turn: 2 }, { face: 'R', turn: 3 },
    { face: 'L', turn: 1 }, { face: 'L', turn: 2 }, { face: 'L', turn: 3 },
  ];
  const P2_MOVES = [
    { face: 'U', turn: 1 }, { face: 'U', turn: 2 }, { face: 'U', turn: 3 },
    { face: 'D', turn: 1 }, { face: 'D', turn: 2 }, { face: 'D', turn: 3 },
    { face: 'R', turn: 2 }, { face: 'L', turn: 2 }, { face: 'F', turn: 2 }, { face: 'B', turn: 2 },
  ];

  console.log('Building coPrune (2187 entries)...');
  const coTables = buildMoveTable(2187, decodeCornerOrientation, cornerOrientationCoord, ALL_MOVES);
  const coPrune = bfsPrune(2187, coTables, cornerOrientationCoord(createSolvedCubieModel()));
  console.log('  max:', Math.max(...coPrune));

  console.log('Building eoPrune (2048 entries)...');
  const eoTables = buildMoveTable(2048, decodeEdgeOrientation, edgeOrientationCoord, ALL_MOVES);
  const eoPrune = bfsPrune(2048, eoTables, edgeOrientationCoord(createSolvedCubieModel()));
  console.log('  max:', Math.max(...eoPrune));

  console.log('Building udPrune (495 entries)...');
  const udTables = buildMoveTable(495, decodeUdSlice, udSliceCoord, ALL_MOVES);
  const udPrune = bfsPrune(495, udTables, udSliceCoord(createSolvedCubieModel()));
  console.log('  max:', Math.max(...udPrune));

  console.log('Building cpPrune (40320 entries)...');
  const cpTables = buildMoveTable(40320, decodeCornerPermutation, cornerPermutationCoord, P2_MOVES);
  const cpPrune = bfsPrune(40320, cpTables, cornerPermutationCoord(createSolvedCubieModel()));
  console.log('  max:', Math.max(...cpPrune));

  console.log('Building epPrune (967680 entries) - this may take a minute...');
  const epTables = buildMoveTable(967680, decodeEdgePermutationPhase2, edgePermutationCoord, P2_MOVES);
  const epPrune = bfsPrune(967680, epTables, edgePermutationCoord(createSolvedCubieModel()));
  console.log('  max:', Math.max(...epPrune));

  const tsContent = `// Auto-generated pruning tables for Kociemba solver
// Do not edit manually - regenerate with: npx tsx gen-pruning-tables.ts

export const coPrune: Int32Array = new Int32Array([${coPrune.join(',')}]);
export const eoPrune: Int32Array = new Int32Array([${eoPrune.join(',')}]);
export const udPrune: Int32Array = new Int32Array([${udPrune.join(',')}]);
export const cpPrune: Int32Array = new Int32Array([${cpPrune.join(',')}]);
export const epPrune: Int32Array = new Int32Array([${epPrune.join(',')}]);
`;

  require('fs').writeFileSync('./src/lib/solver/pruningTables.ts', tsContent);
  console.log('\nSaved to src/lib/solver/pruningTables.ts');
}

main().catch(console.error);
