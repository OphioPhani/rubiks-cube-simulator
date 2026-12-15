import { invertMove, type Move } from './cubeMoves';
import { getMoveDuration } from './rotationEngine';
import { getSpeedTiming, isPausedSpeed } from './speedControl';

export interface NavigationStep {
  move: Move;
  segmentIndex: number;
  completedAfter: number;
  direction: 'forward' | 'backward';
}

export interface NavigationStepTiming {
  dynamicSpeed: boolean;
  getDuration: (move: Move) => number | undefined;
  interMoveDelayMs: number;
}

/**
 * Builds the exact sequence of forward or inverse face rotations needed to
 * animate from `fromCompleted` to `toCompleted` along `solutionMoves`.
 */
export function buildMoveNavigationSteps(
  solutionMoves: readonly Move[],
  fromCompleted: number,
  toCompleted: number
): NavigationStep[] {
  const total = solutionMoves.length;
  const start = Math.max(0, Math.min(fromCompleted, total));
  const end = Math.max(0, Math.min(toCompleted, total));

  if (start === end) {
    return [];
  }

  const steps: NavigationStep[] = [];
  if (end > start) {
    for (let i = start; i < end; i++) {
      steps.push({
        move: { ...solutionMoves[i] },
        segmentIndex: i,
        completedAfter: i + 1,
        direction: 'forward',
      });
    }
  } else {
    for (let i = start - 1; i >= end; i--) {
      steps.push({
        move: invertMove(solutionMoves[i]),
        segmentIndex: i,
        completedAfter: i,
        direction: 'backward',
      });
    }
  }

  return steps;
}

/**
 * Computes per-step rotation timing for Move History navigation.
 * Active playback speeds (> 0) track the live speed slider dynamically, while
 * explicit segment clicks while paused (speed === 0) use a crisp visible turn.
 */
export function getNavigationStepTiming(
  speed: number,
  stepCount: number
): NavigationStepTiming {
  if (!isPausedSpeed(speed)) {
    return {
      dynamicSpeed: true,
      getDuration: () => undefined,
      interMoveDelayMs: Math.min(getSpeedTiming(speed).interMoveDelayMs, 80),
    };
  }

  const baseDuration = stepCount > 3 ? 0.14 : 0.3;
  return {
    dynamicSpeed: false,
    getDuration: (move: Move) => getMoveDuration(move, baseDuration),
    interMoveDelayMs: stepCount > 3 ? 16 : 40,
  };
}
