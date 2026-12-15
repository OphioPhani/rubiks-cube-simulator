import {
  createSolvedCubeState,
  applyMoves,
  isSolved,
  type CubieState,
} from './src/lib/cubeState';
import { notationToMoves } from './src/lib/solver/cubieModel';
import { solveCube } from './src/lib/solver/cubeSolver';
import { validateCubeState } from './src/lib/solver/cubeValidator';
import { verifySolution } from './src/lib/solver/solutionVerifier';
import { generateScramble } from './src/lib/scrambleGenerator';

let testsPassed = 0;
let testsFailed = 0;

function test(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`  PASS: ${name}`);
    testsPassed++;
  } catch (err) {
    console.log(`  FAIL: ${name} - ${err instanceof Error ? err.message : err}`);
    testsFailed++;
  }
}

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

function copyCubies(cubies: CubieState[]): CubieState[] {
  return cubies.map((c) => ({
    id: c.id,
    position: [...c.position] as [-1 | 0 | 1, -1 | 0 | 1, -1 | 0 | 1],
    stickers: c.stickers.map((s) => ({ ...s })),
  }));
}

/* ------------------------------------------------------------------ */
/*  Test 1: Already solved cube                                       */
/* ------------------------------------------------------------------ */
test('Solved cube returns empty solution', () => {
  const cubies = createSolvedCubeState();
  const result = solveCube(cubies);
  assert(result.success, 'Solve should succeed for solved cube');
  assert(result.moves!.length === 0, 'Expected 0 moves for solved cube');
  assert(result.verified, 'Solution should be verified');
  assert(isSolved(cubies), 'Original state should still be solved');
});

/* ------------------------------------------------------------------ */
/*  Test 2: Simple scramble - single face                             */
/* ------------------------------------------------------------------ */
test('Single face turn (U) solvable', () => {
  const cubies = createSolvedCubeState();
  const moves = notationToMoves('U');
  const scrambled = applyMoves(copyCubies(cubies), moves);
  assert(!isSolved(scrambled), 'Cube should be scrambled after U');

  const result = solveCube(scrambled);
  assert(result.success, 'Solver should find solution for U scramble');
  assert(result.verified, 'Solution should be verified');

  const verification = verifySolution(copyCubies(scrambled), result.moves!);
  assert(verification.verified, 'Independent verification should pass');
  assert(isSolved(verification.finalState!), 'Final state should be solved');
});

/* ------------------------------------------------------------------ */
/*  Test 3: All six faces                                             */
/* ------------------------------------------------------------------ */
test('All six faces solvable', () => {
  for (const face of ['U', 'D', 'F', 'B', 'R', 'L']) {
    const cubies = createSolvedCubeState();
    const moves = notationToMoves(`${face} ${face}'`);
    const scrambled = applyMoves(copyCubies(cubies), moves);

    const result = solveCube(scrambled);
    assert(result.success, `Solver should find solution for ${face} scramble`);
    assert(result.verified, `Solution for ${face} should be verified`);

    const verification = verifySolution(
      copyCubies(scrambled),
      result.moves!
    );
    assert(verification.verified, `Independent verification for ${face} should pass`);
  }
});

/* ------------------------------------------------------------------ */
/*  Test 4: Inverse and double turns                                  */
/* ------------------------------------------------------------------ */
test('Inverse and double turns solvable', () => {
  const testCases = ["U'", 'U2', "R F'", 'L2 B', 'D R2', "F B' L R"];
  for (const notation of testCases) {
    const cubies = createSolvedCubeState();
    const moves = notationToMoves(notation);
    const scrambled = applyMoves(copyCubies(cubies), moves);

    const result = solveCube(scrambled);
    assert(result.success, `Solver should find solution for "${notation}"`);
    assert(result.verified, `Solution for "${notation}" should be verified`);

    const verification = verifySolution(
      copyCubies(scrambled),
      result.moves!
    );
    assert(verification.verified, `Independent verification for "${notation}" should pass`);
  }
});

/* ------------------------------------------------------------------ */
/*  Test 5: Multiple random scrambles                                 */
/* ------------------------------------------------------------------ */
test('Multiple random scrambles solvable', () => {
  for (let i = 0; i < 10; i++) {
    const scramble = generateScramble({ minLength: 15, maxLength: 20 });
    const cubies = createSolvedCubeState();
    const scrambled = applyMoves(copyCubies(cubies), scramble.moves);

    const result = solveCube(scrambled);
    assert(result.success, `Solver should find solution for random scramble ${i}`);
    assert(result.verified, `Solution for random scramble ${i} should be verified`);

    const verification = verifySolution(
      copyCubies(scrambled),
      result.moves!
    );
    assert(verification.verified, `Independent verification for random scramble ${i} should pass`);
    assert(isSolved(verification.finalState!), `Final state for random scramble ${i} should be solved`);
  }
});

