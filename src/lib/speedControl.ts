import type { Move } from './cubeState';

export const MIN_SPEED = 0;
export const MAX_SPEED = 5;
export const SPEED_STEP = 0.5;
export const DEFAULT_SPEED = 1;

export const SPEED_VALUES = [
  0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5,
] as const;

export const DOUBLE_TURN_DURATION_MULTIPLIER = 1.3;

export interface SpeedTiming {
  moveDurationSec: number;
  interMoveDelayMs: number;
  paused: boolean;
}

const SPEED_LABELS: Record<number, string> = {
  0: 'Paused',
  0.5: 'Very Slow',
  1: 'Slow',
  1.5: 'Steady',
  2: 'Moderate',
  2.5: 'Medium-Fast',
  3: 'Fast',
  3.5: 'Very Fast',
  4: 'Extremely Fast',
  4.5: 'Almost Instant',
  5: 'Maximum',
};

const SPEED_TIMINGS: Record<number, SpeedTiming> = {
  0: { moveDurationSec: Infinity, interMoveDelayMs: Infinity, paused: true },
  0.5: { moveDurationSec: 1.1, interMoveDelayMs: 260, paused: false },
  1: { moveDurationSec: 0.6, interMoveDelayMs: 120, paused: false },
  1.5: { moveDurationSec: 0.42, interMoveDelayMs: 80, paused: false },
  2: { moveDurationSec: 0.3, interMoveDelayMs: 55, paused: false },
  2.5: { moveDurationSec: 0.22, interMoveDelayMs: 38, paused: false },
  3: { moveDurationSec: 0.16, interMoveDelayMs: 25, paused: false },
  3.5: { moveDurationSec: 0.115, interMoveDelayMs: 15, paused: false },
  4: { moveDurationSec: 0.08, interMoveDelayMs: 8, paused: false },
  4.5: { moveDurationSec: 0.052, interMoveDelayMs: 4, paused: false },
  5: { moveDurationSec: 0.032, interMoveDelayMs: 0, paused: false },
};

export function normalizeSpeed(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_SPEED;
  }
  const clamped = Math.max(MIN_SPEED, Math.min(MAX_SPEED, value));
  return Math.round(clamped * 2) / 2;
}

export function isPausedSpeed(speed: number): boolean {
  return normalizeSpeed(speed) === 0;
}

export function getSpeedLabel(speed: number): string {
  const normalized = normalizeSpeed(speed);
  return SPEED_LABELS[normalized] ?? 'Slow';
}

export function getSpeedTiming(speed: number): SpeedTiming {
  const normalized = normalizeSpeed(speed);
  return SPEED_TIMINGS[normalized] ?? SPEED_TIMINGS[DEFAULT_SPEED];
}

export function getMoveDurationForSpeed(move: Move, speed: number): number {
  const timing = getSpeedTiming(speed);
  if (timing.paused) {
    return Infinity;
  }
  return move.turn === 2
    ? timing.moveDurationSec * DOUBLE_TURN_DURATION_MULTIPLIER
    : timing.moveDurationSec;
}
