import { Quaternion, Vector3 } from 'three';
import {
  applyPyraminxMove,
  applyPyraminxMoves,
  buildPyraminxNavigationSteps,
  computePyraminxPiecePose,
  createPyraminxRotationController,
  createSolvedPyraminxState,
  generatePyraminxScramble,
  getPyraminxMoveAngle,
  getPyraminxPieceSpec,
  invertPyraminxMove,
  isOnPyraminxLayer,
  isPyraminxSolved,
  MASTER_PYRAMINX_SPECS,
  PYRAMINX_AXES,
  PYRAMINX_AXIS_VECTORS,
  PYRAMINX_DEPTHS,
  PYRAMINX_LAYERS,
  PYRAMINX_VERTICES,
  pyraminxMoveToNotation,
  verifyPyraminxSolution,
  type PyraminxDir,
  type PyraminxMove,
} from './src/lib/masterPyraminx';
import { solveMasterPyraminxState } from './src/lib/solvers';

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`  PASS: ${name}`);
    passed++;
  } catch (err) {
    console.log(
      `  FAIL: ${name} - ${err instanceof Error ? err.message : String(err)}`
    );
    failed++;
  }
}

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(msg);
}

function assertApprox(actual: number, expected: number, eps: number, msg: string): void {
  if (Math.abs(actual - expected) > eps) {
    throw new Error(`${msg}: expected ${expected}, got ${actual}`);
  }
}

function coordsCentroid(coords: readonly [number, number, number, number], kind: 'tetra' | 'octa'): Vector3 {
  const sum = new Vector3();
  if (kind === 'tetra') {
    for (let k = 0; k < 4; k++) {
      const b = [
        (coords[0] + (k === 0 ? 1 : 0)) / PYRAMINX_LAYERS,
        (coords[1] + (k === 1 ? 1 : 0)) / PYRAMINX_LAYERS,
        (coords[2] + (k === 2 ? 1 : 0)) / PYRAMINX_LAYERS,
        (coords[3] + (k === 3 ? 1 : 0)) / PYRAMINX_LAYERS,
      ];
      for (let m = 0; m < 4; m++) sum.addScaledVector(PYRAMINX_VERTICES[m], b[m]);
    }
    return sum.multiplyScalar(1 / 4);
  }
  for (let a = 0; a < 4; a++) {
    for (let bIdx = a + 1; bIdx < 4; bIdx++) {
      const b = [
        (coords[0] + (a === 0 || bIdx === 0 ? 1 : 0)) / PYRAMINX_LAYERS,
        (coords[1] + (a === 1 || bIdx === 1 ? 1 : 0)) / PYRAMINX_LAYERS,
        (coords[2] + (a === 2 || bIdx === 2 ? 1 : 0)) / PYRAMINX_LAYERS,
        (coords[3] + (a === 3 || bIdx === 3 ? 1 : 0)) / PYRAMINX_LAYERS,
      ];
      for (let m = 0; m < 4; m++) sum.addScaledVector(PYRAMINX_VERTICES[m], b[m]);
    }
  }
  return sum.multiplyScalar(1 / 6);
}

