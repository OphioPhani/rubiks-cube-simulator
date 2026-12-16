import { Box3, Quaternion, Vector3 } from 'three';
import {
  applyMoves,
  createSolvedCubeState,
  isSolved,
  type CubieState,
  type Face,
  type Move,
} from './src/lib/cubeState';
import {
  computeMirrorCubieWorldPose,
  getMirrorCubieSpec,
  MIRROR_GAP,
  MIRROR_TILE_OFFSET_EXTRA,
  MIRROR_TILE_THICKNESS,
} from './src/lib/mirrorCube';
import { createRotationController } from './src/lib/rotationEngine';
import { generateScramble } from './src/lib/scrambleGenerator';
import { solveCube } from './src/lib/solver/cubeSolver';
import { notationToMoves } from './src/lib/solver/cubieModel';

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`  PASS: ${name}`);
    passed++;
  } catch (err) {
    console.log(
      `  FAIL: ${name} - ${err instanceof Error ? err.message : String(err)}`
    );
    failed++;
  }
}

function assert(cond: boolean, msg: string): void {
  if (!cond) throw new Error(msg);
}

function assertApprox(actual: number, expected: number, eps: number, msg: string): void {
  if (Math.abs(actual - expected) > eps) {
    throw new Error(`${msg}: expected ${expected}, got ${actual}`);
  }
}

function getCubieWorldAABB(
  cubie: CubieState,
  turnRot: readonly [number, number, number] = [0, 0, 0]
): Box3 {
  const spec = getMirrorCubieSpec(cubie.id);
  const pos = new Vector3();
  const quat = new Quaternion();
  computeMirrorCubieWorldPose(cubie.id, cubie.stickers, turnRot, pos, quat);

  const hx = spec.bodySize[0] / 2;
  const hy = spec.bodySize[1] / 2;
  const hz = spec.bodySize[2] / 2;

  const box = new Box3();
  const corner = new Vector3();
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        corner.set(sx * hx, sy * hy, sz * hz).applyQuaternion(quat).add(pos);
        box.expandByPoint(corner);
      }
    }
  }
  return box;
}

function assertAllCubiesSeparated(cubies: CubieState[], label: string): void {
  const boxes = cubies.map((c) => ({ id: c.id, box: getCubieWorldAABB(c) }));
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i].box;
      const b = boxes[j].box;
      const overlapX = Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x);
      const overlapY = Math.min(a.max.y, b.max.y) - Math.max(a.min.y, b.min.y);
      const overlapZ = Math.min(a.max.z, b.max.z) - Math.max(a.min.z, b.min.z);
      if (overlapX > 1e-4 && overlapY > 1e-4 && overlapZ > 1e-4) {
        throw new Error(
          `${label}: cubies ${boxes[i].id} and ${boxes[j].id} overlap (${overlapX.toFixed(4)}, ${overlapY.toFixed(4)}, ${overlapZ.toFixed(4)})`
        );
      }
    }
  }
}

function getSolvedBounds(cubies: CubieState[]): {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
} {
  const total = new Box3();
  for (const c of cubies) {
    total.union(getCubieWorldAABB(c));
  }
  return {
    minX: total.min.x,
    maxX: total.max.x,
    minY: total.min.y,
    maxY: total.max.y,
    minZ: total.min.z,
    maxZ: total.max.z,
  };
}

