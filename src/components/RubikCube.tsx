import {
  Component,
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ComponentRef,
  type ErrorInfo,
  type ReactNode,
  type RefObject,
} from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { Quaternion, Vector3, type Camera } from 'three';
import type { CubieState, Move } from '../lib/cubeState';
import { createSolvedCubeState } from '../lib/cubeState';
import {
  disposeGoldStudioEnvironment,
  getOrCreateGoldStudioEnvironment,
  setMirrorCubeColor,
  setMirrorGoldEnvMap,
} from '../lib/goldEnvironment';
import {
  applyAllGearVisuals,
  createGearRotationController,
  createSolvedGearState,
  gearPoses,
  getGearMoveDurationForSpeed,
  syncGearTransforms,
  type GearAnimationController,
  type GearMove,
  type GearPieceState,
} from '../lib/gearCube';
import {
  applyAllPyraminxVisuals,
  createPyraminxRotationController,
  createSolvedPyraminxState,
  getPyraminxMoveDurationForSpeed,
  pyraminxPoses,
  syncPyraminxTransforms,
  type PyraminxAnimationController,
  type PyraminxMove,
  type PyraminxPieceState,
} from '../lib/masterPyraminx';
import {
  DEFAULT_CUBE_MODE,
  DEFAULT_MIRROR_COLOR_ID,
  getMirrorColorOption,
  type CubeMode,
  type MirrorColorId,
} from '../lib/mirrorCube';
import {
  applyAllTwistyVisuals,
  createSolvedTwistyState,
  createTwistyRotationController,
  getTwistyMoveDurationForSpeed,
  syncTwistyTransforms,
  twistyPoses,
  type TwistyAnimationController,
} from '../lib/puzzles/genericEngine';
import {
  getTwistyPuzzleDefinition,
  isGenericPuzzleMode,
} from '../lib/puzzles/registry';
import type {
  GenericPuzzleMode,
  TwistyMove,
  TwistyPieceState,
} from '../lib/puzzles/types';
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
import {
  applyAllCubieVisuals,
  cubieTransforms,
  setTransformCubeMode,
  syncTransforms,
} from '../lib/transformStore';
import {
  createResilientWebGLRenderer,
  detectWebGLSupport,
} from '../lib/webglSupport';
import { AxisRings3D } from './AxisRings3D';
import { Cubie as CubieComponent } from './Cubie';
import { FallbackCubeCanvas } from './FallbackCubeCanvas';
import { GearCubePieces } from './GearCubePieces';
import { GenericPuzzlePieces } from './GenericPuzzlePieces';
import { MasterPyraminxPieces } from './MasterPyraminxPieces';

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
const CANVAS_CAMERA_CONFIG = {
  position: DEFAULT_CAMERA_POSITION,
  fov: 42,
  near: 0.1,
  far: 50,
};

type CanvasGLFactory = Extract<
  NonNullable<ComponentProps<typeof Canvas>['gl']>,
  (...args: never[]) => unknown
>;

const createCanvasRenderer: CanvasGLFactory = (defaultProps) =>
  createResilientWebGLRenderer(defaultProps.canvas as HTMLCanvasElement);

export interface RubikCubeHandle {
  animateMove: (
    move: Move,
    options?: AnimateMoveOptions
  ) => Promise<CubieState[] | null>;
  animateMoves: (
    moves: Move[],
    options?: AnimateMovesOptions
  ) => Promise<boolean>;
  animatePyraminxMove: (
    move: PyraminxMove,
    options?: AnimateMoveOptions
  ) => Promise<PyraminxPieceState[] | null>;
  animatePyraminxMoves: (
    moves: readonly PyraminxMove[],
    options?: AnimateMovesOptions
  ) => Promise<boolean>;
  animateGearMove: (
    move: GearMove,
    options?: AnimateMoveOptions
  ) => Promise<GearPieceState[] | null>;
  animateGearMoves: (
    moves: readonly GearMove[],
    options?: AnimateMovesOptions
  ) => Promise<boolean>;
  animateTwistyMove: (
    mode: GenericPuzzleMode,
    move: TwistyMove,
    options?: AnimateMoveOptions
  ) => Promise<TwistyPieceState[] | null>;
  animateTwistyMoves: (
    mode: GenericPuzzleMode,
    moves: readonly TwistyMove[],
    options?: AnimateMovesOptions
  ) => Promise<boolean>;
  setSpeed: (speed: number) => void;
  resetCamera: () => void;
  cancel: () => void;
  reset: () => void;
  setCubies: (next: CubieState[]) => void;
  getCubies: () => CubieState[];
  setPyraminxPieces: (next: PyraminxPieceState[]) => void;
  getPyraminxPieces: () => PyraminxPieceState[];
  setGearPieces: (next: GearPieceState[]) => void;
  getGearPieces: () => GearPieceState[];
  setTwistyPieces: (mode: GenericPuzzleMode, next: TwistyPieceState[]) => void;
  getTwistyPieces: () => TwistyPieceState[];
}