function runTests(): void {
  test('1. 4-layer Master Pyraminx has 30 pieces (20 tetra + 10 octa), 64 stickers, < 2.72 radius', () => {
    assert(MASTER_PYRAMINX_SPECS.length === 30, `Expected 30 pieces, got ${MASTER_PYRAMINX_SPECS.length}`);
    const tetraCount = MASTER_PYRAMINX_SPECS.filter((s) => s.kind === 'tetra').length;
    const octaCount = MASTER_PYRAMINX_SPECS.filter((s) => s.kind === 'octa').length;
    assert(tetraCount === 20, `Expected 20 tetrahedra, got ${tetraCount}`);
    assert(octaCount === 10, `Expected 10 octahedra, got ${octaCount}`);

    let stickerTotal = 0;
    const faceCounts = [0, 0, 0, 0];
    let maxRadius = 0;
    for (const spec of MASTER_PYRAMINX_SPECS) {
      stickerTotal += spec.outerStickers.length;
      for (const s of spec.outerStickers) {
        faceCounts[s.faceIndex]++;
      }
      const center = new Vector3(...spec.homeCenter);
      for (const v of spec.localVertices) {
        const dist = new Vector3(...v).add(center).length();
        maxRadius = Math.max(maxRadius, dist);
      }
    }
    assert(stickerTotal === 64, `Expected 64 outer stickers, got ${stickerTotal}`);
    assert(
      faceCounts.every((c) => c === 16),
      `Expected 16 stickers per face, got ${faceCounts.join(',')}`
    );
    assert(maxRadius < 2.72, `Max radius ${maxRadius.toFixed(4)} must fit inside AxisRings3D (2.72)`);

    const solved = createSolvedPyraminxState();
    assert(isPyraminxSolved(solved), 'Initial state must be solved');
  });

  test('2. Layer counts (1 / 5 / 14) and exact 3D quaternion-vs-barycentric consistency across all 24 moves', () => {
    const solved = createSolvedPyraminxState();
    const dirs: PyraminxDir[] = [1, -1];
    const rotQuat = new Quaternion();

    for (const axis of PYRAMINX_AXES) {
      for (const depth of PYRAMINX_DEPTHS) {
        const layerCount = solved.filter((p) =>
          isOnPyraminxLayer(axis, depth, p.coords)
        ).length;
        const expectedCount = depth === 1 ? 1 : depth === 2 ? 5 : 14;
        assert(
          layerCount === expectedCount,
          `Layer ${axis} d=${depth} count: expected ${expectedCount}, got ${layerCount}`
        );

        for (const dir of dirs) {
          const move: PyraminxMove = { axis, depth, dir };
          const after = applyPyraminxMove(solved, move);
          assert(!isPyraminxSolved(after), `Move ${pyraminxMoveToNotation(move)} should leave puzzle unsolved`);

          rotQuat.setFromAxisAngle(PYRAMINX_AXIS_VECTORS[axis], getPyraminxMoveAngle(dir));

          for (let i = 0; i < solved.length; i++) {
            const spec = getPyraminxPieceSpec(after[i].id);
            const posFromQuat = new Vector3(...spec.homeCenter).applyQuaternion(
              new Quaternion(...after[i].quat)
            );
            const posFromCoords = coordsCentroid(after[i].coords, spec.kind);
            const diff = posFromQuat.distanceTo(posFromCoords);
            assert(
              diff < 1e-5,
              `Barycentric/quaternion mismatch on ${pyraminxMoveToNotation(move)} ${spec.id}: diff=${diff}`
            );
          }

          // Inverse restores solved
          const undone = applyPyraminxMove(after, invertPyraminxMove(move));
          assert(isPyraminxSolved(undone), `${pyraminxMoveToNotation(move)} + inverse must restore solved`);

          // Triple turn (order 3) restores solved
          const order3 = applyPyraminxMoves(solved, [move, move, move]);
          assert(isPyraminxSolved(order3), `${pyraminxMoveToNotation(move)} x3 must restore solved`);
        }
      }
    }
  });

  test('3. Seamless zero-snap move transitions across all 24 moves', () => {
    const start = applyPyraminxMoves(createSolvedPyraminxState(), [
      { axis: 'U', depth: 2, dir: 1 },
      { axis: 'R', depth: 3, dir: -1 },
      { axis: 'F', depth: 1, dir: 1 },
      { axis: 'L', depth: 2, dir: -1 },
    ]);

    const prePos = new Vector3();
    const preQuat = new Quaternion();
    const postPos = new Vector3();
    const postQuat = new Quaternion();

    for (const axis of PYRAMINX_AXES) {
      for (const depth of PYRAMINX_DEPTHS) {
        for (const dir of [1, -1] as const) {
          const move: PyraminxMove = { axis, depth, dir };
          const ctrl = createPyraminxRotationController(move, start, { duration: 0.2 });

          assert(!ctrl.update(0.1999), 'Should not finish early');
          const prePoses = new Map(
            Array.from(ctrl.getPoses().entries()).map(([k, v]) => [
              k,
              {
                position: [...v.position] as [number, number, number],
                quaternion: [...v.quaternion] as [number, number, number, number],
              },
            ])
          );

          assert(ctrl.update(0.01), 'Should finish on final step');
          const result = ctrl.getResult();
          const idQuat = new Quaternion();

          for (const piece of result) {
            const pre = prePoses.get(piece.id)!;
            prePos.set(...pre.position);
            preQuat.set(...pre.quaternion);
            computePyraminxPiecePose(piece.id, piece.quat, idQuat, postPos, postQuat);

            const posDist = prePos.distanceTo(postPos);
            assert(
              posDist < 0.02,
              `Pyraminx position snap on ${pyraminxMoveToNotation(move)} ${piece.id}: dist=${posDist}`
            );
            const qDot = Math.abs(preQuat.dot(postQuat));
            assert(
              qDot > 0.9999,
              `Pyraminx quaternion snap on ${pyraminxMoveToNotation(move)} ${piece.id}: dot=${qDot}`
            );
          }
        }
      }
    }
  });

  test('4. Speed 0 pauses mid-turn at exact angle and resumes cleanly', () => {
    const start = createSolvedPyraminxState();
    const ctrl = createPyraminxRotationController(
      { axis: 'R', depth: 3, dir: 1 },
      start
    );
    ctrl.update(0.08, { speed: 1 });
    const pausedProg = ctrl.progress;
    const pausedAngle = ctrl.currentAngle;
    assert(pausedProg > 0.05 && pausedProg < 0.95, 'Should be mid-rotation');

    for (let i = 0; i < 15; i++) {
      assert(!ctrl.update(0.05, { speed: 0 }), 'Must remain paused at speed 0');
    }
    assertApprox(ctrl.progress, pausedProg, 1e-12, 'Progress frozen at 0');
    assertApprox(ctrl.currentAngle, pausedAngle, 1e-12, 'Angle frozen at 0');

    let frames = 0;
    while (!ctrl.isDone && frames < 200) {
      ctrl.update(0.02, { speed: 3 });
      frames++;
    }
    assert(ctrl.isDone, 'Must complete after resuming above 0');
  });

  test('5. Scramble, solve simplification, verification, and Move History navigation', () => {
    const solved = createSolvedPyraminxState();
    for (let cycle = 0; cycle < 3; cycle++) {
      const scramble = generatePyraminxScramble({ minLength: 18, maxLength: 22 });
      const scrambled = applyPyraminxMoves(solved, scramble.moves);
      assert(!isPyraminxSolved(scrambled), 'Scrambled puzzle must not be solved');

      const result = solveMasterPyraminxState(scrambled);
      assert(result.verified, 'State solver must verify solution');
      const solution = result.moves;
      assert(solution.length > 0, 'Solution must be non-empty');
      assert(
        verifyPyraminxSolution(scrambled, solution),
        'Solution must verify back to solved'
      );

      // Navigate forward to mid, backward to 0, and forward to end
      const mid = Math.floor(solution.length / 2);
      let state = scrambled;
      for (const step of buildPyraminxNavigationSteps(solution, 0, mid)) {
        state = applyPyraminxMove(state, step.move);
      }
      for (const step of buildPyraminxNavigationSteps(solution, mid, 0)) {
        state = applyPyraminxMove(state, step.move);
      }
      for (const step of buildPyraminxNavigationSteps(solution, 0, solution.length)) {
        state = applyPyraminxMove(state, step.move);
      }
      assert(isPyraminxSolved(state), 'Round-trip navigation must end solved');
    }
  });

  console.log(`\n${'='.repeat(50)}`);
  console.log(`Master Pyraminx Results: ${passed} passed, ${failed} failed`);
  console.log(`${'='.repeat(50)}`);
  process.exit(failed > 0 ? 1 : 0);
}

runTests();
