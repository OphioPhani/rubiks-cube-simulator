import type { CubieState, Move, Turn } from './cubeState';
import { applyMove } from './cubeState';
import { getRotationAxis, isOnLayer } from './cubeMoves';
import {
  DOUBLE_TURN_DURATION_MULTIPLIER,
  getMoveDurationForSpeed,
  isPausedSpeed,
} from './speedControl';
import * as THREE from 'three';

export const ANIMATION_CONFIG = {
  solveMoveDuration: 0.36,
  shuffleMoveDuration: 0.13,
  doubleTurnDurationMultiplier: DOUBLE_TURN_DURATION_MULTIPLIER,
  solveInterMoveDelayMs: 45,
  shuffleInterMoveDelayMs: 12,
} as const;

export interface CubieTransform {
  position: [number, number, number];
  rotation: [number, number, number];
}

export interface AnimationUpdateOptions {
  speed?: number;
  duration?: number;
}

export interface AnimationController {
  readonly isDone: boolean;
  readonly progress: number;
  readonly currentAngle: number;
  update(dt: number, options?: AnimationUpdateOptions): boolean;
  getTransforms(): Map<string, CubieTransform>;
  getResult(): CubieState[];
}

export interface RotationEngineOptions {
  duration?: number;
}

/**
 * Signed shortest-path rotation angle (radians) around the face's outward normal.
 * Clockwise (turn=1) looking at the face from outside is -90° (-PI/2),
 * double (turn=2) is -180° (-PI), and counter-clockwise (turn=3) is +90° (+PI/2).
 */
export function getAnimationAngle(turn: Turn): number {
  if (turn === 1) return -Math.PI / 2;
  if (turn === 2) return -Math.PI;
  return Math.PI / 2;
}

export function getMoveDuration(move: Move, baseDuration: number): number {
  return move.turn === 2
    ? baseDuration * ANIMATION_CONFIG.doubleTurnDurationMultiplier
    : baseDuration;
}

export function createRotationController(
  move: Move,
  cubies: CubieState[],
  options: RotationEngineOptions = {}
): AnimationController {
  const { face, turn } = move;
  const initialDuration = Math.max(
    options.duration ?? ANIMATION_CONFIG.solveMoveDuration,
    0.001
  );
  const axisVec = getRotationAxis(face);
  const axis = new THREE.Vector3(...axisVec);
  const targetAngle = getAnimationAngle(turn);

  const [ax, ay, az] = axisVec;
  const rotComponent = ax !== 0 ? 0 : ay !== 0 ? 1 : 2;
  const axisSign = ax !== 0 ? ax : ay !== 0 ? ay : az;

  const pivot = new THREE.Vector3(
    face === 'R' ? 1 : face === 'L' ? -1 : 0,
    face === 'U' ? 1 : face === 'D' ? -1 : 0,
    face === 'F' ? 1 : face === 'B' ? -1 : 0
  );

  // Reusable scratch math objects to eliminate per-frame heap allocations
  const scratchQuat = new THREE.Quaternion();
  const scratchVec = new THREE.Vector3();

  const result = applyMove(cubies, move);
  const transforms = new Map<string, CubieTransform>();

  for (const cubie of cubies) {
    transforms.set(cubie.id, {
      position: [...cubie.position] as [number, number, number],
      rotation: [0, 0, 0],
    });
  }

  let progress = 0;
  let currentAngle = 0;
  let done = false;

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

    update(dt: number, updateOptions?: AnimationUpdateOptions): boolean {
      if (done) {
        return false;
      }

      let effectiveDuration: number;
      if (updateOptions?.speed !== undefined) {
        if (isPausedSpeed(updateOptions.speed)) {
          // Genuine pause: freeze at exact current progress & angle without updating transforms
          return false;
        }
        effectiveDuration = Math.max(
          getMoveDurationForSpeed(move, updateOptions.speed),
          0.001
        );
      } else {
        effectiveDuration = Math.max(
          updateOptions?.duration ?? initialDuration,
          0.001
        );
      }

      if (dt <= 0) {
        return false;
      }

      progress = Math.min(progress + dt / effectiveDuration, 1);
      const eased = ease(progress);
      currentAngle = targetAngle * eased;
      scratchQuat.setFromAxisAngle(axis, currentAngle);

      for (const cubie of cubies) {
        const [x, y, z] = cubie.position;
        if (!isOnLayer(face, x, y, z)) {
          continue;
        }

        scratchVec.set(x, y, z).sub(pivot).applyQuaternion(scratchQuat).add(pivot);

        const existing = transforms.get(cubie.id);
        if (existing) {
          existing.position[0] = scratchVec.x;
          existing.position[1] = scratchVec.y;
          existing.position[2] = scratchVec.z;
          existing.rotation[0] = 0;
          existing.rotation[1] = 0;
          existing.rotation[2] = 0;
          existing.rotation[rotComponent] = currentAngle * axisSign;
        } else {
          const rotation: [number, number, number] = [0, 0, 0];
          rotation[rotComponent] = currentAngle * axisSign;
          transforms.set(cubie.id, {
            position: [scratchVec.x, scratchVec.y, scratchVec.z],
            rotation,
          });
        }
      }

      if (progress >= 1) {
        done = true;
        currentAngle = targetAngle;
        for (const cubie of result) {
          transforms.set(cubie.id, {
            position: [...cubie.position] as [number, number, number],
            rotation: [0, 0, 0],
          });
        }
        return true;
      }

      return false;
    },

    getTransforms(): Map<string, CubieTransform> {
      return transforms;
    },

    getResult(): CubieState[] {
      return result;
    },
  };
}
