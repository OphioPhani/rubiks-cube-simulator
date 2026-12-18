import { Object3D, Quaternion, Vector3 } from 'three';
import { ANIMATION_CONFIG } from '../rotationEngine';
import { getSpeedTiming, isPausedSpeed } from '../speedControl';
import type {
  QuatTuple,
  TwistyAnimationController,
  TwistyMove,
  TwistyNavigationStep,
  TwistyPieceState,
  TwistyPose,
  TwistyPuzzleDefinition,
  Vec3,
} from './types';

export type {
  TwistyAnimationController,
  TwistyPieceState,
  TwistyPose,
} from './types';

const _axisVec = new Vector3();
const _deltaQuat = new Quaternion();
const _piecePos = new Vector3();
const _pieceQuat = new Quaternion();
const _normalVec = new Vector3();

function normalizeQuatTuple(q: QuatTuple): QuatTuple {
  const len = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / len, q[1] / len, q[2] / len, q[3] / len];
}

function makeAxisAngleQuat(axis: Vec3, angle: number): Quaternion {
  _axisVec.set(axis[0], axis[1], axis[2]).normalize();
  return new Quaternion().setFromAxisAngle(_axisVec, angle);
}

export function createSolvedTwistyState(
  def: TwistyPuzzleDefinition
): TwistyPieceState[] {
  return def.pieces.map((spec) => ({
    id: spec.id,
    position: [spec.homePos[0], spec.homePos[1], spec.homePos[2]],
    quat: [0, 0, 0, 1],
  }));
}

export function cloneTwistyPieces(
  pieces: readonly TwistyPieceState[]
): TwistyPieceState[] {
  return pieces.map((p) => ({
    id: p.id,
    position: [p.position[0], p.position[1], p.position[2]],
    quat: [p.quat[0], p.quat[1], p.quat[2], p.quat[3]],
  }));
}

export function applyTwistyMove(
  def: TwistyPuzzleDefinition,
  pieces: readonly TwistyPieceState[],
  move: TwistyMove
): TwistyPieceState[] {
  const rotQuat = makeAxisAngleQuat(move.axis, move.angle);
  return pieces.map((piece) => {
    if (!def.isPieceAffected(piece, move)) {
      return {
        id: piece.id,
        position: [piece.position[0], piece.position[1], piece.position[2]],
        quat: [piece.quat[0], piece.quat[1], piece.quat[2], piece.quat[3]],
      };
    }

    _piecePos
      .set(piece.position[0], piece.position[1], piece.position[2])
      .applyQuaternion(rotQuat);
    _pieceQuat
      .set(piece.quat[0], piece.quat[1], piece.quat[2], piece.quat[3])
      .premultiply(rotQuat)
      .normalize();

    return {
      id: piece.id,
      position: [_piecePos.x, _piecePos.y, _piecePos.z],
      quat: [_pieceQuat.x, _pieceQuat.y, _pieceQuat.z, _pieceQuat.w],
    };
  });
}

export function applyTwistyMoves(
  def: TwistyPuzzleDefinition,
  pieces: readonly TwistyPieceState[],
  moves: readonly TwistyMove[]
): TwistyPieceState[] {
  let current = cloneTwistyPieces(pieces);
  for (const move of moves) {
    current = applyTwistyMove(def, current, move);
  }
  return current;
}

