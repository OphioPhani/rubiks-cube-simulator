import { Object3D, Quaternion, Vector3 } from 'three';
import {
  applyAllGearVisuals,
  applyGearMove,
  applyGearMoves,
  buildGearNavigationSteps,
  createGearRotationController,
  createSolvedGearState,
  GEAR_CUBE_SPECS,
  GEAR_FACES,
  GEAR_SPACING,
  gearMoveToNotation,
  gearPoses,
  generateGearScramble,
  getGearPieceLayerDot,
  getGearPieceSpec,
  invertGearMove,
  isGearSolved,
  registerGearCoreVisual,
  registerGearPieceVisual,
  syncGearTransforms,
  unregisterGearCoreVisual,
  unregisterGearPieceVisual,
  verifyGearSolution,
  type GearDir,
  type GearMove,
} from './src/lib/gearCube';
import { solveGearCubeState } from './src/lib/solvers';
import {
  CENTER_BODY_POINTS,
  CENTER_CARRIER_RING_POINTS,
  CENTER_TILE_POINTS,
  CORNER_BODY_POINTS,
  CORNER_PINION_HUB_POINTS,
  CORNER_TILE_POINTS,
  EDGE_BODY_POINTS,
  EDGE_PLANETARY_COG_POINTS,
  EDGE_TILE_POINTS,
  getGearContoursForKind,
  getGearStickerBasis,
  INNER_SPUR_PHASE_OFFSET,
  INNER_SPUR_RING_POINTS,
  INNER_SPUR_TEETH,
  polygonSignedArea,
  type Point2D,
} from './src/lib/gearCubeShapes';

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

