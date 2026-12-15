import { FACE_ROTATIONS } from './src/lib/cube';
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

  console.log(`\n${'='.repeat(50)}`);
  console.log(`Results: ${testsPassed} passed, ${testsFailed} failed`);
  console.log(`${'='.repeat(50)}`);

  process.exit(testsFailed > 0 ? 1 : 0);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
