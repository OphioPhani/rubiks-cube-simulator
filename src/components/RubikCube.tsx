import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ComponentRef,
  type RefObject,
} from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { Quaternion, Vector3, type Camera } from 'three';
import type { CubieState, Move } from '../lib/cubeState';
import { createSolvedCubeState } from '../lib/cubeState';
import { MoveQueue } from '../lib/moveQueue';
import {
  updateCubeOrientation,
  type RawCubeOrientationInput,
} from '../lib/orientationStore';
import {
  ANIMATION_CONFIG,
  createRotationController,
  getMoveDuration,
  type AnimationController,
} from '../lib/rotationEngine';
import { getMoveDurationForSpeed } from '../lib/speedControl';
import { cubieTransforms, syncTransforms } from '../lib/transformStore';
import { AxisRings3D } from './AxisRings3D';
import { Cubie as CubieComponent } from './Cubie';

export interface AnimateMoveOptions {
  duration?: number;
  dynamicSpeed?: boolean;
}

export interface AnimateMovesOptions {
  duration?: number;
  interMoveDelayMs?: number;
  dynamicSpeed?: boolean;
}

const DEFAULT_CAMERA_POSITION: [number, number, number] = [4.9, 3.6, 7.9];
const DEFAULT_CAMERA_TARGET: [number, number, number] = [0, 0, 0];

export interface RubikCubeHandle {
  animateMove: (
    move: Move,
    options?: AnimateMoveOptions
  ) => Promise<CubieState[] | null>;
  animateMoves: (
    moves: Move[],
    options?: AnimateMovesOptions
  ) => Promise<boolean>;
  setSpeed: (speed: number) => void;
  resetCamera: () => void;
  cancel: () => void;
  reset: () => void;
  setCubies: (next: CubieState[]) => void;
  getCubies: () => CubieState[];
}

interface RubikCubeProps {
  cubies: CubieState[];
  speed: number;
  onMoveComplete?: (result: CubieState[]) => void;
}

interface CubeSceneProps {
  cubies: CubieState[];
  controllerRef: RefObject<AnimationController | null>;
  controlsRef: RefObject<ComponentRef<typeof OrbitControls> | null>;
  speedRef: RefObject<number>;
  dynamicSpeedRef: RefObject<boolean>;
  onControllerFinished: () => void;
}

const RAD2DEG = 180 / Math.PI;

const cameraResetState = {
  active: false,
  elapsed: 0,
  duration: 0.45,
  startPos: new Vector3(...DEFAULT_CAMERA_POSITION),
  startTarget: new Vector3(...DEFAULT_CAMERA_TARGET),
  endPos: new Vector3(...DEFAULT_CAMERA_POSITION),
  endTarget: new Vector3(...DEFAULT_CAMERA_TARGET),
};

const orientationScratch = {
  invQuat: new Quaternion(),
  vecX: new Vector3(),
  vecY: new Vector3(),
  vecZ: new Vector3(),
  snapshot: {
    xDeg: 0,
    yDeg: 0,
    zDeg: 0,
    azimuthDeg: 0,
    elevationDeg: 0,
    axisX: { x: 1, y: 0, z: 0 },
    axisY: { x: 0, y: 1, z: 0 },
    axisZ: { x: 0, y: 0, z: 1 },
  } satisfies RawCubeOrientationInput,
};

