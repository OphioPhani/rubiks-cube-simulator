import type { CubeMode } from '../mirrorCube';
import { HELICOPTER_DEFINITION } from './helicopter';
import { MASTERMORPHIX_DEFINITION } from './mastermorphix';
import { POCKET_2X2_DEFINITION } from './pocket2x2';
import { RUBIK_4X4_DEFINITION } from './rubik4x4';
import { RUBIK_5X5_DEFINITION } from './rubik5x5';
import { SKEWB_DEFINITION } from './skewb';
import type { GenericPuzzleMode, TwistyPuzzleDefinition } from './types';

export const ALL_GENERIC_PUZZLES: readonly TwistyPuzzleDefinition[] = [
  POCKET_2X2_DEFINITION,
  RUBIK_4X4_DEFINITION,
  RUBIK_5X5_DEFINITION,
  MASTERMORPHIX_DEFINITION,
  SKEWB_DEFINITION,
  HELICOPTER_DEFINITION,
];

export const GENERIC_PUZZLE_MODES: readonly GenericPuzzleMode[] =
  ALL_GENERIC_PUZZLES.map((p) => p.id);

const PUZZLE_REGISTRY: ReadonlyMap<GenericPuzzleMode, TwistyPuzzleDefinition> =
  new Map(ALL_GENERIC_PUZZLES.map((p) => [p.id, p] as const));

export function isGenericPuzzleMode(mode: CubeMode): mode is GenericPuzzleMode {
  return PUZZLE_REGISTRY.has(mode as GenericPuzzleMode);
}

export function getTwistyPuzzleDefinition(
  mode: GenericPuzzleMode
): TwistyPuzzleDefinition {
  const def = PUZZLE_REGISTRY.get(mode);
  if (!def) {
    throw new Error(`Unknown generic puzzle mode: ${mode}`);
  }
  return def;
}
