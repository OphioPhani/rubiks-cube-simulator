import type { CubeMode } from './mirrorCube';

const FOOTER_SOLVER_LABELS: Record<CubeMode, string> = {
  rubik: 'KOCIEMBA-2P',
  'mirror-gold': 'KOCIEMBA-2P (MIRROR)',
  'gear-cube': 'GEAR-BFS/IDA*',
  'pocket-2x2': '2X2-BIDIR-BFS',
  'rubik-4x4': 'REDUCTION+2P',
  'rubik-5x5': 'REDUCTION+2P',
  mastermorphix: 'MORPH-3X3-2P',
  'master-pyraminx': 'PYRA-IDA*',
  skewb: 'SKEWB-BIDIR-BFS',
  helicopter: 'HELI-2P-IDA*',
};

/** Footer `SOLVER:` readout for the active puzzle mode. */
export function getFooterSolverLabel(mode: CubeMode): string {
  return FOOTER_SOLVER_LABELS[mode];
}
