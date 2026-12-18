import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Controls } from './components/Controls';
import { Header } from './components/Header';
import { RubikCube, type RubikCubeHandle } from './components/RubikCube';
import { CodecFooter } from './components/codec/CodecFooter';
import { getFooterSolverLabel } from './lib/solverLabels';
import { CubeSelector } from './components/codec/CubeSelector';
import { MoveHistoryBar } from './components/codec/MoveHistoryBar';
import { CRTNoiseOverlay, ScanlineOverlay } from './components/codec/Overlays';
import { OrientationHud } from './components/codec/OrientationHud';
import { applyMoves, createSolvedCubeState, isSolved } from './lib/cubeState';
import type { CubieState, Move, Position } from './lib/cubeState';
import {
  applyGearMoves,
  buildGearNavigationSteps,
  createSolvedGearState,
  generateGearScramble,
  gearMoveToNotation,
  getGearMoveDurationForSpeed,
  isGearSolved,
  verifyGearSolution,
  type GearMove,
  type GearPieceState,
} from './lib/gearCube';
import {
  applyPyraminxMoves,
  buildPyraminxNavigationSteps,
  createSolvedPyraminxState,
  generatePyraminxScramble,
  getPyraminxMoveDurationForSpeed,
  isPyraminxSolved,
  pyraminxMoveToNotation,
  verifyPyraminxSolution,
  type PyraminxMove,
  type PyraminxPieceState,
} from './lib/masterPyraminx';
import {
  DEFAULT_CUBE_MODE,
  DEFAULT_MIRROR_COLOR_ID,
  type CubeMode,
  type MirrorColorId,
} from './lib/mirrorCube';
import {
  applyTwistyMoves,
  buildTwistyNavigationSteps,
  cloneTwistyPieces,
  createSolvedTwistyState,
  generateTwistyScramble,
  getTwistyMoveDurationForSpeed,
  isTwistySolved,
  verifyTwistySolution,
} from './lib/puzzles/genericEngine';
import {
  getTwistyPuzzleDefinition,
  isGenericPuzzleMode,
} from './lib/puzzles/registry';
import type {
  GenericPuzzleMode,
  TwistyMove,
  TwistyPieceState,
} from './lib/puzzles/types';
import {
  canShuffleForStatus,
  canSolveForStatus,
  createIdlePlaybackProgress,
  createPlaybackProgress,
  type CubeAppStatus,
  type PlaybackProgress,
} from './lib/playbackState';
import { ANIMATION_CONFIG } from './lib/rotationEngine';
import {
  buildMoveNavigationSteps,
  getNavigationStepTiming,
} from './lib/moveNavigation';
import { generateScramble } from './lib/scrambleGenerator';
import { SolutionPlayer } from './lib/solutionPlayer';
import { solveCube, type SolveResponse } from './lib/solver/cubeSolver';
import type {
  WorkerSolveRequest,
  WorkerSolveResponse,
} from './lib/solver/solverWorker';
import { verifySolution } from './lib/solver/solutionVerifier';
import {
  solveGearCubeState,
  solveMasterPyraminxState,
  solveTwistyPuzzleState,
  type StateSolveResult,
} from './lib/solvers';
import {
  DEFAULT_SPEED,
  getSpeedTiming,
  isPausedSpeed,
  normalizeSpeed,
} from './lib/speedControl';

function cloneCubies(cubies: CubieState[]): CubieState[] {
  return cubies.map((c) => ({
    id: c.id,
    position: [...c.position] as Position,
    stickers: c.stickers.map((s) => ({ ...s })),
  }));
}

function clonePyraminxPieces(
  pieces: readonly PyraminxPieceState[]
): PyraminxPieceState[] {
  return pieces.map((p) => ({
    id: p.id,
    coords: [...p.coords] as [number, number, number, number],
    quat: [...p.quat] as [number, number, number, number],
  }));
}

function cloneGearPieces(
  pieces: readonly GearPieceState[]
): GearPieceState[] {
  return pieces.map((p) => ({
    id: p.id,
    position: [...p.position] as [number, number, number],
    quat: [...p.quat] as [number, number, number, number],
  }));
}

function createSequencePlaybackProgress(
  totalMoves: number,
  completedMoves: number,
  isPlaying: boolean
): PlaybackProgress {
  const completed = Math.max(0, Math.min(completedMoves, totalMoves));
  const remainingMoves = totalMoves - completed;
  const isComplete = !isPlaying && completed === totalMoves;
  const progressPercent =
    totalMoves === 0
      ? isComplete
        ? 100
        : 0
      : Number(((completed / totalMoves) * 100).toFixed(1));

  return {
    totalMoves,
    completedMoves: completed,
    remainingMoves,
    currentMoveIndex: completed,
    currentMove: null,
    progressPercent,
    isPlaying,
    isComplete,
  };
}

