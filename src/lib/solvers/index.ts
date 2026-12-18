import type { GenericPuzzleMode, TwistyMove, TwistyPieceState } from '../puzzles/types';
import { solveHelicopterState } from './solveHelicopter';
import { solveMastermorphixState } from './solveMastermorphix';
import { solvePocket2x2State } from './solvePocket2x2';
import { solveRubik4x4State } from './solveRubik4x4';
import { solveRubik5x5State } from './solveRubik5x5';
import { solveSkewbState } from './solveSkewb';
import type { StateSolveResult } from './types';

export type { SolverStageResult, StateSolveResult } from './types';
export {
  optimize3x3Moves,
  optimizeGearMoves,
  optimizePyraminxMoves,
  optimizeTwistyMoves,
} from './optimizeMoves';
export { solveGearCubeState } from './solveGearCube';
export { solveMasterPyraminxState } from './solveMasterPyraminx';
export { solvePocket2x2State } from './solvePocket2x2';
export { solveRubik4x4State } from './solveRubik4x4';
export { solveRubik5x5State } from './solveRubik5x5';
export { solveMastermorphixState } from './solveMastermorphix';
export { solveSkewbState } from './solveSkewb';
export { solveHelicopterState } from './solveHelicopter';

export function solveTwistyPuzzleState(
  mode: GenericPuzzleMode,
  pieces: readonly TwistyPieceState[]
): StateSolveResult<TwistyMove> {
  switch (mode) {
    case 'pocket-2x2':
      return solvePocket2x2State(pieces);
    case 'rubik-4x4':
      return solveRubik4x4State(pieces);
    case 'rubik-5x5':
      return solveRubik5x5State(pieces);
    case 'mastermorphix':
      return solveMastermorphixState(pieces);
    case 'skewb':
      return solveSkewbState(pieces);
    case 'helicopter':
      return solveHelicopterState(pieces);
  }
}