function CubeScene({
  cubies,
  controllerRef,
  controlsRef,
  speedRef,
  dynamicSpeedRef,
  onControllerFinished,
}: CubeSceneProps) {
  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);

    if (cameraResetState.active) {
      cameraResetState.elapsed += dt;
      const t = Math.min(cameraResetState.elapsed / cameraResetState.duration, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      state.camera.position.lerpVectors(
        cameraResetState.startPos,
        cameraResetState.endPos,
        eased
      );
      if (controlsRef.current) {
        controlsRef.current.target.lerpVectors(
          cameraResetState.startTarget,
          cameraResetState.endTarget,
          eased
        );
        controlsRef.current.update();
      } else {
        state.camera.lookAt(cameraResetState.endTarget);
      }
      if (t >= 1) {
        cameraResetState.active = false;
      }
    }

    // Publish singularity-free camera-relative cube orientation without React re-renders
    const { invQuat, vecX, vecY, vecZ, snapshot } = orientationScratch;
    invQuat.copy(state.camera.quaternion).invert();

    const camPos = state.camera.position;
    const dist = Math.hypot(camPos.x, camPos.y, camPos.z) || 1;
    const azimuthDeg = Math.atan2(camPos.x, camPos.z) * RAD2DEG;
    const elevationDeg =
      Math.asin(Math.max(-1, Math.min(1, camPos.y / dist))) * RAD2DEG;

    vecX.set(1, 0, 0).applyQuaternion(invQuat);
    vecY.set(0, 1, 0).applyQuaternion(invQuat);
    vecZ.set(0, 0, 1).applyQuaternion(invQuat);

    snapshot.xDeg = elevationDeg;
    snapshot.yDeg = -azimuthDeg;
    snapshot.zDeg =
      Math.asin(Math.max(-1, Math.min(1, vecX.y))) * RAD2DEG;
    snapshot.azimuthDeg = azimuthDeg;
    snapshot.elevationDeg = elevationDeg;
    snapshot.axisX.x = vecX.x;
    snapshot.axisX.y = vecX.y;
    snapshot.axisX.z = vecX.z;
    snapshot.axisY.x = vecY.x;
    snapshot.axisY.y = vecY.y;
    snapshot.axisY.z = vecY.z;
    snapshot.axisZ.x = vecZ.x;
    snapshot.axisZ.y = vecZ.y;
    snapshot.axisZ.z = vecZ.z;
    updateCubeOrientation(snapshot);

    const controller = controllerRef.current;
    if (!controller || controller.isDone) {
      return;
    }

    const finished = dynamicSpeedRef.current
      ? controller.update(dt, { speed: speedRef.current })
      : controller.update(dt);

    for (const [id, t] of controller.getTransforms()) {
      cubieTransforms.set(id, t);
    }

    if (finished) {
      onControllerFinished();
    }
  });

  return (
    <>
      <ambientLight intensity={0.75} />
      <hemisphereLight args={['#ffffff', '#e2e8f0', 0.45]} />
      <directionalLight
        position={[6, 10, 8]}
        intensity={1.15}
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
      />
      <directionalLight position={[-7, -4, -6]} intensity={0.85} />
      <directionalLight position={[-6, 6, 4]} intensity={0.4} />
      <OrbitControls
        ref={controlsRef}
        makeDefault
        target={DEFAULT_CAMERA_TARGET}
        onStart={() => {
          cameraResetState.active = false;
        }}
        enableDamping
        dampingFactor={0.06}
        rotateSpeed={0.65}
        minDistance={5.0}
        maxDistance={15.5}
        enablePan={false}
      />
      <group name="rubik-cube-root">
        {cubies.map((cubie) => (
          <CubieComponent key={cubie.id} cubie={cubie} />
        ))}
        <AxisRings3D />
      </group>
    </>
  );
}

