/**
 * Precompute Kociemba pruning tables and embed them as static data.
 * 
 * Tables:
 *   coPrune: corner orientation (2187 entries)
 *   eoPrune: edge orientation (2048 entries)
 *   udPrune: UD slice edge positions (495 entries)
 *   cpPrune: corner permutation (40320 entries)
 *   epPrune: edge permutation (967680 entries)
 * 
 * Run with: npx tsx gen-pruning-tables.ts
 */

import {
  createSolvedCubieModel,
  applyMoveToModel,
  cornerOrientationCoord,
  edgeOrientationCoord,
  udSliceCoord,
  cornerPermutationCoord,
  edgePermutationCoord,
  phase2Moves,
  allMoves,
} from './src/lib/solver/cubieModel.ts';

const ALL_MOVES = allMoves();
const P2_MOVES = phase2Moves();

/** Build move table: for each coordinate value, decode, apply move, re-encode. */
function buildMoveTable(
  size: number,
  decode: (coord: number) => { cp: number[]; co: number[]; ep: number[]; eo: number[] },
  coordOf: (m: { cp: number[]; co: number[]; ep: number[]; eo: number[] }) => number,
  moves: { face: string; turn: number }[]
): Int32Array[] {
  const tables: Int32Array[] = [];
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

/** BFS from startCoord over move tables. Returns prune table (distance from solved). */
function bfsPrune(size: number, moveTables: Int32Array[], startCoord: number): Int32Array {
  const prune = new Int32Array(size);
  for (let i = 0; i < size; i++) prune[i] = -1;
  prune[startCoord] = 0;
  const queue: number[] = [startCoord];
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

/** Decode corner orientation coordinate. */
function decodeCornerOrientation(coord: number) {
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

/** Decode edge orientation coordinate. */
function decodeEdgeOrientation(coord: number) {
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

/** Decode UD slice coordinate. */
function nCr(n: number, r: number): number {
  if (r < 0 || r > n) return 0;
  if (r === 0 || r === n) return 1;
  r = Math.min(r, n - r);
  let res = 1;
  for (let i = 1; i <= r; i++) res = (res * (n - i + 1)) / i;
  return res;
}
function combinatorialUnrank(rank: number, n: number, k: number): number[] {
  const chosen: number[] = [];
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
function decodeUdSlice(coord: number) {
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

/** Decode corner permutation coordinate. */
function factorial(n: number): number {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}
function decodeCornerPermutation(coord: number) {
  const model = createSolvedCubieModel();
  const n = 8;
  let v = coord;
  const available = [0, 1, 2, 3, 4, 5, 6, 7];
  const newCp: number[] = [];
  for (let i = 0; i < n; i++) {
    const fact = factorial(n - i - 1);
    const index = Math.floor(v / fact);
    v = v % fact;
    newCp.push(available[index]!);
    available.splice(index, 1);
  }
  model.cp = newCp;
  return model;
}

/** Decode edge permutation coordinate for phase 2. */
function decodeEdgePermutationPhase2(coord: number) {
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
function unrankPermutation(rank: number, items: number[]): number[] {
  const available = [...items];
  const result: number[] = [];
  let v = rank;
  for (let i = available.length - 1; i >= 0; i--) {
    const fact = factorial(i);
    const index = Math.floor(v / fact);
    v = v % fact;
    result.push(available[index]!);
    available.splice(index, 1);
  }
  return result;
}

async function main() {
  const tables: Record<string, number[]> = {};

  console.log('Building coPrune (2187 entries)...');
  const coTables = buildMoveTable(2187, decodeCornerOrientation, cornerOrientationCoord, ALL_MOVES);
  const coPrune = bfsPrune(2187, coTables, cornerOrientationCoord(createSolvedCubieModel()));
  tables.coPrune = Array.from(coPrune);
  console.log('  max:', Math.max(...coPrune));

  console.log('Building eoPrune (2048 entries)...');
  const eoTables = buildMoveTable(2048, decodeEdgeOrientation, edgeOrientationCoord, ALL_MOVES);
  const eoPrune = bfsPrune(2048, eoTables, edgeOrientationCoord(createSolvedCubieModel()));
  tables.eoPrune = Array.from(eoPrune);
  console.log('  max:', Math.max(...eoPrune));

  console.log('Building udPrune (495 entries)...');
  const udTables = buildMoveTable(495, decodeUdSlice, udSliceCoord, ALL_MOVES);
  const udPrune = bfsPrune(495, udTables, udSliceCoord(createSolvedCubieModel()));
  tables.udPrune = Array.from(udPrune);
  console.log('  max:', Math.max(...udPrune));

  console.log('Building cpPrune (40320 entries)...');
  const cpTables = buildMoveTable(40320, decodeCornerPermutation, cornerPermutationCoord, P2_MOVES);
  const cpPrune = bfsPrune(40320, cpTables, cornerPermutationCoord(createSolvedCubieModel()));
  tables.cpPrune = Array.from(cpPrune);
  console.log('  max:', Math.max(...cpPrune));

  console.log('Building epPrune (967680 entries) - this may take a minute...');
  const epTables = buildMoveTable(967680, decodeEdgePermutationPhase2, edgePermutationCoord, P2_MOVES);
  const epPrune = bfsPrune(967680, epTables, edgePermutationCoord(createSolvedCubieModel()));
  tables.epPrune = Array.from(epPrune);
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