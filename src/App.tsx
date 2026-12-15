import { useCallback, useEffect, useRef, useState } from 'react';
import { Controls } from './components/Controls';
import { Header } from './components/Header';
import { RubikCube, type RubikCubeHandle } from './components/RubikCube';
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
import { ANIMATION_CONFIG, getMoveDuration } from './lib/rotationEngine';
import { generateScramble } from './lib/scrambleGenerator';
import { SolutionPlayer } from './lib/solutionPlayer';
import { solveCube, type SolveResponse } from './lib/solver/cubeSolver';
import { verifySolution } from './lib/solver/solutionVerifier';

function cloneCubies(cubies: CubieState[]): CubieState[] {
  return cubies.map((c) => ({
    id: c.id,
    position: [...c.position] as Position,
    stickers: c.stickers.map((s) => ({ ...s })),
  }));
}

export default function App() {
  const [speed, setSpeed] = useState(1);
  const [status, setStatus] = useState<CubeAppStatus>('Ready');
  const [moveCount, setMoveCount] = useState(0);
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
            // Fallback to inline solving if worker execution fails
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
      setStatus('Solving');

      const runResult = await solutionPlayerRef.current.play({
        initialCubies: currentCubies,
        moves,
        interMoveDelayMs: ANIMATION_CONFIG.solveInterMoveDelayMs,
        executeMove: async (move) => {
          const rubik = rubikRef.current;
          if (!rubik) return null;
          return rubik.animateMove(move, {
            duration: getMoveDuration(move, ANIMATION_CONFIG.solveMoveDuration),
          });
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

  return (
    <div className="w-full h-screen overflow-hidden">
      <RubikCube
        ref={rubikRef}
        cubies={cubies}
        speed={speed}
        onMoveComplete={handleMoveComplete}
      />
      <div className="fixed inset-0 z-20 pointer-events-none flex flex-col items-center justify-between p-4 sm:p-6">
        <Header status={status} />
        <Controls
          speed={speed}
          onSetSpeed={setSpeed}
          status={status}
          moveCount={moveCount}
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
      </div>
    </div>
  );
}
