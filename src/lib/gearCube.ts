import { Object3D, Quaternion, Vector3 } from 'three';
import { FACE_NORMALS, FACE_ROTATIONS } from './cube';
import { ANIMATION_CONFIG } from './rotationEngine';
import { getSpeedTiming, isPausedSpeed } from './speedControl';

export type GearFace = 'R' | 'L' | 'U' | 'D' | 'F' | 'B';
export type GearDir = 1 | -1;
export type GearPieceKind = 'corner' | 'edge' | 'center';

export interface GearMove {
  face: GearFace;
  dir: GearDir;
}

export interface GearStickerSpec {
  face: GearFace;
  color: string;
  normal: [number, number, number];
  rotation: [number, number, number];
}

export interface GearPieceSpec {
  id: string;
  kind: GearPieceKind;
  homePosition: [number, number, number];
  stickers: GearStickerSpec[];
}

export interface GearPieceState {
  id: string;
  position: [number, number, number];
  quat: [number, number, number, number];
}

export interface GearPose {
  position: [number, number, number];
  quaternion: [number, number, number, number];
}

export interface GearAnimationController {
  readonly isDone: boolean;
  readonly progress: number;
  readonly currentAngle: number;
  update(dt: number, options?: { speed?: number; duration?: number }): boolean;
  getPoses(): Map<string, GearPose>;
  getResult(): GearPieceState[];
}

export const GEAR_FACES: readonly GearFace[] = ['R', 'L', 'U', 'D', 'F', 'B'];
export const GEAR_BODY_COLOR = '#121419';
export const GEAR_SPACING = 0.96;

export const GEAR_FACE_COLORS: Record<GearFace, string> = {
  U: '#ffd91a',
  D: '#78cc2b',
  F: '#26a0f5',
  B: '#ff7a14',
  R: '#ef2d34',
  L: '#f1f5f9',
};

function buildGearPieceSpecs(): {
  specs: GearPieceSpec[];
  byId: Map<string, GearPieceSpec>;
} {
  const specs: GearPieceSpec[] = [];
  const byId = new Map<string, GearPieceSpec>();
  const coords: Array<-1 | 0 | 1> = [-1, 0, 1];

  for (const x of coords) {
    for (const y of coords) {
      for (const z of coords) {
        const absSum = Math.abs(x) + Math.abs(y) + Math.abs(z);
        if (absSum === 0) continue;

        const kind: GearPieceKind =
          absSum === 3 ? 'corner' : absSum === 2 ? 'edge' : 'center';

        const stickers: GearStickerSpec[] = [];
        for (const face of GEAR_FACES) {
          const n = FACE_NORMALS[face];
          if (x * n[0] + y * n[1] + z * n[2] === 1) {
            stickers.push({
              face,
              color: GEAR_FACE_COLORS[face],
              normal: [...n],
              rotation: [...FACE_ROTATIONS[face]],
            });
          }
        }

        const id = `G:${x},${y},${z}`;
        const spec: GearPieceSpec = {
          id,
          kind,
          homePosition: [x, y, z],
          stickers,
        };
        specs.push(spec);
        byId.set(id, spec);
      }
    }
  }

  return { specs, byId };
}

const BUILT = buildGearPieceSpecs();
export const GEAR_CUBE_SPECS: readonly GearPieceSpec[] = BUILT.specs;
const GEAR_SPEC_MAP = BUILT.byId;

export function getGearPieceSpec(id: string): GearPieceSpec {
  const spec = GEAR_SPEC_MAP.get(id);
  if (!spec) {
    throw new Error(`Unknown Gear Cube piece id: "${id}"`);
  }
  return spec;
}

export function createSolvedGearState(): GearPieceState[] {
  return GEAR_CUBE_SPECS.map((spec) => ({
    id: spec.id,
    position: [...spec.homePosition] as [number, number, number],
    quat: [0, 0, 0, 1],
  }));
}

export function getGearFaceAngle(dir: GearDir): number {
  return dir * -Math.PI;
}

export function getGearBeltAngle(dir: GearDir): number {
  return dir * (-Math.PI / 2);
}

export function getGearEdgeSpinAngle(dir: GearDir): number {
  return dir * (Math.PI / 3);
}