function runTests(): void {
  test('1. Gear Cube has 26 outer pieces (8 corners, 12 edges, 6 centers), solved initial state, < 2.72 radius', () => {
    assert(GEAR_CUBE_SPECS.length === 26, `Expected 26 pieces, got ${GEAR_CUBE_SPECS.length}`);
    const corners = GEAR_CUBE_SPECS.filter((s) => s.kind === 'corner').length;
    const edges = GEAR_CUBE_SPECS.filter((s) => s.kind === 'edge').length;
    const centers = GEAR_CUBE_SPECS.filter((s) => s.kind === 'center').length;
    assert(corners === 8, `Expected 8 corners, got ${corners}`);
    assert(edges === 12, `Expected 12 edges, got ${edges}`);
    assert(centers === 6, `Expected 6 centers, got ${centers}`);

    const maxRadius = new Vector3(
      GEAR_SPACING + 0.45,
      GEAR_SPACING + 0.45,
      GEAR_SPACING + 0.45
    ).length();
    assert(maxRadius < 2.72, `Max Gear Cube corner radius ${maxRadius.toFixed(4)} must be < 2.72`);

    const solved = createSolvedGearState();
    assert(isGearSolved(solved), 'Initial Gear Cube state must be solved');
  });

  test('2. Geared turn mechanics: active face 180°, belt 90°, edge spin ±60°, inverse & order 12', () => {
    const solved = createSolvedGearState();
    const dirs: GearDir[] = [1, -1];

    for (const face of GEAR_FACES) {
      for (const dir of dirs) {
        const move: GearMove = { face, dir };
        const after1 = applyGearMove(solved, move);
        assert(!isGearSolved(after1), `${gearMoveToNotation(move)} must leave Gear Cube unsolved`);

        // Verify 9 active face pieces, 8 belt pieces, 9 stationary pieces
        let faceCount = 0;
        let beltEdgeTilted = 0;
        let oppUnchanged = 0;
        for (let i = 0; i < solved.length; i++) {
          const layer = getGearPieceLayerDot(face, solved[i].position);
          const spec = getGearPieceSpec(solved[i].id);
          if (layer === 1) {
            faceCount++;
          } else if (layer === -1) {
            oppUnchanged++;
            assert(
              after1[i].position[0] === solved[i].position[0] &&
                after1[i].position[1] === solved[i].position[1] &&
                after1[i].position[2] === solved[i].position[2],
              'Opposite face piece must stay fixed'
            );
          } else if (spec.kind === 'edge') {
            // 60° spin tilts edge sticker normals away from axis-aligned faces
            const q = new Quaternion(...after1[i].quat);
            const n0 = new Vector3(...spec.stickers[0].normal).applyQuaternion(q);
            const maxAxisAlign = Math.max(Math.abs(n0.x), Math.abs(n0.y), Math.abs(n0.z));
            if (maxAxisAlign < 0.95) {
              beltEdgeTilted++;
            }
          }
        }
        assert(faceCount === 9, `Expected 9 active face pieces on ${face}`);
        assert(oppUnchanged === 9, `Expected 9 opposite pieces on ${face}`);
        assert(beltEdgeTilted === 4, `Expected 4 tilted belt edge gears on ${face}, got ${beltEdgeTilted}`);

        // Inverse move restores solved
        const undone = applyGearMove(after1, invertGearMove(move));
        assert(isGearSolved(undone), `${gearMoveToNotation(move)} + inverse must restore solved`);

        // Order-12 identity: 12 turns (12x180°, 12x90°, 12x60°) restores solved
        let cur = solved;
        for (let step = 0; step < 12; step++) {
          cur = applyGearMove(cur, move);
          if (step < 11) {
            // Note at step 5 (6 turns), belt edges rotated 6*60°=360°, belt 540°=180°, face 1080°=0° -> not solved!
            assert(!isGearSolved(cur), `${gearMoveToNotation(move)}^${step + 1} should not yet be solved`);
          }
        }
        assert(isGearSolved(cur), `${gearMoveToNotation(move)}^12 must restore solved`);
      }
    }
  });

  test('3. Seamless zero-snap geared move transitions across all 12 moves', () => {
    const start = applyGearMoves(createSolvedGearState(), [
      { face: 'R', dir: 1 },
      { face: 'U', dir: -1 },
      { face: 'F', dir: 1 },
    ]);

    const prePos = new Vector3();
    const preQuat = new Quaternion();
    const postPos = new Vector3();
    const postQuat = new Quaternion();

    for (const face of GEAR_FACES) {
      for (const dir of [1, -1] as const) {
        const move: GearMove = { face, dir };
        const ctrl = createGearRotationController(move, start, { duration: 0.25 });

        assert(!ctrl.update(0.2499), 'Should not finish before duration');
        const prePoses = new Map(
          Array.from(ctrl.getPoses().entries()).map(([k, v]) => [
            k,
            {
              position: [...v.position] as [number, number, number],
              quaternion: [...v.quaternion] as [number, number, number, number],
            },
          ])
        );

        assert(ctrl.update(0.01), 'Should finish on completion step');
        const result = ctrl.getResult();

        for (const piece of result) {
          const pre = prePoses.get(piece.id)!;
          prePos.set(...pre.position);
          preQuat.set(...pre.quaternion);
          postPos.set(
            piece.position[0] * GEAR_SPACING,
            piece.position[1] * GEAR_SPACING,
            piece.position[2] * GEAR_SPACING
          );
          postQuat.set(...piece.quat);

          const posDist = prePos.distanceTo(postPos);
          assert(
            posDist < 0.02,
            `Gear position snap on ${gearMoveToNotation(move)} ${piece.id}: dist=${posDist}`
          );
          const qDot = Math.abs(preQuat.dot(postQuat));
          assert(
            qDot > 0.9999,
            `Gear quaternion snap on ${gearMoveToNotation(move)} ${piece.id}: dot=${qDot}`
          );
        }
      }
    }
  });

  test('4. Speed 0 pauses mid-turn at exact angle and resumes cleanly', () => {
    const start = createSolvedGearState();
    const ctrl = createGearRotationController({ face: 'F', dir: 1 }, start);
    ctrl.update(0.1, { speed: 1 });
    const pausedProg = ctrl.progress;
    const pausedAngle = ctrl.currentAngle;
    assert(pausedProg > 0.05 && pausedProg < 0.95, 'Should be mid-rotation');

    for (let i = 0; i < 15; i++) {
      assert(!ctrl.update(0.05, { speed: 0 }), 'Must remain paused at speed 0');
    }
    assertApprox(ctrl.progress, pausedProg, 1e-12, 'Progress frozen at 0');
    assertApprox(ctrl.currentAngle, pausedAngle, 1e-12, 'Angle frozen at 0');

    let frames = 0;
    while (!ctrl.isDone && frames < 200) {
      ctrl.update(0.02, { speed: 3 });
      frames++;
    }
    assert(ctrl.isDone, 'Must complete after resuming above 0');
  });

  test('5. Scramble, solve simplification, verification, and Move History navigation', () => {
    const solved = createSolvedGearState();
    for (let cycle = 0; cycle < 3; cycle++) {
      const scramble = generateGearScramble({ minLength: 14, maxLength: 18 });
      const scrambled = applyGearMoves(solved, scramble.moves);
      assert(!isGearSolved(scrambled), 'Scrambled Gear Cube must not be solved');

      const result = solveGearCubeState(scrambled);
      assert(result.verified, 'State solver must verify solution');
      const solution = result.moves;
      assert(solution.length > 0, 'Solution must be non-empty');
      assert(verifyGearSolution(scrambled, solution), 'Solution must verify back to solved');

      const mid = Math.floor(solution.length / 2);
      let state = scrambled;
      for (const step of buildGearNavigationSteps(solution, 0, mid)) {
        state = applyGearMove(state, step.move);
      }
      for (const step of buildGearNavigationSteps(solution, mid, 0)) {
        state = applyGearMove(state, step.move);
      }
      for (const step of buildGearNavigationSteps(solution, 0, solution.length)) {
        state = applyGearMove(state, step.move);
      }
      assert(isGearSolved(state), 'Round-trip navigation must end solved');
    }
  });

  test('Sculpted gear contours are CCW, non-self-intersecting, and right-handed on all 6 faces', () => {
    const segmentsIntersect = (
      a1: Point2D,
      a2: Point2D,
      b1: Point2D,
      b2: Point2D
    ): boolean => {
      const ccw = (p1: Point2D, p2: Point2D, p3: Point2D) =>
        (p3[1] - p1[1]) * (p2[0] - p1[0]) - (p2[1] - p1[1]) * (p3[0] - p1[0]);
      const d1 = ccw(a1, a2, b1);
      const d2 = ccw(a1, a2, b2);
      const d3 = ccw(b1, b2, a1);
      const d4 = ccw(b1, b2, a2);
      return d1 * d2 < -1e-9 && d3 * d4 < -1e-9;
    };

    const contours = [
      CENTER_BODY_POINTS,
      CENTER_TILE_POINTS,
      EDGE_BODY_POINTS,
      EDGE_TILE_POINTS,
      CORNER_BODY_POINTS,
      CORNER_TILE_POINTS,
    ];

    for (const pts of contours) {
      assert(pts.length >= 16, 'Contour must be smoothly sampled');
      assert(polygonSignedArea(pts) > 0.1, 'Contour must have positive CCW area');
      const n = pts.length;
      for (let i = 0; i < n; i++) {
        const a1 = pts[i];
        const a2 = pts[(i + 1) % n];
        for (let j = i + 2; j < n; j++) {
          if (i === 0 && j === n - 1) continue;
          const b1 = pts[j];
          const b2 = pts[(j + 1) % n];
          assert(
            !segmentsIntersect(a1, a2, b1, b2),
            `Contour segments ${i} and ${j} must not self-intersect`
          );
        }
      }
    }

    for (const face of GEAR_FACES) {
      const faceTiles = GEAR_CUBE_SPECS.flatMap((spec) =>
        spec.stickers
          .filter((s) => s.face === face)
          .map((s) => ({ spec, sticker: s }))
      );
      assert(faceTiles.length === 9, `Face ${face} must have 9 tiles`);

      const seenCenters: string[] = [];
      for (const { spec, sticker } of faceTiles) {
        const basis = getGearStickerBasis(spec.kind, spec.homePosition, sticker.normal);
        assert(Math.abs(basis.right.length() - 1) < 1e-6, 'right must be unit length');
        assert(Math.abs(basis.up.length() - 1) < 1e-6, 'up must be unit length');
        assert(Math.abs(basis.right.dot(basis.up)) < 1e-6, 'right and up orthogonal');
        assert(
          basis.right.clone().cross(basis.up).distanceTo(basis.normal) < 1e-6,
          'basis must be right-handed (right x up = normal)'
        );

        if (spec.kind === 'edge') {
          const pieceOrigin = new Vector3(
            spec.homePosition[0],
            spec.homePosition[1],
            spec.homePosition[2]
          );
          const toCenter = basis.normal
            .clone()
            .multiplyScalar(pieceOrigin.dot(basis.normal))
            .sub(pieceOrigin)
            .normalize();
          assert(
            basis.up.distanceTo(toCenter) < 1e-6,
            `Edge ${spec.id} on ${face} must point inward toward face center`
          );
        }

        const key = `${spec.homePosition[0]},${spec.homePosition[1]},${spec.homePosition[2]}`;
        assert(!seenCenters.includes(key), 'Distinct tile positions per face');
        seenCenters.push(key);
      }
    }
  });

  test('Center alignment under scrambles, visual Object3D binding sync, and contour clearance', () => {
    // 1. Tile contour bounding clearances (no overlap across solved face seams)
    const centerMaxR = Math.max(
      ...CENTER_BODY_POINTS.map(([x, y]) => Math.hypot(x, y))
    );
    assert(centerMaxR <= 0.52, `Center body radius ${centerMaxR} must be <= 0.52`);

    const centerTileMaxAbsX = Math.max(...CENTER_TILE_POINTS.map(([x]) => Math.abs(x)));
    const centerTileMaxAbsY = Math.max(...CENTER_TILE_POINTS.map(([, y]) => Math.abs(y)));
    assert(
      centerTileMaxAbsX <= 0.32 && centerTileMaxAbsY <= 0.32,
      `Center tile (${centerTileMaxAbsX}, ${centerTileMaxAbsY}) must stay compact square <= 0.32`
    );

    const pointInPolygon = (pt: Point2D, poly: readonly Point2D[]): boolean => {
      let inside = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, yi] = poly[i];
        const [xj, yj] = poly[j];
        const intersects =
          yi > pt[1] !== yj > pt[1] &&
          pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi;
        if (intersects) inside = !inside;
      }
      return inside;
    };

    for (const pt of EDGE_TILE_POINTS) {
      assert(
        pointInPolygon(pt, EDGE_BODY_POINTS),
        `EDGE_TILE_POINTS vertex (${pt[0].toFixed(3)}, ${pt[1].toFixed(3)}) must lie strictly inside EDGE_BODY_POINTS`
      );
    }

    const edgeMaxAbsX = Math.max(...EDGE_BODY_POINTS.map(([x]) => Math.abs(x)));
    const edgeMaxY = Math.max(...EDGE_BODY_POINTS.map(([, y]) => y));
    assert(edgeMaxAbsX <= 0.55, `Edge body max |x| ${edgeMaxAbsX} must be <= 0.55`);
    assert(edgeMaxY <= 0.5, `Edge body max y ${edgeMaxY} must be <= 0.50`);

    const cornerMaxX = Math.max(...CORNER_BODY_POINTS.map(([x]) => x));
    const cornerMaxY = Math.max(...CORNER_BODY_POINTS.map(([, y]) => y));
    assert(
      Math.max(cornerMaxX, cornerMaxY) <= 0.55,
      `Corner body max extent ${Math.max(cornerMaxX, cornerMaxY)} must be <= 0.55`
    );

    // 2. Across random scrambles, every center sits cleanly at its face center and
    // syncGearTransforms / registerGearPieceVisual sync scrambled poses (never homePosition).
    const dummyGroups = new Map<string, Object3D>();
    for (const spec of GEAR_CUBE_SPECS) {
      const obj = new Object3D();
      dummyGroups.set(spec.id, obj);
      registerGearPieceVisual(spec.id, obj);
    }

    try {
      const q = new Quaternion();
      const rotNormal = new Vector3();
      for (let trial = 0; trial < 8; trial++) {
        const scramble = generateGearScramble({ minLength: 14, maxLength: 18 });
        const scrambled = applyGearMoves(createSolvedGearState(), scramble.moves);
        syncGearTransforms(scrambled);

        const seenCenterSlots = new Set<string>();
        for (const piece of scrambled) {
          const spec = getGearPieceSpec(piece.id);
          const obj = dummyGroups.get(piece.id);
          assert(obj !== undefined, 'Registered Object3D must exist');
          assert(
            Math.abs(obj.position.x - piece.position[0] * GEAR_SPACING) < 1e-6 &&
              Math.abs(obj.position.y - piece.position[1] * GEAR_SPACING) < 1e-6 &&
              Math.abs(obj.position.z - piece.position[2] * GEAR_SPACING) < 1e-6,
            `Object3D for ${piece.id} must reflect scrambled position, not homePosition`
          );

          if (spec.kind === 'center') {
            const absSum =
              Math.abs(piece.position[0]) +
              Math.abs(piece.position[1]) +
              Math.abs(piece.position[2]);
            assert(absSum === 1, `Center ${piece.id} must remain on a face center`);
            seenCenterSlots.add(piece.position.join(','));

            q.set(piece.quat[0], piece.quat[1], piece.quat[2], piece.quat[3]);
            rotNormal
              .set(
                spec.stickers[0].normal[0],
                spec.stickers[0].normal[1],
                spec.stickers[0].normal[2]
              )
              .applyQuaternion(q);
            const gridDir = new Vector3(
              piece.position[0],
              piece.position[1],
              piece.position[2]
            );
            assert(
              rotNormal.dot(gridDir) > 0.999,
              `Center ${piece.id} rotated normal must match its face center slot`
            );
          }
        }
        assert(seenCenterSlots.size === 6, 'All 6 face centers must stay distinct');
      }
    } finally {
      for (const [id, obj] of dummyGroups) {
        unregisterGearPieceVisual(id, obj);
      }
      syncGearTransforms(createSolvedGearState());
    }
  });

  test('Internal mechanical sub-assembly contours are CCW, non-self-intersecting, and within clearance', () => {
    const segmentsIntersect = (
      a1: Point2D,
      a2: Point2D,
      b1: Point2D,
      b2: Point2D
    ): boolean => {
      const ccw = (p1: Point2D, p2: Point2D, p3: Point2D) =>
        (p3[1] - p1[1]) * (p2[0] - p1[0]) - (p2[1] - p1[1]) * (p3[0] - p1[0]);
      const d1 = ccw(a1, a2, b1);
      const d2 = ccw(a1, a2, b2);
      const d3 = ccw(b1, b2, a1);
      const d4 = ccw(b1, b2, a2);
      return d1 * d2 < -1e-9 && d3 * d4 < -1e-9;
    };

    const specs: Array<{ name: string; pts: readonly Point2D[]; maxRadius: number }> = [
      { name: 'INNER_SPUR_RING_POINTS', pts: INNER_SPUR_RING_POINTS, maxRadius: 0.62 },
      { name: 'CENTER_CARRIER_RING_POINTS', pts: CENTER_CARRIER_RING_POINTS, maxRadius: 0.48 },
      { name: 'EDGE_PLANETARY_COG_POINTS', pts: EDGE_PLANETARY_COG_POINTS, maxRadius: 0.44 },
      { name: 'CORNER_PINION_HUB_POINTS', pts: CORNER_PINION_HUB_POINTS, maxRadius: 0.12 },
    ];

    for (const { name, pts, maxRadius } of specs) {
      assert(pts.length >= 10, `${name} must have at least 10 vertices`);
      assert(polygonSignedArea(pts) > 0.01, `${name} must have positive CCW area`);
      const actualMaxR = Math.max(...pts.map(([x, y]) => Math.hypot(x, y)));
      assert(
        actualMaxR <= maxRadius,
        `${name} max radius ${actualMaxR.toFixed(4)} must be <= ${maxRadius}`
      );
      const n = pts.length;
      for (let i = 0; i < n; i++) {
        const a1 = pts[i];
        const a2 = pts[(i + 1) % n];
        for (let j = i + 2; j < n; j++) {
          if (i === 0 && j === n - 1) continue;
          const b1 = pts[j];
          const b2 = pts[(j + 1) % n];
          assert(
            !segmentsIntersect(a1, a2, b1, b2),
            `${name} segments ${i} and ${j} must not self-intersect`
          );
        }
      }
    }
  });

  test('9. All 6 centers and central spider core rotate ±45° mid-turn / ±90° end-of-turn across all 12 moves', () => {
    const faceAxes: Record<(typeof GEAR_FACES)[number], [number, number, number]> = {
      R: [1, 0, 0],
      L: [-1, 0, 0],
      U: [0, 1, 0],
      D: [0, -1, 0],
      F: [0, 0, 1],
      B: [0, 0, -1],
    };

    const coreObj = new Object3D();
    registerGearCoreVisual(coreObj);

    try {
      const solved = createSolvedGearState();
      const identity = new Quaternion();
      const expectedMidCore = new Quaternion();
      const expectedEndCore = new Quaternion();
      const axisVec = new Vector3();
      const radialVec = new Vector3();
      const spinQ = new Quaternion();
      const expectedMidEdge = new Quaternion();

      for (const face of GEAR_FACES) {
        for (const dir of [1, -1] as const) {
          const move: GearMove = { face, dir };
          const axisArr = faceAxes[face];
          axisVec.set(axisArr[0], axisArr[1], axisArr[2]);
          const targetBeltAngle = dir * (-Math.PI / 2);
          expectedMidCore.setFromAxisAngle(axisVec, targetBeltAngle * 0.5);
          expectedEndCore.setFromAxisAngle(axisVec, targetBeltAngle);

          const controller = createGearRotationController(move, solved, { duration: 1 });
          const doneMid = controller.update(0.5);
          assert(!doneMid, `${gearMoveToNotation(move)} must not be done at progress=0.5`);

          const midPoses = controller.getPoses();
          for (const [id, pose] of midPoses) {
            gearPoses.set(id, pose);
          }
          applyAllGearVisuals();

          // Central spider core must match mid-turn 45° core rotation
          assertApprox(
            coreObj.quaternion.angleTo(expectedMidCore),
            0,
            1e-4,
            `Spider core mid-turn quat mismatch on ${gearMoveToNotation(move)}`
          );

          let centerCount = 0;
          let activeCornerEdgeCount = 0;
          let beltEdgeCount = 0;
          let oppCornerEdgeCount = 0;

          for (const piece of solved) {
            const spec = getGearPieceSpec(piece.id);
            const layer = getGearPieceLayerDot(face, piece.position);
            const pose = midPoses.get(piece.id);
            assert(pose !== undefined, `Missing mid-turn pose for ${piece.id}`);
            const q = new Quaternion(...pose.quaternion);

            if (spec.kind === 'center') {
              centerCount++;
              assertApprox(
                q.angleTo(identity),
                Math.PI / 4,
                1e-4,
                `Center ${piece.id} (layer=${layer}) must rotate 45° mid-turn on ${gearMoveToNotation(move)}`
              );
              assertApprox(
                q.angleTo(expectedMidCore),
                0,
                1e-4,
                `All 6 centers must share exact core quat mid-turn on ${gearMoveToNotation(move)}`
              );
            } else if (layer === 1) {
              activeCornerEdgeCount++;
              assertApprox(
                q.angleTo(identity),
                Math.PI / 2,
                1e-4,
                `Active-face ${spec.kind} ${piece.id} must rotate 90° mid-turn`
              );
            } else if (layer === 0) {
              beltEdgeCount++;
              radialVec.set(...piece.position).normalize();
              spinQ.setFromAxisAngle(radialVec, dir * (Math.PI / 6));
              expectedMidEdge.copy(expectedMidCore).multiply(spinQ);
              assertApprox(
                q.angleTo(expectedMidEdge),
                0,
                1e-4,
                `Belt edge ${piece.id} must combine 45° orbit and 30° spin mid-turn`
              );
            } else {
              oppCornerEdgeCount++;
              assertApprox(
                q.angleTo(identity),
                0,
                1e-4,
                `Opposite-face ${spec.kind} ${piece.id} must remain stationary`
              );
            }
          }

          assert(centerCount === 6, `Expected 6 centers, got ${centerCount}`);
          assert(activeCornerEdgeCount === 8, `Expected 8 active corners+edges`);
          assert(beltEdgeCount === 4, `Expected 4 belt edges`);
          assert(oppCornerEdgeCount === 8, `Expected 8 opposite corners+edges`);

          // Finish turn and check completed 90° core alignment
          const doneEnd = controller.update(0.5);
          assert(doneEnd, `${gearMoveToNotation(move)} must complete at progress=1.0`);
          syncGearTransforms(controller.getResult());

          assertApprox(
            coreObj.quaternion.angleTo(expectedEndCore),
            0,
            1e-4,
            `Spider core end quat mismatch on ${gearMoveToNotation(move)}`
          );
          for (const piece of controller.getResult()) {
            const spec = getGearPieceSpec(piece.id);
            if (spec.kind === 'center') {
              const endQ = new Quaternion(...piece.quat);
              assertApprox(
                endQ.angleTo(expectedEndCore),
                0,
                1e-4,
                `Center ${piece.id} must match 90° core quat at completion`
              );
            }
          }
        }
      }
    } finally {
      unregisterGearCoreVisual(coreObj);
      syncGearTransforms(createSolvedGearState());
    }
  });

  test('10. True 2:1 / 3:1 gear-tooth phase lock at 0°/45°/90°/135°/180° and zero solved face body overlap', () => {
    const faceAxes: Record<(typeof GEAR_FACES)[number], [number, number, number]> = {
      R: [1, 0, 0],
      L: [-1, 0, 0],
      U: [0, 1, 0],
      D: [0, -1, 0],
      F: [0, 0, 1],
      B: [0, 0, -1],
    };

    const findProgressForEased = (target: number): number => {
      let lo = 0;
      let hi = 1;
      for (let i = 0; i < 40; i++) {
        const mid = (lo + hi) * 0.5;
        const e = mid * mid * (3 - 2 * mid);
        if (e < target) lo = mid;
        else hi = mid;
      }
      return (lo + hi) * 0.5;
    };

    const segmentsIntersect = (
      a1: Point2D,
      a2: Point2D,
      b1: Point2D,
      b2: Point2D
    ): boolean => {
      const ccw = (p1: Point2D, p2: Point2D, p3: Point2D) =>
        (p3[1] - p1[1]) * (p2[0] - p1[0]) - (p2[1] - p1[1]) * (p3[0] - p1[0]);
      const d1 = ccw(a1, a2, b1);
      const d2 = ccw(a1, a2, b2);
      const d3 = ccw(b1, b2, a1);
      const d4 = ccw(b1, b2, a2);
      return d1 * d2 < -1e-9 && d3 * d4 < -1e-9;
    };

    const pointInPoly = (pt: Point2D, poly: readonly Point2D[]): boolean => {
      let inside = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, yi] = poly[i];
        const [xj, yj] = poly[j];
        const intersects =
          yi > pt[1] !== yj > pt[1] &&
          pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi;
        if (intersects) inside = !inside;
      }
      return inside;
    };

    // 1. Verify zero polygon overlap between any two pieces on each solved face
    for (const face of GEAR_FACES) {
      const nArr = faceAxes[face];
      const faceCenterSpec = GEAR_CUBE_SPECS.find(
        (s) => s.kind === 'center' && s.stickers[0].face === face
      )!;
      const frameBasis = getGearStickerBasis(
        'center',
        faceCenterSpec.homePosition,
        nArr
      );

      const facePolys: Array<{ id: string; pts: Point2D[] }> = [];
      for (const spec of GEAR_CUBE_SPECS) {
        const sticker = spec.stickers.find((s) => s.face === face);
        if (!sticker) continue;
        const basis = getGearStickerBasis(spec.kind, spec.homePosition, sticker.normal);
        const contours = getGearContoursForKind(spec.kind);
        const origin = new Vector3(
          spec.homePosition[0] * GEAR_SPACING,
          spec.homePosition[1] * GEAR_SPACING,
          spec.homePosition[2] * GEAR_SPACING
        );
        const worldPts: Point2D[] = contours.body.map(([lx, ly]) => {
          const p = origin
            .clone()
            .addScaledVector(basis.right, lx)
            .addScaledVector(basis.up, ly);
          return [p.dot(frameBasis.right), p.dot(frameBasis.up)];
        });
        facePolys.push({ id: spec.id, pts: worldPts });
      }

      assert(facePolys.length === 9, `Expected 9 pieces on face ${face}`);
      for (let a = 0; a < facePolys.length; a++) {
        for (let b = a + 1; b < facePolys.length; b++) {
          const polyA = facePolys[a];
          const polyB = facePolys[b];
          for (let i = 0; i < polyA.pts.length; i++) {
            const a1 = polyA.pts[i];
            const a2 = polyA.pts[(i + 1) % polyA.pts.length];
            assert(
              !pointInPoly(a1, polyB.pts),
              `Solved face ${face}: vertex of ${polyA.id} (${a1[0].toFixed(3)},${a1[1].toFixed(3)}) overlaps ${polyB.id}`
            );
            for (let j = 0; j < polyB.pts.length; j++) {
              const b1 = polyB.pts[j];
              const b2 = polyB.pts[(j + 1) % polyB.pts.length];
              assert(
                !segmentsIntersect(a1, a2, b1, b2),
                `Solved face ${face}: contour ${polyA.id} intersects ${polyB.id}`
              );
            }
          }
          for (const bPt of polyB.pts) {
            assert(
              !pointInPoly(bPt, polyA.pts),
              `Solved face ${face}: vertex of ${polyB.id} overlaps ${polyA.id}`
            );
          }
        }
      }
    }

    // 2. Verify 0°, 45°, 90°, 135°, 180° checkpoints across all 12 moves
    const checkpoints = [0, 0.25, 0.5, 0.75, 1];
    const progressValues = checkpoints.map(findProgressForEased);
    const toothPitch = (Math.PI * 2) / INNER_SPUR_TEETH;

    const solved = createSolvedGearState();
    const identity = new Quaternion();
    const axisVec = new Vector3();
    const expectedCore = new Quaternion();
    const expectedFace = new Quaternion();
    const radialVec = new Vector3();
    const spinQ = new Quaternion();
    const expectedEdge = new Quaternion();

    for (const face of GEAR_FACES) {
      for (const dir of [1, -1] as const) {
        const move: GearMove = { face, dir };
        axisVec.set(...faceAxes[face]);
        const controller = createGearRotationController(move, solved, { duration: 1 });
        let prevProgress = 0;

        for (let idx = 0; idx < checkpoints.length; idx++) {
          const e = checkpoints[idx];
          const pVal = progressValues[idx];
          const dt = pVal - prevProgress;
          if (dt > 0) {
            controller.update(dt);
          }
          prevProgress = pVal;

          const poses = controller.getPoses();
          const faceAngle = dir * -Math.PI * e;
          const coreAngle = dir * (-Math.PI / 2) * e;
          const edgeSpinAngle = dir * (Math.PI / 3) * e;

          expectedFace.setFromAxisAngle(axisVec, faceAngle);
          expectedCore.setFromAxisAngle(axisVec, coreAngle);

          // Inner 16-tooth spur gear advances by an exact integer number of teeth at each 45° step
          const teethAdvanced = Math.abs(coreAngle) / toothPitch;
          assertApprox(
            teethAdvanced,
            Math.round(teethAdvanced),
            1e-4,
            `16-tooth spur ring must shift an integer number of teeth at eased=${e}`
          );
          assertApprox(INNER_SPUR_PHASE_OFFSET, Math.PI / 16, 1e-9, 'Half-tooth phase offset locked');

          for (const piece of solved) {
            const spec = getGearPieceSpec(piece.id);
            const layer = getGearPieceLayerDot(face, piece.position);
            const pose = poses.get(piece.id);
            assert(pose !== undefined, `Missing pose for ${piece.id}`);
            const q = new Quaternion(...pose.quaternion);

            if (spec.kind === 'center') {
              assertApprox(q.angleTo(expectedCore), 0, 2e-4, `Center 2:1 mismatch at e=${e}`);
            } else if (layer === 1) {
              assertApprox(q.angleTo(expectedFace), 0, 2e-4, `Face piece mismatch at e=${e}`);
            } else if (layer === 0) {
              radialVec.set(...piece.position).normalize();
              spinQ.setFromAxisAngle(radialVec, edgeSpinAngle);
              expectedEdge.copy(expectedCore).multiply(spinQ);
              assertApprox(q.angleTo(expectedEdge), 0, 2e-4, `Belt edge 3:1 spin mismatch at e=${e}`);
            } else {
              assertApprox(q.angleTo(identity), 0, 2e-4, `Opposite piece drifted at e=${e}`);
            }
          }
        }
      }
    }
  });

  console.log(`\n${'='.repeat(50)}`);
  console.log(`Gear Cube Results: ${passed} passed, ${failed} failed`);
  console.log(`${'='.repeat(50)}`);
  process.exit(failed > 0 ? 1 : 0);
}

runTests();
