import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Controls } from './components/Controls';
import { Header } from './components/Header';
import { RubikCube, type RubikCubeHandle } from './components/RubikCube';
import { CodecFooter } from './components/codec/CodecFooter';
import { CubeSelector } from './components/codec/CubeSelector';
import { MoveHistoryBar } from './components/codec/MoveHistoryBar';
import { CRTNoiseOverlay, ScanlineOverlay } from './components/codec/Overlays';
import { OrientationHud } from './components/codec/OrientationHud';
import { applyMoves, createSolvedCubeState, isSolved } from './lib/cubeState';
import type { CubieState, Move, Position } from './lib/cubeState';
import {
  applyPyraminxMoves,
  buildPyraminxNavigationSteps,
  createSolvedPyraminxState,
  generatePyraminxScramble,
  getPyraminxMoveDurationForSpeed,
  isPyraminxSolved,
  pyraminxMoveToNotation,
  solvePyraminxFromScramble,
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
import { verifySolution } from './lib/solver/solutionVerifier';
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

function createPyraminxPlaybackProgress(
  moves: readonly PyraminxMove[],
  completedMoves: number,
  isPlaying: boolean
): PlaybackProgress {
  const totalMoves = moves.length;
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
  const [navigatingSegmentIndex, setNavigatingSegmentIndex] = useState<
    number | null
  >(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const rubikRef = useRef<RubikCubeHandle>(null);
  const workerRef = useRef<Worker | null>(null);
  const solutionPlayerRef = useRef<SolutionPlayer>(new SolutionPlayer());
  const solutionInitialCubiesRef = useRef<CubieState[] | null>(null);
  const completedMovesRef = useRef(0);

  const pyraminxScrambleMovesRef = useRef<PyraminxMove[]>([]);
  const pyraminxInitialPiecesRef = useRef<PyraminxPieceState[] | null>(null);
  const pyraminxPiecesRef = useRef<PyraminxPieceState[]>(
    createSolvedPyraminxState()
  );
  const pyraminxCompletedMovesRef = useRef(0);
  const pyraminxPlayingRef = useRef(false);
  const pyraminxResumeResolverRef = useRef<(() => void) | null>(null);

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

  const clearPyraminxResume = useCallback(() => {
    if (pyraminxResumeResolverRef.current) {
      const resolve = pyraminxResumeResolverRef.current;
      pyraminxResumeResolverRef.current = null;
      resolve();
    }
  }, []);

  const waitWhilePyraminxPaused = useCallback(
    (sessionToken: number): Promise<void> => {
      if (
        !isPausedSpeed(speedRef.current) ||
        unmountedRef.current ||
        playbackSessionRef.current !== sessionToken
      ) {
        return Promise.resolve();
      }
      return new Promise((resolve) => {
        pyraminxResumeResolverRef.current = resolve;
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

    try {
      workerRef.current = new Worker(
        new URL('./lib/solver/solverWorker.ts', import.meta.url),
        { type: 'module' }
      );
    } catch {
      workerRef.current = null;
    }

    return () => {
      unmountedRef.current = true;
      clearNavDelay();
      clearPyraminxResume();
      player.cancel();
      rubik?.cancel();
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, [clearNavDelay, clearPyraminxResume]);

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
      if (pyraminxPlayingRef.current) {
        if (normalized === 0) {
          clearNavDelay();
          setStatus('Paused');
        } else {
          setStatus('Solving');
          clearPyraminxResume();
        }
      }
      if (resumeAfterNavRef.current) {
        setStatus(normalized === 0 ? 'Paused' : 'Solving');
      }
    },
    [clearNavDelay, clearPyraminxResume]
  );

  const handleSelectCubeMode = useCallback(
    (nextMode: CubeMode) => {
      if (nextMode === cubeMode) return;

      const switchingFamily =
        nextMode === 'master-pyraminx' || cubeMode === 'master-pyraminx';

      if (!switchingFamily) {
        setCubeMode(nextMode);
        return;
      }

      playbackSessionRef.current += 1;
      clearNavDelay();
      clearPyraminxResume();
      pyraminxPlayingRef.current = false;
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

      if (nextMode === 'master-pyraminx') {
        const solvedPyraminx = createSolvedPyraminxState();
        pyraminxPiecesRef.current = solvedPyraminx;
        pyraminxScrambleMovesRef.current = [];
        pyraminxInitialPiecesRef.current = null;
        pyraminxCompletedMovesRef.current = 0;
        setPyraminxSolutionMoves([]);
        rubikRef.current?.setPyraminxPieces(solvedPyraminx);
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
    [cubeMode, clearNavDelay, clearPyraminxResume]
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

  const solveCubeAsync = useCallback(
    (snapshot: CubieState[]): Promise<SolveResponse> => {
      const worker = workerRef.current;
      if (worker) {
        return new Promise((resolve) => {
          const handleMessage = (event: MessageEvent<SolveResponse>) => {
            cleanup();
            resolve(event.data);
          };
          const handleError = () => {
            cleanup();
            resolve(solveCube(snapshot));
          };
          const cleanup = () => {
            worker.removeEventListener('message', handleMessage);
            worker.removeEventListener('error', handleError);
          };

          worker.addEventListener('message', handleMessage);
          worker.addEventListener('error', handleError);
          worker.postMessage({ cubies: snapshot });
        });
      }

      return new Promise((resolve) => {
        setTimeout(() => {
          resolve(solveCube(snapshot));
        }, 0);
      });
    },
    []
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

  const playPyraminxFromIndex = useCallback(
    async (
      initialForStart: PyraminxPieceState[],
      moves: readonly PyraminxMove[],
      startIndex: number,
      sessionToken: number
    ) => {
      pyraminxPlayingRef.current = true;
      let currentPieces = clonePyraminxPieces(initialForStart);
      let completed = Math.max(0, Math.min(startIndex, moves.length));

      try {
        setPyraminxCurrentMove(moves[completed] ?? null);
        setPlaybackProgress(
          createPyraminxPlaybackProgress(moves, completed, true)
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
            await waitWhilePyraminxPaused(sessionToken);
            if (
              unmountedRef.current ||
              playbackSessionRef.current !== sessionToken
            ) {
              return;
            }
          }

          setStatus('Solving');
          setPyraminxCurrentMove(moves[i]);
          const nextPieces = await rubikRef.current?.animatePyraminxMove(
            moves[i],
            { dynamicSpeed: true }
          );

          if (
            !nextPieces ||
            unmountedRef.current ||
            playbackSessionRef.current !== sessionToken
          ) {
            return;
          }

          currentPieces = nextPieces;
          completed = i + 1;
          pyraminxCompletedMovesRef.current = completed;
          pyraminxPiecesRef.current = nextPieces;
          const stillPlaying = completed < moves.length;
          setPyraminxCurrentMove(stillPlaying ? moves[completed] : null);
          setPlaybackProgress(
            createPyraminxPlaybackProgress(moves, completed, stillPlaying)
          );

          if (stillPlaying) {
            if (isPausedSpeed(speedRef.current)) {
              setStatus('Paused');
              await waitWhilePyraminxPaused(sessionToken);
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
                await waitWhilePyraminxPaused(sessionToken);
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

        if (isPyraminxSolved(currentPieces)) {
          setPyraminxCurrentMove(null);
          setPlaybackProgress(
            createPyraminxPlaybackProgress(moves, moves.length, false)
          );
          setStatus('Solved');
        } else {
          setStatus('Error');
          setErrorMessage(
            'Master Pyraminx playback failed to reach solved state'
          );
        }
      } catch (err) {
        if (
          !unmountedRef.current &&
          playbackSessionRef.current === sessionToken
        ) {
          setStatus('Error');
          setErrorMessage(
            err instanceof Error
              ? err.message
              : 'Unexpected Master Pyraminx solving error'
          );
        }
      } finally {
        if (playbackSessionRef.current === sessionToken) {
          pyraminxPlayingRef.current = false;
          busyRef.current = false;
        }
      }
    },
    [waitNavDelay, waitWhilePyraminxPaused]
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
      clearPyraminxResume();
      pyraminxPlayingRef.current = false;
      setNavigatingSegmentIndex(null);
      resumeAfterNavRef.current = false;
      solutionPlayerRef.current.cancel();
      solutionInitialCubiesRef.current = null;
      completedMovesRef.current = 0;
      pyraminxInitialPiecesRef.current = null;
      pyraminxCompletedMovesRef.current = 0;
      setErrorMessage(null);
      setStatus('Shuffling');
      setMoveCount(0);
      setElapsedMs(0);
      setScrambleNotation('');
      setSolutionMoves([]);
      setPyraminxSolutionMoves([]);
      setPyraminxCurrentMove(null);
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
        pyraminxScrambleMovesRef.current = scramble.moves;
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
  }, [status, cubeMode, clearNavDelay, clearPyraminxResume]);

  const handleSolve = useCallback(async () => {
    if (busyRef.current || !canSolveForStatus(status)) return;
    busyRef.current = true;
    const sessionToken = ++playbackSessionRef.current;

    try {
      clearNavDelay();
      clearPyraminxResume();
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
            createPyraminxPlaybackProgress(
              pyraminxSolutionMoves,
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
        const t0 = performance.now();
        const moves = solvePyraminxFromScramble(
          pyraminxScrambleMovesRef.current
        );
        const solveMs = Math.max(1, performance.now() - t0);
        const verified = verifyPyraminxSolution(currentPieces, moves);

        if (!verified) {
          pyraminxInitialPiecesRef.current = null;
          setPyraminxSolutionMoves([]);
          setStatus('Error');
          setErrorMessage('Master Pyraminx solution failed verification');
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
        setPlaybackProgress(createPyraminxPlaybackProgress(moves, 0, true));
        setStatus(speedRef.current === 0 ? 'Paused' : 'Solving');

        await playPyraminxFromIndex(currentPieces, moves, 0, sessionToken);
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
    clearNavDelay,
    clearPyraminxResume,
    solveCubeAsync,
    playSolutionFromIndex,
    playPyraminxFromIndex,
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
        clearPyraminxResume();
        pyraminxPlayingRef.current = false;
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
              createPyraminxPlaybackProgress(
                pyraminxSolutionMoves,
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
              createPyraminxPlaybackProgress(
                pyraminxSolutionMoves,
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
            createPyraminxPlaybackProgress(
              pyraminxSolutionMoves,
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

            const inFlightProgress = createPyraminxPlaybackProgress(
              pyraminxSolutionMoves,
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
              createPyraminxPlaybackProgress(
                pyraminxSolutionMoves,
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
              createPyraminxPlaybackProgress(
                pyraminxSolutionMoves,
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
              createPyraminxPlaybackProgress(
                pyraminxSolutionMoves,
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
            createPyraminxPlaybackProgress(
              pyraminxSolutionMoves,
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
      clearNavDelay,
      clearPyraminxResume,
      waitNavDelay,
      playSolutionFromIndex,
      playPyraminxFromIndex,
    ]
  );

  const isPyraminxMode = cubeMode === 'master-pyraminx';
  const pyraminxSolutionLabels = useMemo(
    () => pyraminxSolutionMoves.map(pyraminxMoveToNotation),
    [pyraminxSolutionMoves]
  );
  const pyraminxCurrentMoveLabel = pyraminxCurrentMove
    ? pyraminxMoveToNotation(pyraminxCurrentMove)
    : '—';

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
            : 'CUBE MATRIX RESTORED · ALL 6 FACES VERIFIED SOLVED'
          : status === 'Scrambled'
            ? isPyraminxMode
              ? 'SCRAMBLE COMPLETE · READY FOR 4-LAYER SOLVE'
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
                  {isPyraminxMode ? '4-LAYER TETRA' : '3×3×3 MATRIX'}
                </span>
                <span className="hidden sm:inline">
                  {isPyraminxMode
                    ? 'TACTICAL VISUALIZATION // MASTER PYRAMINX 4-LAYER'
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
                />
              </div>
            </div>
          </section>

          <MoveHistoryBar
            moves={solutionMoves}
            moveLabels={isPyraminxMode ? pyraminxSolutionLabels : undefined}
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
            currentMoveLabel={isPyraminxMode ? pyraminxCurrentMoveLabel : undefined}
            errorMessage={errorMessage}
            isNavigating={navigatingSegmentIndex !== null}
            onShuffle={handleShuffle}
            onSolve={handleSolve}
          />
        </aside>
      </main>

      <CodecFooter statusLine={footerLine} active={isRadarActive} />
      <ScanlineOverlay />
      <CRTNoiseOverlay />
    </div>
  );
}