export function getGearPieceLayerDot(
  face: GearFace,
  position: readonly [number, number, number]
): number {
  const n = FACE_NORMALS[face];
  return position[0] * n[0] + position[1] * n[1] + position[2] * n[2];
}

const scratchAxis = new Vector3();
const scratchRadial = new Vector3();
const scratchPos = new Vector3();
const scratchFaceQuat = new Quaternion();
const scratchBeltQuat = new Quaternion();
const scratchSpinQuat = new Quaternion();
const scratchOldQuat = new Quaternion();
const scratchNewQuat = new Quaternion();

function snapGridCoord(v: number): -1 | 0 | 1 {
  const r = Math.round(v);
  if (r >= 1) return 1;
  if (r <= -1) return -1;
  return 0;
}

export function applyGearMove(
  pieces: readonly GearPieceState[],
  move: GearMove
): GearPieceState[] {
  const n = FACE_NORMALS[move.face];
  scratchAxis.set(n[0], n[1], n[2]);
  scratchFaceQuat.setFromAxisAngle(scratchAxis, getGearFaceAngle(move.dir));
  scratchBeltQuat.setFromAxisAngle(scratchAxis, getGearBeltAngle(move.dir));
  const spinAngle = getGearEdgeSpinAngle(move.dir);

  return pieces.map((piece) => {
    const spec = getGearPieceSpec(piece.id);
    const layer = getGearPieceLayerDot(move.face, piece.position);

    if (spec.kind !== 'center' && layer === -1) {
      return piece;
    }

    scratchOldQuat.set(
      piece.quat[0],
      piece.quat[1],
      piece.quat[2],
      piece.quat[3]
    );
    scratchPos.set(piece.position[0], piece.position[1], piece.position[2]);

    if (spec.kind === 'center') {
      // All 6 centers form a rigid spider core that rotates ±90° with the coupled belt
      scratchNewQuat.copy(scratchBeltQuat).multiply(scratchOldQuat).normalize();
      scratchPos.applyQuaternion(scratchBeltQuat);
    } else if (layer === 1) {
      scratchPos.applyQuaternion(scratchFaceQuat);
      scratchNewQuat.copy(scratchFaceQuat).multiply(scratchOldQuat).normalize();
    } else {
      // Coupled middle belt edges orbit 90° while spinning 60° around their radial shaft
      scratchRadial.copy(scratchPos).normalize();
      scratchSpinQuat.setFromAxisAngle(scratchRadial, spinAngle);
      scratchNewQuat
        .copy(scratchBeltQuat)
        .multiply(scratchSpinQuat)
        .multiply(scratchOldQuat)
        .normalize();
      scratchPos.applyQuaternion(scratchBeltQuat);
    }

    return {
      id: piece.id,
      position: [
        snapGridCoord(scratchPos.x),
        snapGridCoord(scratchPos.y),
        snapGridCoord(scratchPos.z),
      ],
      quat: [
        scratchNewQuat.x,
        scratchNewQuat.y,
        scratchNewQuat.z,
        scratchNewQuat.w,
      ],
    };
  });
}

export function applyGearMoves(
  pieces: readonly GearPieceState[],
  moves: readonly GearMove[]
): GearPieceState[] {
  let cur = pieces.map((p) => ({
    id: p.id,
    position: [...p.position] as [number, number, number],
    quat: [...p.quat] as [number, number, number, number],
  }));
  for (const move of moves) {
    cur = applyGearMove(cur, move);
  }
  return cur;
}

const scratchCheckQuat = new Quaternion();
const scratchCheckNormal = new Vector3();

export function isGearSolved(pieces: readonly GearPieceState[]): boolean {
  for (const piece of pieces) {
    const spec = getGearPieceSpec(piece.id);
    if (
      piece.position[0] !== spec.homePosition[0] ||
      piece.position[1] !== spec.homePosition[1] ||
      piece.position[2] !== spec.homePosition[2]
    ) {
      return false;
    }

    scratchCheckQuat.set(
      piece.quat[0],
      piece.quat[1],
      piece.quat[2],
      piece.quat[3]
    );
    for (const sticker of spec.stickers) {
      scratchCheckNormal
        .set(sticker.normal[0], sticker.normal[1], sticker.normal[2])
        .applyQuaternion(scratchCheckQuat);
      const home = FACE_NORMALS[sticker.face];
      const dot =
        scratchCheckNormal.x * home[0] +
        scratchCheckNormal.y * home[1] +
        scratchCheckNormal.z * home[2];
      if (dot < 0.99) {
        return false;
      }
    }
  }
  return true;
}

