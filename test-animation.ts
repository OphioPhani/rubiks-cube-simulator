import { Euler, Quaternion, Vector3 } from 'three';
import { CUBIE_SIZE, FACE_ROTATIONS } from './src/lib/cube';
import { getRotationAxis, isOnLayer } from './src/lib/cubeMoves';
import {
  applyMove,
  applyMoves,
  createSolvedCubeState,
  isSolved,
  moveToNotation,
  type CubieState,
  type Face,
  type Move,
} from './src/lib/cubeState';
import { MoveQueue } from './src/lib/moveQueue';
import {
  buildMoveNavigationSteps,
  getNavigationStepTiming,
} from './src/lib/moveNavigation';
import {
  canShuffleForStatus,
  canSolveForStatus,
  createPlaybackProgress,
  type CubeAppStatus,
  type PlaybackProgress,
} from './src/lib/playbackState';
import {
  createRotationController,
  getAnimationAngle,
} from './src/lib/rotationEngine';
import { generateScramble } from './src/lib/scrambleGenerator';
import { SolutionPlayer } from './src/lib/solutionPlayer';
import {
  cubieStickerStates,
  cubieTransforms,
  getStickerStateVersion,
  syncTransforms,
} from './src/lib/transformStore';
import { solveCube } from './src/lib/solver/cubeSolver';
import { notationToMoves } from './src/lib/solver/cubieModel';

let testsPassed = 0;
let testsFailed = 0;

async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    console.log(`  PASS: ${name}`);
    testsPassed++;
  } catch (err) {
    console.log(
      `  FAIL: ${name} - ${err instanceof Error ? err.message : String(err)}`
    );
    testsFailed++;
  }
}

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

function assertApprox(actual: number, expected: number, eps: number, msg: string): void {
  if (Math.abs(actual - expected) > eps) {
    throw new Error(`${msg}: expected ${expected}, got ${actual}`);
  }
}

function statesEqual(a: CubieState[], b: CubieState[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ca = a[i];
    const cb = b[i];
    if (ca.id !== cb.id) return false;
    if (
      ca.position[0] !== cb.position[0] ||
      ca.position[1] !== cb.position[1] ||
      ca.position[2] !== cb.position[2]
    ) {
      return false;
    }
    if (ca.stickers.length !== cb.stickers.length) return false;
    for (let j = 0; j < ca.stickers.length; j++) {
      if (
        ca.stickers[j].face !== cb.stickers[j].face ||
        ca.stickers[j].color !== cb.stickers[j].color
      ) {
        return false;
      }
    }
  }
  return true;
}

function stepControllerToCompletion(
  move: Move,
  cubies: CubieState[],
  duration = 0.2
): {
  result: CubieState[];
  midTransforms: Map<string, { position: [number, number, number]; rotation: [number, number, number] }>;
  finalTransforms: Map<string, { position: [number, number, number]; rotation: [number, number, number] }>;
} {
  const controller = createRotationController(move, cubies, { duration });
  let midTransforms = new Map(controller.getTransforms());
  const steps = 4;
  const dt = duration / steps;

  for (let s = 1; s <= steps; s++) {
    const done = controller.update(dt);
    if (s === 2) {
      midTransforms = new Map(
        Array.from(controller.getTransforms().entries()).map(([k, v]) => [
          k,
          { position: [...v.position], rotation: [...v.rotation] },
        ])
      );
    }
    if (s < steps) {
      assert(!done, `Controller finished early at step ${s}/${steps}`);
    } else {
      assert(done, 'Controller did not finish at final step');
      assert(controller.isDone, 'Controller isDone should be true after completion');
    }
  }

  return {
    result: controller.getResult(),
    midTransforms,
    finalTransforms: controller.getTransforms(),
  };
}

function verifyStickerRotationsMatchFaces(cubies: CubieState[]): void {
  for (const cubie of cubies) {
    for (const s of cubie.stickers) {
      const expected = FACE_ROTATIONS[s.face];
      assertApprox(s.rotation[0], expected[0], 1e-6, `${cubie.id} ${s.face} rotX`);
      assertApprox(s.rotation[1], expected[1], 1e-6, `${cubie.id} ${s.face} rotY`);
      assertApprox(s.rotation[2], expected[2], 1e-6, `${cubie.id} ${s.face} rotZ`);
    }
  }
}