function runTests(): void {
  test('1. Solved Mirror Cube forms a flush 3D cube with asymmetric piece dimensions', () => {
    const solved = createSolvedCubeState();
    const bounds = getSolvedBounds(solved);
    const width = bounds.maxX - bounds.minX;
    const height = bounds.maxY - bounds.minY;
    const depth = bounds.maxZ - bounds.minZ;
    const expectedSpan = 2.46 - MIRROR_GAP;

    assertApprox(width, expectedSpan, 1e-6, 'Solved width');
    assertApprox(height, expectedSpan, 1e-6, 'Solved height');
    assertApprox(depth, expectedSpan, 1e-6, 'Solved depth');

    // All 9 cubies on each face share the exact same outer plane coordinate
    for (const c of solved) {
      const box = getCubieWorldAABB(c);
      if (c.position[0] === 1) assertApprox(box.max.x, bounds.maxX, 1e-6, `${c.id} R plane`);
      if (c.position[0] === -1) assertApprox(box.min.x, bounds.minX, 1e-6, `${c.id} L plane`);
      if (c.position[1] === 1) assertApprox(box.max.y, bounds.maxY, 1e-6, `${c.id} U plane`);
      if (c.position[1] === -1) assertApprox(box.min.y, bounds.minY, 1e-6, `${c.id} D plane`);
      if (c.position[2] === 1) assertApprox(box.max.z, bounds.maxZ, 1e-6, `${c.id} F plane`);
      if (c.position[2] === -1) assertApprox(box.min.z, bounds.minZ, 1e-6, `${c.id} B plane`);
    }

    // Verify pieces actually have varied asymmetric slice dimensions
    const distinctSizes = new Set(
      solved.map((c) => getMirrorCubieSpec(c.id).bodySize.map((v) => v.toFixed(3)).join('x'))
    );
    assert(distinctSizes.size === 27, `Expected 27 distinct cubie proportions, got ${distinctSizes.size}`);
  });

  test('2. Pairwise cubie separation & AxisRings3D clearance (< 2.72)', () => {
    const solved = createSolvedCubeState();
    assertAllCubiesSeparated(solved, 'Solved');

    // Check max radius including outer gold faceplate protrusion
    const plateExtra = MIRROR_TILE_OFFSET_EXTRA + MIRROR_TILE_THICKNESS / 2;
    let maxRadius = 0;
    const pos = new Vector3();
    const quat = new Quaternion();
    const corner = new Vector3();
    for (const c of solved) {
      const spec = getMirrorCubieSpec(c.id);
      computeMirrorCubieWorldPose(c.id, c.stickers, [0, 0, 0], pos, quat);
      const hx = spec.bodySize[0] / 2 + plateExtra;
      const hy = spec.bodySize[1] / 2 + plateExtra;
      const hz = spec.bodySize[2] / 2 + plateExtra;
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          for (const sz of [-1, 1]) {
            corner.set(sx * hx, sy * hy, sz * hz).applyQuaternion(quat).add(pos);
            maxRadius = Math.max(maxRadius, corner.length());
          }
        }
      }
    }
    assert(
      maxRadius < 2.72,
      `Max Mirror Cube corner radius ${maxRadius.toFixed(4)} must remain inside AxisRings3D (2.72)`
    );
  });

  test('3. Scrambling causes shape-shifting irregularity with zero cubie overlap', () => {
    const solved = createSolvedCubeState();
    const scrambled = applyMoves(solved, notationToMoves("R U F' L2 D' B"));
    assertAllCubiesSeparated(scrambled, 'Scrambled');

    const bounds = getSolvedBounds(scrambled);
    const width = bounds.maxX - bounds.minX;
    const height = bounds.maxY - bounds.minY;
    const depth = bounds.maxZ - bounds.minZ;
    assert(
      Math.max(width, height, depth) - Math.min(width, height, depth) > 0.15,
      `Expected non-cubic bounding box when scrambled, got ${width.toFixed(3)} x ${height.toFixed(3)} x ${depth.toFixed(3)}`
    );

    const uMaxYs = scrambled
      .filter((c) => c.position[1] === 1)
      .map((c) => getCubieWorldAABB(c).max.y);
    const minTop = Math.min(...uMaxYs);
    const maxTop = Math.max(...uMaxYs);
    assert(
      maxTop - minTop > 0.25,
      `Expected stepped protrusions on scrambled U face, got diff ${(maxTop - minTop).toFixed(4)}`
    );
  });

  test('4. Seamless atomic Mirror Cube pose transition across all 18 basic moves', () => {
    const faces: Face[] = ['U', 'D', 'F', 'B', 'R', 'L'];
    const turns: Array<1 | 2 | 3> = [1, 2, 3];
    const startCubies = applyMoves(
      createSolvedCubeState(),
      notationToMoves("R U' F2 D L' B")
    );

    const prePos = new Vector3();
    const preQuat = new Quaternion();
    const postPos = new Vector3();
    const postQuat = new Quaternion();

    for (const face of faces) {
      for (const turn of turns) {
        const move: Move = { face, turn };
        const controller = createRotationController(move, startCubies, {
          duration: 0.2,
        });

        const earlyDone = controller.update(0.1999);
        assert(!earlyDone, 'Expected move not to finish early');
        const preTransforms = new Map(
          Array.from(controller.getTransforms().entries()).map(([k, v]) => [
            k,
            {
              position: [...v.position] as [number, number, number],
              rotation: [...v.rotation] as [number, number, number],
            },
          ])
        );

        const finished = controller.update(0.01);
        assert(finished, 'Expected move to finish');
        const result = controller.getResult();

        for (let i = 0; i < startCubies.length; i++) {
          const preCubie = startCubies[i];
          const postCubie = result[i];
          const preT = preTransforms.get(preCubie.id)!;

          computeMirrorCubieWorldPose(
            preCubie.id,
            preCubie.stickers,
            preT.rotation,
            prePos,
            preQuat
          );
          computeMirrorCubieWorldPose(
            postCubie.id,
            postCubie.stickers,
            [0, 0, 0],
            postPos,
            postQuat
          );

          const posDist = prePos.distanceTo(postPos);
          assert(
            posDist < 0.015,
            `Mirror position snap on ${face}${turn} cubie ${preCubie.id}: dist=${posDist}`
          );

          if (postCubie.stickers.length >= 2) {
            const quatDot = Math.abs(preQuat.dot(postQuat));
            assert(
              quatDot > 0.9999,
              `Mirror orientation snap on ${face}${turn} cubie ${preCubie.id}: dot=${quatDot}`
            );
          } else {
            const preBox = getCubieWorldAABB(preCubie, preT.rotation);
            const postBox = getCubieWorldAABB(postCubie, [0, 0, 0]);
            const maxCornerDelta = Math.max(
              preBox.min.distanceTo(postBox.min),
              preBox.max.distanceTo(postBox.max)
            );
            assert(
              maxCornerDelta < 0.015,
              `Mirror center symmetry snap on ${face}${turn} cubie ${preCubie.id}: delta=${maxCornerDelta}`
            );
          }
        }
      }
    }
  });

  test('5. Full Kociemba scramble -> solve restores flush Mirror Cube', () => {
    const solved = createSolvedCubeState();
    const solvedBounds = getSolvedBounds(solved);
    const scramble = generateScramble({ minLength: 20, maxLength: 22 });
    const scrambled = applyMoves(solved, scramble.moves);
    assertAllCubiesSeparated(scrambled, 'Kociemba scramble');

    const solveRes = solveCube(scrambled);
    assert(solveRes.success && Boolean(solveRes.moves), 'Kociemba solve must succeed');

    let cur = scrambled;
    for (const mv of solveRes.moves!) {
      const ctrl = createRotationController(mv, cur, { duration: 0.1 });
      while (!ctrl.isDone) {
        ctrl.update(0.05);
      }
      cur = ctrl.getResult();
    }

    assert(isSolved(cur), 'Mirror Cube logical state must be solved');
    const restoredBounds = getSolvedBounds(cur);
    assertApprox(restoredBounds.minX, solvedBounds.minX, 1e-6, 'Restored minX');
    assertApprox(restoredBounds.maxX, solvedBounds.maxX, 1e-6, 'Restored maxX');
    assertApprox(restoredBounds.minY, solvedBounds.minY, 1e-6, 'Restored minY');
    assertApprox(restoredBounds.maxY, solvedBounds.maxY, 1e-6, 'Restored maxY');
    assertApprox(restoredBounds.minZ, solvedBounds.minZ, 1e-6, 'Restored minZ');
    assertApprox(restoredBounds.maxZ, solvedBounds.maxZ, 1e-6, 'Restored maxZ');
  });

  console.log(`\n${'='.repeat(50)}`);
  console.log(`Mirror Cube Results: ${passed} passed, ${failed} failed`);
  console.log(`${'='.repeat(50)}`);
  process.exit(failed > 0 ? 1 : 0);
}

runTests();
