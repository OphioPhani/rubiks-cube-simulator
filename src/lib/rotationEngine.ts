import type { CubieState, Move, Turn } from './cubeState';
import { applyMove } from './cubeState';
import {
  getRotationAxis,
  isOnLayer,
} from './cubeMoves';
import * as THREE from 'three';

export const ANIMATION_CONFIG = {
  solveMoveDuration: 0.36,
  shuffleMoveDuration: 0.14,
  doubleTurnDurationMultiplier: 1.35,
  solveInterMoveDelayMs: 45,
  shuffleInterMoveDelayMs: 15,
} as const;

export interface CubieTransform {
  position: [number, number, number];
  rotation: [number, number, number];
}

export interface AnimationController {
  readonly isDone: boolean;
  update(dt: number): boolean;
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
  const duration = Math.max(options.duration ?? ANIMATION_CONFIG.solveMoveDuration, 0.001);
  const axisVec = getRotationAxis(face);
  const axis = new THREE.Vector3(...axisVec);
  const angle = getAnimationAngle(turn);

  const [ax, ay, az] = axisVec;
  const rotComponent = ax !== 0 ? 0 : ay !== 0 ? 1 : 2;
  const axisSign = ax !== 0 ? ax : ay !== 0 ? ay : az;

  const pivot = new THREE.Vector3(
    face === 'R' ? 1 : face === 'L' ? -1 : 0,
    face === 'U' ? 1 : face === 'D' ? -1 : 0,
    face === 'F' ? 1 : face === 'B' ? -1 : 0
  );

  const result = applyMove(cubies, move);
  const transforms = new Map<string, CubieTransform>();

  for (const cubie of cubies) {
    transforms.set(cubie.id, {
      position: [...cubie.position] as [number, number, number],
      rotation: [0, 0, 0],
    });
  }

  let elapsed = 0;
  let done = false;

  const ease = (t: number) => t * t * (3 - 2 * t);

  return {
    get isDone() {
      return done;
    },

    update(dt: number): boolean {
      if (done) {
        return false;
      }

      elapsed += dt;
      const t = Math.min(elapsed / duration, 1);
      const eased = ease(t);
      const currentAngle = angle * eased;
      const rotQuat = new THREE.Quaternion().setFromAxisAngle(
        axis,
        currentAngle
      );

      for (const cubie of cubies) {
        const [x, y, z] = cubie.position;
        if (!isOnLayer(face, x, y, z)) {
          continue;
        }

        const v = new THREE.Vector3(x, y, z);
        v.sub(pivot).applyQuaternion(rotQuat).add(pivot);

        const position: [number, number, number] = [v.x, v.y, v.z];
        const rotation: [number, number, number] = [0, 0, 0];
        rotation[rotComponent] = currentAngle * axisSign;

        transforms.set(cubie.id, { position, rotation });
      }

      if (t >= 1) {
        done = true;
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