async function runTests(): Promise<void> {
  const FACES: Face[] = ['U', 'D', 'F', 'B', 'R', 'L'];

  await test('1. Clockwise face rotation (all 6 faces)', () => {
    assertApprox(getAnimationAngle(1), -Math.PI / 2, 1e-6, 'CW angle');
    const solved = createSolvedCubeState();
    verifyStickerRotationsMatchFaces(solved);

    for (const face of FACES) {
      const move: Move = { face, turn: 1 };
      const { result, midTransforms, finalTransforms } = stepControllerToCompletion(
        move,
        solved
      );
      const expected = applyMove(solved, move);
      assert(statesEqual(result, expected), `${face} controller result mismatch`);
      verifyStickerRotationsMatchFaces(result);

      const [ax, ay, az] = getRotationAxis(face);
      const rotComp = ax !== 0 ? 0 : ay !== 0 ? 1 : 2;
      const axisSign = ax !== 0 ? ax : ay !== 0 ? ay : az;
      const centerCubie = solved.find(
        (c) => c.position[0] === ax && c.position[1] === ay && c.position[2] === az
      )!;
      const midRot = midTransforms.get(centerCubie.id)!.rotation[rotComp];
      assertApprox(
        midRot,
        (-Math.PI / 4) * axisSign,
        1e-4,
        `${face} mid-animation rotation sign`
      );

      for (const cubie of result) {
        const tf = finalTransforms.get(cubie.id)!;
        assert(
          Number.isInteger(tf.position[0]) &&
            Number.isInteger(tf.position[1]) &&
            Number.isInteger(tf.position[2]),
          `${face} final transform position must be exact integers`
        );
        assert(
          tf.rotation[0] === 0 && tf.rotation[1] === 0 && tf.rotation[2] === 0,
          `${face} final transform rotation must reset to [0,0,0]`
        );
      }

      // Stationary cubies must not move mid-rotation
      for (const cubie of solved) {
        if (!isOnLayer(face, ...cubie.position)) {
          const mid = midTransforms.get(cubie.id)!;
          assert(
            mid.rotation[0] === 0 && mid.rotation[1] === 0 && mid.rotation[2] === 0,
            `${face} non-layer cubie rotated unexpectedly`
          );
        }
      }
    }
  });

  await test('2. Counterclockwise face rotation (all 6 faces)', () => {
    assertApprox(getAnimationAngle(3), Math.PI / 2, 1e-6, 'CCW angle');
    const solved = createSolvedCubeState();

    for (const face of FACES) {
      const cw: Move = { face, turn: 1 };
      const ccw: Move = { face, turn: 3 };

      const step1 = stepControllerToCompletion(cw, solved);
      const step2 = stepControllerToCompletion(ccw, step1.result);

      assert(statesEqual(step2.result, applyMoves(solved, [cw, ccw])), `${face}' mismatch`);
      assert(isSolved(step2.result), `${face} followed by ${face}' should return solved`);
    }
  });

  await test('3. Double face rotation (all 6 faces)', () => {
    assertApprox(getAnimationAngle(2), -Math.PI, 1e-6, 'Double angle');
    const solved = createSolvedCubeState();

    for (const face of FACES) {
      const dbl: Move = { face, turn: 2 };
      const step1 = stepControllerToCompletion(dbl, solved);
      assert(statesEqual(step1.result, applyMove(solved, dbl)), `${face}2 mismatch`);
      assert(!isSolved(step1.result), `${face}2 should leave cube non-solved`);

      const step2 = stepControllerToCompletion(dbl, step1.result);
      assert(isSolved(step2.result), `${face}2 twice should return solved`);
    }
  });

  await test('4. Sequential move playback prevents overlap', async () => {
    const player = new SolutionPlayer();
    const initial = createSolvedCubeState();
    const setupMoves = notationToMoves('R U F');
    const scrambled = applyMoves(initial, setupMoves);
    const solution = notationToMoves("F' U' R'");

    let activeCount = 0;
    let maxActiveCount = 0;
    const executedOrder: string[] = [];

    const result = await player.play({
      initialCubies: scrambled,
      moves: solution,
      interMoveDelayMs: 0,
      executeMove: async (move) => {
        activeCount++;
        maxActiveCount = Math.max(maxActiveCount, activeCount);
        await new Promise((r) => setTimeout(r, 5));
        executedOrder.push(moveToNotation(move));
        const current = applyMoves(
          scrambled,
          solution.slice(0, executedOrder.length)
        );
        activeCount--;
        return current;
      },
    });

    assert(result.status === 'completed', `Expected completed, got ${result.status}`);
    assert(maxActiveCount === 1, `Expected max 1 concurrent move, got ${maxActiveCount}`);
    assert(isSolved(result.finalCubies), 'Final cubies should be solved');
  });

  await test('5. Correct solution move ordering and immutability', async () => {
    const player = new SolutionPlayer();
    const scrambled = applyMoves(createSolvedCubeState(), notationToMoves("R U2 F' L"));
    const solution = notationToMoves("L' F U2 R'");
    const originalCopy = solution.map(moveToNotation);
    const observedOrder: string[] = [];

    let state = scrambled;
    const res = await player.play({
      initialCubies: scrambled,
      moves: solution,
      interMoveDelayMs: 0,
      executeMove: async (move) => {
        observedOrder.push(moveToNotation(move));
        state = stepControllerToCompletion(move, state).result;
        return state;
      },
    });

    assert(res.status === 'completed', 'Playback should complete');
    assert(
      observedOrder.join(' ') === originalCopy.join(' '),
      `Expected order ${originalCopy.join(' ')}, got ${observedOrder.join(' ')}`
    );
    assert(
      solution.map(moveToNotation).join(' ') === originalCopy.join(' '),
      'Input solution array must not be mutated'
    );
  });

  await test('6. Logical state synchronization via rotation controller', async () => {
    const player = new SolutionPlayer();
    const scramble = notationToMoves("U R2 F' D L");
    const scrambled = applyMoves(createSolvedCubeState(), scramble);
    const solvedResult = solveCube(scrambled);
    assert(solvedResult.success && solvedResult.moves, 'Solver must succeed');

    let animState = scrambled;
    let logicState = scrambled;
    const syncedStates: boolean[] = [];

    const res = await player.play({
      initialCubies: scrambled,
      moves: solvedResult.moves,
      interMoveDelayMs: 0,
      executeMove: async (move) => {
        animState = stepControllerToCompletion(move, animState).result;
        logicState = applyMove(logicState, move);
        syncedStates.push(statesEqual(animState, logicState));
        return animState;
      },
    });

    assert(res.status === 'completed', 'Playback should complete');
    assert(syncedStates.every(Boolean), 'Every move must stay synced with applyMove');
    assert(isSolved(res.finalCubies), 'Synced final state must be solved');
  });

  await test('7-9. Move completion count, remaining count, and progress percentage', async () => {
    const player = new SolutionPlayer();
    const scrambled = applyMoves(createSolvedCubeState(), notationToMoves('R U F L'));
    const solution = notationToMoves("L' F' U' R'");

    const progressSnapshots: PlaybackProgress[] = [];
    let state = scrambled;

    const res = await player.play({
      initialCubies: scrambled,
      moves: solution,
      interMoveDelayMs: 0,
      executeMove: async (move) => {
        state = stepControllerToCompletion(move, state).result;
        return state;
      },
      onProgress: (p) => {
        progressSnapshots.push(p);
      },
    });

    assert(res.status === 'completed', 'Should complete');
    assert(
      progressSnapshots.length === 5,
      `Expected 5 progress snapshots (initial + 4 moves), got ${progressSnapshots.length}`
    );

    const expectedCompleted = [0, 1, 2, 3, 4];
    const expectedRemaining = [4, 3, 2, 1, 0];
    const expectedPercent = [0, 25, 50, 75, 100];

    for (let i = 0; i < 5; i++) {
      const p = progressSnapshots[i];
      assert(p.completedMoves === expectedCompleted[i], `Step ${i} completed mismatch`);
      assert(p.remainingMoves === expectedRemaining[i], `Step ${i} remaining mismatch`);
      assert(p.progressPercent === expectedPercent[i], `Step ${i} percent mismatch`);
    }
    assert(progressSnapshots[4].isComplete, 'Final snapshot should be marked complete');
    assert(!progressSnapshots[4].isPlaying, 'Final snapshot should not be playing');
  });

  await test('10. Empty solution handling (solved vs scrambled)', async () => {
    const player = new SolutionPlayer();
    const solved = createSolvedCubeState();
    let executed = 0;

    const okRes = await player.play({
      initialCubies: solved,
      moves: [],
      interMoveDelayMs: 0,
      executeMove: async (m) => {
        executed++;
        return applyMove(solved, m);
      },
    });

    assert(okRes.status === 'completed', 'Empty solution on solved cube should complete');
    assert(executed === 0, 'No moves should execute for empty solution');
    assert(okRes.progress.progressPercent === 100, 'Empty solved progress should be 100%');

    const scrambled = applyMove(solved, { face: 'U', turn: 1 });
    const badRes = await player.play({
      initialCubies: scrambled,
      moves: [],
      interMoveDelayMs: 0,
      executeMove: async (m) => {
        executed++;
        return applyMove(scrambled, m);
      },
    });

    assert(badRes.status === 'invalid', 'Empty solution on scrambled cube must be invalid');
    assert(executed === 0, 'No moves should execute when empty solution is invalid');
  });

  await test('11. Invalid solution rejected before execution', async () => {
    const player = new SolutionPlayer();
    const scrambled = applyMoves(createSolvedCubeState(), notationToMoves('R U'));
    let executed = 0;

    const res = await player.play({
      initialCubies: scrambled,
      moves: notationToMoves('R'),
      interMoveDelayMs: 0,
      executeMove: async (m) => {
        executed++;
        return applyMove(scrambled, m);
      },
    });

    assert(res.status === 'invalid', `Expected invalid, got ${res.status}`);
    assert(executed === 0, 'Invalid solution must never execute any move');
    assert(statesEqual(res.finalCubies, scrambled), 'Cube state must remain unchanged');
  });

  await test('12. Real Kociemba solution reaches final solved state via playback', async () => {
    const scramble = generateScramble({ minLength: 20, maxLength: 22 });
    const scrambled = applyMoves(createSolvedCubeState(), scramble.moves);
    const solveRes = solveCube(scrambled);
    assert(solveRes.success && solveRes.moves && solveRes.verified, 'Solver must succeed');

    const player = new SolutionPlayer();
    let state = scrambled;

    const playRes = await player.play({
      initialCubies: scrambled,
      moves: solveRes.moves,
      interMoveDelayMs: 0,
      executeMove: async (move) => {
        state = stepControllerToCompletion(move, state).result;
        return state;
      },
    });

    assert(playRes.status === 'completed', 'Playback should complete');
    assert(isSolved(playRes.finalCubies), 'Final cube must be solved');
    assert(
      playRes.progress.completedMoves === solveRes.moves.length,
      'Completed count must equal solution length'
    );
    assert(playRes.progress.progressPercent === 100, 'Final percentage must be 100');
  });

  await test('13. Repeated Shuffle -> Solve cycles, cancellation, MoveQueue, and button states', async () => {
    const player = new SolutionPlayer();

    for (let cycle = 0; cycle < 3; cycle++) {
      const scramble = generateScramble({ minLength: 18, maxLength: 22 });
      let state = createSolvedCubeState();
      for (const mv of scramble.moves) {
        state = stepControllerToCompletion(mv, state, 0.05).result;
      }
      assert(!isSolved(state), `Cycle ${cycle} scramble should not be solved`);

      const solveRes = solveCube(state);
      assert(solveRes.success && solveRes.moves, `Cycle ${cycle} solve failed`);

      const playRes = await player.play({
        initialCubies: state,
        moves: solveRes.moves,
        interMoveDelayMs: 0,
        executeMove: async (mv) => {
          state = stepControllerToCompletion(mv, state, 0.05).result;
          return state;
        },
      });

      assert(playRes.status === 'completed', `Cycle ${cycle} playback failed`);
      assert(isSolved(playRes.finalCubies), `Cycle ${cycle} final state not solved`);
    }

    // Mid-playback cancellation safety
    const scrambled = applyMoves(createSolvedCubeState(), notationToMoves('R U F'));
    const solution = notationToMoves("F' U' R'");
    let cur = scrambled;
    let count = 0;

    const cancelPromise = player.play({
      initialCubies: scrambled,
      moves: solution,
      interMoveDelayMs: 10,
      executeMove: async (mv) => {
        count++;
        cur = applyMove(cur, mv);
        if (count === 1) {
          player.cancel();
        }
        return cur;
      },
    });
    const cancelledRes = await cancelPromise;
    assert(cancelledRes.status === 'cancelled', 'Expected cancelled status');
    assert(count === 1, 'Cancellation after move 1 should stop move 2');

    // MoveQueue generation safety across clear()
    const queue = new MoveQueue();
    let secondRan = false;
    queue.enqueue(async () => {
      await new Promise((r) => setTimeout(r, 15));
    });
    queue.clear();
    queue.enqueue(async () => {
      secondRan = true;
    });
    await new Promise((r) => setTimeout(r, 30));
    assert(secondRan, 'New task enqueued right after clear() must still execute');

    // Button state rules
    const statuses: CubeAppStatus[] = [
      'Ready',
      'Shuffling',
      'Scrambled',
      'Calculating',
      'Solving',
      'Paused',
      'Solved',
      'Error',
    ];
    for (const s of statuses) {
      const expectedShuffle =
        s === 'Ready' || s === 'Scrambled' || s === 'Solved' || s === 'Error';
      const expectedSolve = s === 'Scrambled';
      assert(
        canShuffleForStatus(s) === expectedShuffle,
        `canShuffleForStatus(${s}) mismatch`
      );
      assert(
        canSolveForStatus(s) === expectedSolve,
        `canSolveForStatus(${s}) mismatch`
      );
    }

    // Progress rounding check (e.g. 12 / 45 = 26.7%)
    const fakeMoves = new Array<Move>(45).fill({ face: 'U', turn: 1 });
    const sampleProgress = createPlaybackProgress(fakeMoves, 12, true);
    assert(sampleProgress.progressPercent === 26.7, '12/45 progress should be 26.7%');
  });

  await test('14. Move History forward/backward animated navigation via rotation controller', () => {
    const startCubies = applyMoves(
      createSolvedCubeState(),
      notationToMoves("R U' F2 D L' B2 R2 U")
    );
    const solvedCheck = solveCube(startCubies);
    assert(solvedCheck.success && solvedCheck.moves && solvedCheck.moves.length > 0, 'Expected valid solution');

    const solution = notationToMoves("U R D' L F' B U2 R' D2 F2 L'");

    // Forward step across all move types (U, D, L, R, F, B, ', 2)
    const forwardSteps = buildMoveNavigationSteps(solution, 0, solution.length);
    assert(forwardSteps.length === solution.length, 'Forward step count mismatch');

    let cur = startCubies;
    for (let i = 0; i < forwardSteps.length; i++) {
      const step = forwardSteps[i];
      assert(step.direction === 'forward', 'Expected forward direction');
      assert(step.segmentIndex === i && step.completedAfter === i + 1, 'Forward step indices mismatch');

      const { result, midTransforms } = stepControllerToCompletion(step.move, cur);
      let rotatedCount = 0;
      for (const c of cur) {
        const [x, y, z] = c.position;
        const onLayer = isOnLayer(step.move.face, x, y, z);
        const mid = midTransforms.get(c.id)!;
        const hasAngle =
          Math.abs(mid.rotation[0]) > 0.05 ||
          Math.abs(mid.rotation[1]) > 0.05 ||
          Math.abs(mid.rotation[2]) > 0.05;
        if (onLayer) {
          rotatedCount++;
          assert(hasAngle, `Cubie ${c.id} on face ${step.move.face} should visibly rotate mid-turn`);
        } else {
          assert(!hasAngle, `Cubie ${c.id} off face ${step.move.face} must stay stationary`);
        }
      }
      assert(rotatedCount === 9, `Expected 9 cubies rotating for ${moveToNotation(step.move)}`);
      cur = result;
    }

    const expectedAtEnd = applyMoves(startCubies, solution);
    assert(statesEqual(cur, expectedAtEnd), 'Forward navigation must match logical target state');

    // Backward step from N -> mid -> 0 via inverse rotations
    const midIndex = 4;
    const backwardToMid = buildMoveNavigationSteps(solution, solution.length, midIndex);
    assert(backwardToMid.length === solution.length - midIndex, 'Backward-to-mid count mismatch');
    for (const step of backwardToMid) {
      assert(step.direction === 'backward', 'Expected backward direction');
      const { result, midTransforms } = stepControllerToCompletion(step.move, cur);
      let rotatedCount = 0;
      for (const c of cur) {
        const onLayer = isOnLayer(step.move.face, c.position[0], c.position[1], c.position[2]);
        const mid = midTransforms.get(c.id)!;
        const hasAngle =
          Math.abs(mid.rotation[0]) > 0.05 ||
          Math.abs(mid.rotation[1]) > 0.05 ||
          Math.abs(mid.rotation[2]) > 0.05;
        if (onLayer && hasAngle) rotatedCount++;
      }
      assert(rotatedCount === 9, 'Backward step must rotate 9 cubies through controller');
      cur = result;
    }
    assert(
      statesEqual(cur, applyMoves(startCubies, solution.slice(0, midIndex))),
      'Backward navigation to mid index must restore exact intermediate cube state'
    );

    const backwardToZero = buildMoveNavigationSteps(solution, midIndex, 0);
    assert(backwardToZero.length === midIndex, 'Backward-to-zero count mismatch');
    for (const step of backwardToZero) {
      cur = stepControllerToCompletion(step.move, cur).result;
    }
    assert(statesEqual(cur, startCubies), 'Round-trip navigation back to 0 must restore initial scrambled state');

    // Real Kociemba solve round-trip (N -> 3 -> N reaches solved state)
    const realStart = applyMoves(
      createSolvedCubeState(),
      notationToMoves("R U R' U' F2 D' L B2")
    );
    const kociemba = solveCube(realStart);
    assert(kociemba.success && kociemba.moves && kociemba.moves.length >= 4, 'Expected Kociemba solution');
    const kMoves = kociemba.moves!;
    let kState = applyMoves(realStart, kMoves);
    assert(isSolved(kState), 'End of real solution must be solved');
    for (const step of buildMoveNavigationSteps(kMoves, kMoves.length, 3)) {
      kState = stepControllerToCompletion(step.move, kState).result;
    }
    assert(
      statesEqual(kState, applyMoves(realStart, kMoves.slice(0, 3))),
      'Real Kociemba backward step must match prefix state'
    );
    for (const step of buildMoveNavigationSteps(kMoves, 3, kMoves.length)) {
      kState = stepControllerToCompletion(step.move, kState).result;
    }
    assert(isSolved(kState), 'Real Kociemba forward step back to N must reach solved state');

    // Timing rules: speed 0 still produces finite visible turn duration; active speed uses dynamicSpeed
    const pausedTiming = getNavigationStepTiming(0, 1);
    const pausedDur = pausedTiming.getDuration({ face: 'U', turn: 1 });
    assert(!pausedTiming.dynamicSpeed && typeof pausedDur === 'number' && pausedDur > 0 && Number.isFinite(pausedDur), 'Paused navigation step must use finite rotation duration');
    const activeTiming = getNavigationStepTiming(2, 5);
    assert(activeTiming.dynamicSpeed && activeTiming.getDuration({ face: 'R', turn: 2 }) === undefined, 'Active speed navigation should use dynamicSpeed');
  });

  await test('15. Seamless atomic transform + sticker handoff at move completion (zero 1-frame snap)', () => {
    const stickerOffset = CUBIE_SIZE / 2 + 0.005;
    const faces: Face[] = ['U', 'D', 'F', 'B', 'R', 'L'];
    const turns: Array<1 | 2 | 3> = [1, 2, 3];
    const startCubies = applyMoves(
      createSolvedCubeState(),
      notationToMoves("R U' F2 D L' B")
    );

    for (const face of faces) {
      for (const turn of turns) {
        const move: Move = { face, turn };
        syncTransforms(startCubies);
        const versionBefore = getStickerStateVersion();
        const controller = createRotationController(move, startCubies, {
          duration: 0.2,
        });

        // Advance right up to 99.9% before completion (exact end pose with pre-commit stickers)
        const doneEarly = controller.update(0.1999);
        assert(!doneEarly, 'Expected controller not to finish before duration');
        const preFinishTransforms = new Map(
          Array.from(controller.getTransforms().entries()).map(([k, v]) => [
            k,
            { position: [...v.position] as [number, number, number], rotation: [...v.rotation] as [number, number, number] },
          ])
        );

        // Complete move and commit atomically via syncTransforms
        const finished = controller.update(0.01);
        assert(finished, 'Expected controller to finish on completion step');
        const result = controller.getResult();
        syncTransforms(result);
        const versionAfter = getStickerStateVersion();
        assert(
          versionAfter === versionBefore + 1,
          'syncTransforms must bump stickerStateVersion atomically on move completion'
        );

        // Verify world-space sticker positions & normals match pre-commit rotated pose cleanly (< 1e-3)
        for (let idx = 0; idx < startCubies.length; idx++) {
          const preCubie = startCubies[idx];
          const postCubie = result[idx];
          const preT = preFinishTransforms.get(preCubie.id)!;
          const postT = cubieTransforms.get(postCubie.id)!;
          const storedStickers = cubieStickerStates.get(postCubie.id)!;

          assert(
            postT.rotation[0] === 0 && postT.rotation[1] === 0 && postT.rotation[2] === 0,
            'Post-commit cubie transform rotation must reset cleanly to 0'
          );
          assert(
            postT.position[0] === postCubie.position[0] &&
              postT.position[1] === postCubie.position[1] &&
              postT.position[2] === postCubie.position[2],
            'Post-commit cubie transform position must match new logical position'
          );
          assert(
            storedStickers.length === postCubie.stickers.length,
            'Stored sticker count must match post-commit stickers'
          );

          const preQuat = new Quaternion().setFromEuler(
            new Euler(preT.rotation[0], preT.rotation[1], preT.rotation[2], 'XYZ')
          );
          const preCubiePos = new Vector3(...preT.position);
          const postCubiePos = new Vector3(...postT.position);

          for (const preS of preCubie.stickers) {
            const matchPost = storedStickers.find((s) => s.color === preS.color);
            assert(Boolean(matchPost), `Missing post sticker for color ${preS.color}`);

            const preLocalOffset = new Vector3(
              preS.offset[0] * stickerOffset,
              preS.offset[1] * stickerOffset,
              preS.offset[2] * stickerOffset
            );
            const preWorld = preLocalOffset.applyQuaternion(preQuat).add(preCubiePos);

            const postLocalOffset = new Vector3(
              matchPost!.offset[0] * stickerOffset,
              matchPost!.offset[1] * stickerOffset,
              matchPost!.offset[2] * stickerOffset
            );
            const postWorld = postLocalOffset.add(postCubiePos);

            const dist = preWorld.distanceTo(postWorld);
            assert(
              dist < 0.01,
              `Sticker world-space snap detected on ${face}${turn} cubie ${preCubie.id}: dist=${dist}`
            );

            const preNormal = new Vector3(...preS.normal).applyQuaternion(preQuat);
            const postNormal = new Vector3(...matchPost!.normal);
            assert(
              preNormal.distanceTo(postNormal) < 0.01,
              `Sticker world normal mismatch on ${face}${turn} cubie ${preCubie.id}`
            );
          }
        }
      }
    }
  });

  console.log(`\n${'='.repeat(50)}`);
  console.log(`Results: ${testsPassed} passed, ${testsFailed} failed`);
  console.log(`${'='.repeat(50)}`);

  process.exit(testsFailed > 0 ? 1 : 0);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