export function gearMoveToNotation(move: GearMove): string {
  return move.dir === -1 ? `${move.face}'` : move.face;
}

export function invertGearMove(move: GearMove): GearMove {
  return {
    face: move.face,
    dir: (move.dir === 1 ? -1 : 1) as GearDir,
  };
}

export function simplifyGearMoves(moves: readonly GearMove[]): GearMove[] {
  const stack: Array<{ face: GearFace; count: number }> = [];
  for (const move of moves) {
    const step = move.dir === 1 ? 1 : 11; // mod 12
    const top = stack[stack.length - 1];
    if (top && top.face === move.face) {
      const combined = (top.count + step) % 12;
      if (combined === 0) {
        stack.pop();
      } else {
        top.count = combined;
      }
    } else {
      stack.push({ face: move.face, count: step });
    }
  }

  const out: GearMove[] = [];
  for (const item of stack) {
    if (item.count <= 6) {
      for (let i = 0; i < item.count; i++) {
        out.push({ face: item.face, dir: 1 });
      }
    } else {
      for (let i = 0; i < 12 - item.count; i++) {
        out.push({ face: item.face, dir: -1 });
      }
    }
  }
  return out;
}

export function solveGearFromScramble(
  scrambleMoves: readonly GearMove[]
): GearMove[] {
  const reversed = [...scrambleMoves].reverse().map(invertGearMove);
  return simplifyGearMoves(reversed);
}

export function verifyGearSolution(
  initialPieces: readonly GearPieceState[],
  moves: readonly GearMove[]
): boolean {
  const finalPieces = applyGearMoves(initialPieces, moves);
  return isGearSolved(finalPieces);
}

export function generateGearScramble(options?: {
  minLength?: number;
  maxLength?: number;
}): { moves: GearMove[]; notation: string } {
  const minLength = options?.minLength ?? 14;
  const maxLength = options?.maxLength ?? 18;
  const length =
    minLength + Math.floor(Math.random() * (maxLength - minLength + 1));

  const moves: GearMove[] = [];
  let lastFace: GearFace | null = null;
  let lastDir: GearDir = 1;

  for (let i = 0; i < length; i++) {
    const face = GEAR_FACES[Math.floor(Math.random() * GEAR_FACES.length)];
    let dir: GearDir = Math.random() < 0.5 ? 1 : -1;
    // Never immediately cancel the previous turn on the same face
    if (face === lastFace) {
      dir = lastDir;
    }
    moves.push({ face, dir });
    lastFace = face;
    lastDir = dir;
  }

  return {
    moves,
    notation: moves.map(gearMoveToNotation).join(' '),
  };
}

export interface GearNavigationStep {
  move: GearMove;
  segmentIndex: number;
  completedAfter: number;
  direction: 'forward' | 'backward';
}

export function buildGearNavigationSteps(
  solutionMoves: readonly GearMove[],
  fromCompleted: number,
  toCompleted: number
): GearNavigationStep[] {
  const total = solutionMoves.length;
  const start = Math.max(0, Math.min(fromCompleted, total));
  const end = Math.max(0, Math.min(toCompleted, total));
  if (start === end) return [];

  const steps: GearNavigationStep[] = [];
  if (end > start) {
    for (let i = start; i < end; i++) {
      steps.push({
        move: { ...solutionMoves[i] },
        segmentIndex: i,
        completedAfter: i + 1,
        direction: 'forward',
      });
    }
  } else {
    for (let i = start - 1; i >= end; i--) {
      steps.push({
        move: invertGearMove(solutionMoves[i]),
        segmentIndex: i,
        completedAfter: i,
        direction: 'backward',
      });
    }
  }
  return steps;
}

