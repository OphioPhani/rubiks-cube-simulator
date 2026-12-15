import type { CubieState, CubieSticker, Move, Position } from '../cubeState';
import { applyMoves, isSolved } from '../cubeState';

export interface VerificationResult {
  verified: boolean;
  finalState?: CubieState[];
  error?: string;
}

/** Verify that a sequence of moves solves the given cube state.
 *  Works on a copy; the original state is never modified. */
export function verifySolution(cubies: CubieState[], moves: Move[]): VerificationResult {
  if (moves.length === 0) {
    return { verified: isSolved(cubies), finalState: cubies };
  }

  const copy = cubies.map((c) => ({
    id: c.id,
    position: [...c.position] as unknown as Position,
    stickers: c.stickers.map((s: CubieSticker) => ({ ...s })),
  }));

  try {
    const final = applyMoves(copy, moves);
    const solved = isSolved(final);
    return { verified: solved, finalState: solved ? final : undefined };
  } catch (err) {
    return {
      verified: false,
      error: err instanceof Error ? err.message : 'Verification failed',
    };
  }
}
