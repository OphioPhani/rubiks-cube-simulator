import assert from 'node:assert/strict';
import {
  applyTwistyMove,
  applyTwistyMoves,
  buildTwistyNavigationSteps,
  createSolvedTwistyState,
  createTwistyRotationController,
  generateTwistyScramble,
  isTwistySolved,
  verifyTwistySolution,
} from './src/lib/puzzles/genericEngine';
import { solveTwistyPuzzleState } from './src/lib/solvers';
import { pillowPoint, vecAdd, vecLen } from './src/lib/puzzles/polyhedron';
import {
  ALL_GENERIC_PUZZLES,
  getTwistyPuzzleDefinition,
} from './src/lib/puzzles/registry';
import type { GenericPuzzleMode } from './src/lib/puzzles/types';

function seededRng(seedStart: number): () => number {
  let state = seedStart >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function getMaxBoundingRadius(mode: GenericPuzzleMode): number {
  const def = getTwistyPuzzleDefinition(mode);
  let maxR = 0;

  for (const spec of def.pieces) {
    if (spec.body.kind === 'rounded-box') {
      const [hx, hy, hz] = [
        spec.body.size[0] / 2,
        spec.body.size[1] / 2,
        spec.body.size[2] / 2,
      ];
      const corners: [number, number, number][] = [
        [spec.homePos[0] + hx, spec.homePos[1] + hy, spec.homePos[2] + hz],
        [spec.homePos[0] + hx, spec.homePos[1] + hy, spec.homePos[2] - hz],
        [spec.homePos[0] + hx, spec.homePos[1] - hy, spec.homePos[2] + hz],
        [spec.homePos[0] + hx, spec.homePos[1] - hy, spec.homePos[2] - hz],
        [spec.homePos[0] - hx, spec.homePos[1] + hy, spec.homePos[2] + hz],
        [spec.homePos[0] - hx, spec.homePos[1] + hy, spec.homePos[2] - hz],
        [spec.homePos[0] - hx, spec.homePos[1] - hy, spec.homePos[2] + hz],
        [spec.homePos[0] - hx, spec.homePos[1] - hy, spec.homePos[2] - hz],
      ];
      for (const c of corners) {
        const r = Math.hypot(c[0], c[1], c[2]);
        if (r > maxR) maxR = r;
      }
    } else {
      const pillow = spec.body.pillow;
      for (const face of spec.body.bodyFaces) {
        for (const v of face.vertices) {
          const w = vecAdd(v, spec.homePos);
          const p = pillow
            ? pillowPoint(w, pillow.strength, pillow.maxRadius, pillow.clampRadius)
            : w;
          const r = vecLen(p);
          if (r > maxR) maxR = r;
        }
      }
    }
  }

  return maxR;
}

const EXPECTED_PIECE_COUNTS: Record<GenericPuzzleMode, number> = {
  'pocket-2x2': 8,
  'rubik-4x4': 56,
  'rubik-5x5': 98,
  mastermorphix: 26,
  skewb: 14,
  helicopter: 32,
};

console.log('1. Checking structure & AxisRings3D clearance (< 2.65) for all 6 puzzles...');
assert.equal(ALL_GENERIC_PUZZLES.length, 6);
for (const def of ALL_GENERIC_PUZZLES) {
  assert.equal(
    def.pieces.length,
    EXPECTED_PIECE_COUNTS[def.id],
    `${def.id} piece count mismatch`
  );
  const maxR = getMaxBoundingRadius(def.id);
  assert.ok(
    maxR > 1.5 && maxR < 2.65,
    `${def.id} max bounding radius ${maxR.toFixed(3)} must be in (1.5, 2.65)`
  );
  const solved = createSolvedTwistyState(def);
  assert.equal(isTwistySolved(def, solved), true, `${def.id} initial state must be solved`);
  console.log(`   - ${def.id}: ${def.pieces.length} pieces, maxR=${maxR.toFixed(3)}`);
}

console.log('2. Checking layer piece counts & group-order identities...');
{
  // 2x2: 4 pieces per move, order 4
  const d2 = getTwistyPuzzleDefinition('pocket-2x2');
  const s2 = createSolvedTwistyState(d2);
  const r2 = d2.moveMap.get('R')!;
  assert.equal(s2.filter((p) => d2.isPieceAffected(p, r2)).length, 4);
  assert.equal(isTwistySolved(d2, applyTwistyMoves(d2, s2, [r2, r2, r2, r2])), true);

  // 4x4: outer=16, wide=28, inner=12, order 4
  const d4 = getTwistyPuzzleDefinition('rubik-4x4');
  const s4 = createSolvedTwistyState(d4);
  const u4 = d4.moveMap.get('U')!;
  const uw4 = d4.moveMap.get('Uw')!;
  const i4 = d4.moveMap.get('2R')!;
  assert.equal(s4.filter((p) => d4.isPieceAffected(p, u4)).length, 16);
  assert.equal(s4.filter((p) => d4.isPieceAffected(p, uw4)).length, 28);
  assert.equal(s4.filter((p) => d4.isPieceAffected(p, i4)).length, 12);
  assert.equal(isTwistySolved(d4, applyTwistyMoves(d4, s4, [uw4, uw4, uw4, uw4])), true);
  assert.equal(isTwistySolved(d4, applyTwistyMoves(d4, s4, [i4, i4, i4, i4])), true);

  // 5x5: outer=25, wide=41, inner=16, middle=16, order 4
  const d5 = getTwistyPuzzleDefinition('rubik-5x5');
  const s5 = createSolvedTwistyState(d5);
  const r5 = d5.moveMap.get('R')!;
  const rw5 = d5.moveMap.get('Rw')!;
  const i5 = d5.moveMap.get('2U')!;
  const m5 = d5.moveMap.get('M')!;
  assert.equal(s5.filter((p) => d5.isPieceAffected(p, r5)).length, 25);
  assert.equal(s5.filter((p) => d5.isPieceAffected(p, rw5)).length, 41);
  assert.equal(s5.filter((p) => d5.isPieceAffected(p, i5)).length, 16);
  assert.equal(s5.filter((p) => d5.isPieceAffected(p, m5)).length, 16);
  assert.equal(isTwistySolved(d5, applyTwistyMoves(d5, s5, [m5, m5, m5, m5])), true);

  // Mastermorphix: 9 pieces per move, order 4, piece types breakdown
  const dmm = getTwistyPuzzleDefinition('mastermorphix');
  const smm = createSolvedTwistyState(dmm);
  const fmm = dmm.moveMap.get('F')!;
  assert.equal(smm.filter((p) => dmm.isPieceAffected(p, fmm)).length, 9);
  assert.equal(isTwistySolved(dmm, applyTwistyMoves(dmm, smm, [fmm, fmm, fmm, fmm])), true);

  // Skewb: 7 pieces (4 corners + 3 centers) per move, order 3
  const dsk = getTwistyPuzzleDefinition('skewb');
  const ssk = createSolvedTwistyState(dsk);
  const ufr = dsk.moveMap.get('UFR')!;
  const affectedSk = ssk.filter((p) => dsk.isPieceAffected(p, ufr));
  assert.equal(affectedSk.length, 7);
  assert.equal(
    affectedSk.filter((p) => p.id.startsWith('sk:corner:')).length,
    4
  );
  assert.equal(
    affectedSk.filter((p) => p.id.startsWith('sk:center:')).length,
    3
  );
  assert.equal(isTwistySolved(dsk, applyTwistyMoves(dsk, ssk, [ufr, ufr, ufr])), true);

  // Helicopter: 32 pieces (8 corners + 24 petals) -> 48 triangular stickers (8 per face), 6 pieces per 180° move, order 2 + jumble guard
  const dhc = getTwistyPuzzleDefinition('helicopter');
  const shc = createSolvedTwistyState(dhc);
  assert.equal(dhc.pieces.filter((p) => p.kind === 'corner').length, 8);
  assert.equal(dhc.pieces.filter((p) => p.kind === 'petal').length, 24);
  let totalHcStickers = 0;
  for (const spec of dhc.pieces) {
    assert.equal(spec.body.kind, 'convex-polyhedron');
    if (spec.body.kind === 'convex-polyhedron') {
      totalHcStickers += spec.body.stickerFaces.length;
      for (const sf of spec.body.stickerFaces) {
        assert.equal(
          sf.vertices.length,
          3,
          `Helicopter sticker on ${spec.id} must be a 3-vertex triangle`
        );
      }
    }
  }
  assert.equal(totalHcStickers, 48);

  const uf = dhc.moveMap.get('UF')!;
  const affectedHc = shc.filter((p) => dhc.isPieceAffected(p, uf));
  assert.equal(affectedHc.length, 6);
  assert.equal(affectedHc.filter((p) => p.id.startsWith('hc:corner:')).length, 2);
  assert.equal(affectedHc.filter((p) => p.id.startsWith('hc:petal:')).length, 4);
  assert.equal(isTwistySolved(dhc, applyTwistyMoves(dhc, shc, [uf, uf])), true);

  // Jumbled state safety test
  const ufPlus = dhc.moveMap.get('UF+')!;
  const ufMinus = dhc.moveMap.get('UF-')!;
  const ur = dhc.moveMap.get('UR')!;
  const db = dhc.moveMap.get('DB')!;
  assert.equal(dhc.canApplyMove?.(shc, ufPlus), true);
  const jumbled = applyTwistyMove(dhc, shc, ufPlus);
  assert.equal(
    dhc.canApplyMove?.(jumbled, ur),
    false,
    'Interfering UR must be blocked while UF is jumbled'
  );
  assert.equal(
    dhc.canApplyMove?.(jumbled, db),
    true,
    'Disjoint opposite DB must still be allowed'
  );
  const restored = applyTwistyMoves(dhc, jumbled, [db, db, ufMinus]);
  assert.equal(isTwistySolved(dhc, restored), true);
}

console.log('3. Checking scramble / solve / verify round-trips...');
for (let i = 0; i < ALL_GENERIC_PUZZLES.length; i++) {
  const def = ALL_GENERIC_PUZZLES[i];
  const rng = seededRng(1000 + i * 77);
  for (let trial = 0; trial < 3; trial++) {
    const solved = createSolvedTwistyState(def);
    const scramble = generateTwistyScramble(def, { rng });
    assert.ok(scramble.moves.length >= 6);
    const scrambled = applyTwistyMoves(def, solved, scramble.moves);
    assert.equal(
      isTwistySolved(def, scrambled),
      false,
      `${def.id} trial ${trial} scramble should leave solved state`
    );
    const result = solveTwistyPuzzleState(def.id, scrambled);
    assert.equal(result.verified, true, `${def.id} trial ${trial} state solver failed`);
    const solution = result.moves;
    assert.equal(
      verifyTwistySolution(def, scrambled, solution),
      true,
      `${def.id} trial ${trial} solution verification failed`
    );
  }
}

console.log('4. Checking animation speed 0 pause/resume, zero-snap, and Move History navigation...');
for (const def of ALL_GENERIC_PUZZLES) {
  const solved = createSolvedTwistyState(def);
  const scramble = generateTwistyScramble(def, { length: 6, rng: seededRng(42) });
  const scrambled = applyTwistyMoves(def, solved, scramble.moves);
  const solveRes = solveTwistyPuzzleState(def.id, scrambled);
  assert.equal(solveRes.verified, true, `${def.id} step 4 state solver failed`);
  const solution = solveRes.moves;
  const firstMove = solution[0];

  const ctrl = createTwistyRotationController(def, scrambled, firstMove, {
    speed: 1,
  });
  ctrl.update(0.12, { speed: 1 });
  assert.equal(ctrl.isDone, false);
  const pausedAngle = ctrl.currentAngle;
  assert.ok(Math.abs(pausedAngle) > 1e-4);

  // Speed 0 freezes pose cleanly
  assert.equal(ctrl.update(0.5, { speed: 0 }), false);
  assert.equal(ctrl.currentAngle, pausedAngle);

  // Resume at speed 2 finishes cleanly with zero-snap exact match
  let guard = 0;
  while (!ctrl.isDone && guard < 120) {
    ctrl.update(0.016, { speed: 2 });
    guard += 1;
  }
  assert.equal(ctrl.isDone, true);
  const poses = ctrl.getPoses();
  const result = ctrl.getResult();
  for (const piece of result) {
    const pose = poses.get(piece.id)!;
    const posErr = Math.hypot(
      pose.position[0] - piece.position[0],
      pose.position[1] - piece.position[1],
      pose.position[2] - piece.position[2]
    );
    assert.ok(posErr < 1e-5, `${def.id} zero-snap pos error ${posErr}`);
  }

  // Move History navigation: 0 -> mid -> end (Solved) -> back to 0 (Scrambled match)
  const mid = Math.floor(solution.length / 2);
  const stepsToMid = buildTwistyNavigationSteps(def, solution, 0, mid);
  const atMid = applyTwistyMoves(def, scrambled, stepsToMid.map((s) => s.move));
  const stepsToEnd = buildTwistyNavigationSteps(
    def,
    solution,
    mid,
    solution.length
  );
  const atEnd = applyTwistyMoves(def, atMid, stepsToEnd.map((s) => s.move));
  assert.equal(isTwistySolved(def, atEnd), true, `${def.id} nav to end must solve`);

  const stepsBackToZero = buildTwistyNavigationSteps(def, solution, solution.length, 0);
  const backAtZero = applyTwistyMoves(
    def,
    atEnd,
    stepsBackToZero.map((s) => s.move)
  );
  for (let k = 0; k < scrambled.length; k++) {
    const a = scrambled[k];
    const b = backAtZero[k];
    const err = Math.hypot(
      a.position[0] - b.position[0],
      a.position[1] - b.position[1],
      a.position[2] - b.position[2]
    );
    assert.ok(err < 1e-4, `${def.id} nav back to 0 mismatch on ${a.id}`);
  }
}

console.log('ALL NEW PUZZLE TESTS PASSED.');