export function getGearMoveDurationForSpeed(speed: number): number {
  const timing = getSpeedTiming(speed);
  return timing.paused ? Infinity : timing.moveDurationSec * 1.25;
}

/**
 * Computes exact pose from piece's pre-move position and quat during an active geared turn.
 */
function computeMovingPiecePose(
  piece: GearPieceState,
  orbitQuat: Quaternion,
  spinQuat: Quaternion,
  outPos: Vector3,
  outQuat: Quaternion
): void {
  outQuat
    .set(piece.quat[0], piece.quat[1], piece.quat[2], piece.quat[3])
    .premultiply(spinQuat)
    .premultiply(orbitQuat);
  outPos
    .set(
      piece.position[0] * GEAR_SPACING,
      piece.position[1] * GEAR_SPACING,
      piece.position[2] * GEAR_SPACING
    )
    .applyQuaternion(orbitQuat);
}

export function createGearRotationController(
  move: GearMove,
  pieces: readonly GearPieceState[],
  options: { duration?: number } = {}
): GearAnimationController {
  const initialDuration = Math.max(
    options.duration ?? ANIMATION_CONFIG.solveMoveDuration * 1.25,
    0.001
  );
  const n = FACE_NORMALS[move.face];
  const axisVec = new Vector3(n[0], n[1], n[2]);
  const targetFaceAngle = getGearFaceAngle(move.dir);
  const targetBeltAngle = getGearBeltAngle(move.dir);
  const targetSpinAngle = getGearEdgeSpinAngle(move.dir);
  const result = applyGearMove(pieces, move);

  const poses = new Map<string, GearPose>();
  const identityQuat = new Quaternion();
  const tmpPos = new Vector3();
  const tmpQuat = new Quaternion();

  for (const p of pieces) {
    computeMovingPiecePose(p, identityQuat, identityQuat, tmpPos, tmpQuat);
    poses.set(p.id, {
      position: [tmpPos.x, tmpPos.y, tmpPos.z],
      quaternion: [tmpQuat.x, tmpQuat.y, tmpQuat.z, tmpQuat.w],
    });
  }

  let progress = 0;
  let currentAngle = 0;
  let done = false;
  const scratchFace = new Quaternion();
  const scratchBelt = new Quaternion();
  const scratchSpin = new Quaternion();
  const scratchRadialVec = new Vector3();
  const ease = (t: number) => t * t * (3 - 2 * t);

  return {
    get isDone() {
      return done;
    },
    get progress() {
      return progress;
    },
    get currentAngle() {
      return currentAngle;
    },
    update(dt: number, updateOptions?: { speed?: number; duration?: number }): boolean {
      if (done) return false;

      let effectiveDuration: number;
      if (updateOptions?.speed !== undefined) {
        if (isPausedSpeed(updateOptions.speed)) {
          return false;
        }
        effectiveDuration = Math.max(
          getGearMoveDurationForSpeed(updateOptions.speed),
          0.001
        );
      } else {
        effectiveDuration = Math.max(
          updateOptions?.duration ?? initialDuration,
          0.001
        );
      }

      if (dt <= 0) return false;

      progress = Math.min(progress + dt / effectiveDuration, 1);
      const eased = ease(progress);
      currentAngle = targetFaceAngle * eased;
      scratchFace.setFromAxisAngle(axisVec, currentAngle);
      scratchBelt.setFromAxisAngle(axisVec, targetBeltAngle * eased);
      const curSpin = targetSpinAngle * eased;

      for (const p of pieces) {
        const spec = getGearPieceSpec(p.id);
        const layer = getGearPieceLayerDot(move.face, p.position);
        if (spec.kind !== 'center' && layer === -1) continue;

        if (spec.kind === 'center') {
          computeMovingPiecePose(p, scratchBelt, identityQuat, tmpPos, tmpQuat);
        } else if (layer === 1) {
          computeMovingPiecePose(p, scratchFace, identityQuat, tmpPos, tmpQuat);
        } else {
          scratchRadialVec.set(...p.position).normalize();
          scratchSpin.setFromAxisAngle(scratchRadialVec, curSpin);
          computeMovingPiecePose(p, scratchBelt, scratchSpin, tmpPos, tmpQuat);
        }

        const existing = poses.get(p.id);
        if (existing) {
          existing.position[0] = tmpPos.x;
          existing.position[1] = tmpPos.y;
          existing.position[2] = tmpPos.z;
          existing.quaternion[0] = tmpQuat.x;
          existing.quaternion[1] = tmpQuat.y;
          existing.quaternion[2] = tmpQuat.z;
          existing.quaternion[3] = tmpQuat.w;
        } else {
          poses.set(p.id, {
            position: [tmpPos.x, tmpPos.y, tmpPos.z],
            quaternion: [tmpQuat.x, tmpQuat.y, tmpQuat.z, tmpQuat.w],
          });
        }
      }

      if (progress >= 1) {
        done = true;
        currentAngle = targetFaceAngle;
        for (const p of result) {
          computeMovingPiecePose(p, identityQuat, identityQuat, tmpPos, tmpQuat);
          poses.set(p.id, {
            position: [tmpPos.x, tmpPos.y, tmpPos.z],
            quaternion: [tmpQuat.x, tmpQuat.y, tmpQuat.z, tmpQuat.w],
          });
        }
        return true;
      }

      return false;
    },
    getPoses(): Map<string, GearPose> {
      return poses;
    },
    getResult(): GearPieceState[] {
      return result;
    },
  };
}

