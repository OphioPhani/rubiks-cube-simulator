import type { CubieState, Face } from '../cubeState';
import { FACE_COLORS } from '../cube';
import { cubieStateToModel } from './cubieModel';

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

const COLOR_NAMES: Record<string, string> = {
  [FACE_COLORS.U]: 'White (U)',
  [FACE_COLORS.D]: 'Yellow (D)',
  [FACE_COLORS.F]: 'Green (F)',
  [FACE_COLORS.B]: 'Blue (B)',
  [FACE_COLORS.R]: 'Red (R)',
  [FACE_COLORS.L]: 'Orange (L)',
};

/** Validate that a cube state is a legal Rubik's Cube configuration. */
export function validateCubeState(cubies: CubieState[]): ValidationResult {
  if (cubies.length !== 27) {
    return { valid: false, error: `Expected 27 cubies, got ${cubies.length}` };
  }

  // 1. Exactly 9 stickers of each color
  const colorCount: Record<string, number> = {};
  for (const c of cubies) {
    for (const s of c.stickers) {
      colorCount[s.color] = (colorCount[s.color] || 0) + 1;
    }
  }
  for (const face of Object.keys(FACE_COLORS) as Face[]) {
    const color = FACE_COLORS[face];
    const count = colorCount[color] || 0;
    if (count !== 9) {
      return {
        valid: false,
        error: `Illegal cube: ${COLOR_NAMES[color]} has ${count} stickers (expected 9)`,
      };
    }
  }

  // 2. Count cubies by type: 8 corners, 12 edges, 6 centers, 1 core
  let corners = 0, edges = 0, centers = 0, core = 0;
  for (const c of cubies) {
    const nonZero = c.position.filter((v: number) => v !== 0).length;
    if (nonZero === 3) corners++;
    else if (nonZero === 2) edges++;
    else if (nonZero === 1) centers++;
    else if (nonZero === 0) core++;
  }
  if (corners !== 8) return { valid: false, error: `Expected 8 corners, got ${corners}` };
  if (edges !== 12) return { valid: false, error: `Expected 12 edges, got ${edges}` };
  if (centers !== 6) return { valid: false, error: `Expected 6 centers, got ${centers}` };
  if (core !== 1) return { valid: false, error: `Expected 1 core, got ${core}` };

  // 3. Each center cubie must have exactly 1 sticker matching its position
  const centerFaceByPos: Record<string, Face> = {
    '0,1,0': 'U',
    '0,-1,0': 'D',
    '0,0,1': 'F',
    '0,0,-1': 'B',
    '1,0,0': 'R',
    '-1,0,0': 'L',
  };
  for (const c of cubies) {
    const nonZero = c.position.filter((v: number) => v !== 0).length;
    if (nonZero === 1) {
      const posKey = `${c.position[0]},${c.position[1]},${c.position[2]}`;
      const expectedFace = centerFaceByPos[posKey];
      const expectedColor = FACE_COLORS[expectedFace];
      const hasCorrect = c.stickers.some(
        (s: { color: string; face: Face }) =>
          s.color === expectedColor && s.face === expectedFace
      );
      if (!hasCorrect) {
        return { valid: false, error: `Center cubie at ${posKey} missing expected ${expectedFace} sticker` };
      }
    }
  }

  // 4. Corner orientation sum must be 0 mod 3
  // 5. Edge orientation sum must be 0 mod 2
  // 6. Corner permutation parity must equal edge permutation parity
  const model = cubieStateToModel(cubies);

  const coSum = model.co.reduce((a, b) => a + b, 0);
  if (coSum % 3 !== 0) {
    return {
      valid: false,
      error: `Illegal cube: corner orientation sum is ${coSum} (must be 0 mod 3)`,
    };
  }

  const eoSum = model.eo.reduce((a, b) => a + b, 0);
  if (eoSum % 2 !== 0) {
    return {
      valid: false,
      error: `Illegal cube: edge orientation sum is ${eoSum} (must be 0 mod 2)`,
    };
  }

  const cornerParity = permutationParity(model.cp);
  const edgeParity = permutationParity(model.ep);
  if (cornerParity !== edgeParity) {
    return {
      valid: false,
      error: 'Illegal cube: corner and edge permutation parity mismatch',
    };
  }

  return { valid: true };
}

/** Compute the parity of a permutation (0 = even, 1 = odd). */
function permutationParity(perm: number[]): number {
  let inversions = 0;
  for (let i = 0; i < perm.length; i++) {
    for (let j = i + 1; j < perm.length; j++) {
      if (perm[i] > perm[j]) inversions++;
    }
  }
  return inversions % 2;
}

