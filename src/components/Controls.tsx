import { Check, Shuffle } from 'lucide-react';
import { moveToNotation } from '../lib/cubeState';
import type { CubeAppStatus, PlaybackProgress } from '../lib/playbackState';
import { canShuffleForStatus, canSolveForStatus } from '../lib/playbackState';

interface ControlsProps {
  speed: number;
  onSetSpeed: (value: number) => void;
  status: CubeAppStatus;
  moveCount: number;
  scrambleNotation: string;
  solutionNotation: string;
  solutionMoveCount: number;
  solutionVerified: boolean;
  solutionMs: number;
  playbackProgress: PlaybackProgress;
  errorMessage: string | null;
  onShuffle: () => void;
  onSolve: () => void;
}

export function Controls({
  speed,
  onSetSpeed,
  status,
  moveCount,
  scrambleNotation,
  solutionNotation,
  solutionMoveCount,
  solutionVerified,
  solutionMs,
  playbackProgress,
  errorMessage,
  onShuffle,
  onSolve,
}: ControlsProps) {
  const isShuffling = status === 'Shuffling';
  const isCalculating = status === 'Calculating';
  const isSolving = status === 'Solving';
  const isSolved = status === 'Solved';

  const shuffleEnabled = canShuffleForStatus(status);
  const solveEnabled = canSolveForStatus(status);

  const showProgressPanel =
    (isSolving || (isSolved && playbackProgress.totalMoves > 0)) &&
    playbackProgress.totalMoves >= 0;

  const displayPercent = isSolved
    ? '100%'
    : `${playbackProgress.progressPercent.toFixed(1).replace(/\.0$/, '')}%`;

  const currentMoveText = playbackProgress.currentMove
    ? moveToNotation(playbackProgress.currentMove)
    : '—';

  return (
    <div className="flex flex-col items-center gap-2 pointer-events-auto w-full max-w-xl bg-slate-950/65 backdrop-blur-md border border-slate-800/70 rounded-2xl p-3 shadow-2xl">
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 w-full">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            className={`btn btn-primary ${!shuffleEnabled ? 'opacity-50 cursor-not-allowed pointer-events-none' : ''}`}
            disabled={!shuffleEnabled}
            onClick={onShuffle}
            aria-label="Shuffle cube"
          >
            <Shuffle className="w-4 h-4" />
            <span>{isShuffling ? 'Shuffling...' : 'Shuffle'}</span>
          </button>
          <button
            type="button"
            className={`btn btn-secondary ${!solveEnabled ? 'opacity-50 cursor-not-allowed' : ''}`}
            disabled={!solveEnabled}
            onClick={onSolve}
            aria-label="Solve cube"
          >
            <Check className="w-4 h-4" />
            <span>
              {isCalculating ? 'Calculating...' : isSolving ? 'Solving...' : 'Solve'}
            </span>
          </button>
        </div>

        <div className="w-full sm:w-44">
          <div className="flex justify-between mb-1">
            <span className="text-[11px] font-medium text-slate-400 uppercase tracking-wider">
              Solving speed
            </span>
            <span className="text-[11px] font-medium text-slate-300">
              {speed.toFixed(1)}x (Stage 5)
            </span>
          </div>
          <input
            type="range"
            min="0"
            max="5"
            step="0.5"
            value={speed}
            onChange={(event) => onSetSpeed(parseFloat(event.target.value))}
            className="range-slider opacity-60 cursor-not-allowed"
            aria-label="Solving speed"
            disabled
          />
        </div>
      </div>

      {status === 'Error' && errorMessage && (
        <div
          role="alert"
          className="w-full bg-rose-950/70 border border-rose-500/40 rounded-lg px-3 py-1.5 text-xs text-rose-200"
        >
          {errorMessage}
        </div>
      )}

      {showProgressPanel && (
        <div className="w-full bg-slate-900/70 rounded-xl p-2.5 border border-slate-700/60">
          <div className="flex items-center justify-between mb-1">
            <span
              className={`text-xs font-semibold uppercase tracking-wider ${
                isSolved ? 'text-emerald-400' : 'text-cyan-300'
              }`}
            >
              {isSolved ? 'Cube Solved!' : 'Solving...'}
            </span>
            <span className="text-xs font-mono text-slate-200">
              {playbackProgress.completedMoves} / {playbackProgress.totalMoves} moves
            </span>
          </div>

          <div
            className="w-full h-2 bg-slate-800 rounded-full overflow-hidden"
            role="progressbar"
            aria-valuenow={Math.round(playbackProgress.progressPercent)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className={`h-full transition-all duration-150 ${
                isSolved ? 'bg-emerald-400' : 'bg-cyan-400'
              }`}
              style={{
                width: `${isSolved ? 100 : playbackProgress.progressPercent}%`,
              }}
            />
          </div>

          <div className="flex items-center justify-between mt-1 text-xs text-slate-300">
            <span>{displayPercent} complete</span>
            <span>{playbackProgress.remainingMoves} remaining</span>
            {isSolving && (
              <span>
                Current move:{' '}
                <strong className="font-mono text-white">{currentMoveText}</strong>
              </span>
            )}
          </div>
        </div>
      )}

      {(solutionNotation || scrambleNotation) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full">
          {scrambleNotation && (
            <div className={solutionNotation ? '' : 'sm:col-span-2'}>
              <div className="flex justify-between mb-0.5">
                <span className="text-[11px] font-medium text-slate-400 uppercase tracking-wider">
                  Scramble
                </span>
                <span className="text-[11px] font-mono text-slate-400">
                  Total moves: {moveCount}
                </span>
              </div>
              <div className="w-full bg-slate-900/60 rounded-lg px-2 py-1 border border-slate-800/80 max-h-11 overflow-y-auto">
                <span className="text-[11px] font-mono text-slate-300 leading-snug break-words">
                  {scrambleNotation}
                </span>
              </div>
            </div>
          )}

          {solutionNotation && (
            <div>
              <div className="flex justify-between mb-0.5">
                <span className="text-[11px] font-medium text-slate-400 uppercase tracking-wider">
                  Solution ({solutionMoveCount} moves)
                </span>
                <span
                  className={`text-[11px] font-medium ${
                    solutionVerified ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {solutionVerified ? 'Verified' : 'Unverified'} · {solutionMs.toFixed(0)}ms
                </span>
              </div>
              <div className="w-full bg-slate-900/60 rounded-lg px-2 py-1 border border-slate-800/80 max-h-11 overflow-y-auto">
                <span className="text-[11px] font-mono text-slate-300 leading-snug break-words">
                  {solutionNotation}
                </span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
