import type { CubieState, Move } from '../cubeState';
import { cubieStateToModel } from './cubieModel';
import { solveKociemba } from './kociemba';
import { validateCubeState } from './cubeValidator';
import { verifySolution } from './solutionVerifier';

export interface SolveRequest {
  cubies: CubieState[];
}

export interface SolveResponse {
  success: boolean;
  moves?: Move[];
  notation?: string;
  phase1Moves?: number;
  phase2MovesCount?: number;
  verified?: boolean;
  ms?: number;
  error?: string;
}

/** Main solver interface. Converts state, validates, solves, verifies.
 *  The original cubies array is never modified. */
export function solveCube(cubies: CubieState[]): SolveResponse {
  // 1. Validate
  const validation = validateCubeState(cubies);
  if (!validation.valid) {
    return { success: false, error: validation.error };
  }

  // 2. Already solved?
  const model = cubieStateToModel(cubies);

  // 3. Solve
  const result = solveKociemba(model);
  if (!result) {
    return { success: false, error: 'Solver could not find a solution for this cube state' };
  }

  // 4. Verify using the existing logical rotation engine
  const verification = verifySolution(cubies, result.moves);
  if (!verification.verified) {
    return {
      success: false,
      error: `Solution verification failed: ${verification.error || 'unknown error'}`,
    };
  }

  return {
    success: true,
    moves: result.moves,
    notation: result.notation,
    phase1Moves: result.phase1Moves,
    phase2MovesCount: result.phase2MovesCount,
    verified: true,
    ms: result.ms,
  };
}