export function isTwistySolved(
  def: TwistyPuzzleDefinition,
  pieces: readonly TwistyPieceState[]
): boolean {
  if (def.isSolved) {
    return def.isSolved(pieces);
  }
  if (pieces.length !== def.pieces.length) return false;

  for (const piece of pieces) {
    const spec = def.pieceMap.get(piece.id);
    if (!spec) return false;
    const dx = piece.position[0] - spec.homePos[0];
    const dy = piece.position[1] - spec.homePos[1];
    const dz = piece.position[2] - spec.homePos[2];
    if (Math.hypot(dx, dy, dz) > 0.025) {
      return false;
    }

    // Check every colored sticker's rotated normal matches its home normal
    _pieceQuat.set(piece.quat[0], piece.quat[1], piece.quat[2], piece.quat[3]);
    if (spec.body.kind === 'rounded-box') {
      for (const sticker of spec.body.stickers) {
        _normalVec
          .set(sticker.normal[0], sticker.normal[1], sticker.normal[2])
          .applyQuaternion(_pieceQuat);
        const dot =
          _normalVec.x * sticker.normal[0] +
          _normalVec.y * sticker.normal[1] +
          _normalVec.z * sticker.normal[2];
        if (dot < 0.99) return false;
      }
    } else {
      for (const sticker of spec.body.stickerFaces) {
        _normalVec
          .set(sticker.normal[0], sticker.normal[1], sticker.normal[2])
          .applyQuaternion(_pieceQuat);
        const dot =
          _normalVec.x * sticker.normal[0] +
          _normalVec.y * sticker.normal[1] +
          _normalVec.z * sticker.normal[2];
        if (dot < 0.99) return false;
      }
    }
  }
  return true;
}

export function invertTwistyMove(
  def: TwistyPuzzleDefinition,
  move: TwistyMove
): TwistyMove {
  return def.moveMap.get(move.inverseId) ?? {
    ...move,
    id: `${move.id}_inv`,
    angle: -move.angle,
    inverseId: move.id,
  };
}

export function simplifyTwistyMoves(
  def: TwistyPuzzleDefinition,
  moves: readonly TwistyMove[]
): TwistyMove[] {
  const stack: TwistyMove[] = [];

  for (const move of moves) {
    const top = stack[stack.length - 1];
    if (!top) {
      stack.push(move);
      continue;
    }

    if (move.id === top.inverseId) {
      stack.pop();
      continue;
    }

    if (
      top.layerGroup === move.layerGroup &&
      top.order !== undefined &&
      top.turns !== undefined &&
      move.turns !== undefined
    ) {
      const order = top.order;
      const combinedTurns =
        (((top.turns + move.turns) % order) + order) % order;
      stack.pop();
      if (combinedTurns !== 0) {
        const replacement = def.moves.find(
          (candidate) =>
            candidate.layerGroup === top.layerGroup &&
            candidate.turns === combinedTurns
        );
        if (replacement) {
          stack.push(replacement);
        } else {
          stack.push(top, move);
        }
      }
      continue;
    }

    stack.push(move);
  }

  return stack;
}

export function verifyTwistySolution(
  def: TwistyPuzzleDefinition,
  scrambledPieces: readonly TwistyPieceState[],
  solutionMoves: readonly TwistyMove[]
): boolean {
  const result = applyTwistyMoves(def, scrambledPieces, solutionMoves);
  return isTwistySolved(def, result);
}

export function generateTwistyScramble(
  def: TwistyPuzzleDefinition,
  options?: { length?: number; rng?: () => number }
): { moves: TwistyMove[]; notation: string } {
  const rng = options?.rng ?? Math.random;
  if (def.generateScramble) {
    const moves = def.generateScramble(options?.length, rng);
    return {
      moves,
      notation: moves.map((m) => m.notation).join(' '),
    };
  }

  const targetLength = options?.length ?? def.scrambleLength;
  const moves: TwistyMove[] = [];
  let state = createSolvedTwistyState(def);
  let lastGroup: string | null = null;
  let attempts = 0;

  while (moves.length < targetLength && attempts < targetLength * 8) {
    attempts += 1;
    const pool = def.scrambleMoveIds.filter((id) => {
      const candidate = def.moveMap.get(id);
      if (!candidate || candidate.layerGroup === lastGroup) return false;
      if (def.canApplyMove && !def.canApplyMove(state, candidate)) return false;
      return true;
    });
    const fallbackPool = pool.length > 0 ? pool : def.scrambleMoveIds;
    const pickId = fallbackPool[Math.floor(rng() * fallbackPool.length)];
    const picked = def.moveMap.get(pickId);
    if (!picked) break;
    moves.push(picked);
    state = applyTwistyMove(def, state, picked);
    lastGroup = picked.layerGroup;
  }

  return {
    moves,
    notation: moves.map((m) => m.notation).join(' '),
  };
}

