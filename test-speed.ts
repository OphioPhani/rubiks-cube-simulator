import {
  applyMove,
  applyMoves,
  createSolvedCubeState,
  isSolved,
  moveToNotation,
  type CubieState,
  type Move,
} from './src/lib/cubeState';
import {
  canAdjustSpeedForStatus,
  canShuffleForStatus,
  canSolveForStatus,
  type CubeAppStatus,
  type PlaybackProgress,
} from './src/lib/playbackState';
import { createRotationController } from './src/lib/rotationEngine';
import { generateScramble } from './src/lib/scrambleGenerator';
import { SolutionPlayer } from './src/lib/solutionPlayer';
import { solveCube } from './src/lib/solver/cubeSolver';
import { notationToMoves } from './src/lib/solver/cubieModel';
import {
  DEFAULT_SPEED,
  getMoveDurationForSpeed,
  getSpeedLabel,
  getSpeedTiming,
  isPausedSpeed,
  MAX_SPEED,
  MIN_SPEED,
  normalizeSpeed,
  SPEED_STEP,
  SPEED_VALUES,
} from './src/lib/speedControl';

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
    if (a[i].id !== b[i].id) return false;
    if (
      a[i].position[0] !== b[i].position[0] ||
      a[i].position[1] !== b[i].position[1] ||
      a[i].position[2] !== b[i].position[2]
    ) {
      return false;
    }
    if (a[i].stickers.length !== b[i].stickers.length) return false;
    for (let j = 0; j < a[i].stickers.length; j++) {
      if (
        a[i].stickers[j].face !== b[i].stickers[j].face ||
        a[i].stickers[j].color !== b[i].stickers[j].color
      ) {
        return false;
      }
    }
  }
  return true;
}