/* ---------------- Zero-rerender visual transform store ---------------- */
export const gearPoses = new Map<string, GearPose>();
const gearVisualBindings = new Map<string, Object3D>();
let gearCoreVisual: Object3D | null = null;
const CORE_REFERENCE_CENTER_ID = 'G:0,0,1';

export function applyGearCoreVisual(): void {
  if (!gearCoreVisual) return;
  const pose = gearPoses.get(CORE_REFERENCE_CENTER_ID);
  if (pose) {
    gearCoreVisual.quaternion.set(
      pose.quaternion[0],
      pose.quaternion[1],
      pose.quaternion[2],
      pose.quaternion[3]
    );
    return;
  }
  gearCoreVisual.quaternion.set(0, 0, 0, 1);
}

export function registerGearCoreVisual(group: Object3D): void {
  gearCoreVisual = group;
  applyGearCoreVisual();
}

export function unregisterGearCoreVisual(group: Object3D): void {
  if (gearCoreVisual === group) {
    gearCoreVisual = null;
  }
}

export function applyGearVisual(id: string): void {
  if (id === CORE_REFERENCE_CENTER_ID) {
    applyGearCoreVisual();
  }
  const group = gearVisualBindings.get(id);
  if (!group) return;
  const pose = gearPoses.get(id);
  if (pose) {
    group.position.set(pose.position[0], pose.position[1], pose.position[2]);
    group.quaternion.set(
      pose.quaternion[0],
      pose.quaternion[1],
      pose.quaternion[2],
      pose.quaternion[3]
    );
    return;
  }

  const spec = getGearPieceSpec(id);
  group.position.set(
    spec.homePosition[0] * GEAR_SPACING,
    spec.homePosition[1] * GEAR_SPACING,
    spec.homePosition[2] * GEAR_SPACING
  );
  group.quaternion.set(0, 0, 0, 1);
}

export function applyAllGearVisuals(): void {
  for (const id of gearVisualBindings.keys()) {
    applyGearVisual(id);
  }
  applyGearCoreVisual();
}

export function registerGearPieceVisual(id: string, group: Object3D): void {
  gearVisualBindings.set(id, group);
  applyGearVisual(id);
}

export function unregisterGearPieceVisual(id: string, group: Object3D): void {
  const existing = gearVisualBindings.get(id);
  if (existing === group) {
    gearVisualBindings.delete(id);
  }
}

export function syncGearTransforms(pieces: readonly GearPieceState[]): void {
  const identityQuat = new Quaternion();
  const pos = new Vector3();
  const quat = new Quaternion();

  for (const piece of pieces) {
    computeMovingPiecePose(piece, identityQuat, identityQuat, pos, quat);
    gearPoses.set(piece.id, {
      position: [pos.x, pos.y, pos.z],
      quaternion: [quat.x, quat.y, quat.z, quat.w],
    });
  }
  applyAllGearVisuals();
}