export function buildTwistyNavigationSteps(
  def: TwistyPuzzleDefinition,
  solutionMoves: readonly TwistyMove[],
  fromIndex: number,
  toIndex: number
): TwistyNavigationStep[] {
  const clampedFrom = Math.max(0, Math.min(fromIndex, solutionMoves.length));
  const clampedTo = Math.max(0, Math.min(toIndex, solutionMoves.length));
  const steps: TwistyNavigationStep[] = [];

  if (clampedTo > clampedFrom) {
    for (let i = clampedFrom; i < clampedTo; i++) {
      steps.push({
        move: solutionMoves[i],
        segmentIndex: i,
        completedAfter: i + 1,
      });
    }
  } else if (clampedTo < clampedFrom) {
    for (let i = clampedFrom - 1; i >= clampedTo; i--) {
      steps.push({
        move: invertTwistyMove(def, solutionMoves[i]),
        segmentIndex: i,
        completedAfter: i,
      });
    }
  }

  return steps;
}

export function getTwistyMoveDurationForSpeed(
  move: TwistyMove,
  speed: number
): number {
  const timing = getSpeedTiming(speed);
  if (!Number.isFinite(timing.moveDurationSec)) {
    return Infinity;
  }
  const baseScale =
    timing.moveDurationSec / ANIMATION_CONFIG.solveMoveDuration;
  const moveScale = move.durationMultiplier ?? 1;
  return ANIMATION_CONFIG.solveMoveDuration * baseScale * moveScale;
}