async function runTests(): Promise<void> {
  /* ---------------------------------------------------------------- */
  /*  1-5. Slider configuration & speed table invariants              */
  /* ---------------------------------------------------------------- */
  await test('1-5. Slider min/max/step/default and all 11 speed values', () => {
    assert(MIN_SPEED === 0, 'MIN_SPEED must be 0');
    assert(MAX_SPEED === 5, 'MAX_SPEED must be 5');
    assert(SPEED_STEP === 0.5, 'SPEED_STEP must be 0.5');
    assert(DEFAULT_SPEED === 1, 'DEFAULT_SPEED must be 1');
    assert(SPEED_VALUES.length === 11, 'Expected 11 speed values');

    for (let i = 0; i < SPEED_VALUES.length; i++) {
      const expected = i * 0.5;
      assert(SPEED_VALUES[i] === expected, `Speed value ${i} mismatch`);
      assert(normalizeSpeed(expected) === expected, `normalizeSpeed(${expected}) mismatch`);
      assert(getSpeedLabel(expected).length > 0, `Missing label for ${expected}`);
    }

    assert(normalizeSpeed(-3) === 0, 'Lower clamp failed');
    assert(normalizeSpeed(99) === 5, 'Upper clamp failed');
    assert(normalizeSpeed(1.26) === 1.5, 'Step rounding failed');
    assert(normalizeSpeed(Number.NaN) === DEFAULT_SPEED, 'NaN fallback failed');

    // Strictly monotonic non-paused timings from 0.5 -> 5
    for (let i = 1; i < SPEED_VALUES.length - 1; i++) {
      const slow = getSpeedTiming(SPEED_VALUES[i]);
      const fast = getSpeedTiming(SPEED_VALUES[i + 1]);
      assert(!slow.paused && !fast.paused, 'Non-zero speeds must not be paused');
      assert(
        slow.moveDurationSec > fast.moveDurationSec,
        `Duration must strictly decrease from ${SPEED_VALUES[i]} to ${SPEED_VALUES[i + 1]}`
      );
      assert(
        slow.interMoveDelayMs >= fast.interMoveDelayMs,
        `Delay must monotonically decrease from ${SPEED_VALUES[i]} to ${SPEED_VALUES[i + 1]}`
      );
    }
  });

  /* ---------------------------------------------------------------- */
  /*  6-9. Speed 0 pause, 0.5 slow, 1 default, 5 fastest              */
  /* ---------------------------------------------------------------- */
  await test('6-9. Speed 0 pauses, 0.5 slow, 1 default, 5 fastest', () => {
    const move: Move = { face: 'R', turn: 1 };
    const dblMove: Move = { face: 'R', turn: 2 };
    const solved = createSolvedCubeState();

    assert(isPausedSpeed(0), 'Speed 0 must be paused');
    assert(getSpeedTiming(0).paused, 'Timing for 0 must be paused');
    assert(getMoveDurationForSpeed(move, 0) === Infinity, 'Duration at 0 must be Infinity');

    const dur05 = getMoveDurationForSpeed(move, 0.5);
    const dur10 = getMoveDurationForSpeed(move, 1);
    const dur50 = getMoveDurationForSpeed(move, 5);
    assert(dur05 > dur10 && dur10 > dur50, '0.5 > 1 > 5 duration ordering');
    assert(
      getMoveDurationForSpeed(dblMove, 1) > dur10,
      'Double turn should take longer than 90° turn'
    );

    // Controller at speed 0 freezes progress and angle completely
    const ctrl = createRotationController(move, solved);
    const done1 = ctrl.update(0.016, { speed: 1 });
    assert(!done1 && ctrl.progress > 0, 'Should advance at speed 1');
    const pausedProgress = ctrl.progress;
    const pausedAngle = ctrl.currentAngle;

    for (let f = 0; f < 10; f++) {
      const donePause = ctrl.update(0.05, { speed: 0 });
      assert(!donePause, 'Must not finish while speed is 0');
    }
    assertApprox(ctrl.progress, pausedProgress, 1e-12, 'Progress frozen at speed 0');
    assertApprox(ctrl.currentAngle, pausedAngle, 1e-12, 'Angle frozen at speed 0');
  });

  /* ---------------------------------------------------------------- */
  /*  10-14. Mid-move dynamic speed changes & exact-angle pause/resume*/
  /* ---------------------------------------------------------------- */
  await test('10-14. Dynamic speed changes (up/down) and exact-angle pause/resume', () => {
    const solved = createSolvedCubeState();
    const move: Move = { face: 'U', turn: 1 };
    const dt = 0.02;

    // Scenario A/B: Start at 0.5, switch to 2, then 4 -> accelerates smoothly without jump
    const ctrlAccel = createRotationController(move, solved);
    ctrlAccel.update(dt, { speed: 0.5 });
    const pSlow = ctrlAccel.progress;
    ctrlAccel.update(dt, { speed: 2 });
    const pMed = ctrlAccel.progress;
    ctrlAccel.update(dt, { speed: 4 });
    const pFast = ctrlAccel.progress;

    const deltaSlow = pSlow;
    const deltaMed = pMed - pSlow;
    const deltaFast = pFast - pMed;
    assert(deltaMed > deltaSlow && deltaFast > deltaMed, 'Acceleration increments must increase');

    // Scenario C: Start at 4, drop to 0.5 -> slows smoothly without jumping backwards
    const ctrlSlowDown = createRotationController(move, solved);
    ctrlSlowDown.update(0.016, { speed: 4 });
    const beforeSlow = ctrlSlowDown.progress;
    ctrlSlowDown.update(0.016, { speed: 0.5 });
    const afterSlow = ctrlSlowDown.progress;
    assert(afterSlow > beforeSlow, 'Slowing down must still progress forward monotonically');
    assert(
      afterSlow - beforeSlow < beforeSlow,
      'Speed 0.5 step must be smaller than speed 4 step'
    );

    // Scenario D: Start at 1 -> pause at 0 -> preserve exact transforms -> resume at 3 -> complete
    const ctrlPauseResume = createRotationController({ face: 'F', turn: 1 }, solved);
    for (let i = 0; i < 8; i++) {
      ctrlPauseResume.update(0.02, { speed: 1 });
    }
    const frozenProgress = ctrlPauseResume.progress;
    const frozenAngle = ctrlPauseResume.currentAngle;
    const frozenCornerPos = [...ctrlPauseResume.getTransforms().get('1,1,1')!.position];
    const frozenCornerRot = [...ctrlPauseResume.getTransforms().get('1,1,1')!.rotation];

    assert(frozenProgress > 0.1 && frozenProgress < 0.9, 'Should be mid-rotation');

    // Hold at speed 0 for many frames
    for (let i = 0; i < 20; i++) {
      assert(!ctrlPauseResume.update(0.03, { speed: 0 }), 'Must remain paused at 0');
    }
    assertApprox(ctrlPauseResume.progress, frozenProgress, 1e-12, 'Progress preserved');
    assertApprox(ctrlPauseResume.currentAngle, frozenAngle, 1e-12, 'Angle preserved');
    const heldCorner = ctrlPauseResume.getTransforms().get('1,1,1')!;
    assertApprox(heldCorner.position[0], frozenCornerPos[0], 1e-12, 'Corner X preserved');
    assertApprox(heldCorner.rotation[2], frozenCornerRot[2], 1e-12, 'Corner rotZ preserved');

    // Resume at speed 3 until completion
    let finished = false;
    let resumeFrames = 0;
    while (!finished && resumeFrames < 200) {
      finished = ctrlPauseResume.update(0.016, { speed: 3 });
      resumeFrames++;
    }
    assert(finished && ctrlPauseResume.isDone, 'Must complete same move after resuming');
    assert(
      statesEqual(ctrlPauseResume.getResult(), applyMove(solved, { face: 'F', turn: 1 })),
      'Resumed move must produce exact logical result'
    );
  });

  /* ---------------------------------------------------------------- */
  /*  15-16. SolutionPlayer: pause/resume without skipping/repeating  */
  /* ---------------------------------------------------------------- */
  await test('15-16. SolutionPlayer pause/resume never skips or repeats moves', async () => {
    const player = new SolutionPlayer();
    const scramble = notationToMoves("R U2 F' L D");
    const scrambled = applyMoves(createSolvedCubeState(), scramble);
    const solveRes = solveCube(scrambled);
    assert(solveRes.success && solveRes.moves, 'Solver must succeed');

    const executedMoves: string[] = [];
    const pauseEvents: boolean[] = [];
    let currentState = scrambled;
    let currentSpeed = 4;

    const runPromise = player.play({
      initialCubies: scrambled,
      moves: solveRes.moves,
      initialSpeed: currentSpeed,
      useDynamicDelay: true,
      onPauseChange: (paused) => {
        pauseEvents.push(paused);
      },
      executeMove: async (move, index) => {
        // Drive controller with live `currentSpeed`
        const ctrl = createRotationController(move, currentState);
        let steps = 0;
        while (!ctrl.isDone) {
          // On move index 2 mid-rotation, pause (0) -> wait -> resume at speed 2
          if (index === 2 && steps === 2 && currentSpeed !== 0) {
            currentSpeed = 0;
            player.setSpeed(0);
            const savedAngle = ctrl.currentAngle;
            ctrl.update(0.016, { speed: currentSpeed });
            assertApprox(ctrl.currentAngle, savedAngle, 1e-12, 'Angle frozen at pause');
            await new Promise((r) => setTimeout(r, 25));
            currentSpeed = 2;
            player.setSpeed(2);
          } else {
            ctrl.update(0.016, { speed: currentSpeed });
          }
          steps++;
          await new Promise((r) => setTimeout(r, 1));
        }

        executedMoves.push(moveToNotation(move));
        currentState = ctrl.getResult();
        return currentState;
      },
    });

    const result = await runPromise;
    assert(result.status === 'completed', `Expected completed, got ${result.status}`);
    assert(
      executedMoves.join(' ') === solveRes.moves.map(moveToNotation).join(' '),
      'Executed moves must exactly match solution without skips or repeats'
    );
    assert(
      pauseEvents.includes(true) && pauseEvents.includes(false),
      'Pause and resume events should fire'
    );
    assert(isSolved(result.finalCubies), 'Final cube must be solved');
  });

  /* ---------------------------------------------------------------- */
  /*  Pause before move 0 & pause during inter-move delay             */
  /* ---------------------------------------------------------------- */
  await test('Start paused at speed 0 and pause during inter-move delay', async () => {
    const player = new SolutionPlayer();
    const scrambled = applyMoves(createSolvedCubeState(), notationToMoves('R U'));
    const solution = notationToMoves("U' R'");
    let cur = scrambled;
    let executed = 0;
    const pauseEvents: boolean[] = [];

    const promise = player.play({
      initialCubies: scrambled,
      moves: solution,
      initialSpeed: 0,
      useDynamicDelay: true,
      onPauseChange: (p) => pauseEvents.push(p),
      executeMove: async (mv) => {
        executed++;
        cur = applyMove(cur, mv);
        // After move 1, pause during the inter-move delay (speed 1 has 120ms delay)
        if (executed === 1) {
          setTimeout(() => {
            player.setSpeed(0);
            setTimeout(() => {
              player.setSpeed(5);
            }, 25);
          }, 10);
        }
        return cur;
      },
    });

    // Confirm nothing executes while initially paused at speed 0
    await new Promise((r) => setTimeout(r, 25));
    assert(executed === 0, 'No move should execute while started at speed 0');
    assert(player.isPaused, 'Player should report isPaused while at 0');

    // Resume at speed 1
    player.setSpeed(1);
    const res = await promise;
    assert(res.status === 'completed', 'Should complete after resuming');
    assert(executed === 2, 'Both moves must execute');
    assert(isSolved(res.finalCubies), 'Final state must be solved');
    assert(pauseEvents[0] === true && pauseEvents[1] === false, 'Initial pause->resume fired');
  });

  /* ---------------------------------------------------------------- */
  /*  17-22. Sync, counts, percentages, cycles, cancel, button states */
  /* ---------------------------------------------------------------- */
  await test('17-22. Sync, accurate metrics, multi-cycle, cancel & button rules', async () => {
    const player = new SolutionPlayer();

    for (let cycle = 0; cycle < 3; cycle++) {
      const scramble = generateScramble({ minLength: 18, maxLength: 22 });
      const scrambled = applyMoves(createSolvedCubeState(), scramble.moves);
      const solveRes = solveCube(scrambled);
      assert(solveRes.success && solveRes.moves, `Cycle ${cycle} solve failed`);

      const testSpeed = cycle === 0 ? 0.5 : cycle === 1 ? 2.5 : 5;
      let animState = scrambled;
      let logicState = scrambled;
      const snapshots: PlaybackProgress[] = [];

      const playRes = await player.play({
        initialCubies: scrambled,
        moves: solveRes.moves,
        initialSpeed: testSpeed,
        interMoveDelayMs: 0,
        executeMove: async (move) => {
          const ctrl = createRotationController(move, animState);
          while (!ctrl.isDone) {
            ctrl.update(0.05, { speed: testSpeed });
          }
          animState = ctrl.getResult();
          logicState = applyMove(logicState, move);
          assert(statesEqual(animState, logicState), 'Anim and logic states diverged');
          return animState;
        },
        onProgress: (p) => snapshots.push(p),
      });

      assert(playRes.status === 'completed', `Cycle ${cycle} did not complete`);
      assert(isSolved(playRes.finalCubies), `Cycle ${cycle} not solved`);
      const total = solveRes.moves.length;
      const last = snapshots[snapshots.length - 1];
      assert(last.completedMoves === total, 'Completed moves mismatch');
      assert(last.remainingMoves === 0, 'Remaining moves must be 0');
      assert(last.progressPercent === 100, 'Final progress must be 100%');
    }

    // Cancelling while paused must exit cleanly without leaking timers
    const scrambled = applyMoves(createSolvedCubeState(), notationToMoves('F R'));
    const solution = notationToMoves("R' F'");
    const pausedPromise = player.play({
      initialCubies: scrambled,
      moves: solution,
      initialSpeed: 0,
      executeMove: async (m) => applyMove(scrambled, m),
    });
    await new Promise((r) => setTimeout(r, 10));
    player.cancel();
    const cancelRes = await pausedPromise;
    assert(cancelRes.status === 'cancelled', 'Paused playback should cancel cleanly');
    assert(!player.isPlaying && !player.isPaused, 'Player must reset state after cancel');

    // Status rules including Paused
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
      assert(canAdjustSpeedForStatus(s), `Speed adjustment should be allowed in ${s}`);
    }
    assert(!canShuffleForStatus('Paused'), 'Shuffle disabled while Paused');
    assert(!canSolveForStatus('Paused'), 'Solve disabled while Paused');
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
