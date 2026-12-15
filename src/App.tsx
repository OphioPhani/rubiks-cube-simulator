import { useCallback, useEffect, useRef, useState } from 'react';
import { Controls } from './components/Controls';
import { Header } from './components/Header';
import { RubikCube, type RubikCubeHandle } from './components/RubikCube';
import { CodecFooter } from './components/codec/CodecFooter';
import { CRTNoiseOverlay, ScanlineOverlay } from './components/codec/Overlays';
import { TacticalRadarBackdrop } from './components/codec/primitives';
import { createSolvedCubeState, isSolved } from './lib/cubeState';
import type { CubieState, Position } from './lib/cubeState';
import {
  canShuffleForStatus,
  canSolveForStatus,
  createIdlePlaybackProgress,
  createPlaybackProgress,
  type CubeAppStatus,
  type PlaybackProgress,
} from './lib/playbackState';
import { ANIMATION_CONFIG } from './lib/rotationEngine';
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
  const [speed, setSpeed] = useState<number>(DEFAULT_SPEED);
  const [status, setStatus] = useState<CubeAppStatus>('Ready');
  const [moveCount, setMoveCount] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [scrambleNotation, setScrambleNotation] = useState('');
  const [solutionNotation, setSolutionNotation] = useState('');
  const [solutionMoveCount, setSolutionMoveCount] = useState(0);
  const [solutionVerified, setSolutionVerified] = useState(false);
  const [solutionMs, setSolutionMs] = useState(0);
  const [playbackProgress, setPlaybackProgress] = useState<PlaybackProgress>(
    createIdlePlaybackProgress
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const rubikRef = useRef<RubikCubeHandle>(null);
  const workerRef = useRef<Worker | null>(null);
  const solutionPlayerRef = useRef<SolutionPlayer>(new SolutionPlayer());
  const speedRef = useRef<number>(DEFAULT_SPEED);
  const busyRef = useRef(false);
  const unmountedRef = useRef(false);
  const [cubies, setCubies] = useState<CubieState[]>(() =>
    createSolvedCubeState()
  );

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
      player.cancel();
      rubik?.cancel();
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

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
  }, []);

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
    setCubies(result);
    setMoveCount((n) => n + 1);
  }, []);

  const handleShuffle = useCallback(async () => {
    if (busyRef.current || !canShuffleForStatus(status)) return;
    busyRef.current = true;

    try {
      solutionPlayerRef.current.cancel();
      setErrorMessage(null);
      setStatus('Shuffling');
      setMoveCount(0);
      setElapsedMs(0);
      setScrambleNotation('');
      setSolutionNotation('');
      setSolutionMoveCount(0);
      setSolutionVerified(false);
      setSolutionMs(0);
      setPlaybackProgress(createIdlePlaybackProgress());

      const solved = createSolvedCubeState();
      setCubies(solved);
      rubikRef.current?.setCubies(solved);

      const scramble = generateScramble({ minLength: 20, maxLength: 25 });
      setScrambleNotation(scramble.notation);

      const completed = await rubikRef.current?.animateMoves(scramble.moves, {
        duration: ANIMATION_CONFIG.shuffleMoveDuration,
        interMoveDelayMs: ANIMATION_CONFIG.shuffleInterMoveDelayMs,
        dynamicSpeed: false,
      });

      if (unmountedRef.current) return;

      if (completed) {
        setStatus('Scrambled');
      } else {
        setStatus('Ready');
      }
    } catch (err) {
      if (!unmountedRef.current) {
        setStatus('Error');
        setErrorMessage(
          err instanceof Error ? err.message : 'Failed to shuffle the cube'
        );
      }
    } finally {
      busyRef.current = false;
    }
  }, [status]);

  const handleSolve = useCallback(async () => {
    if (busyRef.current || !canSolveForStatus(status)) return;
    busyRef.current = true;

    try {
      setErrorMessage(null);
      setElapsedMs(0);
      setStatus('Calculating');

      const currentCubies = cloneCubies(rubikRef.current?.getCubies() ?? cubies);
      const result = await solveCubeAsync(currentCubies);

      if (unmountedRef.current) return;

      if (!result.success || !result.moves) {
        setStatus('Error');
        setErrorMessage(result.error ?? 'Solver could not find a solution');
        setSolutionNotation('');
        setSolutionMoveCount(0);
        setSolutionVerified(false);
        setSolutionMs(0);
        return;
      }

      const verification = verifySolution(currentCubies, result.moves);
      if (!verification.verified) {
        setStatus('Error');
        setErrorMessage(
          verification.error ?? 'Generated solution failed verification'
        );
        return;
      }

      const moves = result.moves;
      setSolutionNotation(result.notation ?? '');
      setSolutionMoveCount(moves.length);
      setSolutionVerified(true);
      setSolutionMs(result.ms ?? 0);
      setPlaybackProgress(createPlaybackProgress(moves, 0, true));

      const initialSpeed = speedRef.current;
      setStatus(initialSpeed === 0 ? 'Paused' : 'Solving');

      const runResult = await solutionPlayerRef.current.play({
        initialCubies: currentCubies,
        moves,
        initialSpeed,
        useDynamicDelay: true,
        executeMove: async (move) => {
          const rubik = rubikRef.current;
          if (!rubik) return null;
          return rubik.animateMove(move, { dynamicSpeed: true });
        },
        onProgress: (progress) => {
          if (!unmountedRef.current) {
            setPlaybackProgress(progress);
          }
        },
        onMoveComplete: (nextCubies, progress) => {
          if (!unmountedRef.current) {
            setCubies(nextCubies);
            setPlaybackProgress(progress);
          }
        },
        onPauseChange: (paused) => {
          if (!unmountedRef.current) {
            setStatus(paused ? 'Paused' : 'Solving');
          }
        },
      });

      if (unmountedRef.current) return;

      if (runResult.status === 'completed' && isSolved(runResult.finalCubies)) {
        setCubies(runResult.finalCubies);
        setPlaybackProgress(runResult.progress);
        setStatus('Solved');
      } else if (runResult.status !== 'cancelled') {
        setStatus('Error');
        setErrorMessage(
          runResult.error ?? 'Solution playback failed to reach solved state'
        );
      }
    } catch (err) {
      if (!unmountedRef.current) {
        setStatus('Error');
        setErrorMessage(
          err instanceof Error ? err.message : 'Unexpected solving error'
        );
      }
    } finally {
      busyRef.current = false;
    }
  }, [status, cubies, solveCubeAsync]);

  const isRadarActive = status === 'Shuffling' || status === 'Solving';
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
    <div className="flex min-h-screen flex-col overflow-x-hidden bg-codec-black font-codec text-codec-green animate-flicker">
      <Header status={status} />

      <main className="mx-auto grid w-full max-w-[1320px] flex-1 gap-3 px-3 py-3 sm:px-4 lg:grid-cols-[1fr_370px] xl:grid-cols-[1fr_400px]">
        {/* Central Tactical 3D Visualization Area */}
        <section className="codec-panel-deep codec-corner relative flex h-[44vh] min-h-[300px] flex-col overflow-hidden sm:h-[48vh] lg:h-auto lg:min-h-[540px]">
          <header className="relative z-10 flex items-center justify-between gap-2 border-b border-codec-green/25 bg-black/65 px-3 py-1.5">
            <span className="codec-label !text-codec-green/90">
              ▚ <span className="sm:hidden">3×3×3 MATRIX</span>
              <span className="hidden sm:inline">TACTICAL VISUALIZATION // 3×3×3 CUBE MATRIX</span>
            </span>
            <span className="truncate text-[10px] tracking-[0.18em] text-codec-green/55">
              SPD {speed.toFixed(1)}× · {status.toUpperCase()}
            </span>
          </header>

          <div className="relative flex-1 min-h-0">
            <TacticalRadarBackdrop active={isRadarActive} />
            <div className="relative z-10 h-full w-full">
              <RubikCube
                ref={rubikRef}
                cubies={cubies}
                speed={speed}
                onMoveComplete={handleMoveComplete}
              />
            </div>
          </div>
        </section>

        {/* Right / Bottom Command & Calibration Console */}
        <aside className="flex flex-col gap-3">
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