/* ------------------------------------------------------------------ */
/*  Test 6: Scrambled more than once after reset                      */
/* ------------------------------------------------------------------ */
test('Multiple shuffle cycles', () => {
  for (let cycle = 0; cycle < 3; cycle++) {
    const scramble = generateScramble({ minLength: 10, maxLength: 15 });
    const cubies = createSolvedCubeState();
    const scrambled = applyMoves(copyCubies(cubies), scramble.moves);

    const result = solveCube(scrambled);
    assert(result.success, `Solver should find solution for cycle ${cycle}`);
    assert(result.verified, `Solution for cycle ${cycle} should be verified`);

    const verification = verifySolution(
      copyCubies(scrambled),
      result.moves!
    );
    assert(verification.verified, `Independent verification for cycle ${cycle} should pass`);
  }
});

/* ------------------------------------------------------------------ */
/*  Test 7: Invalid cube states                                       */
/* ------------------------------------------------------------------ */
test('Invalid cube state detected', () => {
  const cubies = createSolvedCubeState();
  const invalidCubies = copyCubies(cubies);
  // Modify one sticker to make it invalid: change a D center sticker to white
  const dCenter = invalidCubies.find((c) => c.position.join() === '0,-1,0');
  if (dCenter) {
    const yellowSticker = dCenter.stickers.find((s) => s.color === '#ffd500');
    if (yellowSticker) {
      yellowSticker.color = '#ffffff';
    }
  }

  const validation = validateCubeState(invalidCubies);
  assert(!validation.valid, 'Invalid cube should fail validation');

  const result = solveCube(invalidCubies);
  assert(!result.success, 'Solver should reject invalid cube');
  assert(result.error, 'Error message should be provided');
});

test('Solution does not depend on scramble history', () => {
  const cubies = createSolvedCubeState();
  const scramble = generateScramble({ minLength: 10, maxLength: 10, seed: 42 });
  const scrambled = applyMoves(copyCubies(cubies), scramble.moves);

  const result = solveCube(scrambled);
  assert(result.success, 'Scramble should be solvable');
  assert(result.moves!.length > 0, 'Solution should have moves');
  assert(result.verified, 'Solution should be verified');
});

/* ------------------------------------------------------------------ */
/*  Test 8: Solution verification                                     */
/* ------------------------------------------------------------------ */
test('Solution verification catches incorrect moves', () => {
  const cubies = createSolvedCubeState();
  const scrambled = applyMoves(copyCubies(cubies), notationToMoves('R U'));

  const copy = copyCubies(scrambled);
  const verification = verifySolution(copy, notationToMoves('R'));
  assert(!verification.verified, 'Wrong moves should fail verification');
});

/* ------------------------------------------------------------------ */
/*  Test 9: Solver moves compatible with rotation engine              */
/* ------------------------------------------------------------------ */
test('Solver moves compatible with Stage 2 rotation engine', () => {
  const cubies = createSolvedCubeState();
  const scramble = generateScramble({ minLength: 15, maxLength: 20 });
  const scrambled = applyMoves(copyCubies(cubies), scramble.moves);

  const result = solveCube(scrambled);
  assert(result.success, 'Solver should find solution');

  // Check that all solution moves use valid notation
  const validPattern = /^[UDLRFB][2']?$/;
  for (const moveStr of result.notation!.split(' ')) {
    assert(validPattern.test(moveStr), `Invalid move notation: ${moveStr}`);
  }

  // Verify by applying each move sequentially using the rotation engine
  const copy = copyCubies(scrambled);
  const final = applyMoves(copy, result.moves!);
  assert(isSolved(final), 'Rotation engine should produce solved state');
});

/* ------------------------------------------------------------------ */
/*  Summary                                                           */
/* ------------------------------------------------------------------ */
console.log(`\n${'='.repeat(50)}`);
console.log(`Results: ${testsPassed} passed, ${testsFailed} failed`);
console.log(`${'='.repeat(50)}`);

process.exit(testsFailed > 0 ? 1 : 0);
