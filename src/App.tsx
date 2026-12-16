import { useCallback, useEffect, useRef, useState } from 'react';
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
import { DEFAULT_SPEED, normalizeSpeed } from './lib/speedControl';

function cloneCubies(cubies: CubieState[]): CubieState[] {
  return cubies.map((c) => ({
    id: c.id,
    position: [...c.position] as Position,
    stickers: c.stickers.map((s) => ({ ...s })),
  }));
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
  const [navigatingSegmentIndex, setNavigatingSegmentIndex] = useState<
    number | null
  >(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const rubikRef = useRef<RubikCubeHandle>(null);
  const workerRef = useRef<Worker | null>(null);
  const solutionPlayerRef = useRef<SolutionPlayer>(new SolutionPlayer());
  const solutionInitialCubiesRef = useRef<CubieState[] | null>(null);
  const completedMovesRef = useRef(0);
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
      player.cancel();
      rubik?.cancel();
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, [clearNavDelay]);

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

  const handleSpeedChange = useCallback((nextSpeed: number) => {
    const normalized = normalizeSpeed(nextSpeed);
    speedRef.current = normalized;
    setSpeed(normalized);
    rubikRef.current?.setSpeed(normalized);
    solutionPlayerRef.current.setSpeed(normalized);
    if (resumeAfterNavRef.current) {
      setStatus(normalized === 0 ? 'Paused' : 'Solving');
    }
  }, []);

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
      setNavigatingSegmentIndex(null);
      resumeAfterNavRef.current = false;
      solutionPlayerRef.current.cancel();
      solutionInitialCubiesRef.current = null;
      completedMovesRef.current = 0;
      setErrorMessage(null);
      setStatus('Shuffling');
      setMoveCount(0);
      setElapsedMs(0);
      setScrambleNotation('');
      setSolutionMoves([]);
      setSolutionNotation('');
      setSolutionMoveCount(0);
      setSolutionVerified(false);
      setSolutionMs(0);
      setPlaybackProgress(createIdlePlaybackProgress());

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
          err instanceof Error ? err.message : 'Failed to shuffle the cube'
        );
      }
    } finally {
      if (playbackSessionRef.current === sessionToken) {
        busyRef.current = false;
      }
    }
  }, [status, clearNavDelay]);

  const handleSolve = useCallback(async () => {
    if (busyRef.current || !canSolveForStatus(status)) return;
    busyRef.current = true;
    const sessionToken = ++playbackSessionRef.current;

    try {
      clearNavDelay();
      setNavigatingSegmentIndex(null);
      resumeAfterNavRef.current = false;
      setErrorMessage(null);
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
    solutionMoves,
    clearNavDelay,
    solveCubeAsync,
    playSolutionFromIndex,
  ]);

  const handleSelectMove = useCallback(
    async (targetCompletedCount: number) => {
      if (status === 'Shuffling' || status === 'Calculating') return;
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
      solutionMoves,
      clearNavDelay,
      waitNavDelay,
      playSolutionFromIndex,
    ]
  );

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
          ? 'CUBE MATRIX RESTORED · ALL 6 FACES VERIFIED SOLVED'
          : status === 'Scrambled'
            ? 'SCRAMBLE COMPLETE · READY FOR KOCIEMBA TWO-PHASE SOLVE'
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
                ▚ <span className="sm:hidden">3×3×3 MATRIX</span>
                <span className="hidden sm:inline">
                  TACTICAL VISUALIZATION // 3×3×3 CUBE MATRIX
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
                />
              </div>
            </div>
          </section>

          <MoveHistoryBar
            moves={solutionMoves}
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
            onSelectMode={setCubeMode}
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