interface RubikCubeProps {
  cubies: CubieState[];
  speed: number;
  cubeMode?: CubeMode;
  mirrorColor?: MirrorColorId;
  onMoveComplete?: (result: CubieState[]) => void;
  onPyraminxMoveComplete?: (result: PyraminxPieceState[]) => void;
  onGearMoveComplete?: (result: GearPieceState[]) => void;
  onTwistyMoveComplete?: (result: TwistyPieceState[]) => void;
}

interface CameraResetState {
  active: boolean;
  elapsed: number;
  duration: number;
  startPos: Vector3;
  startTarget: Vector3;
  endPos: Vector3;
  endTarget: Vector3;
}

function createCameraResetState(): CameraResetState {
  return {
    active: false,
    elapsed: 0,
    duration: 0.45,
    startPos: new Vector3(...DEFAULT_CAMERA_POSITION),
    startTarget: new Vector3(...DEFAULT_CAMERA_TARGET),
    endPos: new Vector3(...DEFAULT_CAMERA_POSITION),
    endTarget: new Vector3(...DEFAULT_CAMERA_TARGET),
  };
}

interface CubeSceneProps {
  cubies: CubieState[];
  cubeMode: CubeMode;
  mirrorColor: MirrorColorId;
  controllerRef: RefObject<AnimationController | null>;
  pyraminxControllerRef: RefObject<PyraminxAnimationController | null>;
  gearControllerRef: RefObject<GearAnimationController | null>;
  twistyControllerRef: RefObject<TwistyAnimationController | null>;
  controlsRef: RefObject<ComponentRef<typeof OrbitControls> | null>;
  cameraResetRef: RefObject<CameraResetState>;
  speedRef: RefObject<number>;
  dynamicSpeedRef: RefObject<boolean>;
  restoreVersion: number;
  onControllerFinished: () => void;
  onPyraminxControllerFinished: () => void;
  onGearControllerFinished: () => void;
  onTwistyControllerFinished: () => void;
}

class WebGLErrorBoundary extends Component<
  { onError: (error: Error) => void; children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch(error: Error, _info: ErrorInfo): void {
    this.props.onError(error);
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return null;
    }
    return this.props.children;
  }
}

const RAD2DEG = 180 / Math.PI;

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

