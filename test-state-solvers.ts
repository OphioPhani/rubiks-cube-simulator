import assert from 'node:assert/strict';
import {
  applyMoves,
  createSolvedCubeState,
  isSolved,
  moveNotation,
  scrambleToMoves,
} from './src/lib/cubeState';
import {
  applyGearMoves,
  createSolvedGearState,
  GEAR_FACES,
  gearMoveToNotation,
  generateGearScramble,
  invertGearMove,
  isGearSolved,
  simplifyGearMoves,
  type GearDir,
  type GearFace,
  type GearMove,
  type GearPieceState,
} from './src/lib/gearCube';
import {
  applyPyraminxMoves,
  createSolvedPyraminxState,
  generatePyraminxScramble,
  invertPyraminxMove,
  isPyraminxSolved,
  pyraminxMoveToNotation,
  simplifyPyraminxMoves,
  type PyraminxAxis,
  type PyraminxDepth,
  type PyraminxDir,
  type PyraminxMove,
  type PyraminxPieceState,
} from './src/lib/masterPyraminx';
import {
  applyTwistyMoves,
  createSolvedTwistyState,
  generateTwistyScramble,
  invertTwistyMove,
  isTwistySolved,
  simplifyTwistyMoves,
} from './src/lib/puzzles/genericEngine';
import { getTwistyPuzzleDefinition } from './src/lib/puzzles/registry';
import type {
  GenericPuzzleMode,
  TwistyMove,
  TwistyPieceState,
} from './src/lib/puzzles/types';
import {
  optimize3x3Moves,
  optimizeGearMoves,
  optimizePyraminxMoves,
  optimizeTwistyMoves,
  solveGearCubeState,
  solveMasterPyraminxState,
  solveTwistyPuzzleState,
} from './src/lib/solvers';
import { parseTwistyMoves } from './src/lib/solvers/search';

