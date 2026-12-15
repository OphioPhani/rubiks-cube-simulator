import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { CubieState, Move } from '../lib/cubeState';
import { createSolvedCubeState } from '../lib/cubeState';
import { MoveQueue } from '../lib/moveQueue';
import {
  ANIMATION_CONFIG,
  createRotationController,
  getMoveDuration,
  type AnimationController,
} from '../lib/rotationEngine';
import { cubieTransforms, syncTransforms } from '../lib/transformStore';
import { Cubie as CubieComponent } from './Cubie';

export interface AnimateMovesOptions {
  duration?: number;
  interMoveDelayMs?: number;
}

export interface RubikCubeHandle {
  animateMove: (
    move: Move,
    options?: { duration?: number }
  ) => Promise<CubieState[] | null>;
  animateMoves: (
    moves: Move[],
    options?: AnimateMovesOptions
  ) => Promise<boolean>;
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
  onControllerFinished: () => void;
}

function CubeScene({
  cubies,
  controllerRef,
  onControllerFinished,
}: CubeSceneProps) {
  useFrame((_state, delta) => {
    const controller = controllerRef.current;
    if (!controller || controller.isDone) {
      return;
    }

    const dt = Math.min(delta, 0.05);
    const finished = controller.update(dt);
    for (const [id, t] of controller.getTransforms()) {
      cubieTransforms.set(id, t);
    }

    if (finished) {
      onControllerFinished();
    }
  });

  return (
    <>
      <ambientLight intensity={0.55} />
      <directionalLight
        position={[6, 10, 8]}
        intensity={1.35}
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
      />
      <pointLight position={[-6, 3, -5]} intensity={0.6} />
      <pointLight position={[0, -5, 4]} intensity={0.25} />
      <OrbitControls
        makeDefault
        target={[0, -0.45, 0]}
        enableDamping
        dampingFactor={0.06}
        rotateSpeed={0.65}
        minDistance={5}
        maxDistance={16}
        enablePan={false}
      />
      <mesh
        position={[0, -2.15, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        receiveShadow
      >
        <planeGeometry args={[40, 40]} />
        <meshStandardMaterial color={0x0e0f14} roughness={0.92} metalness={0} />
      </mesh>
      {cubies.map((cubie) => (
        <CubieComponent key={cubie.id} cubie={cubie} />
      ))}
    </>
  );
}

export const RubikCube = forwardRef<RubikCubeHandle, RubikCubeProps>(
  function RubikCube({ cubies, speed, onMoveComplete }, ref) {
    const [internalCubies, setInternalCubies] = useState<CubieState[]>(cubies);
    const cubiesRef = useRef<CubieState[]>(cubies);

    const moveQueueRef = useRef(new MoveQueue());
    const controllerRef = useRef<AnimationController | null>(null);
    const resolveMoveRef = useRef<((result: CubieState[] | null) => void) | null>(
      null
    );
    const pendingAbortsRef = useRef<Set<() => void>>(new Set());
    const delayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const runTokenRef = useRef(0);

    const speedFactor = speed > 0 ? speed : 1;
    const defaultDuration = ANIMATION_CONFIG.solveMoveDuration / speedFactor;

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
      clearPendingAborts();
      syncTransforms(cubiesRef.current);
    }, [clearPendingAborts]);

    useEffect(() => {
      syncTransforms(cubiesRef.current);
      return () => {
        cancel();
      };
    }, [cancel]);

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
      onMoveComplete?.(result);

      const resolve = resolveMoveRef.current;
      resolveMoveRef.current = null;
      resolve?.(result);
    }, [onMoveComplete]);

    const executeSingleMove = useCallback(
      (move: Move, moveDuration: number, token: number): Promise<CubieState[] | null> => {
        return new Promise((resolve) => {
          if (runTokenRef.current !== token) {
            resolve(null);
            return;
          }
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
        options?: { duration?: number }
      ): Promise<CubieState[] | null> => {
        const token = runTokenRef.current;
        const moveDuration =
          options?.duration ?? getMoveDuration(move, defaultDuration);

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
            const result = await executeSingleMove(move, moveDuration, token);
            finish(result);
          });
        });
      },
      [defaultDuration, executeSingleMove]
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
        const baseDuration = options?.duration ?? defaultDuration;
        const interMoveDelayMs = options?.interMoveDelayMs ?? 0;

        for (let i = 0; i < moves.length; i++) {
          if (runTokenRef.current !== token) {
            return false;
          }
          const move = moves[i];
          const duration = getMoveDuration(move, baseDuration);
          const result = await animateMove(move, { duration });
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
      [animateMove, defaultDuration, waitInterMoveDelay]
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
        cancel,
        reset,
        setCubies,
        getCubies,
      }),
      [animateMove, animateMoves, cancel, reset, setCubies, getCubies]
    );

    return (
      <Canvas
        camera={{ position: [4.8, 3.6, 8.2], fov: 42, near: 0.1, far: 50 }}
        shadows
        gl={{
          antialias: true,
          alpha: true,
          powerPreference: 'high-performance',
        }}
        className="cube-canvas"
      >
        <CubeScene
          cubies={internalCubies}
          controllerRef={controllerRef}
          onControllerFinished={commitMove}
        />
      </Canvas>
    );
  }
);