export const RubikCube = memo(
  forwardRef<RubikCubeHandle, RubikCubeProps>(function RubikCube(
    { cubies, speed, onMoveComplete },
    ref
  ) {
    const [internalCubies, setInternalCubies] = useState<CubieState[]>(cubies);
    const cubiesRef = useRef<CubieState[]>(cubies);
    const speedRef = useRef<number>(speed);
    const activeDynamicSpeedRef = useRef<boolean>(false);

    const moveQueueRef = useRef(new MoveQueue());
    const controllerRef = useRef<AnimationController | null>(null);
    const cameraRef = useRef<Camera | null>(null);
    const controlsRef = useRef<ComponentRef<typeof OrbitControls> | null>(null);
    const resolveMoveRef = useRef<((result: CubieState[] | null) => void) | null>(
      null
    );
    const pendingAbortsRef = useRef<Set<() => void>>(new Set());
    const delayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const runTokenRef = useRef(0);

    useEffect(() => {
      speedRef.current = speed;
    }, [speed]);

    const setSpeed = useCallback((nextSpeed: number) => {
      speedRef.current = nextSpeed;
    }, []);

    const clearPendingAborts = useCallback(() => {
      if (delayTimerRef.current !== null) {
        clearTimeout(delayTimerRef.current);
        delayTimerRef.current = null;
      }
      if (resolveMoveRef.current) {
        const res = resolveMoveRef.current;
        resolveMoveRef.current = null;
        res(null);
      }
      for (const abort of pendingAbortsRef.current) {
        abort();
      }
      pendingAbortsRef.current.clear();
    }, []);

    const cancel = useCallback(() => {
      runTokenRef.current++;
      moveQueueRef.current.clear();
      controllerRef.current = null;
      activeDynamicSpeedRef.current = false;
      clearPendingAborts();
      syncTransforms(cubiesRef.current);
    }, [clearPendingAborts]);

    useEffect(() => {
      syncTransforms(cubiesRef.current);
      return () => {
        cameraResetState.active = false;
        cancel();
      };
    }, [cancel]);

    const resetCamera = useCallback(() => {
      if (cameraRef.current) {
        cameraResetState.startPos.copy(cameraRef.current.position);
      } else {
        cameraResetState.startPos.copy(cameraResetState.endPos);
      }
      if (controlsRef.current) {
        cameraResetState.startTarget.copy(controlsRef.current.target);
      } else {
        cameraResetState.startTarget.copy(cameraResetState.endTarget);
      }
      cameraResetState.elapsed = 0;
      cameraResetState.active = true;
    }, []);

    const setCubies = useCallback(
      (next: CubieState[]) => {
        cancel();
        cubiesRef.current = next;
        setInternalCubies(next);
        syncTransforms(next);
      },
      [cancel]
    );

    const getCubies = useCallback(() => cubiesRef.current, []);

    const commitMove = useCallback(() => {
      const controller = controllerRef.current;
      if (!controller) return;
      const result = controller.getResult();
      cubiesRef.current = result;
      syncTransforms(result);
      setInternalCubies(result);
      controllerRef.current = null;
      activeDynamicSpeedRef.current = false;
      onMoveComplete?.(result);

      const resolve = resolveMoveRef.current;
      resolveMoveRef.current = null;
      resolve?.(result);
    }, [onMoveComplete]);

    const executeSingleMove = useCallback(
      (
        move: Move,
        moveDuration: number,
        dynamicSpeed: boolean,
        token: number
      ): Promise<CubieState[] | null> => {
        return new Promise((resolve) => {
          if (runTokenRef.current !== token) {
            resolve(null);
            return;
          }
          activeDynamicSpeedRef.current = dynamicSpeed;
          const controller = createRotationController(move, cubiesRef.current, {
            duration: moveDuration,
          });
          controllerRef.current = controller;
          resolveMoveRef.current = resolve;
        });
      },
      []
    );

    const animateMove = useCallback(
      (
        move: Move,
        options?: AnimateMoveOptions
      ): Promise<CubieState[] | null> => {
        const token = runTokenRef.current;
        const dynamicSpeed = options?.dynamicSpeed ?? false;
        const fallbackDuration = dynamicSpeed
          ? getMoveDurationForSpeed(move, speedRef.current)
          : getMoveDuration(move, ANIMATION_CONFIG.solveMoveDuration);
        const moveDuration = options?.duration ?? fallbackDuration;

        return new Promise((resolve) => {
          let settled = false;
          const finish = (value: CubieState[] | null) => {
            if (settled) return;
            settled = true;
            pendingAbortsRef.current.delete(abort);
            resolve(value);
          };
          const abort = () => finish(null);
          pendingAbortsRef.current.add(abort);

          moveQueueRef.current.enqueue(async () => {
            if (runTokenRef.current !== token) {
              finish(null);
              return;
            }
            const result = await executeSingleMove(
              move,
              Number.isFinite(moveDuration)
                ? moveDuration
                : ANIMATION_CONFIG.solveMoveDuration,
              dynamicSpeed,
              token
            );
            finish(result);
          });
        });
      },
      [executeSingleMove]
    );

    const waitInterMoveDelay = useCallback((ms: number, token: number): Promise<boolean> => {
      if (ms <= 0) return Promise.resolve(runTokenRef.current === token);
      return new Promise((resolve) => {
        let settled = false;
        const finish = (ok: boolean) => {
          if (settled) return;
          settled = true;
          pendingAbortsRef.current.delete(abort);
          resolve(ok);
        };
        const abort = () => finish(false);
        pendingAbortsRef.current.add(abort);

        delayTimerRef.current = setTimeout(() => {
          delayTimerRef.current = null;
          finish(runTokenRef.current === token);
        }, ms);
      });
    }, []);

    const animateMoves = useCallback(
      async (moves: Move[], options?: AnimateMovesOptions): Promise<boolean> => {
        const token = runTokenRef.current;
        const dynamicSpeed = options?.dynamicSpeed ?? false;
        const baseDuration = options?.duration ?? ANIMATION_CONFIG.solveMoveDuration;
        const interMoveDelayMs = options?.interMoveDelayMs ?? 0;

        for (let i = 0; i < moves.length; i++) {
          if (runTokenRef.current !== token) {
            return false;
          }
          const move = moves[i];
          const duration = dynamicSpeed
            ? undefined
            : getMoveDuration(move, baseDuration);
          const result = await animateMove(move, { duration, dynamicSpeed });
          if (result === null || runTokenRef.current !== token) {
            return false;
          }
          if (i < moves.length - 1 && interMoveDelayMs > 0) {
            const ok = await waitInterMoveDelay(interMoveDelayMs, token);
            if (!ok) {
              return false;
            }
          }
        }

        return runTokenRef.current === token;
      },
      [animateMove, waitInterMoveDelay]
    );

    const reset = useCallback(() => {
      const solved = createSolvedCubeState();
      setCubies(solved);
    }, [setCubies]);

    useImperativeHandle(
      ref,
      () => ({
        animateMove,
        animateMoves,
        setSpeed,
        resetCamera,
        cancel,
        reset,
        setCubies,
        getCubies,
      }),
      [
        animateMove,
        animateMoves,
        setSpeed,
        resetCamera,
        cancel,
        reset,
        setCubies,
        getCubies,
      ]
    );

    return (
      <Canvas
        camera={{ position: DEFAULT_CAMERA_POSITION, fov: 42, near: 0.1, far: 50 }}
        onCreated={({ camera }) => {
          cameraRef.current = camera;
        }}
        shadows
        gl={{
          antialias: true,
          alpha: true,
          powerPreference: 'high-performance',
        }}
        className="w-full h-full block touch-none"
      >
        <CubeScene
          cubies={internalCubies}
          controllerRef={controllerRef}
          controlsRef={controlsRef}
          speedRef={speedRef}
          dynamicSpeedRef={activeDynamicSpeedRef}
          onControllerFinished={commitMove}
        />
      </Canvas>
    );
  })
);