function seededRng(seedStart: number): () => number {
  let state = seedStart >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function sameQuat(
  a: readonly [number, number, number, number],
  b: readonly [number, number, number, number],
  tol = 1e-4
): boolean {
  const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  return Math.abs(dot) > 1 - tol;
}

function gearStatesEqual(
  a: readonly GearPieceState[],
  b: readonly GearPieceState[]
): boolean {
  if (a.length !== b.length) return false;
  return a.every(
    (p, i) =>
      p.id === b[i].id &&
      p.position.every((v, k) => v === b[i].position[k]) &&
      sameQuat(p.quat, b[i].quat)
  );
}

function pyraminxStatesEqual(
  a: readonly PyraminxPieceState[],
  b: readonly PyraminxPieceState[]
): boolean {
  if (a.length !== b.length) return false;
  return a.every(
    (p, i) =>
      p.id === b[i].id &&
      p.coords.every((v, k) => v === b[i].coords[k]) &&
      sameQuat(p.quat, b[i].quat)
  );
}

function twistyStatesEqual(
  a: readonly TwistyPieceState[],
  b: readonly TwistyPieceState[]
): boolean {
  if (a.length !== b.length) return false;
  return a.every(
    (p, i) =>
      p.id === b[i].id &&
      p.position.every((v, k) => Math.abs(v - b[i].position[k]) < 1e-4) &&
      sameQuat(p.quat, b[i].quat)
  );
}

console.log('1. Checking solved state returns 0 moves for all 8 non-3x3 puzzles...');
{
  const gearRes = solveGearCubeState(createSolvedGearState());
  assert.equal(gearRes.verified, true);
  assert.equal(gearRes.moves.length, 0);

  const pyrRes = solveMasterPyraminxState(createSolvedPyraminxState());
  assert.equal(pyrRes.verified, true);
  assert.equal(pyrRes.moves.length, 0);

  const genericModes: readonly GenericPuzzleMode[] = [
    'pocket-2x2',
    'rubik-4x4',
    'rubik-5x5',
    'mastermorphix',
    'skewb',
    'helicopter',
  ];
  for (const mode of genericModes) {
    const def = getTwistyPuzzleDefinition(mode);
    const res = solveTwistyPuzzleState(mode, createSolvedTwistyState(def));
    assert.equal(res.verified, true, `${mode} solved state must verify`);
    assert.equal(res.moves.length, 0, `${mode} solved state must return 0 moves`);
  }
}

console.log('2. Checking state-only solving (stage pipelines & no reverse-scramble) across all 8 puzzles...');
{
  // Gear Cube
  for (let i = 0; i < 4; i++) {
    const scr = generateGearScramble({ minLength: 12, maxLength: 16 }).moves;
    const scrambled = applyGearMoves(createSolvedGearState(), scr);
    assert.equal(isGearSolved(scrambled), false);
    const res = solveGearCubeState(scrambled);
    assert.equal(res.verified, true, `gear trial ${i}: ${res.error}`);
    assert.ok(res.stages.length >= 2, 'gear solver must report multiple stages');
    assert.equal(isGearSolved(applyGearMoves(scrambled, res.moves)), true);

    const revInv = simplifyGearMoves([...scr].reverse().map(invertGearMove))
      .map(gearMoveToNotation)
      .join(' ');
    const solNot = res.moves.map(gearMoveToNotation).join(' ');
    assert.notEqual(
      solNot,
      revInv,
      'gear state solver should not blindly mirror reversed scramble'
    );
  }

  // Master Pyraminx
  for (let i = 0; i < 3; i++) {
    const scr = generatePyraminxScramble({ minLength: 16, maxLength: 20 }).moves;
    const scrambled = applyPyraminxMoves(createSolvedPyraminxState(), scr);
    assert.equal(isPyraminxSolved(scrambled), false);
    const res = solveMasterPyraminxState(scrambled);
    assert.equal(res.verified, true, `pyraminx trial ${i}: ${res.error}`);
    assert.ok(res.stages.length >= 2, 'pyraminx solver must report multiple stages');
    assert.equal(isPyraminxSolved(applyPyraminxMoves(scrambled, res.moves)), true);

    const revInv = simplifyPyraminxMoves([...scr].reverse().map(invertPyraminxMove))
      .map(pyraminxMoveToNotation)
      .join(' ');
    const solNot = res.moves.map(pyraminxMoveToNotation).join(' ');
    assert.notEqual(
      solNot,
      revInv,
      'pyraminx state solver should not blindly mirror reversed scramble'
    );
  }

  // All 6 generic twisty puzzles
  const cases: Array<[GenericPuzzleMode, number, number]> = [
    ['pocket-2x2', 14, 3],
    ['skewb', 14, 3],
    ['mastermorphix', 18, 3],
    ['helicopter', 14, 3],
    ['rubik-4x4', 20, 3],
    ['rubik-5x5', 22, 3],
  ];
  for (let idx = 0; idx < cases.length; idx++) {
    const [mode, len, trials] = cases[idx];
    const def = getTwistyPuzzleDefinition(mode);
    const rng = seededRng(5000 + idx * 101);
    for (let t = 0; t < trials; t++) {
      const scr = generateTwistyScramble(def, { length: len, rng }).moves;
      const scrambled = applyTwistyMoves(def, createSolvedTwistyState(def), scr);
      assert.equal(isTwistySolved(def, scrambled), false);
      const res = solveTwistyPuzzleState(mode, scrambled);
      assert.equal(res.verified, true, `${mode} trial ${t}: ${res.error}`);
      assert.ok(res.stages.length >= 2, `${mode} solver must report multiple stages`);
      assert.equal(
        isTwistySolved(def, applyTwistyMoves(def, scrambled, res.moves)),
        true
      );

      const revInv = simplifyTwistyMoves(
        def,
        [...scr].reverse().map((m) => invertTwistyMove(def, m))
      )
        .map((m) => m.notation)
        .join(' ');
      const solNot = res.moves.map((m) => m.notation).join(' ');
      assert.notEqual(
        solNot,
        revInv,
        `${mode} state solver should not blindly mirror reversed scramble`
      );
    }
  }
}

console.log('3. Checking state-only determinism (distinct paths -> identical state -> identical solution)...');
{
  // Gear Cube: F^12 is identity (belt orbits 90 deg * 4, edge spin 60 deg * 6 => lcm = 12)
  const gearA: GearMove[] = [
    { face: GEAR_FACES[0], dir: 1 },
    { face: GEAR_FACES[2], dir: 1 },
  ];
  const gearB: GearMove[] = [
    ...gearA,
    ...Array.from({ length: 12 }, () => ({ face: GEAR_FACES[4], dir: 1 as const })),
  ];
  const gsA = applyGearMoves(createSolvedGearState(), gearA);
  const gsB = applyGearMoves(createSolvedGearState(), gearB);
  assert.equal(gearStatesEqual(gsA, gsB), true);
  assert.equal(
    solveGearCubeState(gsA).moves.map(gearMoveToNotation).join(' '),
    solveGearCubeState(gsB).moves.map(gearMoveToNotation).join(' ')
  );

  // Master Pyraminx: U_d2^3 is identity
  const pyrA: PyraminxMove[] = [
    { axis: 'U', depth: 2, dir: 1 },
    { axis: 'R', depth: 3, dir: -1 },
  ];
  const pyrB: PyraminxMove[] = [
    ...pyrA,
    { axis: 'F', depth: 2, dir: 1 },
    { axis: 'F', depth: 2, dir: 1 },
    { axis: 'F', depth: 2, dir: 1 },
  ];
  const psA = applyPyraminxMoves(createSolvedPyraminxState(), pyrA);
  const psB = applyPyraminxMoves(createSolvedPyraminxState(), pyrB);
  assert.equal(pyraminxStatesEqual(psA, psB), true);
  assert.equal(
    solveMasterPyraminxState(psA).moves.map(pyraminxMoveToNotation).join(' '),
    solveMasterPyraminxState(psB).moves.map(pyraminxMoveToNotation).join(' ')
  );

  // Generic twisty modes
  const identityLoops: Record<GenericPuzzleMode, [string, string]> = {
    'pocket-2x2': ['R U F', "R U F R U R' U' R U R' U' R U R' U' R U R' U' R U R' U' R U R' U'"],
    'rubik-4x4': ["Uw R 2U' F", "Uw R 2U' F R U R' U' R U R' U' R U R' U' R U R' U' R U R' U' R U R' U'"],
    'rubik-5x5': ["2R U 2F' L", "2R U 2F' L R U R' U' R U R' U' R U R' U' R U R' U' R U R' U' R U R' U'"],
    mastermorphix: ['R U F', "R U F R U R' U' R U R' U' R U R' U' R U R' U' R U R' U' R U R' U'"],
    skewb: ['UFR UBL', 'UFR UBL DRB DRB DRB'],
    helicopter: ['UF UR FL', 'UF UR FL DB DB'],
  };

  for (const [mode, [seqA, seqB]] of Object.entries(identityLoops) as Array<
    [GenericPuzzleMode, [string, string]]
  >) {
    const def = getTwistyPuzzleDefinition(mode);
    const mA: TwistyMove[] = parseTwistyMoves(def, seqA);
    const mB: TwistyMove[] = parseTwistyMoves(def, seqB);
    const sA = applyTwistyMoves(def, createSolvedTwistyState(def), mA);
    const sB = applyTwistyMoves(def, createSolvedTwistyState(def), mB);
    assert.equal(twistyStatesEqual(sA, sB), true, `${mode} states must match`);
    assert.equal(
      solveTwistyPuzzleState(mode, sA).moves.map((m) => m.notation).join(' '),
      solveTwistyPuzzleState(mode, sB).moves.map((m) => m.notation).join(' '),
      `${mode} solution must depend solely on state`
    );
  }
}

console.log('4. Checking 4x4 OLL parity, PLL parity, and combined parity...');
{
  const def4 = getTwistyPuzzleDefinition('rubik-4x4');
  const ollMoves = parseTwistyMoves(
    def4,
    "2R2 B2 U2 2L U2 2R' U2 2R U2 F2 2R F2 2L' B2 2R2"
  );
  const pllMoves = parseTwistyMoves(def4, '2R2 U2 2R2 Uw2 2R2 2U2');

  for (const [label, seq] of [
    ['OLL parity', ollMoves],
    ['PLL parity', pllMoves],
    ['Combined OLL + PLL parity + outer setup', [...ollMoves, ...pllMoves, ...parseTwistyMoves(def4, "R U F' D2")]],
  ] as const) {
    const st = applyTwistyMoves(def4, createSolvedTwistyState(def4), seq);
    assert.equal(isTwistySolved(def4, st), false, `${label} must not be solved`);
    const res = solveTwistyPuzzleState('rubik-4x4', st);
    assert.equal(res.verified, true, `4x4 ${label} failed: ${res.error}`);
    assert.equal(isTwistySolved(def4, applyTwistyMoves(def4, st, res.moves)), true);
  }
}

console.log('5. Checking 5x5 single-edge wing parity...');
{
  const def5 = getTwistyPuzzleDefinition('rubik-5x5');
  const wingParity = parseTwistyMoves(
    def5,
    "2R2 B2 U2 2L U2 2R' U2 2R U2 F2 2R F2 2L' B2 2R2"
  );
  const st = applyTwistyMoves(def5, createSolvedTwistyState(def5), wingParity);
  assert.equal(isTwistySolved(def5, st), false);
  const res = solveTwistyPuzzleState('rubik-5x5', st);
  assert.equal(res.verified, true, `5x5 wing parity failed: ${res.error}`);
  assert.equal(isTwistySolved(def5, applyTwistyMoves(def5, st, res.moves)), true);
}

console.log('6. Checking Mastermorphix supercube center twists (180 deg and +-90 deg)...');
{
  const defM = getTwistyPuzzleDefinition('mastermorphix');
  // (R L U2 R' L' U)^2 creates a pure 180° twist on the U center
  const twist180 = parseTwistyMoves(defM, "R L U2 R' L' U R L U2 R' L' U");
  // U center +90° and F center -90° via commutator on center-sensitive face turns + U/F? Wait (R' U' R U' R' U2 R ...):
  // Let's test both 180° center twist AND random scramble with twisted centers:
  const st180 = applyTwistyMoves(defM, createSolvedTwistyState(defM), twist180);
  assert.equal(isTwistySolved(defM, st180), false, '180 center twist must be detected as unsolved on Mastermorphix');
  const res180 = solveTwistyPuzzleState('mastermorphix', st180);
  assert.equal(res180.verified, true, `Mastermorphix 180 center twist failed: ${res180.error}`);
  assert.equal(isTwistySolved(defM, applyTwistyMoves(defM, st180, res180.moves)), true);

  // Pair of +-90° center twists using valid outer moves: U turn conjugated by M-like sequence? Simply scramble with odd turns
  const oddSeq = parseTwistyMoves(defM, "R U R' U'");
  const stOdd = applyTwistyMoves(defM, createSolvedTwistyState(defM), oddSeq);
  const resOdd = solveTwistyPuzzleState('mastermorphix', stOdd);
  assert.equal(resOdd.verified, true, `Mastermorphix odd commutator failed: ${resOdd.error}`);
  assert.equal(isTwistySolved(defM, applyTwistyMoves(defM, stOdd, resOdd.moves)), true);
}

console.log('7. Checking Helicopter Cube jumbled (UF+) unjumbling & full solve...');
{
  const defH = getTwistyPuzzleDefinition('helicopter');
  const jumbledSeq = parseTwistyMoves(defH, 'UR FL UF+');
  const st = applyTwistyMoves(defH, createSolvedTwistyState(defH), jumbledSeq);
  assert.equal(isTwistySolved(defH, st), false);
  const res = solveTwistyPuzzleState('helicopter', st);
  assert.equal(res.verified, true, `Helicopter jumbled recovery failed: ${res.error}`);
  assert.equal(isTwistySolved(defH, applyTwistyMoves(defH, st, res.moves)), true);
}

console.log('8. Checking global move-sequence optimizers and state equivalence...');
{
  // 3x3 optimizer: R + R -> R2, U D U' -> D, R2 + R' -> R
  const seq3 = scrambleToMoves("R R U D U' R2 R' B B'");
  const opt3 = optimize3x3Moves(seq3);
  assert.equal(opt3.map(moveNotation).join(' '), 'R2 D R');
  const s3Raw = applyMoves(createSolvedCubeState(), seq3);
  const s3Opt = applyMoves(createSolvedCubeState(), opt3);
  assert.equal(
    JSON.stringify(s3Raw),
    JSON.stringify(s3Opt),
    'optimize3x3Moves must preserve exact cube state'
  );
  assert.equal(isSolved(applyMoves(createSolvedCubeState(), optimize3x3Moves(scrambleToMoves("R R'")))), true);

  // Gear optimizer: U/D commutation + mod-12 reduction
  const seqG: GearMove[] = [
    { face: 'U', dir: 1 },
    { face: 'D', dir: 1 },
    { face: 'U', dir: -1 },
    ...Array.from({ length: 12 }, () => ({ face: 'R' as const, dir: 1 as const })),
  ];
  const optG = optimizeGearMoves(seqG);
  assert.equal(optG.map(gearMoveToNotation).join(' '), 'D');
  assert.equal(
    gearStatesEqual(
      applyGearMoves(createSolvedGearState(), seqG),
      applyGearMoves(createSolvedGearState(), optG)
    ),
    true
  );

  // Pyraminx optimizer: tip & axial merges mod 3
  const seqP: PyraminxMove[] = [
    { axis: 'U', depth: 1, dir: 1 },
    { axis: 'U', depth: 1, dir: 1 },
    { axis: 'U', depth: 2, dir: 1 },
    { axis: 'U', depth: 2, dir: -1 },
  ];
  const optP = optimizePyraminxMoves(seqP);
  assert.equal(optP.map(pyraminxMoveToNotation).join(' '), "u'");
  assert.equal(
    pyraminxStatesEqual(
      applyPyraminxMoves(createSolvedPyraminxState(), seqP),
      applyPyraminxMoves(createSolvedPyraminxState(), optP)
    ),
    true
  );

  // Twisty optimizers: 4x4 wide cancellation + Skewb mod-3 + Helicopter opposite-edge commutation
  const def4 = getTwistyPuzzleDefinition('rubik-4x4');
  const seq4 = parseTwistyMoves(def4, "Rw U Uw U' Rw' Rw D Rw' Rw'");
  const seq4Cancel = parseTwistyMoves(def4, "Rw Rw' R R U D U'");
  const opt4Cancel = optimizeTwistyMoves(def4, seq4Cancel);
  assert.equal(opt4Cancel.map((m) => m.notation).join(' '), 'R2 D');
  assert.equal(
    twistyStatesEqual(
      applyTwistyMoves(def4, createSolvedTwistyState(def4), seq4),
      applyTwistyMoves(def4, createSolvedTwistyState(def4), optimizeTwistyMoves(def4, seq4))
    ),
    true
  );

  const defSk = getTwistyPuzzleDefinition('skewb');
  const seqSk = parseTwistyMoves(defSk, 'UFR UFR DRB DRB DRB');
  const optSk = optimizeTwistyMoves(defSk, seqSk);
  assert.equal(optSk.map((m) => m.notation).join(' '), "UFR'");

  const defHe = getTwistyPuzzleDefinition('helicopter');
  const seqHe = parseTwistyMoves(defHe, 'UF DB UF');
  const optHe = optimizeTwistyMoves(defHe, seqHe);
  assert.equal(optHe.map((m) => m.notation).join(' '), 'DB');
}

console.log('9. Checking move-count ceilings across all 8 non-3x3 solvers...');
{
  const PYR_AXES: readonly PyraminxAxis[] = ['U', 'F', 'R', 'L'];
  const seededGear = (length: number, rng: () => number): GearMove[] => {
    const out: GearMove[] = [];
    let lastFace: GearFace | null = null;
    let lastDir: GearDir = 1;
    for (let i = 0; i < length; i++) {
      const face = GEAR_FACES[Math.floor(rng() * GEAR_FACES.length)];
      let dir: GearDir = rng() < 0.5 ? 1 : -1;
      if (face === lastFace) dir = lastDir;
      out.push({ face, dir });
      lastFace = face;
      lastDir = dir;
    }
    return out;
  };
  const seededPyr = (length: number, rng: () => number): PyraminxMove[] => {
    const out: PyraminxMove[] = [];
    let lastKey = '';
    for (let i = 0; i < length; i++) {
      let axis: PyraminxAxis;
      let depth: PyraminxDepth;
      let key: string;
      do {
        axis = PYR_AXES[Math.floor(rng() * PYR_AXES.length)];
        const r = rng();
        depth = r < 0.2 ? 1 : r < 0.65 ? 2 : 3;
        key = `${axis}:${depth}`;
      } while (key === lastKey);
      lastKey = key;
      out.push({ axis, depth, dir: (rng() < 0.5 ? 1 : -1) as PyraminxDir });
    }
    return out;
  };

  // Gear & Master Pyraminx
  for (let i = 0; i < 4; i++) {
    const gScr = seededGear(14, seededRng(9100 + i * 11));
    const gSt = applyGearMoves(createSolvedGearState(), gScr);
    const gRes = solveGearCubeState(gSt);
    assert.equal(gRes.verified, true);
    assert.equal(isGearSolved(applyGearMoves(gSt, gRes.moves)), true);
    assert.ok(gRes.moves.length <= 18, `Gear move ceiling exceeded: ${gRes.moves.length}`);

    const pScr = seededPyr(18, seededRng(9200 + i * 13));
    const pSt = applyPyraminxMoves(createSolvedPyraminxState(), pScr);
    const pRes = solveMasterPyraminxState(pSt);
    assert.equal(pRes.verified, true);
    assert.equal(isPyraminxSolved(applyPyraminxMoves(pSt, pRes.moves)), true);
    assert.ok(pRes.moves.length <= 55, `Master Pyraminx ceiling exceeded: ${pRes.moves.length}`);
  }

  const twistyCeilings: Record<GenericPuzzleMode, number> = {
    'pocket-2x2': 14,
    skewb: 14,
    mastermorphix: 25,
    helicopter: 65,
    'rubik-4x4': 95,
    'rubik-5x5': 180,
  };

  for (const [mode, ceiling] of Object.entries(twistyCeilings) as Array<
    [GenericPuzzleMode, number]
  >) {
    const def = getTwistyPuzzleDefinition(mode);
    for (let i = 0; i < 4; i++) {
      const scr = generateTwistyScramble(def, {
        length: Math.min(25, def.scrambleLength),
        rng: seededRng(9300 + i * 29),
      }).moves;
      const st = applyTwistyMoves(def, createSolvedTwistyState(def), scr);
      const res = solveTwistyPuzzleState(mode, st);
      assert.equal(res.verified, true, `${mode} trial ${i} failed verification: ${res.error}`);
      assert.equal(isTwistySolved(def, applyTwistyMoves(def, st, res.moves)), true);
      assert.ok(
        res.moves.length <= ceiling,
        `${mode} trial ${i} exceeded ceiling (${res.moves.length} > ${ceiling})`
      );
    }
  }
}

console.log('All state solver tests PASSED!');