export function createTwistyRotationController(
  def: TwistyPuzzleDefinition,
  pieces: readonly TwistyPieceState[],
  move: TwistyMove,
  options: { speed?: number; duration?: number } = {}
): TwistyAnimationController {
  let duration =
    options.duration ??
    (options.speed !== undefined
      ? getTwistyMoveDurationForSpeed(move, options.speed)
      : ANIMATION_CONFIG.solveMoveDuration * (move.durationMultiplier ?? 1));

  let elapsed = 0;
  let isDone = false;
  let progress = 0;
  let currentAngle = 0;
  let cachedResult: TwistyPieceState[] | null = null;

  const affectedIds = new Set<string>();
  for (const p of pieces) {
    if (def.isPieceAffected(p, move)) {
      affectedIds.add(p.id);
    }
  }

  const basePoses = new Map<string, TwistyPieceState>();
  for (const p of pieces) {
    basePoses.set(p.id, {
      id: p.id,
      position: [p.position[0], p.position[1], p.position[2]],
      quat: normalizeQuatTuple(p.quat),
    });
  }

  const targetAngle = move.angle;
  const moveAxis: Vec3 = [move.axis[0], move.axis[1], move.axis[2]];

  const getResult = (): TwistyPieceState[] => {
    if (!cachedResult) {
      cachedResult = applyTwistyMove(def, pieces, move);
    }
    return cachedResult;
  };

  return {
    get isDone() {
      return isDone;
    },
    get progress() {
      return progress;
    },
    get currentAngle() {
      return currentAngle;
    },
    update(dt: number, updateOptions?: { speed?: number; duration?: number }) {
      if (isDone) return true;

      if (updateOptions?.speed !== undefined) {
        if (isPausedSpeed(updateOptions.speed)) {
          return false;
        }
        const nextDuration = getTwistyMoveDurationForSpeed(
          move,
          updateOptions.speed
        );
        if (
          Number.isFinite(nextDuration) &&
          nextDuration > 0 &&
          Number.isFinite(duration) &&
          duration > 0
        ) {
          const currentProgress = Math.min(elapsed / duration, 1);
          duration = nextDuration;
          elapsed = currentProgress * duration;
        } else {
          duration = nextDuration;
        }
      } else if (updateOptions?.duration !== undefined) {
        const nextDuration = updateOptions.duration;
        if (
          Number.isFinite(nextDuration) &&
          nextDuration > 0 &&
          Number.isFinite(duration) &&
          duration > 0
        ) {
          const currentProgress = Math.min(elapsed / duration, 1);
          duration = nextDuration;
          elapsed = currentProgress * duration;
        } else {
          duration = nextDuration;
        }
      }

      if (!Number.isFinite(duration)) {
        return false;
      }

      if (duration <= 0) {
        elapsed = 0;
        progress = 1;
        currentAngle = targetAngle;
        isDone = true;
        return true;
      }

      elapsed = Math.min(elapsed + Math.max(0, dt), duration);
      progress = elapsed / duration;
      const eased = progress * progress * (3 - 2 * progress);
      currentAngle = targetAngle * eased;

      if (progress >= 1) {
        progress = 1;
        currentAngle = targetAngle;
        isDone = true;
        return true;
      }

      return false;
    },
    getPoses(): Map<string, TwistyPose> {
      const poses = new Map<string, TwistyPose>();
      if (isDone) {
        for (const p of getResult()) {
          poses.set(p.id, {
            position: [p.position[0], p.position[1], p.position[2]],
            quaternion: [p.quat[0], p.quat[1], p.quat[2], p.quat[3]],
          });
        }
        return poses;
      }

      _axisVec.set(moveAxis[0], moveAxis[1], moveAxis[2]).normalize();
      _deltaQuat.setFromAxisAngle(_axisVec, currentAngle);

      for (const piece of pieces) {
        const base = basePoses.get(piece.id)!;
        if (!affectedIds.has(piece.id)) {
          poses.set(piece.id, {
            position: [base.position[0], base.position[1], base.position[2]],
            quaternion: [base.quat[0], base.quat[1], base.quat[2], base.quat[3]],
          });
          continue;
        }

        _piecePos
          .set(base.position[0], base.position[1], base.position[2])
          .applyQuaternion(_deltaQuat);
        _pieceQuat
          .set(base.quat[0], base.quat[1], base.quat[2], base.quat[3])
          .premultiply(_deltaQuat)
          .normalize();

        poses.set(piece.id, {
          position: [_piecePos.x, _piecePos.y, _piecePos.z],
          quaternion: [_pieceQuat.x, _pieceQuat.y, _pieceQuat.z, _pieceQuat.w],
        });
      }

      return poses;
    },
    getResult,
  };
}

// ============================================================================
// Zero-rerender WebGL visual binding store
// ============================================================================

export const twistyPoses = new Map<string, TwistyPose>();
const twistyVisualBindings = new Map<string, Object3D>();

export function applyTwistyPieceVisual(id: string): void {
  const obj = twistyVisualBindings.get(id);
  const pose = twistyPoses.get(id);
  if (!obj || !pose) return;

  obj.position.set(pose.position[0], pose.position[1], pose.position[2]);
  obj.quaternion.set(
    pose.quaternion[0],
    pose.quaternion[1],
    pose.quaternion[2],
    pose.quaternion[3]
  );
}

export function applyAllTwistyVisuals(): void {
  for (const id of twistyVisualBindings.keys()) {
    applyTwistyPieceVisual(id);
  }
}

export function registerTwistyPieceVisual(
  id: string,
  group: Object3D
): () => void {
  twistyVisualBindings.set(id, group);
  applyTwistyPieceVisual(id);
  return () => {
    if (twistyVisualBindings.get(id) === group) {
      twistyVisualBindings.delete(id);
    }
  };
}

export function syncTwistyTransforms(
  pieces: readonly TwistyPieceState[]
): void {
  twistyPoses.clear();
  for (const piece of pieces) {
    twistyPoses.set(piece.id, {
      position: [piece.position[0], piece.position[1], piece.position[2]],
      quaternion: [piece.quat[0], piece.quat[1], piece.quat[2], piece.quat[3]],
    });
  }
  applyAllTwistyVisuals();
}
