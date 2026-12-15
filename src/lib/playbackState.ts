import type { Move } from './cubeState';

export type CubeAppStatus =
  | 'Ready'
  | 'Shuffling'
  | 'Scrambled'
  | 'Calculating'
  | 'Solving'
  | 'Paused'
  | 'Solved'
  | 'Error';

export interface PlaybackProgress {
  totalMoves: number;
  completedMoves: number;
  remainingMoves: number;
  currentMoveIndex: number;
  currentMove: Move | null;
  progressPercent: number;
  isPlaying: boolean;
  isComplete: boolean;
}

export function createIdlePlaybackProgress(): PlaybackProgress {
  return {
    totalMoves: 0,
    completedMoves: 0,
    remainingMoves: 0,
    currentMoveIndex: 0,
    currentMove: null,
    progressPercent: 0,
    isPlaying: false,
    isComplete: false,
  };
}

export function createPlaybackProgress(
  moves: readonly Move[],
  completedMoves: number,
  isPlaying: boolean
): PlaybackProgress {
  const totalMoves = moves.length;
  const completed = Math.max(0, Math.min(completedMoves, totalMoves));
  const remainingMoves = totalMoves - completed;
  const isComplete = !isPlaying && completed === totalMoves;
  const progressPercent =
    totalMoves === 0
      ? isComplete
        ? 100
        : 0
      : Number(((completed / totalMoves) * 100).toFixed(1));

  return {
    totalMoves,
    completedMoves: completed,
    remainingMoves,
    currentMoveIndex: completed,
    currentMove: completed < totalMoves ? moves[completed] : null,
    progressPercent,
    isPlaying,
    isComplete,
  };
}

export function canShuffleForStatus(status: CubeAppStatus): boolean {
  return (
    status === 'Ready' ||
    status === 'Scrambled' ||
    status === 'Solved' ||
    status === 'Error'
  );
}

export function canSolveForStatus(status: CubeAppStatus): boolean {
  return status === 'Scrambled';
}

export function canAdjustSpeedForStatus(_status: CubeAppStatus): boolean {
  return true;
}
