import { performance } from 'node:perf_hooks';
import {
  MOVE_FACES,
  type Move,
  type Turn,
} from './src/lib/cubeMoves';
import {
  applyMoves,
  createSolvedCubeState,
  isSolved,
} from './src/lib/cubeState';
import {
  applyGearMoves,
  createSolvedGearState,
  GEAR_FACES,
  isGearSolved,
  type GearDir,
  type GearFace,
  type GearMove,
} from './src/lib/gearCube';
import {
  applyPyraminxMoves,
  createSolvedPyraminxState,
  isPyraminxSolved,
  type PyraminxAxis,
  type PyraminxDepth,
  type PyraminxDir,
  type PyraminxMove,
} from './src/lib/masterPyraminx';
import {
  applyTwistyMoves,
  createSolvedTwistyState,
  generateTwistyScramble,
  isTwistySolved,
} from './src/lib/puzzles/genericEngine';
import { getTwistyPuzzleDefinition } from './src/lib/puzzles/registry';
import type { GenericPuzzleMode } from './src/lib/puzzles/types';
import { solveCube } from './src/lib/solver/cubeSolver';
import {
  solveGearCubeState,
  solveMasterPyraminxState,
  solveTwistyPuzzleState,
} from './src/lib/solvers';

interface BenchmarkRow {
  puzzle: string;
  baseline: string;
  min: number;
  avg: number;
  max: number;
  avgMs: number;
  passed: number;
  total: number;
}

const TRIALS = 12;
const PYRAMINX_AXES: readonly PyraminxAxis[] = ['U', 'F', 'R', 'L'];