const CubeScene = memo(function CubeScene({
  cubies,
  cubeMode,
  mirrorColor,
  controllerRef,
  pyraminxControllerRef,
  gearControllerRef,
  twistyControllerRef,
  controlsRef,
  cameraResetRef,
  speedRef,
  dynamicSpeedRef,
  restoreVersion,
  onControllerFinished,
  onPyraminxControllerFinished,
  onGearControllerFinished,
  onTwistyControllerFinished,
}: CubeSceneProps) {
  const gl = useThree((state) => state.gl);

  useLayoutEffect(() => {
    setTransformCubeMode(cubeMode);
  }, [cubeMode]);

  useEffect(() => {
    setMirrorCubeColor(getMirrorColorOption(mirrorColor).hex);
  }, [mirrorColor]);

  useEffect(() => {
    if (cubeMode !== 'mirror-gold') {
      return;
    }
    const env = getOrCreateGoldStudioEnvironment(gl, restoreVersion);
    if (env) {
      setMirrorGoldEnvMap(env.texture);
    }
  }, [cubeMode, gl, restoreVersion]);

  useEffect(() => {
    return () => {
      setMirrorGoldEnvMap(null);
      disposeGoldStudioEnvironment(gl);
    };
  }, [gl]);

  const handleControlsStart = useCallback(() => {
    cameraResetRef.current.active = false;
  }, [cameraResetRef]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const cameraReset = cameraResetRef.current;

    if (cameraReset.active) {
      cameraReset.elapsed += dt;
      const t = Math.min(cameraReset.elapsed / cameraReset.duration, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      state.camera.position.lerpVectors(
        cameraReset.startPos,
        cameraReset.endPos,
        eased
      );
      if (controlsRef.current) {
        controlsRef.current.target.lerpVectors(
          cameraReset.startTarget,
          cameraReset.endTarget,
          eased
        );
        controlsRef.current.update();
      } else {
        state.camera.lookAt(cameraReset.endTarget);
      }
      if (t >= 1) {
        cameraReset.active = false;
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
    if (controller && !controller.isDone) {
      const finished = dynamicSpeedRef.current
        ? controller.update(dt, { speed: speedRef.current })
        : controller.update(dt);

      if (finished) {
        onControllerFinished();
      } else {
        for (const [id, t] of controller.getTransforms()) {
          cubieTransforms.set(id, t);
        }
        applyAllCubieVisuals();
      }
    }

    const pyraController = pyraminxControllerRef.current;
    if (pyraController && !pyraController.isDone) {
      const pyraFinished = dynamicSpeedRef.current
        ? pyraController.update(dt, { speed: speedRef.current })
        : pyraController.update(dt);

      if (pyraFinished) {
        onPyraminxControllerFinished();
      } else {
        for (const [id, pose] of pyraController.getPoses()) {
          pyraminxPoses.set(id, pose);
        }
        applyAllPyraminxVisuals();
      }
    }

    const gearController = gearControllerRef.current;
    if (gearController && !gearController.isDone) {
      const gearFinished = dynamicSpeedRef.current
        ? gearController.update(dt, { speed: speedRef.current })
        : gearController.update(dt);

      if (gearFinished) {
        onGearControllerFinished();
      } else {
        for (const [id, pose] of gearController.getPoses()) {
          gearPoses.set(id, pose);
        }
        applyAllGearVisuals();
      }
    }

    const twistyController = twistyControllerRef.current;
    if (twistyController && !twistyController.isDone) {
      const twistyFinished = dynamicSpeedRef.current
        ? twistyController.update(dt, { speed: speedRef.current })
        : twistyController.update(dt);

      if (twistyFinished) {
        onTwistyControllerFinished();
      } else {
        for (const [id, pose] of twistyController.getPoses()) {
          twistyPoses.set(id, pose);
        }
        applyAllTwistyVisuals();
      }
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
        onStart={handleControlsStart}
        enableDamping
        dampingFactor={0.06}
        rotateSpeed={0.65}
        minDistance={5.0}
        maxDistance={15.5}
        enablePan={false}
      />
      <group name="rubik-cube-root">
        {cubeMode === 'master-pyraminx' ? (
          <MasterPyraminxPieces />
        ) : cubeMode === 'gear-cube' ? (
          <GearCubePieces />
        ) : isGenericPuzzleMode(cubeMode) ? (
          <GenericPuzzlePieces mode={cubeMode} />
        ) : (
          cubies.map((cubie) => (
            <CubieComponent
              key={cubie.id}
              cubie={cubie}
              cubeMode={cubeMode}
            />
          ))
        )}
        <AxisRings3D restoreVersion={restoreVersion} />
      </group>
    </>
  );
});

export const RubikCube = memo(
  forwardRef<RubikCubeHandle, RubikCubeProps>(function RubikCube(
    {
      cubies,
      speed,
      cubeMode = DEFAULT_CUBE_MODE,
      mirrorColor = DEFAULT_MIRROR_COLOR_ID,
      onMoveComplete,
      onPyraminxMoveComplete,
      onGearMoveComplete,
      onTwistyMoveComplete,
    },
    ref
  ) {
    const [staticCubies] = useState<CubieState[]>(() => cubies);
    const [renderMode, setRenderMode] = useState<'webgl' | 'fallback'>(() =>
      detectWebGLSupport() ? 'webgl' : 'fallback'
    );
    const [contextLost, setContextLost] = useState(false);
    const [restoreVersion, setRestoreVersion] = useState(0);
    const [canvasKey, setCanvasKey] = useState(0);

    const cubiesRef = useRef<CubieState[]>(cubies);
    const pyraminxPiecesRef = useRef<PyraminxPieceState[]>(
      createSolvedPyraminxState()
    );
    const gearPiecesRef = useRef<GearPieceState[]>(createSolvedGearState());
    const twistyModeRef = useRef<GenericPuzzleMode>('pocket-2x2');
    const twistyPiecesRef = useRef<TwistyPieceState[]>(
      createSolvedTwistyState(getTwistyPuzzleDefinition('pocket-2x2'))
    );
    const speedRef = useRef<number>(speed);
    const activeDynamicSpeedRef = useRef<boolean>(false);

    const moveQueueRef = useRef(new MoveQueue());
    const controllerRef = useRef<AnimationController | null>(null);
    const pyraminxControllerRef = useRef<PyraminxAnimationController | null>(
      null
    );
    const gearControllerRef = useRef<GearAnimationController | null>(null);
    const twistyControllerRef = useRef<TwistyAnimationController | null>(null);
    const cameraRef = useRef<Camera | null>(null);
    const controlsRef = useRef<ComponentRef<typeof OrbitControls> | null>(null);
    const cameraResetRef = useRef<CameraResetState>(createCameraResetState());
    const fallbackResetSignalRef = useRef(0);
    const cleanupContextListenersRef = useRef<(() => void) | null>(null);
    const resolveMoveRef = useRef<((result: CubieState[] | null) => void) | null>(
      null
    );
    const resolvePyraminxMoveRef = useRef<
      ((result: PyraminxPieceState[] | null) => void) | null
    >(null);
    const resolveGearMoveRef = useRef<
      ((result: GearPieceState[] | null) => void) | null
    >(null);
    const resolveTwistyMoveRef = useRef<
      ((result: TwistyPieceState[] | null) => void) | null
    >(null);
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
      if (resolvePyraminxMoveRef.current) {
        const res = resolvePyraminxMoveRef.current;
        resolvePyraminxMoveRef.current = null;
        res(null);
      }
      if (resolveGearMoveRef.current) {
        const res = resolveGearMoveRef.current;
        resolveGearMoveRef.current = null;
        res(null);
      }
      if (resolveTwistyMoveRef.current) {
        const res = resolveTwistyMoveRef.current;
        resolveTwistyMoveRef.current = null;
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
      pyraminxControllerRef.current = null;
      gearControllerRef.current = null;
      twistyControllerRef.current = null;
      activeDynamicSpeedRef.current = false;
      clearPendingAborts();
      syncTransforms(cubiesRef.current);
      syncPyraminxTransforms(pyraminxPiecesRef.current);
      syncGearTransforms(gearPiecesRef.current);
      syncTwistyTransforms(twistyPiecesRef.current);
    }, [clearPendingAborts]);

    useEffect(() => {
      syncTransforms(cubiesRef.current);
      syncPyraminxTransforms(pyraminxPiecesRef.current);
      syncGearTransforms(gearPiecesRef.current);
      syncTwistyTransforms(twistyPiecesRef.current);
      const resetState = cameraResetRef.current;
      return () => {
        resetState.active = false;
        cleanupContextListenersRef.current?.();
        cleanupContextListenersRef.current = null;
        cancel();
      };
    }, [cancel]);

    const resetCamera = useCallback(() => {
      if (renderMode === 'fallback') {
        fallbackResetSignalRef.current += 1;
        return;
      }
      const resetState = cameraResetRef.current;
      if (cameraRef.current) {
        resetState.startPos.copy(cameraRef.current.position);
      } else {
        resetState.startPos.copy(resetState.endPos);
      }
      if (controlsRef.current) {
        resetState.startTarget.copy(controlsRef.current.target);
      } else {
        resetState.startTarget.copy(resetState.endTarget);
      }
      resetState.elapsed = 0;
      resetState.active = true;
    }, [renderMode]);

    const setCubies = useCallback(
      (next: CubieState[]) => {
        cancel();
        cubiesRef.current = next;
        syncTransforms(next);
      },
      [cancel]
    );

    const getCubies = useCallback(() => cubiesRef.current, []);

    const setPyraminxPieces = useCallback(
      (next: PyraminxPieceState[]) => {
        cancel();
        pyraminxPiecesRef.current = next;
        syncPyraminxTransforms(next);
      },
      [cancel]
    );

    const getPyraminxPieces = useCallback(() => pyraminxPiecesRef.current, []);

    const setGearPieces = useCallback(
      (next: GearPieceState[]) => {
        cancel();
        gearPiecesRef.current = next;
        syncGearTransforms(next);
      },
      [cancel]
    );

    const getGearPieces = useCallback(() => gearPiecesRef.current, []);

    const setTwistyPieces = useCallback(
      (mode: GenericPuzzleMode, next: TwistyPieceState[]) => {
        cancel();
        twistyModeRef.current = mode;
        twistyPiecesRef.current = next;
        syncTwistyTransforms(next);
      },
      [cancel]
    );

    const getTwistyPieces = useCallback(() => twistyPiecesRef.current, []);

    const commitTwistyMove = useCallback(() => {
      const controller = twistyControllerRef.current;
      if (!controller) return;
      const result = controller.getResult();
      twistyPiecesRef.current = result;
      syncTwistyTransforms(result);
      twistyControllerRef.current = null;
      activeDynamicSpeedRef.current = false;
      onTwistyMoveComplete?.(result);

      const resolve = resolveTwistyMoveRef.current;
      resolveTwistyMoveRef.current = null;
      resolve?.(result);
    }, [onTwistyMoveComplete]);

    const executeSingleTwistyMove = useCallback(
      (
        mode: GenericPuzzleMode,
        move: TwistyMove,
        moveDuration: number,
        dynamicSpeed: boolean,
        token: number
      ): Promise<TwistyPieceState[] | null> => {
        return new Promise((resolve) => {
          if (runTokenRef.current !== token) {
            resolve(null);
            return;
          }
          twistyModeRef.current = mode;
          activeDynamicSpeedRef.current = dynamicSpeed;
          const def = getTwistyPuzzleDefinition(mode);
          const controller = createTwistyRotationController(
            def,
            twistyPiecesRef.current,
            move,
            { duration: moveDuration }
          );
          twistyControllerRef.current = controller;
          resolveTwistyMoveRef.current = resolve;
        });
      },
      []
    );

    const animateTwistyMove = useCallback(
      (
        mode: GenericPuzzleMode,
        move: TwistyMove,
        options?: AnimateMoveOptions
      ): Promise<TwistyPieceState[] | null> => {
        const token = runTokenRef.current;
        const dynamicSpeed = options?.dynamicSpeed ?? false;
        const fallbackDuration = dynamicSpeed
          ? getTwistyMoveDurationForSpeed(move, speedRef.current)
          : ANIMATION_CONFIG.solveMoveDuration * (move.durationMultiplier ?? 1);
        const moveDuration = options?.duration ?? fallbackDuration;

        return new Promise((resolve) => {
          let settled = false;
          const finish = (value: TwistyPieceState[] | null) => {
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
            const result = await executeSingleTwistyMove(
              mode,
              move,
              Number.isFinite(moveDuration)
                ? moveDuration
                : ANIMATION_CONFIG.solveMoveDuration *
                    (move.durationMultiplier ?? 1),
              dynamicSpeed,
              token
            );
            finish(result);
          });
        });
      },
      [executeSingleTwistyMove]
    );

    const commitGearMove = useCallback(() => {
      const controller = gearControllerRef.current;
      if (!controller) return;
      const result = controller.getResult();
      gearPiecesRef.current = result;
      syncGearTransforms(result);
      gearControllerRef.current = null;
      activeDynamicSpeedRef.current = false;
      onGearMoveComplete?.(result);

      const resolve = resolveGearMoveRef.current;
      resolveGearMoveRef.current = null;
      resolve?.(result);
    }, [onGearMoveComplete]);

    const executeSingleGearMove = useCallback(
      (
        move: GearMove,
        moveDuration: number,
        dynamicSpeed: boolean,
        token: number
      ): Promise<GearPieceState[] | null> => {
        return new Promise((resolve) => {
          if (runTokenRef.current !== token) {
            resolve(null);
            return;
          }
          activeDynamicSpeedRef.current = dynamicSpeed;
          const controller = createGearRotationController(
            move,
            gearPiecesRef.current,
            { duration: moveDuration }
          );
          gearControllerRef.current = controller;
          resolveGearMoveRef.current = resolve;
        });
      },
      []
    );

    const animateGearMove = useCallback(
      (
        move: GearMove,
        options?: AnimateMoveOptions
      ): Promise<GearPieceState[] | null> => {
        const token = runTokenRef.current;
        const dynamicSpeed = options?.dynamicSpeed ?? false;
        const fallbackDuration = dynamicSpeed
          ? getGearMoveDurationForSpeed(speedRef.current)
          : ANIMATION_CONFIG.solveMoveDuration * 1.25;
        const moveDuration = options?.duration ?? fallbackDuration;

        return new Promise((resolve) => {
          let settled = false;
          const finish = (value: GearPieceState[] | null) => {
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
            const result = await executeSingleGearMove(
              move,
              Number.isFinite(moveDuration)
                ? moveDuration
                : ANIMATION_CONFIG.solveMoveDuration * 1.25,
              dynamicSpeed,
              token
            );
            finish(result);
          });
        });
      },
      [executeSingleGearMove]
    );

    const commitPyraminxMove = useCallback(() => {
      const controller = pyraminxControllerRef.current;
      if (!controller) return;
      const result = controller.getResult();
      pyraminxPiecesRef.current = result;
      syncPyraminxTransforms(result);
      pyraminxControllerRef.current = null;
      activeDynamicSpeedRef.current = false;
      onPyraminxMoveComplete?.(result);

      const resolve = resolvePyraminxMoveRef.current;
      resolvePyraminxMoveRef.current = null;
      resolve?.(result);
    }, [onPyraminxMoveComplete]);

    const executeSinglePyraminxMove = useCallback(
      (
        move: PyraminxMove,
        moveDuration: number,
        dynamicSpeed: boolean,
        token: number
      ): Promise<PyraminxPieceState[] | null> => {
        return new Promise((resolve) => {
          if (runTokenRef.current !== token) {
            resolve(null);
            return;
          }
          activeDynamicSpeedRef.current = dynamicSpeed;
          const controller = createPyraminxRotationController(
            move,
            pyraminxPiecesRef.current,
            { duration: moveDuration }
          );
          pyraminxControllerRef.current = controller;
          resolvePyraminxMoveRef.current = resolve;
        });
      },
      []
    );

    const animatePyraminxMove = useCallback(
      (
        move: PyraminxMove,
        options?: AnimateMoveOptions
      ): Promise<PyraminxPieceState[] | null> => {
        const token = runTokenRef.current;
        const dynamicSpeed = options?.dynamicSpeed ?? false;
        const fallbackDuration = dynamicSpeed
          ? getPyraminxMoveDurationForSpeed(speedRef.current)
          : ANIMATION_CONFIG.solveMoveDuration;
        const moveDuration = options?.duration ?? fallbackDuration;

        return new Promise((resolve) => {
          let settled = false;
          const finish = (value: PyraminxPieceState[] | null) => {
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
            const result = await executeSinglePyraminxMove(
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
      [executeSinglePyraminxMove]
    );

    const commitMove = useCallback(() => {
      const controller = controllerRef.current;
      if (!controller) return;
      const result = controller.getResult();
      cubiesRef.current = result;
      syncTransforms(result);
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

    const animatePyraminxMoves = useCallback(
      async (
        moves: readonly PyraminxMove[],
        options?: AnimateMovesOptions
      ): Promise<boolean> => {
        const token = runTokenRef.current;
        const dynamicSpeed = options?.dynamicSpeed ?? false;
        const baseDuration = options?.duration ?? ANIMATION_CONFIG.solveMoveDuration;
        const interMoveDelayMs = options?.interMoveDelayMs ?? 0;

        for (let i = 0; i < moves.length; i++) {
          if (runTokenRef.current !== token) {
            return false;
          }
          const result = await animatePyraminxMove(moves[i], {
            duration: dynamicSpeed ? undefined : baseDuration,
            dynamicSpeed,
          });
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
      [animatePyraminxMove, waitInterMoveDelay]
    );

    const animateGearMoves = useCallback(
      async (
        moves: readonly GearMove[],
        options?: AnimateMovesOptions
      ): Promise<boolean> => {
        const token = runTokenRef.current;
        const dynamicSpeed = options?.dynamicSpeed ?? false;
        const baseDuration =
          options?.duration ?? ANIMATION_CONFIG.solveMoveDuration * 1.25;
        const interMoveDelayMs = options?.interMoveDelayMs ?? 0;

        for (let i = 0; i < moves.length; i++) {
          if (runTokenRef.current !== token) {
            return false;
          }
          const result = await animateGearMove(moves[i], {
            duration: dynamicSpeed ? undefined : baseDuration,
            dynamicSpeed,
          });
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
      [animateGearMove, waitInterMoveDelay]
    );

    const animateTwistyMoves = useCallback(
      async (
        mode: GenericPuzzleMode,
        moves: readonly TwistyMove[],
        options?: AnimateMovesOptions
      ): Promise<boolean> => {
        const token = runTokenRef.current;
        const dynamicSpeed = options?.dynamicSpeed ?? false;
        const baseDuration = options?.duration ?? ANIMATION_CONFIG.solveMoveDuration;
        const interMoveDelayMs = options?.interMoveDelayMs ?? 0;

        for (let i = 0; i < moves.length; i++) {
          if (runTokenRef.current !== token) {
            return false;
          }
          const move = moves[i];
          const dur = dynamicSpeed
            ? undefined
            : baseDuration * (move.durationMultiplier ?? 1);
          const result = await animateTwistyMove(mode, move, {
            duration: dur,
            dynamicSpeed,
          });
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
      [animateTwistyMove, waitInterMoveDelay]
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
        animatePyraminxMove,
        animatePyraminxMoves,
        animateGearMove,
        animateGearMoves,
        animateTwistyMove,
        animateTwistyMoves,
        setSpeed,
        resetCamera,
        cancel,
        reset,
        setCubies,
        getCubies,
        setPyraminxPieces,
        getPyraminxPieces,
        setGearPieces,
        getGearPieces,
        setTwistyPieces,
        getTwistyPieces,
      }),
      [
        animateMove,
        animateMoves,
        animatePyraminxMove,
        animatePyraminxMoves,
        animateGearMove,
        animateGearMoves,
        animateTwistyMove,
        animateTwistyMoves,
        setSpeed,
        resetCamera,
        cancel,
        reset,
        setCubies,
        getCubies,
        setPyraminxPieces,
        getPyraminxPieces,
        setGearPieces,
        getGearPieces,
        setTwistyPieces,
        getTwistyPieces,
      ]
    );

    const handleWebGLError = useCallback((_error: Error) => {
      cleanupContextListenersRef.current?.();
      cleanupContextListenersRef.current = null;
      setContextLost(false);
      setRenderMode('fallback');
    }, []);

    const handleReinitWebGL = useCallback(() => {
      cleanupContextListenersRef.current?.();
      cleanupContextListenersRef.current = null;
      setContextLost(false);
      if (detectWebGLSupport()) {
        setRenderMode('webgl');
        setCanvasKey((k) => k + 1);
      } else {
        setRenderMode('fallback');
      }
    }, []);

    const handleCanvasCreated = useCallback(
      ({
        camera,
        gl,
        invalidate,
      }: {
        camera: Camera;
        gl: { domElement: HTMLCanvasElement };
        invalidate: () => void;
      }) => {
        cameraRef.current = camera;
        syncTransforms(cubiesRef.current);
        syncPyraminxTransforms(pyraminxPiecesRef.current);
        syncGearTransforms(gearPiecesRef.current);
        syncTwistyTransforms(twistyPiecesRef.current);

        cleanupContextListenersRef.current?.();
        const domElement = gl.domElement;
        const onContextLost = (event: Event) => {
          event.preventDefault();
          setContextLost(true);
        };
        const onContextRestored = () => {
          setContextLost(false);
          syncTransforms(cubiesRef.current);
          syncPyraminxTransforms(pyraminxPiecesRef.current);
          syncGearTransforms(gearPiecesRef.current);
          syncTwistyTransforms(twistyPiecesRef.current);
          setRestoreVersion((v) => v + 1);
          invalidate();
        };
        domElement.addEventListener('webglcontextlost', onContextLost);
        domElement.addEventListener('webglcontextrestored', onContextRestored);
        cleanupContextListenersRef.current = () => {
          domElement.removeEventListener('webglcontextlost', onContextLost);
          domElement.removeEventListener(
            'webglcontextrestored',
            onContextRestored
          );
        };
      },
      []
    );

    if (renderMode === 'fallback') {
      return (
        <FallbackCubeCanvas
          cubiesRef={cubiesRef}
          controllerRef={controllerRef}
          pyraminxPiecesRef={pyraminxPiecesRef}
          pyraminxControllerRef={pyraminxControllerRef}
          gearPiecesRef={gearPiecesRef}
          gearControllerRef={gearControllerRef}
          twistyPiecesRef={twistyPiecesRef}
          twistyControllerRef={twistyControllerRef}
          speedRef={speedRef}
          dynamicSpeedRef={activeDynamicSpeedRef}
          resetSignalRef={fallbackResetSignalRef}
          cubeMode={cubeMode}
          mirrorColor={mirrorColor}
          onControllerFinished={commitMove}
          onPyraminxControllerFinished={commitPyraminxMove}
          onGearControllerFinished={commitGearMove}
          onTwistyControllerFinished={commitTwistyMove}
        />
      );
    }

    return (
      <div className="relative h-full w-full">
        <WebGLErrorBoundary key={canvasKey} onError={handleWebGLError}>
          <Canvas
            key={canvasKey}
            camera={CANVAS_CAMERA_CONFIG}
            onCreated={handleCanvasCreated}
            shadows
            gl={createCanvasRenderer}
            className="w-full h-full block touch-none"
          >
            <CubeScene
              cubies={staticCubies}
              cubeMode={cubeMode}
              mirrorColor={mirrorColor}
              controllerRef={controllerRef}
              pyraminxControllerRef={pyraminxControllerRef}
              gearControllerRef={gearControllerRef}
              twistyControllerRef={twistyControllerRef}
              controlsRef={controlsRef}
              cameraResetRef={cameraResetRef}
              speedRef={speedRef}
              dynamicSpeedRef={activeDynamicSpeedRef}
              restoreVersion={restoreVersion}
              onControllerFinished={commitMove}
              onPyraminxControllerFinished={commitPyraminxMove}
              onGearControllerFinished={commitGearMove}
              onTwistyControllerFinished={commitTwistyMove}
            />
          </Canvas>
        </WebGLErrorBoundary>

        {contextLost && (
          <div
            data-testid="webgl-context-lost-banner"
            className="absolute inset-0 z-30 flex items-center justify-center bg-black/80 p-4"
          >
            <div className="codec-panel max-w-sm border border-codec-amber/60 p-4 text-center">
              <div className="text-xs font-bold tracking-[0.2em] text-codec-amber">
                WEBGL CONTEXT LOST // AWAITING RESTORE
              </div>
              <p className="mt-1.5 text-[11px] tracking-[0.12em] text-codec-green/75">
                GPU RENDER PIPELINE INTERRUPTED. REINITIALIZE WEBGL OR SWITCH TO
                SOFTWARE-3D MODE.
              </p>
              <div className="mt-3 flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={handleReinitWebGL}
                  className="codec-btn px-2.5 py-1 text-[10px]"
                >
                  REINIT WEBGL
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setContextLost(false);
                    setRenderMode('fallback');
                  }}
                  className="codec-btn codec-btn-solid px-2.5 py-1 text-[10px]"
                >
                  USE SW-3D
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  })
);