export default function App() {
  const [cubeMode, setCubeMode] = useState<CubeMode>(DEFAULT_CUBE_MODE);
  const [mirrorColor, setMirrorColor] = useState<MirrorColorId>(
    DEFAULT_MIRROR_COLOR_ID
  );
  const [speed, setSpeed] = useState<number>(DEFAULT_SPEED);
  const [status, setStatus] = useState<CubeAppStatus>('Ready');
  const [moveCount, setMoveCount] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [scrambleNotation, setScrambleNotation] = useState('');
  const [solutionMoves, setSolutionMoves] = useState<Move[]>([]);
  const [solutionNotation, setSolutionNotation] = useState('');
  const [solutionMoveCount, setSolutionMoveCount] = useState(0);
  const [solutionVerified, setSolutionVerified] = useState(false);
  const [solutionMs, setSolutionMs] = useState(0);
  const [playbackProgress, setPlaybackProgress] = useState<PlaybackProgress>(
    createIdlePlaybackProgress
  );
  const [pyraminxSolutionMoves, setPyraminxSolutionMoves] = useState<
    PyraminxMove[]
  >([]);
  const [pyraminxCurrentMove, setPyraminxCurrentMove] =
    useState<PyraminxMove | null>(null);
  const [gearSolutionMoves, setGearSolutionMoves] = useState<GearMove[]>([]);
  const [gearCurrentMove, setGearCurrentMove] = useState<GearMove | null>(null);
  const [twistySolutionMoves, setTwistySolutionMoves] = useState<TwistyMove[]>(
    []
  );
  const [twistyCurrentMove, setTwistyCurrentMove] = useState<TwistyMove | null>(
    null
  );
  const [navigatingSegmentIndex, setNavigatingSegmentIndex] = useState<
    number | null
  >(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const rubikRef = useRef<RubikCubeHandle>(null);
  const workerRef = useRef<Worker | null>(null);
  const workerRequestIdRef = useRef(0);
  const pendingWorkerRequestsRef = useRef<
    Map<number, { resolve: (value: unknown) => void; fallback: () => unknown }>
  >(new Map());
  const solutionPlayerRef = useRef<SolutionPlayer>(new SolutionPlayer());
  const solutionInitialCubiesRef = useRef<CubieState[] | null>(null);
  const completedMovesRef = useRef(0);

  const pyraminxInitialPiecesRef = useRef<PyraminxPieceState[] | null>(null);
  const pyraminxPiecesRef = useRef<PyraminxPieceState[]>(
    createSolvedPyraminxState()
  );
  const pyraminxCompletedMovesRef = useRef(0);
  const pyraminxPlayingRef = useRef(false);

  const gearInitialPiecesRef = useRef<GearPieceState[] | null>(null);
  const gearPiecesRef = useRef<GearPieceState[]>(createSolvedGearState());
  const gearCompletedMovesRef = useRef(0);
  const gearPlayingRef = useRef(false);

  const twistyInitialPiecesRef = useRef<TwistyPieceState[] | null>(null);
  const twistyPiecesRef = useRef<TwistyPieceState[]>([]);
  const twistyCompletedMovesRef = useRef(0);
  const twistyPlayingRef = useRef(false);

  const sequenceResumeResolverRef = useRef<(() => void) | null>(null);

  const resumeAfterNavRef = useRef(false);
  const navDelayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const navDelayResolverRef = useRef<(() => void) | null>(null);
  const playbackSessionRef = useRef(0);
  const speedRef = useRef<number>(DEFAULT_SPEED);
  const busyRef = useRef(false);
  const unmountedRef = useRef(false);
  const [initialCubies] = useState<CubieState[]>(() =>
    createSolvedCubeState()
  );
  const cubiesRef = useRef<CubieState[]>(initialCubies);

  const clearNavDelay = useCallback(() => {
    if (navDelayTimerRef.current !== null) {
      clearTimeout(navDelayTimerRef.current);
      navDelayTimerRef.current = null;
    }
    if (navDelayResolverRef.current) {
      const resolve = navDelayResolverRef.current;
      navDelayResolverRef.current = null;
      resolve();
    }
  }, []);

  const clearSequenceResume = useCallback(() => {
    if (sequenceResumeResolverRef.current) {
      const resolve = sequenceResumeResolverRef.current;
      sequenceResumeResolverRef.current = null;
      resolve();
    }
  }, []);

  const waitWhileSequencePaused = useCallback(
    (sessionToken: number): Promise<void> => {
      if (
        !isPausedSpeed(speedRef.current) ||
        unmountedRef.current ||
        playbackSessionRef.current !== sessionToken
      ) {
        return Promise.resolve();
      }
      return new Promise((resolve) => {
        sequenceResumeResolverRef.current = resolve;
      });
    },
    []
  );

  const waitNavDelay = useCallback((ms: number, sessionToken: number): Promise<void> => {
    if (ms <= 0 || unmountedRef.current || playbackSessionRef.current !== sessionToken) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      navDelayResolverRef.current = resolve;
      navDelayTimerRef.current = setTimeout(() => {
        navDelayTimerRef.current = null;
        const done = navDelayResolverRef.current;
        navDelayResolverRef.current = null;
        done?.();
      }, ms);
    });
  }, []);

  useEffect(() => {
    unmountedRef.current = false;
    const player = solutionPlayerRef.current;
    const rubik = rubikRef.current;

    let worker: Worker | null = null;
    const pendingMap = pendingWorkerRequestsRef.current;

    const handleWorkerMessage = (event: MessageEvent<WorkerSolveResponse>) => {
      const data = event.data;
      if (data && typeof data === 'object' && 'requestId' in data) {
        const entry = pendingMap.get(data.requestId);
        if (entry) {
          pendingMap.delete(data.requestId);
          entry.resolve(data.result);
        }
      }
    };

    const handleWorkerError = () => {
      const entries = Array.from(pendingMap.entries());
      pendingMap.clear();
      for (const [, entry] of entries) {
        entry.resolve(entry.fallback());
      }
    };

    try {
      worker = new Worker(
        new URL('./lib/solver/solverWorker.ts', import.meta.url),
        { type: 'module' }
      );
      worker.addEventListener('message', handleWorkerMessage);
      worker.addEventListener('error', handleWorkerError);
      workerRef.current = worker;
    } catch {
      workerRef.current = null;
    }

    return () => {
      unmountedRef.current = true;
      clearNavDelay();
      clearSequenceResume();
      player.cancel();
      rubik?.cancel();
      if (worker) {
        worker.removeEventListener('message', handleWorkerMessage);
        worker.removeEventListener('error', handleWorkerError);
        worker.terminate();
      }
      pendingMap.clear();
      workerRef.current = null;
    };
  }, [clearNavDelay, clearSequenceResume]);

  // Elapsed solving timer: ticks only while actively Solving, freezes cleanly when Paused
  useEffect(() => {
    if (status !== 'Solving') {
      return;
    }
    let lastTick = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      const dt = now - lastTick;
      lastTick = now;
      setElapsedMs((prev) => prev + dt);
    }, 100);
    return () => {
      window.clearInterval(id);
    };
  }, [status]);

  const handleSpeedChange = useCallback(
    (nextSpeed: number) => {
      const normalized = normalizeSpeed(nextSpeed);
      speedRef.current = normalized;
      setSpeed(normalized);
      rubikRef.current?.setSpeed(normalized);
      solutionPlayerRef.current.setSpeed(normalized);
      if (
        pyraminxPlayingRef.current ||
        gearPlayingRef.current ||
        twistyPlayingRef.current
      ) {
        if (normalized === 0) {
          clearNavDelay();
          setStatus('Paused');
        } else {
          setStatus('Solving');
          clearSequenceResume();
        }
      }
      if (resumeAfterNavRef.current) {
        setStatus(normalized === 0 ? 'Paused' : 'Solving');
      }
    },
    [clearNavDelay, clearSequenceResume]
  );

  const handleSelectCubeMode = useCallback(
    (nextMode: CubeMode) => {
      if (nextMode === cubeMode) return;

      const isCube3x3 = (m: CubeMode) => m === 'rubik' || m === 'mirror-gold';
      if (isCube3x3(cubeMode) && isCube3x3(nextMode)) {
        setCubeMode(nextMode);
        return;
      }

      playbackSessionRef.current += 1;
      clearNavDelay();
      clearSequenceResume();
      pyraminxPlayingRef.current = false;
      gearPlayingRef.current = false;
      twistyPlayingRef.current = false;
      resumeAfterNavRef.current = false;
      busyRef.current = false;
      solutionPlayerRef.current.cancel();
      rubikRef.current?.cancel();

      setNavigatingSegmentIndex(null);
      setErrorMessage(null);
      setStatus('Ready');
      setMoveCount(0);
      setElapsedMs(0);
      setScrambleNotation('');
      setSolutionNotation('');
      setSolutionMoveCount(0);
      setSolutionVerified(false);
      setSolutionMs(0);
      setPlaybackProgress(createIdlePlaybackProgress());
      setPyraminxCurrentMove(null);
      setGearCurrentMove(null);
      setTwistyCurrentMove(null);

      if (nextMode === 'master-pyraminx') {
        const solvedPyraminx = createSolvedPyraminxState();
        pyraminxPiecesRef.current = solvedPyraminx;
        pyraminxInitialPiecesRef.current = null;
        pyraminxCompletedMovesRef.current = 0;
        setPyraminxSolutionMoves([]);
        rubikRef.current?.setPyraminxPieces(solvedPyraminx);
      } else if (nextMode === 'gear-cube') {
        const solvedGear = createSolvedGearState();
        gearPiecesRef.current = solvedGear;
        gearInitialPiecesRef.current = null;
        gearCompletedMovesRef.current = 0;
        setGearSolutionMoves([]);
        rubikRef.current?.setGearPieces(solvedGear);
      } else if (isGenericPuzzleMode(nextMode)) {
        const def = getTwistyPuzzleDefinition(nextMode);
        const solvedTwisty = createSolvedTwistyState(def);
        twistyPiecesRef.current = solvedTwisty;
        twistyInitialPiecesRef.current = null;
        twistyCompletedMovesRef.current = 0;
        setTwistySolutionMoves([]);
        rubikRef.current?.setTwistyPieces(nextMode, solvedTwisty);
      } else {
        const solvedCubies = createSolvedCubeState();
        cubiesRef.current = solvedCubies;
        solutionInitialCubiesRef.current = null;
        completedMovesRef.current = 0;
        setSolutionMoves([]);
        rubikRef.current?.setCubies(solvedCubies);
      }

      setCubeMode(nextMode);
    },
    [cubeMode, clearNavDelay, clearSequenceResume]
  );

  const handleResetCamera = useCallback(() => {
    rubikRef.current?.resetCamera();
  }, []);

  // Keyboard shortcut: 'R' resets camera to neutral POV when not typing in inputs
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key !== 'r' && event.key !== 'R') return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      handleResetCamera();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleResetCamera]);

  const dispatchWorkerSolve = useCallback(
    <TResult,>(
      buildRequest: (requestId: number) => WorkerSolveRequest,
      fallback: () => TResult
    ): Promise<TResult> => {
      const worker = workerRef.current;
      if (worker) {
        const requestId = ++workerRequestIdRef.current;
        return new Promise<TResult>((resolve) => {
          pendingWorkerRequestsRef.current.set(requestId, {
            resolve: resolve as (value: unknown) => void,
            fallback,
          });
          try {
            worker.postMessage(buildRequest(requestId));
          } catch {
            pendingWorkerRequestsRef.current.delete(requestId);
            setTimeout(() => resolve(fallback()), 0);
          }
        });
      }

      return new Promise<TResult>((resolve) => {
        setTimeout(() => {
          resolve(fallback());
        }, 0);
      });
    },
    []
  );

  const solveCubeAsync = useCallback(
    (snapshot: CubieState[]): Promise<SolveResponse> =>
      dispatchWorkerSolve(
        (requestId) => ({ kind: 'rubik-3x3', requestId, cubies: snapshot }),
        () => solveCube(snapshot)
      ),
    [dispatchWorkerSolve]
  );

  const solveMasterPyraminxAsync = useCallback(
    (snapshot: PyraminxPieceState[]): Promise<StateSolveResult<PyraminxMove>> =>
      dispatchWorkerSolve(
        (requestId) => ({ kind: 'master-pyraminx', requestId, pieces: snapshot }),
        () => solveMasterPyraminxState(snapshot)
      ),
    [dispatchWorkerSolve]
  );

  const solveGearCubeAsync = useCallback(
    (snapshot: GearPieceState[]): Promise<StateSolveResult<GearMove>> =>
      dispatchWorkerSolve(
        (requestId) => ({ kind: 'gear-cube', requestId, pieces: snapshot }),
        () => solveGearCubeState(snapshot)
      ),
    [dispatchWorkerSolve]
  );

  const solveTwistyAsync = useCallback(
    (
      mode: GenericPuzzleMode,
      snapshot: TwistyPieceState[]
    ): Promise<StateSolveResult<TwistyMove>> =>
      dispatchWorkerSolve(
        (requestId) => ({ kind: 'twisty', requestId, mode, pieces: snapshot }),
        () => solveTwistyPuzzleState(mode, snapshot)
      ),
    [dispatchWorkerSolve]
  );

  const handleMoveComplete = useCallback((result: CubieState[]) => {
    if (unmountedRef.current) return;
    cubiesRef.current = result;
    setMoveCount((n) => n + 1);
  }, []);

  const handlePyraminxMoveComplete = useCallback(
    (result: PyraminxPieceState[]) => {
      if (unmountedRef.current) return;
      pyraminxPiecesRef.current = result;
      setMoveCount((n) => n + 1);
    },
    []
  );

  const handleGearMoveComplete = useCallback((result: GearPieceState[]) => {
    if (unmountedRef.current) return;
    gearPiecesRef.current = result;
    setMoveCount((n) => n + 1);
  }, []);

  const handleTwistyMoveComplete = useCallback((result: TwistyPieceState[]) => {
    if (unmountedRef.current) return;
    twistyPiecesRef.current = result;
    setMoveCount((n) => n + 1);
  }, []);

  const playCustomSequence = useCallback(
    async <TState, TMove>(params: {
      initialForStart: TState;
      moves: readonly TMove[];
      startIndex: number;
      sessionToken: number;
      playingRef: { current: boolean };
      completedRef: { current: number };
      stateRef: { current: TState };
      animateMove: (move: TMove) => Promise<TState | null> | undefined;
      isSolvedFn: (state: TState) => boolean;
      setCurrentMove: (move: TMove | null) => void;
      errorLabel: string;
    }) => {
      const {
        initialForStart,
        moves,
        startIndex,
        sessionToken,
        playingRef,
        completedRef,
        stateRef,
        animateMove,
        isSolvedFn,
        setCurrentMove,
        errorLabel,
      } = params;

      playingRef.current = true;
      let currentState = initialForStart;
      let completed = Math.max(0, Math.min(startIndex, moves.length));

      try {
        setCurrentMove(moves[completed] ?? null);
        setPlaybackProgress(
          createSequencePlaybackProgress(moves.length, completed, true)
        );

        for (let i = completed; i < moves.length; i++) {
          if (
            unmountedRef.current ||
            playbackSessionRef.current !== sessionToken
          ) {
            return;
          }

          if (isPausedSpeed(speedRef.current)) {
            setStatus('Paused');
            await waitWhileSequencePaused(sessionToken);
            if (
              unmountedRef.current ||
              playbackSessionRef.current !== sessionToken
            ) {
              return;
            }
          }

          setStatus('Solving');
          setCurrentMove(moves[i]);
          const nextState = await animateMove(moves[i]);

          if (
            !nextState ||
            unmountedRef.current ||
            playbackSessionRef.current !== sessionToken
          ) {
            return;
          }

          currentState = nextState;
          completed = i + 1;
          completedRef.current = completed;
          stateRef.current = nextState;
          const stillPlaying = completed < moves.length;
          setCurrentMove(stillPlaying ? moves[completed] : null);
          setPlaybackProgress(
            createSequencePlaybackProgress(moves.length, completed, stillPlaying)
          );

          if (stillPlaying) {
            if (isPausedSpeed(speedRef.current)) {
              setStatus('Paused');
              await waitWhileSequencePaused(sessionToken);
            } else {
              const delayMs = getSpeedTiming(speedRef.current).interMoveDelayMs;
              if (Number.isFinite(delayMs) && delayMs > 0) {
                await waitNavDelay(delayMs, sessionToken);
              }
              if (
                isPausedSpeed(speedRef.current) &&
                !unmountedRef.current &&
                playbackSessionRef.current === sessionToken
              ) {
                setStatus('Paused');
                await waitWhileSequencePaused(sessionToken);
              }
            }
          }
        }

        if (
          unmountedRef.current ||
          playbackSessionRef.current !== sessionToken
        ) {
          return;
        }

        if (isSolvedFn(currentState)) {
          setCurrentMove(null);
          setPlaybackProgress(
            createSequencePlaybackProgress(moves.length, moves.length, false)
          );
          setStatus('Solved');
        } else {
          setStatus('Error');
          setErrorMessage(errorLabel);
        }
      } catch (err) {
        if (
          !unmountedRef.current &&
          playbackSessionRef.current === sessionToken
        ) {
          setStatus('Error');
          setErrorMessage(
            err instanceof Error ? err.message : 'Unexpected solving error'
          );
        }
      } finally {
        if (playbackSessionRef.current === sessionToken) {
          playingRef.current = false;
          busyRef.current = false;
        }
      }
    },
    [waitNavDelay, waitWhileSequencePaused]
  );

  const playPyraminxFromIndex = useCallback(
    (
      initialForStart: PyraminxPieceState[],
      moves: readonly PyraminxMove[],
      startIndex: number,
      sessionToken: number
    ) =>
      playCustomSequence({
        initialForStart: clonePyraminxPieces(initialForStart),
        moves,
        startIndex,
        sessionToken,
        playingRef: pyraminxPlayingRef,
        completedRef: pyraminxCompletedMovesRef,
        stateRef: pyraminxPiecesRef,
        animateMove: (move) =>
          rubikRef.current?.animatePyraminxMove(move, { dynamicSpeed: true }),
        isSolvedFn: isPyraminxSolved,
        setCurrentMove: setPyraminxCurrentMove,
        errorLabel: 'Master Pyraminx playback failed to reach solved state',
      }),
    [playCustomSequence]
  );

  const playGearFromIndex = useCallback(
    (
      initialForStart: GearPieceState[],
      moves: readonly GearMove[],
      startIndex: number,
      sessionToken: number
    ) =>
      playCustomSequence({
        initialForStart: cloneGearPieces(initialForStart),
        moves,
        startIndex,
        sessionToken,
        playingRef: gearPlayingRef,
        completedRef: gearCompletedMovesRef,
        stateRef: gearPiecesRef,
        animateMove: (move) =>
          rubikRef.current?.animateGearMove(move, { dynamicSpeed: true }),
        isSolvedFn: isGearSolved,
        setCurrentMove: setGearCurrentMove,
        errorLabel: 'Gear Cube playback failed to reach solved state',
      }),
    [playCustomSequence]
  );

  const playTwistyFromIndex = useCallback(
    (
      mode: GenericPuzzleMode,
      initialForStart: TwistyPieceState[],
      moves: readonly TwistyMove[],
      startIndex: number,
      sessionToken: number
    ) => {
      const def = getTwistyPuzzleDefinition(mode);
      return playCustomSequence({
        initialForStart: cloneTwistyPieces(initialForStart),
        moves,
        startIndex,
        sessionToken,
        playingRef: twistyPlayingRef,
        completedRef: twistyCompletedMovesRef,
        stateRef: twistyPiecesRef,
        animateMove: (move) =>
          rubikRef.current?.animateTwistyMove(mode, move, { dynamicSpeed: true }),
        isSolvedFn: (pieces) => isTwistySolved(def, pieces),
        setCurrentMove: setTwistyCurrentMove,
        errorLabel: `${def.label} playback failed to reach solved state`,
      });
    },
    [playCustomSequence]
  );

  const playSolutionFromIndex = useCallback(
    async (
      initialForStart: CubieState[],
      moves: Move[],
      startIndex: number,
      sessionToken: number
    ) => {
      try {
        const runResult = await solutionPlayerRef.current.play({
          initialCubies: initialForStart,
          moves,
          startIndex,
          initialSpeed: speedRef.current,
          useDynamicDelay: true,
          executeMove: async (move) => {
            const rubik = rubikRef.current;
            if (!rubik || playbackSessionRef.current !== sessionToken) {
              return null;
            }
            return rubik.animateMove(move, { dynamicSpeed: true });
          },
          onProgress: (progress) => {
            if (!unmountedRef.current && playbackSessionRef.current === sessionToken) {
              completedMovesRef.current = progress.completedMoves;
              setPlaybackProgress(progress);
            }
          },
          onMoveComplete: (nextCubies, progress) => {
            if (!unmountedRef.current && playbackSessionRef.current === sessionToken) {
              completedMovesRef.current = progress.completedMoves;
              cubiesRef.current = nextCubies;
              setPlaybackProgress(progress);
            }
          },
          onPauseChange: (paused) => {
            if (!unmountedRef.current && playbackSessionRef.current === sessionToken) {
              setStatus(paused ? 'Paused' : 'Solving');
            }
          },
        });

        if (unmountedRef.current || playbackSessionRef.current !== sessionToken) {
          return;
        }

        if (runResult.status === 'completed' && isSolved(runResult.finalCubies)) {
          completedMovesRef.current = runResult.progress.completedMoves;
          cubiesRef.current = runResult.finalCubies;
          setPlaybackProgress(runResult.progress);
          setStatus('Solved');
        } else if (runResult.status !== 'cancelled') {
          setStatus('Error');
          setErrorMessage(
            runResult.error ?? 'Solution playback failed to reach solved state'
          );
        }
      } catch (err) {
        if (!unmountedRef.current && playbackSessionRef.current === sessionToken) {
          setStatus('Error');
          setErrorMessage(
            err instanceof Error ? err.message : 'Unexpected solving error'
          );
        }
      } finally {
        if (playbackSessionRef.current === sessionToken) {
          busyRef.current = false;
        }
      }
    },
    []
  );

  const handleShuffle = useCallback(async () => {
    if (busyRef.current || !canShuffleForStatus(status)) return;
    busyRef.current = true;
    const sessionToken = ++playbackSessionRef.current;

    try {
      clearNavDelay();
      clearSequenceResume();
      pyraminxPlayingRef.current = false;
      gearPlayingRef.current = false;
      twistyPlayingRef.current = false;
      setNavigatingSegmentIndex(null);
      resumeAfterNavRef.current = false;
      solutionPlayerRef.current.cancel();
      solutionInitialCubiesRef.current = null;
      completedMovesRef.current = 0;
      pyraminxInitialPiecesRef.current = null;
      pyraminxCompletedMovesRef.current = 0;
      gearInitialPiecesRef.current = null;
      gearCompletedMovesRef.current = 0;
      twistyInitialPiecesRef.current = null;
      twistyCompletedMovesRef.current = 0;
      setErrorMessage(null);
      setStatus('Shuffling');
      setMoveCount(0);
      setElapsedMs(0);
      setScrambleNotation('');
      setSolutionMoves([]);
      setPyraminxSolutionMoves([]);
      setPyraminxCurrentMove(null);
      setGearSolutionMoves([]);
      setGearCurrentMove(null);
      setTwistySolutionMoves([]);
      setTwistyCurrentMove(null);
      setSolutionNotation('');
      setSolutionMoveCount(0);
      setSolutionVerified(false);
      setSolutionMs(0);
      setPlaybackProgress(createIdlePlaybackProgress());

      if (cubeMode === 'master-pyraminx') {
        const solvedPyraminx = createSolvedPyraminxState();
        pyraminxPiecesRef.current = solvedPyraminx;
        rubikRef.current?.setPyraminxPieces(solvedPyraminx);

        const scramble = generatePyraminxScramble({
          minLength: 18,
          maxLength: 22,
        });
        setScrambleNotation(scramble.notation);

        const completed = await rubikRef.current?.animatePyraminxMoves(
          scramble.moves,
          {
            duration: 0.14,
            interMoveDelayMs: ANIMATION_CONFIG.shuffleInterMoveDelayMs,
            dynamicSpeed: false,
          }
        );

        if (unmountedRef.current || playbackSessionRef.current !== sessionToken) {
          return;
        }

        setStatus(completed ? 'Scrambled' : 'Ready');
        return;
      }

      if (cubeMode === 'gear-cube') {
        const solvedGear = createSolvedGearState();
        gearPiecesRef.current = solvedGear;
        rubikRef.current?.setGearPieces(solvedGear);

        const scramble = generateGearScramble({
          minLength: 14,
          maxLength: 18,
        });
        setScrambleNotation(scramble.notation);

        const completed = await rubikRef.current?.animateGearMoves(
          scramble.moves,
          {
            duration: 0.16,
            interMoveDelayMs: ANIMATION_CONFIG.shuffleInterMoveDelayMs,
            dynamicSpeed: false,
          }
        );

        if (unmountedRef.current || playbackSessionRef.current !== sessionToken) {
          return;
        }

        setStatus(completed ? 'Scrambled' : 'Ready');
        return;
      }

      if (isGenericPuzzleMode(cubeMode)) {
        const def = getTwistyPuzzleDefinition(cubeMode);
        const solvedTwisty = createSolvedTwistyState(def);
        twistyPiecesRef.current = solvedTwisty;
        rubikRef.current?.setTwistyPieces(cubeMode, solvedTwisty);

        const scramble = generateTwistyScramble(def);
        setScrambleNotation(scramble.notation);

        const completed = await rubikRef.current?.animateTwistyMoves(
          cubeMode,
          scramble.moves,
          {
            duration: 0.13,
            interMoveDelayMs: ANIMATION_CONFIG.shuffleInterMoveDelayMs,
            dynamicSpeed: false,
          }
        );

        if (unmountedRef.current || playbackSessionRef.current !== sessionToken) {
          return;
        }

        setStatus(completed ? 'Scrambled' : 'Ready');
        return;
      }

      const solved = createSolvedCubeState();
      cubiesRef.current = solved;
      rubikRef.current?.setCubies(solved);

      const scramble = generateScramble({ minLength: 20, maxLength: 25 });
      setScrambleNotation(scramble.notation);

      const completed = await rubikRef.current?.animateMoves(scramble.moves, {
        duration: ANIMATION_CONFIG.shuffleMoveDuration,
        interMoveDelayMs: ANIMATION_CONFIG.shuffleInterMoveDelayMs,
        dynamicSpeed: false,
      });

      if (unmountedRef.current || playbackSessionRef.current !== sessionToken) {
        return;
      }

      if (completed) {
        setStatus('Scrambled');
      } else {
        setStatus('Ready');
      }
    } catch (err) {
      if (!unmountedRef.current && playbackSessionRef.current === sessionToken) {
        setStatus('Error');
        setErrorMessage(
          err instanceof Error ? err.message : 'Failed to shuffle the puzzle'
        );
      }
    } finally {
      if (playbackSessionRef.current === sessionToken) {
        busyRef.current = false;
      }
    }
  }, [status, cubeMode, clearNavDelay, clearSequenceResume]);

  const handleSolve = useCallback(async () => {
    if (busyRef.current || !canSolveForStatus(status)) return;
    busyRef.current = true;
    const sessionToken = ++playbackSessionRef.current;

    try {
      clearNavDelay();
      clearSequenceResume();
      setNavigatingSegmentIndex(null);
      resumeAfterNavRef.current = false;
      setErrorMessage(null);

      if (cubeMode === 'master-pyraminx') {
        const currentPieces = clonePyraminxPieces(
          rubikRef.current?.getPyraminxPieces() ?? pyraminxPiecesRef.current
        );
        const resumeIdx = pyraminxCompletedMovesRef.current;
        if (
          pyraminxSolutionMoves.length > 0 &&
          pyraminxInitialPiecesRef.current !== null &&
          resumeIdx < pyraminxSolutionMoves.length &&
          verifyPyraminxSolution(
            currentPieces,
            pyraminxSolutionMoves.slice(resumeIdx)
          )
        ) {
          pyraminxCompletedMovesRef.current = resumeIdx;
          setPlaybackProgress(
            createSequencePlaybackProgress(
              pyraminxSolutionMoves.length,
              resumeIdx,
              true
            )
          );
          setStatus(speedRef.current === 0 ? 'Paused' : 'Solving');
          await playPyraminxFromIndex(
            currentPieces,
            pyraminxSolutionMoves,
            resumeIdx,
            sessionToken
          );
          return;
        }

        setElapsedMs(0);
        setStatus('Calculating');
        const solveResult = await solveMasterPyraminxAsync(currentPieces);
        if (unmountedRef.current || playbackSessionRef.current !== sessionToken) {
          return;
        }
        const moves = solveResult.moves;
        const solveMs = Math.max(1, solveResult.ms);
        const verified =
          solveResult.verified && verifyPyraminxSolution(currentPieces, moves);

        if (!verified) {
          pyraminxInitialPiecesRef.current = null;
          setPyraminxSolutionMoves([]);
          setStatus('Error');
          setErrorMessage(
            solveResult.error ?? 'Master Pyraminx solution failed verification'
          );
          busyRef.current = false;
          return;
        }

        pyraminxInitialPiecesRef.current = clonePyraminxPieces(currentPieces);
        pyraminxCompletedMovesRef.current = 0;
        setPyraminxSolutionMoves(moves);
        setSolutionNotation(moves.map(pyraminxMoveToNotation).join(' '));
        setSolutionMoveCount(moves.length);
        setSolutionVerified(true);
        setSolutionMs(solveMs);
        setPyraminxCurrentMove(moves[0] ?? null);
        setPlaybackProgress(
          createSequencePlaybackProgress(moves.length, 0, true)
        );
        setStatus(speedRef.current === 0 ? 'Paused' : 'Solving');

        await playPyraminxFromIndex(currentPieces, moves, 0, sessionToken);
        return;
      }

      if (cubeMode === 'gear-cube') {
        const currentPieces = cloneGearPieces(
          rubikRef.current?.getGearPieces() ?? gearPiecesRef.current
        );
        const resumeIdx = gearCompletedMovesRef.current;
        if (
          gearSolutionMoves.length > 0 &&
          gearInitialPiecesRef.current !== null &&
          resumeIdx < gearSolutionMoves.length &&
          verifyGearSolution(currentPieces, gearSolutionMoves.slice(resumeIdx))
        ) {
          gearCompletedMovesRef.current = resumeIdx;
          setPlaybackProgress(
            createSequencePlaybackProgress(
              gearSolutionMoves.length,
              resumeIdx,
              true
            )
          );
          setStatus(speedRef.current === 0 ? 'Paused' : 'Solving');
          await playGearFromIndex(
            currentPieces,
            gearSolutionMoves,
            resumeIdx,
            sessionToken
          );
          return;
        }

        setElapsedMs(0);
        setStatus('Calculating');
        const solveResult = await solveGearCubeAsync(currentPieces);
        if (unmountedRef.current || playbackSessionRef.current !== sessionToken) {
          return;
        }
        const moves = solveResult.moves;
        const solveMs = Math.max(1, solveResult.ms);
        const verified =
          solveResult.verified && verifyGearSolution(currentPieces, moves);

        if (!verified) {
          gearInitialPiecesRef.current = null;
          setGearSolutionMoves([]);
          setStatus('Error');
          setErrorMessage(
            solveResult.error ?? 'Gear Cube solution failed verification'
          );
          busyRef.current = false;
          return;
        }

        gearInitialPiecesRef.current = cloneGearPieces(currentPieces);
        gearCompletedMovesRef.current = 0;
        setGearSolutionMoves(moves);
        setSolutionNotation(moves.map(gearMoveToNotation).join(' '));
        setSolutionMoveCount(moves.length);
        setSolutionVerified(true);
        setSolutionMs(solveMs);
        setGearCurrentMove(moves[0] ?? null);
        setPlaybackProgress(
          createSequencePlaybackProgress(moves.length, 0, true)
        );
        setStatus(speedRef.current === 0 ? 'Paused' : 'Solving');

        await playGearFromIndex(currentPieces, moves, 0, sessionToken);
        return;
      }

      if (isGenericPuzzleMode(cubeMode)) {
        const def = getTwistyPuzzleDefinition(cubeMode);
        const currentPieces = cloneTwistyPieces(
          rubikRef.current?.getTwistyPieces() ?? twistyPiecesRef.current
        );
        const resumeIdx = twistyCompletedMovesRef.current;
        if (
          twistySolutionMoves.length > 0 &&
          twistyInitialPiecesRef.current !== null &&
          resumeIdx < twistySolutionMoves.length &&
          verifyTwistySolution(
            def,
            currentPieces,
            twistySolutionMoves.slice(resumeIdx)
          )
        ) {
          twistyCompletedMovesRef.current = resumeIdx;
          setPlaybackProgress(
            createSequencePlaybackProgress(
              twistySolutionMoves.length,
              resumeIdx,
              true
            )
          );
          setStatus(speedRef.current === 0 ? 'Paused' : 'Solving');
          await playTwistyFromIndex(
            cubeMode,
            currentPieces,
            twistySolutionMoves,
            resumeIdx,
            sessionToken
          );
          return;
        }

        setElapsedMs(0);
        setStatus('Calculating');
        const solveResult = await solveTwistyAsync(cubeMode, currentPieces);
        if (unmountedRef.current || playbackSessionRef.current !== sessionToken) {
          return;
        }
        const moves = solveResult.moves;
        const solveMs = Math.max(1, solveResult.ms);
        const verified =
          solveResult.verified &&
          verifyTwistySolution(def, currentPieces, moves);

        if (!verified) {
          twistyInitialPiecesRef.current = null;
          setTwistySolutionMoves([]);
          setStatus('Error');
          setErrorMessage(
            solveResult.error ?? `${def.label} solution failed verification`
          );
          busyRef.current = false;
          return;
        }

        twistyInitialPiecesRef.current = cloneTwistyPieces(currentPieces);
        twistyCompletedMovesRef.current = 0;
        setTwistySolutionMoves(moves);
        setSolutionNotation(moves.map((m) => m.notation).join(' '));
        setSolutionMoveCount(moves.length);
        setSolutionVerified(true);
        setSolutionMs(solveMs);
        setTwistyCurrentMove(moves[0] ?? null);
        setPlaybackProgress(
          createSequencePlaybackProgress(moves.length, 0, true)
        );
        setStatus(speedRef.current === 0 ? 'Paused' : 'Solving');

        await playTwistyFromIndex(cubeMode, currentPieces, moves, 0, sessionToken);
        return;
      }

      const currentCubies = cloneCubies(
        rubikRef.current?.getCubies() ?? cubiesRef.current
      );

      // Resume from jumped segment of an already-calculated solution when applicable
      const resumeIdx = completedMovesRef.current;
      if (
        solutionMoves.length > 0 &&
        solutionInitialCubiesRef.current !== null &&
        resumeIdx < solutionMoves.length &&
        verifySolution(currentCubies, solutionMoves.slice(resumeIdx)).verified
      ) {
        completedMovesRef.current = resumeIdx;
        setPlaybackProgress(createPlaybackProgress(solutionMoves, resumeIdx, true));
        setStatus(speedRef.current === 0 ? 'Paused' : 'Solving');
        await playSolutionFromIndex(
          currentCubies,
          solutionMoves,
          resumeIdx,
          sessionToken
        );
        return;
      }

      setElapsedMs(0);
      setStatus('Calculating');

      const result = await solveCubeAsync(currentCubies);

      if (unmountedRef.current || playbackSessionRef.current !== sessionToken) {
        return;
      }

      if (!result.success || !result.moves) {
        solutionInitialCubiesRef.current = null;
        setSolutionMoves([]);
        setStatus('Error');
        setErrorMessage(result.error ?? 'Solver could not find a solution');
        setSolutionNotation('');
        setSolutionMoveCount(0);
        setSolutionVerified(false);
        setSolutionMs(0);
        busyRef.current = false;
        return;
      }

      const verification = verifySolution(currentCubies, result.moves);
      if (!verification.verified) {
        solutionInitialCubiesRef.current = null;
        setSolutionMoves([]);
        setStatus('Error');
        setErrorMessage(
          verification.error ?? 'Generated solution failed verification'
        );
        busyRef.current = false;
        return;
      }

      const moves = result.moves;
      solutionInitialCubiesRef.current = cloneCubies(currentCubies);
      completedMovesRef.current = 0;
      setSolutionMoves(moves);
      setSolutionNotation(result.notation ?? '');
      setSolutionMoveCount(moves.length);
      setSolutionVerified(true);
      setSolutionMs(result.ms ?? 0);
      setPlaybackProgress(createPlaybackProgress(moves, 0, true));
      setStatus(speedRef.current === 0 ? 'Paused' : 'Solving');

      await playSolutionFromIndex(currentCubies, moves, 0, sessionToken);
    } catch (err) {
      if (!unmountedRef.current && playbackSessionRef.current === sessionToken) {
        setStatus('Error');
        setErrorMessage(
          err instanceof Error ? err.message : 'Unexpected solving error'
        );
      }
      if (playbackSessionRef.current === sessionToken) {
        busyRef.current = false;
      }
    }
  }, [
    status,
    cubeMode,
    solutionMoves,
    pyraminxSolutionMoves,
    gearSolutionMoves,
    twistySolutionMoves,
    clearNavDelay,
    clearSequenceResume,
    solveCubeAsync,
    solveMasterPyraminxAsync,
    solveGearCubeAsync,
    solveTwistyAsync,
    playSolutionFromIndex,
    playPyraminxFromIndex,
    playGearFromIndex,
    playTwistyFromIndex,
  ]);

  const handleSelectMove = useCallback(
    async (targetCompletedCount: number) => {
      if (status === 'Shuffling' || status === 'Calculating') return;

      if (cubeMode === 'master-pyraminx') {
        const basePieces = pyraminxInitialPiecesRef.current;
        if (!basePieces || pyraminxSolutionMoves.length === 0) return;

        const clampedTarget = Math.max(
          0,
          Math.min(targetCompletedCount, pyraminxSolutionMoves.length)
        );
        const wasPlaying =
          status === 'Solving' ||
          status === 'Paused' ||
          resumeAfterNavRef.current;
        const sessionToken = ++playbackSessionRef.current;

        clearNavDelay();
        clearSequenceResume();
        pyraminxPlayingRef.current = false;
        gearPlayingRef.current = false;
        rubikRef.current?.cancel();
        busyRef.current = false;

        const fromIdx = Math.max(
          0,
          Math.min(pyraminxCompletedMovesRef.current, pyraminxSolutionMoves.length)
        );
        let currentPieces = applyPyraminxMoves(
          clonePyraminxPieces(basePieces),
          pyraminxSolutionMoves.slice(0, fromIdx)
        );
        rubikRef.current?.setPyraminxPieces(currentPieces);
        pyraminxPiecesRef.current = currentPieces;
        setErrorMessage(null);

        const steps = buildPyraminxNavigationSteps(
          pyraminxSolutionMoves,
          fromIdx,
          clampedTarget
        );

        if (steps.length === 0) {
          setNavigatingSegmentIndex(null);
          resumeAfterNavRef.current = false;
          setPyraminxCurrentMove(
            pyraminxSolutionMoves[clampedTarget] ?? null
          );
          if (
            clampedTarget === pyraminxSolutionMoves.length &&
            isPyraminxSolved(currentPieces)
          ) {
            setPlaybackProgress(
              createSequencePlaybackProgress(
                pyraminxSolutionMoves.length,
                clampedTarget,
                false
              )
            );
            setStatus('Solved');
            return;
          }
          if (wasPlaying) {
            busyRef.current = true;
            setPlaybackProgress(
              createSequencePlaybackProgress(
                pyraminxSolutionMoves.length,
                clampedTarget,
                true
              )
            );
            setStatus(speedRef.current === 0 ? 'Paused' : 'Solving');
            void playPyraminxFromIndex(
              currentPieces,
              pyraminxSolutionMoves,
              clampedTarget,
              sessionToken
            );
            return;
          }
          setPlaybackProgress(
            createSequencePlaybackProgress(
              pyraminxSolutionMoves.length,
              clampedTarget,
              false
            )
          );
          setStatus('Scrambled');
          return;
        }

        busyRef.current = true;
        resumeAfterNavRef.current = wasPlaying;
        const useDynamicSpeed = speedRef.current > 0;
        if (wasPlaying) {
          setStatus(speedRef.current === 0 ? 'Paused' : 'Solving');
        }

        let handedOffToPlayback = false;
        try {
          for (let idx = 0; idx < steps.length; idx++) {
            if (
              unmountedRef.current ||
              playbackSessionRef.current !== sessionToken
            ) {
              return;
            }
            const step = steps[idx];
            setNavigatingSegmentIndex(step.segmentIndex);
            setPyraminxCurrentMove(step.move);

            const inFlightProgress = createSequencePlaybackProgress(
              pyraminxSolutionMoves.length,
              pyraminxCompletedMovesRef.current,
              true
            );
            setPlaybackProgress({
              ...inFlightProgress,
              currentMoveIndex: step.segmentIndex,
            });

            const stepTiming = getNavigationStepTiming(
              useDynamicSpeed ? speedRef.current : 0,
              steps.length
            );
            const fallbackDur =
              steps.length > 3 ? 0.14 : 0.3;
            const nextPieces = await rubikRef.current?.animatePyraminxMove(
              step.move,
              {
                duration: stepTiming.dynamicSpeed
                  ? getPyraminxMoveDurationForSpeed(speedRef.current)
                  : fallbackDur,
                dynamicSpeed: stepTiming.dynamicSpeed,
              }
            );

            if (
              !nextPieces ||
              unmountedRef.current ||
              playbackSessionRef.current !== sessionToken
            ) {
              return;
            }

            currentPieces = nextPieces;
            pyraminxCompletedMovesRef.current = step.completedAfter;
            pyraminxPiecesRef.current = nextPieces;
            setPlaybackProgress(
              createSequencePlaybackProgress(
                pyraminxSolutionMoves.length,
                step.completedAfter,
                idx < steps.length - 1 || wasPlaying
              )
            );

            if (idx < steps.length - 1) {
              const delayMs = stepTiming.interMoveDelayMs;
              await waitNavDelay(delayMs, sessionToken);
            }
          }

          if (
            unmountedRef.current ||
            playbackSessionRef.current !== sessionToken
          ) {
            return;
          }

          setNavigatingSegmentIndex(null);
          resumeAfterNavRef.current = false;
          setPyraminxCurrentMove(
            pyraminxSolutionMoves[clampedTarget] ?? null
          );

          if (
            clampedTarget === pyraminxSolutionMoves.length &&
            isPyraminxSolved(currentPieces)
          ) {
            setPlaybackProgress(
              createSequencePlaybackProgress(
                pyraminxSolutionMoves.length,
                clampedTarget,
                false
              )
            );
            setStatus('Solved');
            return;
          }

          if (wasPlaying) {
            handedOffToPlayback = true;
            setPlaybackProgress(
              createSequencePlaybackProgress(
                pyraminxSolutionMoves.length,
                clampedTarget,
                true
              )
            );
            setStatus(speedRef.current === 0 ? 'Paused' : 'Solving');
            await playPyraminxFromIndex(
              currentPieces,
              pyraminxSolutionMoves,
              clampedTarget,
              sessionToken
            );
            return;
          }

          setPlaybackProgress(
            createSequencePlaybackProgress(
              pyraminxSolutionMoves.length,
              clampedTarget,
              false
            )
          );
          setStatus('Scrambled');
        } catch (err) {
          if (
            !unmountedRef.current &&
            playbackSessionRef.current === sessionToken
          ) {
            setStatus('Error');
            setErrorMessage(
              err instanceof Error
                ? err.message
                : 'Failed while animating move navigation'
            );
          }
        } finally {
          if (
            playbackSessionRef.current === sessionToken &&
            !handedOffToPlayback
          ) {
            setNavigatingSegmentIndex(null);
            resumeAfterNavRef.current = false;
            busyRef.current = false;
          }
        }
        return;
      }

      if (cubeMode === 'gear-cube') {
        const basePieces = gearInitialPiecesRef.current;
        if (!basePieces || gearSolutionMoves.length === 0) return;

        const clampedTarget = Math.max(
          0,
          Math.min(targetCompletedCount, gearSolutionMoves.length)
        );
        const wasPlaying =
          status === 'Solving' ||
          status === 'Paused' ||
          resumeAfterNavRef.current;
        const sessionToken = ++playbackSessionRef.current;

        clearNavDelay();
        clearSequenceResume();
        pyraminxPlayingRef.current = false;
        gearPlayingRef.current = false;
        rubikRef.current?.cancel();
        busyRef.current = false;

        const fromIdx = Math.max(
          0,
          Math.min(gearCompletedMovesRef.current, gearSolutionMoves.length)
        );
        let currentPieces = applyGearMoves(
          cloneGearPieces(basePieces),
          gearSolutionMoves.slice(0, fromIdx)
        );
        rubikRef.current?.setGearPieces(currentPieces);
        gearPiecesRef.current = currentPieces;
        setErrorMessage(null);

        const steps = buildGearNavigationSteps(
          gearSolutionMoves,
          fromIdx,
          clampedTarget
        );

        if (steps.length === 0) {
          setNavigatingSegmentIndex(null);
          resumeAfterNavRef.current = false;
          setGearCurrentMove(gearSolutionMoves[clampedTarget] ?? null);
          if (
            clampedTarget === gearSolutionMoves.length &&
            isGearSolved(currentPieces)
          ) {
            setPlaybackProgress(
              createSequencePlaybackProgress(
                gearSolutionMoves.length,
                clampedTarget,
                false
              )
            );
            setStatus('Solved');
            return;
          }
          if (wasPlaying) {
            busyRef.current = true;
            setPlaybackProgress(
              createSequencePlaybackProgress(
                gearSolutionMoves.length,
                clampedTarget,
                true
              )
            );
            setStatus(speedRef.current === 0 ? 'Paused' : 'Solving');
            void playGearFromIndex(
              currentPieces,
              gearSolutionMoves,
              clampedTarget,
              sessionToken
            );
            return;
          }
          setPlaybackProgress(
            createSequencePlaybackProgress(
              gearSolutionMoves.length,
              clampedTarget,
              false
            )
          );
          setStatus('Scrambled');
          return;
        }

        busyRef.current = true;
        resumeAfterNavRef.current = wasPlaying;
        const useDynamicSpeed = speedRef.current > 0;
        if (wasPlaying) {
          setStatus(speedRef.current === 0 ? 'Paused' : 'Solving');
        }

        let handedOffToPlayback = false;
        try {
          for (let idx = 0; idx < steps.length; idx++) {
            if (
              unmountedRef.current ||
              playbackSessionRef.current !== sessionToken
            ) {
              return;
            }
            const step = steps[idx];
            setNavigatingSegmentIndex(step.segmentIndex);
            setGearCurrentMove(step.move);

            const inFlightProgress = createSequencePlaybackProgress(
              gearSolutionMoves.length,
              gearCompletedMovesRef.current,
              true
            );
            setPlaybackProgress({
              ...inFlightProgress,
              currentMoveIndex: step.segmentIndex,
            });

            const stepTiming = getNavigationStepTiming(
              useDynamicSpeed ? speedRef.current : 0,
              steps.length
            );
            const fallbackDur = steps.length > 3 ? 0.16 : 0.34;
            const nextPieces = await rubikRef.current?.animateGearMove(
              step.move,
              {
                duration: stepTiming.dynamicSpeed
                  ? getGearMoveDurationForSpeed(speedRef.current)
                  : fallbackDur,
                dynamicSpeed: stepTiming.dynamicSpeed,
              }
            );

            if (
              !nextPieces ||
              unmountedRef.current ||
              playbackSessionRef.current !== sessionToken
            ) {
              return;
            }

            currentPieces = nextPieces;
            gearCompletedMovesRef.current = step.completedAfter;
            gearPiecesRef.current = nextPieces;
            setPlaybackProgress(
              createSequencePlaybackProgress(
                gearSolutionMoves.length,
                step.completedAfter,
                idx < steps.length - 1 || wasPlaying
              )
            );

            if (idx < steps.length - 1) {
              await waitNavDelay(stepTiming.interMoveDelayMs, sessionToken);
            }
          }

          if (
            unmountedRef.current ||
            playbackSessionRef.current !== sessionToken
          ) {
            return;
          }

          setNavigatingSegmentIndex(null);
          resumeAfterNavRef.current = false;
          setGearCurrentMove(gearSolutionMoves[clampedTarget] ?? null);

          if (
            clampedTarget === gearSolutionMoves.length &&
            isGearSolved(currentPieces)
          ) {
            setPlaybackProgress(
              createSequencePlaybackProgress(
                gearSolutionMoves.length,
                clampedTarget,
                false
              )
            );
            setStatus('Solved');
            return;
          }

          if (wasPlaying) {
            handedOffToPlayback = true;
            setPlaybackProgress(
              createSequencePlaybackProgress(
                gearSolutionMoves.length,
                clampedTarget,
                true
              )
            );
            setStatus(speedRef.current === 0 ? 'Paused' : 'Solving');
            await playGearFromIndex(
              currentPieces,
              gearSolutionMoves,
              clampedTarget,
              sessionToken
            );
            return;
          }

          setPlaybackProgress(
            createSequencePlaybackProgress(
              gearSolutionMoves.length,
              clampedTarget,
              false
            )
          );
          setStatus('Scrambled');
        } catch (err) {
          if (
            !unmountedRef.current &&
            playbackSessionRef.current === sessionToken
          ) {
            setStatus('Error');
            setErrorMessage(
              err instanceof Error
                ? err.message
                : 'Failed while animating move navigation'
            );
          }
        } finally {
          if (
            playbackSessionRef.current === sessionToken &&
            !handedOffToPlayback
          ) {
            setNavigatingSegmentIndex(null);
            resumeAfterNavRef.current = false;
            busyRef.current = false;
          }
        }
        return;
      }

      if (isGenericPuzzleMode(cubeMode)) {
        const def = getTwistyPuzzleDefinition(cubeMode);
        const basePieces = twistyInitialPiecesRef.current;
        if (!basePieces || twistySolutionMoves.length === 0) return;

        const clampedTarget = Math.max(
          0,
          Math.min(targetCompletedCount, twistySolutionMoves.length)
        );
        const wasPlaying =
          status === 'Solving' ||
          status === 'Paused' ||
          resumeAfterNavRef.current;
        const sessionToken = ++playbackSessionRef.current;

        clearNavDelay();
        clearSequenceResume();
        pyraminxPlayingRef.current = false;
        gearPlayingRef.current = false;
        twistyPlayingRef.current = false;
        rubikRef.current?.cancel();
        busyRef.current = false;

        const fromIdx = Math.max(
          0,
          Math.min(twistyCompletedMovesRef.current, twistySolutionMoves.length)
        );
        let currentPieces = applyTwistyMoves(
          def,
          cloneTwistyPieces(basePieces),
          twistySolutionMoves.slice(0, fromIdx)
        );
        rubikRef.current?.setTwistyPieces(cubeMode, currentPieces);
        twistyPiecesRef.current = currentPieces;
        setErrorMessage(null);

        const steps = buildTwistyNavigationSteps(
          def,
          twistySolutionMoves,
          fromIdx,
          clampedTarget
        );

        if (steps.length === 0) {
          setNavigatingSegmentIndex(null);
          resumeAfterNavRef.current = false;
          setTwistyCurrentMove(twistySolutionMoves[clampedTarget] ?? null);
          if (
            clampedTarget === twistySolutionMoves.length &&
            isTwistySolved(def, currentPieces)
          ) {
            setPlaybackProgress(
              createSequencePlaybackProgress(
                twistySolutionMoves.length,
                clampedTarget,
                false
              )
            );
            setStatus('Solved');
            return;
          }
          if (wasPlaying) {
            busyRef.current = true;
            setPlaybackProgress(
              createSequencePlaybackProgress(
                twistySolutionMoves.length,
                clampedTarget,
                true
              )
            );
            setStatus(speedRef.current === 0 ? 'Paused' : 'Solving');
            void playTwistyFromIndex(
              cubeMode,
              currentPieces,
              twistySolutionMoves,
              clampedTarget,
              sessionToken
            );
            return;
          }
          setPlaybackProgress(
            createSequencePlaybackProgress(
              twistySolutionMoves.length,
              clampedTarget,
              false
            )
          );
          setStatus('Scrambled');
          return;
        }

        busyRef.current = true;
        resumeAfterNavRef.current = wasPlaying;
        const useDynamicSpeed = speedRef.current > 0;
        if (wasPlaying) {
          setStatus(speedRef.current === 0 ? 'Paused' : 'Solving');
        }

        let handedOffToPlayback = false;
        try {
          for (let idx = 0; idx < steps.length; idx++) {
            if (
              unmountedRef.current ||
              playbackSessionRef.current !== sessionToken
            ) {
              return;
            }
            const step = steps[idx];
            setNavigatingSegmentIndex(step.segmentIndex);
            setTwistyCurrentMove(step.move);

            const inFlightProgress = createSequencePlaybackProgress(
              twistySolutionMoves.length,
              twistyCompletedMovesRef.current,
              true
            );
            setPlaybackProgress({
              ...inFlightProgress,
              currentMoveIndex: step.segmentIndex,
            });

            const stepTiming = getNavigationStepTiming(
              useDynamicSpeed ? speedRef.current : 0,
              steps.length
            );
            const fallbackDur = steps.length > 3 ? 0.14 : 0.3;
            const nextPieces = await rubikRef.current?.animateTwistyMove(
              cubeMode,
              step.move,
              {
                duration: stepTiming.dynamicSpeed
                  ? getTwistyMoveDurationForSpeed(step.move, speedRef.current)
                  : fallbackDur,
                dynamicSpeed: stepTiming.dynamicSpeed,
              }
            );

            if (
              !nextPieces ||
              unmountedRef.current ||
              playbackSessionRef.current !== sessionToken
            ) {
              return;
            }

            currentPieces = nextPieces;
            twistyCompletedMovesRef.current = step.completedAfter;
            twistyPiecesRef.current = nextPieces;
            setPlaybackProgress(
              createSequencePlaybackProgress(
                twistySolutionMoves.length,
                step.completedAfter,
                idx < steps.length - 1 || wasPlaying
              )
            );

            if (idx < steps.length - 1) {
              await waitNavDelay(stepTiming.interMoveDelayMs, sessionToken);
            }
          }

          if (
            unmountedRef.current ||
            playbackSessionRef.current !== sessionToken
          ) {
            return;
          }

          setNavigatingSegmentIndex(null);
          resumeAfterNavRef.current = false;
          setTwistyCurrentMove(twistySolutionMoves[clampedTarget] ?? null);

          if (
            clampedTarget === twistySolutionMoves.length &&
            isTwistySolved(def, currentPieces)
          ) {
            setPlaybackProgress(
              createSequencePlaybackProgress(
                twistySolutionMoves.length,
                clampedTarget,
                false
              )
            );
            setStatus('Solved');
            return;
          }

          if (wasPlaying) {
            handedOffToPlayback = true;
            setPlaybackProgress(
              createSequencePlaybackProgress(
                twistySolutionMoves.length,
                clampedTarget,
                true
              )
            );
            setStatus(speedRef.current === 0 ? 'Paused' : 'Solving');
            await playTwistyFromIndex(
              cubeMode,
              currentPieces,
              twistySolutionMoves,
              clampedTarget,
              sessionToken
            );
            return;
          }

          setPlaybackProgress(
            createSequencePlaybackProgress(
              twistySolutionMoves.length,
              clampedTarget,
              false
            )
          );
          setStatus('Scrambled');
        } catch (err) {
          if (
            !unmountedRef.current &&
            playbackSessionRef.current === sessionToken
          ) {
            setStatus('Error');
            setErrorMessage(
              err instanceof Error
                ? err.message
                : 'Failed while animating move navigation'
            );
          }
        } finally {
          if (
            playbackSessionRef.current === sessionToken &&
            !handedOffToPlayback
          ) {
            setNavigatingSegmentIndex(null);
            resumeAfterNavRef.current = false;
            busyRef.current = false;
          }
        }
        return;
      }

      const baseCubies = solutionInitialCubiesRef.current;
      if (!baseCubies || solutionMoves.length === 0) return;

      const clampedTarget = Math.max(
        0,
        Math.min(targetCompletedCount, solutionMoves.length)
      );
      const wasPlaying =
        status === 'Solving' || status === 'Paused' || resumeAfterNavRef.current;
      const sessionToken = ++playbackSessionRef.current;

      clearNavDelay();
      solutionPlayerRef.current.cancel();
      rubikRef.current?.cancel();
      busyRef.current = false;

      const fromIdx = Math.max(
        0,
        Math.min(completedMovesRef.current, solutionMoves.length)
      );
      let currentCubies = applyMoves(
        cloneCubies(baseCubies),
        solutionMoves.slice(0, fromIdx)
      );
      rubikRef.current?.setCubies(currentCubies);
      cubiesRef.current = currentCubies;
      setErrorMessage(null);

      const steps = buildMoveNavigationSteps(
        solutionMoves,
        fromIdx,
        clampedTarget
      );

      if (steps.length === 0) {
        setNavigatingSegmentIndex(null);
        resumeAfterNavRef.current = false;
        if (clampedTarget === solutionMoves.length && isSolved(currentCubies)) {
          setPlaybackProgress(
            createPlaybackProgress(solutionMoves, clampedTarget, false)
          );
          setStatus('Solved');
          return;
        }
        if (wasPlaying) {
          busyRef.current = true;
          setPlaybackProgress(
            createPlaybackProgress(solutionMoves, clampedTarget, true)
          );
          setStatus(speedRef.current === 0 ? 'Paused' : 'Solving');
          void playSolutionFromIndex(
            currentCubies,
            solutionMoves,
            clampedTarget,
            sessionToken
          );
          return;
        }
        setPlaybackProgress(
          createPlaybackProgress(solutionMoves, clampedTarget, false)
        );
        setStatus('Scrambled');
        return;
      }

      busyRef.current = true;
      resumeAfterNavRef.current = wasPlaying;
      const useDynamicSpeed = speedRef.current > 0;
      if (wasPlaying) {
        setStatus(speedRef.current === 0 ? 'Paused' : 'Solving');
      }

      let handedOffToPlayback = false;
      try {
        for (let idx = 0; idx < steps.length; idx++) {
          if (unmountedRef.current || playbackSessionRef.current !== sessionToken) {
            return;
          }
          const step = steps[idx];
          setNavigatingSegmentIndex(step.segmentIndex);

          const inFlightProgress = createPlaybackProgress(
            solutionMoves,
            completedMovesRef.current,
            true
          );
          setPlaybackProgress({
            ...inFlightProgress,
            currentMoveIndex: step.segmentIndex,
            currentMove: step.move,
          });

          const stepTiming = getNavigationStepTiming(
            useDynamicSpeed ? speedRef.current : 0,
            steps.length
          );
          const nextCubies = await rubikRef.current?.animateMove(step.move, {
            duration: stepTiming.getDuration(step.move),
            dynamicSpeed: stepTiming.dynamicSpeed,
          });

          if (
            !nextCubies ||
            unmountedRef.current ||
            playbackSessionRef.current !== sessionToken
          ) {
            return;
          }

          currentCubies = nextCubies;
          completedMovesRef.current = step.completedAfter;
          cubiesRef.current = nextCubies;
          setPlaybackProgress(
            createPlaybackProgress(
              solutionMoves,
              step.completedAfter,
              idx < steps.length - 1 || wasPlaying
            )
          );

          if (idx < steps.length - 1) {
            const delayMs = getNavigationStepTiming(
              useDynamicSpeed ? speedRef.current : 0,
              steps.length
            ).interMoveDelayMs;
            await waitNavDelay(delayMs, sessionToken);
          }
        }

        if (unmountedRef.current || playbackSessionRef.current !== sessionToken) {
          return;
        }

        setNavigatingSegmentIndex(null);
        resumeAfterNavRef.current = false;

        if (clampedTarget === solutionMoves.length && isSolved(currentCubies)) {
          setPlaybackProgress(
            createPlaybackProgress(solutionMoves, clampedTarget, false)
          );
          setStatus('Solved');
          return;
        }

        if (wasPlaying) {
          handedOffToPlayback = true;
          setPlaybackProgress(
            createPlaybackProgress(solutionMoves, clampedTarget, true)
          );
          setStatus(speedRef.current === 0 ? 'Paused' : 'Solving');
          await playSolutionFromIndex(
            currentCubies,
            solutionMoves,
            clampedTarget,
            sessionToken
          );
          return;
        }

        setPlaybackProgress(
          createPlaybackProgress(solutionMoves, clampedTarget, false)
        );
        setStatus('Scrambled');
      } catch (err) {
        if (!unmountedRef.current && playbackSessionRef.current === sessionToken) {
          setStatus('Error');
          setErrorMessage(
            err instanceof Error
              ? err.message
              : 'Failed while animating move navigation'
          );
        }
      } finally {
        if (playbackSessionRef.current === sessionToken && !handedOffToPlayback) {
          setNavigatingSegmentIndex(null);
          resumeAfterNavRef.current = false;
          busyRef.current = false;
        }
      }
    },
    [
      status,
      cubeMode,
      solutionMoves,
      pyraminxSolutionMoves,
      gearSolutionMoves,
      twistySolutionMoves,
      clearNavDelay,
      clearSequenceResume,
      waitNavDelay,
      playSolutionFromIndex,
      playPyraminxFromIndex,
      playGearFromIndex,
      playTwistyFromIndex,
    ]
  );

  const isPyraminxMode = cubeMode === 'master-pyraminx';
  const isGearMode = cubeMode === 'gear-cube';
  const genericPuzzleDef = isGenericPuzzleMode(cubeMode)
    ? getTwistyPuzzleDefinition(cubeMode)
    : null;
  const pyraminxSolutionLabels = useMemo(
    () => pyraminxSolutionMoves.map(pyraminxMoveToNotation),
    [pyraminxSolutionMoves]
  );
  const gearSolutionLabels = useMemo(
    () => gearSolutionMoves.map(gearMoveToNotation),
    [gearSolutionMoves]
  );
  const twistySolutionLabels = useMemo(
    () => twistySolutionMoves.map((m) => m.notation),
    [twistySolutionMoves]
  );
  const activeMoveLabels = isPyraminxMode
    ? pyraminxSolutionLabels
    : isGearMode
      ? gearSolutionLabels
      : genericPuzzleDef
        ? twistySolutionLabels
        : undefined;
  const activeCurrentMoveLabel = isPyraminxMode
    ? pyraminxCurrentMove
      ? pyraminxMoveToNotation(pyraminxCurrentMove)
      : '—'
    : isGearMode
      ? gearCurrentMove
        ? gearMoveToNotation(gearCurrentMove)
        : '—'
      : genericPuzzleDef
        ? twistyCurrentMove
          ? twistyCurrentMove.notation
          : '—'
        : undefined;

  const isRadarActive =
    status === 'Shuffling' ||
    status === 'Solving' ||
    navigatingSegmentIndex !== null;
  const footerLine =
    status === 'Paused'
      ? 'PLAYBACK SUSPENDED AT 0.0× · INCREASE SPEED TO RESUME'
      : status === 'Solving'
        ? `EXECUTING VERIFIED SOLUTION @ ${speed.toFixed(1)}× · LIVE TELEMETRY`
        : status === 'Solved'
          ? isPyraminxMode
            ? 'TETRA MATRIX RESTORED · ALL 4 FACES VERIFIED SOLVED'
            : isGearMode
              ? 'GEAR MATRIX RESTORED · ALL 6 FACES & GEARS ALIGNED'
              : genericPuzzleDef
                ? genericPuzzleDef.solvedStatusLine
                : 'CUBE MATRIX RESTORED · ALL 6 FACES VERIFIED SOLVED'
          : status === 'Scrambled'
            ? isPyraminxMode
              ? 'SCRAMBLE COMPLETE · READY FOR 4-LAYER SOLVE'
              : isGearMode
                ? 'SCRAMBLE COMPLETE · READY FOR GEARED SOLVE'
                : genericPuzzleDef
                  ? genericPuzzleDef.scrambledStatusLine
                  : 'SCRAMBLE COMPLETE · READY FOR KOCIEMBA TWO-PHASE SOLVE'
            : status === 'Shuffling'
              ? 'APPLYING RANDOMIZED FACE PERMUTATIONS...'
              : status === 'Error'
                ? `SYSTEM FAULT DETECTED · ${errorMessage ?? 'CHECK DIAGNOSTICS'}`
                : 'UPLINK STABLE · SOLVER READY · NO PACKET LOSS';

  return (
    <div className="flex min-h-screen flex-col overflow-x-hidden bg-codec-black font-codec text-codec-green">
      <Header status={status} />

      <main className="mx-auto grid w-full max-w-[1320px] flex-1 gap-3 px-3 py-3 sm:px-4 lg:grid-cols-[1fr_370px] xl:grid-cols-[1fr_400px]">
        {/* Central Tactical 3D Visualization + Segmented Move History Bar */}
        <div className="flex min-w-0 flex-col gap-3">
          <section className="codec-panel-deep codec-corner relative flex h-[44vh] min-h-[300px] flex-col overflow-hidden sm:h-[48vh] lg:flex-1 lg:min-h-[480px]">
            <header className="relative z-10 flex items-center justify-between gap-2 border-b border-codec-green/25 bg-black/65 px-3 py-1.5">
              <span className="codec-label !text-codec-green/90">
                ▚{' '}
                <span className="sm:hidden">
                  {isPyraminxMode
                    ? '4-LAYER TETRA'
                    : isGearMode
                      ? 'GEAR MATRIX'
                      : genericPuzzleDef
                        ? genericPuzzleDef.hudTitleCompact
                        : '3×3×3 MATRIX'}
                </span>
                <span className="hidden sm:inline">
                  {isPyraminxMode
                    ? 'TACTICAL VISUALIZATION // MASTER PYRAMINX 4-LAYER'
                    : isGearMode
                      ? 'TACTICAL VISUALIZATION // INTERLOCKING GEAR CUBE'
                      : genericPuzzleDef
                        ? genericPuzzleDef.hudTitle
                        : 'TACTICAL VISUALIZATION // 3×3×3 CUBE MATRIX'}
                </span>
              </span>
              <span className="truncate text-[10px] tracking-[0.18em] text-codec-green/55">
                SPD {speed.toFixed(1)}× · {status.toUpperCase()}
              </span>
            </header>

            <div className="relative flex-1 min-h-0">
              <OrientationHud
                active={isRadarActive}
                onResetCamera={handleResetCamera}
              />
              <div className="relative z-10 h-full w-full">
                <RubikCube
                  ref={rubikRef}
                  cubies={initialCubies}
                  speed={speed}
                  cubeMode={cubeMode}
                  mirrorColor={mirrorColor}
                  onMoveComplete={handleMoveComplete}
                  onPyraminxMoveComplete={handlePyraminxMoveComplete}
                  onGearMoveComplete={handleGearMoveComplete}
                  onTwistyMoveComplete={handleTwistyMoveComplete}
                />
              </div>
            </div>
          </section>

          <MoveHistoryBar
            moves={solutionMoves}
            moveLabels={activeMoveLabels}
            completedMoves={playbackProgress.completedMoves}
            status={status}
            activeSegmentIndex={navigatingSegmentIndex}
            onSelectMove={handleSelectMove}
          />
        </div>

        {/* Right / Bottom Command & Calibration Console */}
        <aside className="flex min-w-0 flex-col gap-3">
          <CubeSelector
            cubeMode={cubeMode}
            onSelectMode={handleSelectCubeMode}
            mirrorColor={mirrorColor}
            onSelectMirrorColor={setMirrorColor}
          />
          <Controls
            speed={speed}
            onSetSpeed={handleSpeedChange}
            status={status}
            moveCount={moveCount}
            elapsedMs={elapsedMs}
            scrambleNotation={scrambleNotation}
            solutionNotation={solutionNotation}
            solutionMoveCount={solutionMoveCount}
            solutionVerified={solutionVerified}
            solutionMs={solutionMs}
            playbackProgress={playbackProgress}
            currentMoveLabel={activeCurrentMoveLabel}
            errorMessage={errorMessage}
            isNavigating={navigatingSegmentIndex !== null}
            onShuffle={handleShuffle}
            onSolve={handleSolve}
          />
        </aside>
      </main>

      <CodecFooter
        statusLine={footerLine}
        solverLabel={getFooterSolverLabel(cubeMode)}
        active={isRadarActive}
      />
      <ScanlineOverlay />
      <CRTNoiseOverlay />
    </div>
  );
}