function seededRng(seedStart: number): () => number {
  let state = seedStart >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function generateSeeded3x3Scramble(length: number, rng: () => number): Move[] {
  const turns: Turn[] = [1, 2, 3];
  const moves: Move[] = [];
  let lastFace: Move['face'] | null = null;
  for (let i = 0; i < length; i++) {
    let face: Move['face'];
    do {
      face = MOVE_FACES[Math.floor(rng() * MOVE_FACES.length)];
    } while (face === lastFace);
    moves.push({ face, turn: turns[Math.floor(rng() * turns.length)] });
    lastFace = face;
  }
  return moves;
}

function generateSeededGearScramble(length: number, rng: () => number): GearMove[] {
  const moves: GearMove[] = [];
  let lastFace: GearFace | null = null;
  let lastDir: GearDir = 1;
  for (let i = 0; i < length; i++) {
    const face = GEAR_FACES[Math.floor(rng() * GEAR_FACES.length)];
    let dir: GearDir = rng() < 0.5 ? 1 : -1;
    if (face === lastFace) dir = lastDir;
    moves.push({ face, dir });
    lastFace = face;
    lastDir = dir;
  }
  return moves;
}

function generateSeededPyraminxScramble(length: number, rng: () => number): PyraminxMove[] {
  const moves: PyraminxMove[] = [];
  let lastKey = '';
  for (let i = 0; i < length; i++) {
    let axis: PyraminxAxis;
    let depth: PyraminxDepth;
    let key: string;
    do {
      axis = PYRAMINX_AXES[Math.floor(rng() * PYRAMINX_AXES.length)];
      const r = rng();
      depth = r < 0.2 ? 1 : r < 0.65 ? 2 : 3;
      key = `${axis}:${depth}`;
    } while (key === lastKey);
    lastKey = key;
    moves.push({ axis, depth, dir: (rng() < 0.5 ? 1 : -1) as PyraminxDir });
  }
  return moves;
}

function runStats(
  puzzle: string,
  baseline: string,
  fn: (trialIdx: number) => { moves: number; ms: number; ok: boolean }
): BenchmarkRow {
  const counts: number[] = [];
  const times: number[] = [];
  let passed = 0;

  for (let i = 0; i < TRIALS; i++) {
    const res = fn(i);
    if (res.ok) passed += 1;
    counts.push(res.moves);
    times.push(res.ms);
  }

  return {
    puzzle,
    baseline,
    min: Math.min(...counts),
    avg: counts.reduce((a, b) => a + b, 0) / counts.length,
    max: Math.max(...counts),
    avgMs: times.reduce((a, b) => a + b, 0) / times.length,
    passed,
    total: TRIALS,
  };
}

const rows: BenchmarkRow[] = [];

// 1. 3x3 Rubik's Cube
rows.push(
  runStats('rubik-3x3', '21–24', (i) => {
    const scr = generateSeeded3x3Scramble(25, seededRng(3300 + i * 19));
    const st = applyMoves(createSolvedCubeState(), scr);
    const t0 = performance.now();
    const res = solveCube(st);
    const dt = performance.now() - t0;
    const ok = Boolean(
      res.success && res.moves && isSolved(applyMoves(st, res.moves))
    );
    return { moves: res.moves?.length ?? -1, ms: dt, ok };
  })
);

// 2. Gear Cube
rows.push(
  runStats('gear-cube', '~14–22', (i) => {
    const scr = generateSeededGearScramble(14, seededRng(1100 + i * 17));
    const st = applyGearMoves(createSolvedGearState(), scr);
    const t0 = performance.now();
    const res = solveGearCubeState(st);
    const dt = performance.now() - t0;
    const ok = res.verified && isGearSolved(applyGearMoves(st, res.moves));
    return { moves: res.moves.length, ms: dt, ok };
  })
);

// 3. Master Pyraminx
rows.push(
  runStats('master-pyraminx', '121', (i) => {
    const scr = generateSeededPyraminxScramble(18, seededRng(2200 + i * 17));
    const st = applyPyraminxMoves(createSolvedPyraminxState(), scr);
    const t0 = performance.now();
    const res = solveMasterPyraminxState(st);
    const dt = performance.now() - t0;
    const ok = res.verified && isPyraminxSolved(applyPyraminxMoves(st, res.moves));
    return { moves: res.moves.length, ms: dt, ok };
  })
);

// 4..9. Generic twisty modes
const genericSpecs: Array<{
  mode: GenericPuzzleMode;
  baseline: string;
  scrambleLen: number;
}> = [
  { mode: 'pocket-2x2', baseline: '49', scrambleLen: 14 },
  { mode: 'skewb', baseline: '36', scrambleLen: 14 },
  { mode: 'mastermorphix', baseline: '175', scrambleLen: 20 },
  { mode: 'helicopter', baseline: '312', scrambleLen: 16 },
  { mode: 'rubik-4x4', baseline: '320', scrambleLen: 25 },
  { mode: 'rubik-5x5', baseline: '554', scrambleLen: 25 },
];

for (const spec of genericSpecs) {
  const def = getTwistyPuzzleDefinition(spec.mode);
  rows.push(
    runStats(spec.mode, spec.baseline, (i) => {
      const scr = generateTwistyScramble(def, {
        length: spec.scrambleLen,
        rng: seededRng(4000 + i * 37 + spec.mode.length * 101),
      }).moves;
      const st = applyTwistyMoves(def, createSolvedTwistyState(def), scr);
      const t0 = performance.now();
      const res = solveTwistyPuzzleState(spec.mode, st);
      const dt = performance.now() - t0;
      const ok = res.verified && isTwistySolved(def, applyTwistyMoves(def, st, res.moves));
      return { moves: res.moves.length, ms: dt, ok };
    })
  );
}

console.log('\n=== STATE-DRIVEN SOLVER BENCHMARK (12 RANDOM SCRAMBLES / PUZZLE) ===');
console.log(
  `${'Puzzle'.padEnd(18)} | ${'Baseline'.padStart(8)} | ${'Min'.padStart(5)} | ${'Avg'.padStart(6)} | ${'Max'.padStart(5)} | ${'Avg ms'.padStart(8)} | Pass`
);
console.log('-'.repeat(72));
for (const r of rows) {
  console.log(
    `${r.puzzle.padEnd(18)} | ${r.baseline.padStart(8)} | ${String(r.min).padStart(5)} | ${r.avg.toFixed(1).padStart(6)} | ${String(r.max).padStart(5)} | ${r.avgMs.toFixed(1).padStart(8)} | ${r.passed}/${r.total}`
  );
}

const allPassed = rows.every((r) => r.passed === r.total);
if (!allPassed) {
  console.error('\nBenchmark failed: not all puzzles achieved 100% pass rate.');
  process.exit(1);
}
console.log('\nAll 9 puzzles achieved 100% solver verification pass rate!');
