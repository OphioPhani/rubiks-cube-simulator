import { Check, Pause, Play, Shuffle } from 'lucide-react';
import { moveToNotation } from '../lib/cubeState';
import type { CubeAppStatus, PlaybackProgress } from '../lib/playbackState';
import {
  canAdjustSpeedForStatus,
  canShuffleForStatus,
  canSolveForStatus,
} from '../lib/playbackState';
import {
  getSpeedLabel,
  isPausedSpeed,
  MAX_SPEED,
  MIN_SPEED,
  SPEED_STEP,
  SPEED_VALUES,
} from '../lib/speedControl';
import {
  AlertMessage,
  CodecButton,
  CodecProgressBar,
  DataReadout,
  TacticalPanel,
} from './codec/primitives';

interface ControlsProps {
  speed: number;
  onSetSpeed: (value: number) => void;
  status: CubeAppStatus;
  moveCount: number;
  elapsedMs: number;
  scrambleNotation: string;
  solutionNotation: string;
  solutionMoveCount: number;
  solutionVerified: boolean;
  solutionMs: number;
  playbackProgress: PlaybackProgress;
  currentMoveLabel?: string;
  errorMessage: string | null;
  isNavigating?: boolean;
  onShuffle: () => void;
  onSolve: () => void;
}

function formatElapsed(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}

export function Controls({
  speed,
  onSetSpeed,
  status,
  moveCount,
  elapsedMs,
  scrambleNotation,
  solutionNotation,
  solutionMoveCount,
  solutionVerified,
  solutionMs,
  playbackProgress,
  currentMoveLabel,
  errorMessage,
  isNavigating = false,
  onShuffle,
  onSolve,
}: ControlsProps) {
  const isShuffling = status === 'Shuffling';
  const isCalculating = status === 'Calculating';
  const isSolving = status === 'Solving';
  const isPaused = status === 'Paused';
  const isSolved = status === 'Solved';
  const isError = status === 'Error';

  const shuffleEnabled = canShuffleForStatus(status) && !isNavigating;
  const solveEnabled = canSolveForStatus(status) && !isNavigating;
  const speedEnabled = canAdjustSpeedForStatus(status);
  const speedPaused = isPausedSpeed(speed);
  const speedLabel = getSpeedLabel(speed);
  const speedPercent = ((speed - MIN_SPEED) / (MAX_SPEED - MIN_SPEED)) * 100;

  const currentMoveText =
    currentMoveLabel ??
    (playbackProgress.currentMove
      ? moveToNotation(playbackProgress.currentMove)
      : '—');

  const displayPercent = isSolved
    ? '100%'
    : `${playbackProgress.progressPercent.toFixed(1).replace(/\.0$/, '')}%`;

  const progressTone: 'green' | 'amber' | 'red' = isError
    ? 'red'
    : isPaused
      ? 'amber'
      : 'green';

  const telemetryStatusText = isPaused
    ? 'PAUSED'
    : isSolving
      ? 'SOLVING'
      : isSolved
        ? 'CUBE SOLVED!'
        : isCalculating
          ? 'CALCULATING...'
          : isShuffling
            ? 'SHUFFLING...'
            : isError
              ? 'ERROR'
              : status === 'Scrambled'
                ? 'SCRAMBLED'
                : 'READY';

  return (
    <div className="flex flex-col gap-3">
      {/* 1. Command Console */}
      <TacticalPanel title="COMMAND CONSOLE" meta="OP // SEQUENCE">
        <div className="grid grid-cols-2 gap-2.5">
          <CodecButton
            variant="solid"
            disabled={!shuffleEnabled}
            onClick={onShuffle}
            ariaLabel="Shuffle cube"
            className="min-h-[42px] w-full"
          >
            <Shuffle className="h-4 w-4 shrink-0" />
            <span>{isShuffling ? 'SHUFFLING...' : 'SHUFFLE'}</span>
          </CodecButton>

          <CodecButton
            variant="ghost"
            disabled={!solveEnabled}
            onClick={onSolve}
            ariaLabel="Solve cube"
            className="min-h-[42px] w-full"
          >
            <Check className="h-4 w-4 shrink-0" />
            <span>
              {isCalculating
                ? 'CALC...'
                : isPaused
                  ? 'PAUSED'
                  : isSolving
                    ? 'SOLVING...'
                    : 'SOLVE'}
            </span>
          </CodecButton>
        </div>

        {isPaused && (
          <AlertMessage
            tone="warn"
            title="PLAYBACK PAUSED"
            lines={[
              'CUBE FROZEN AT EXACT ROTATION ANGLE.',
              'INCREASE SPEED ABOVE 0 TO RESUME.',
            ]}
            className="mt-2.5"
          />
        )}

        {isSolved && playbackProgress.totalMoves > 0 && (
          <AlertMessage
            tone="ok"
            title="CUBE SOLVED!"
            lines={[
              `${playbackProgress.totalMoves} / ${playbackProgress.totalMoves} MOVES · 100% COMPLETE`,
              `ELAPSED ${formatElapsed(elapsedMs)} · MATRIX RESTORED`,
            ]}
            className="mt-2.5"
          />
        )}

        {isError && errorMessage && (
          <AlertMessage
            tone="bad"
            title="SYSTEM FAULT"
            lines={[errorMessage]}
            className="mt-2.5"
          />
        )}
      </TacticalPanel>

      {/* 2. Speed Calibration */}
      <TacticalPanel
        title="SPEED CALIBRATION"
        meta={speedPaused ? 'MODE // HOLD' : 'MODE // ACTIVE'}
      >
        <div className="flex items-end justify-between gap-3">
          <DataReadout
            label="SELECTED SPEED"
            value={`${speed.toFixed(1)}×`}
            tone={speedPaused ? 'amber' : 'green'}
            size="md"
          />
          <div className="text-right">
            <div className="codec-label">CALIBRATION</div>
            <div
              className={`mt-1 inline-flex items-center gap-1.5 border px-2 py-0.5 text-[11px] tracking-[0.18em] uppercase ${
                speedPaused
                  ? 'border-codec-amber/60 bg-codec-amber/10 text-codec-amber'
                  : 'border-codec-green/45 bg-codec-green/10 text-codec-bright'
              }`}
              data-testid="speed-label"
            >
              {speedPaused ? (
                <Pause className="h-3 w-3" />
              ) : (
                <Play className="h-3 w-3" />
              )}
              <span>{speedLabel}</span>
            </div>
          </div>
        </div>

        <div className="mt-3">
          <div className="relative flex items-center">
            <div
              className="pointer-events-none absolute left-0 h-[8px]"
              style={{
                width: `${speedPercent}%`,
                background: speedPaused
                  ? 'rgba(255,176,0,0.55)'
                  : 'rgba(51,255,119,0.5)',
              }}
              aria-hidden
            />
            <input
              type="range"
              min={MIN_SPEED}
              max={MAX_SPEED}
              step={SPEED_STEP}
              value={speed}
              onChange={(event) => onSetSpeed(parseFloat(event.target.value))}
              className="codec-slider relative z-10"
              aria-label="Solving speed"
              aria-valuetext={`${speed}x (${speedLabel})`}
              data-paused={speedPaused ? 'true' : 'false'}
              disabled={!speedEnabled}
            />
          </div>

          {/* 11-stop calibrated ruler */}
          <div className="mt-1 flex justify-between px-[6px]" aria-hidden>
            {SPEED_VALUES.map((val) => {
              const active = val <= speed;
              const major = Number.isInteger(val);
              return (
                <span
                  key={val}
                  className={`block w-[1px] ${major ? 'h-2.5' : 'h-1.5'} ${
                    active
                      ? speedPaused
                        ? 'bg-codec-amber'
                        : 'bg-codec-green'
                      : 'bg-codec-green/25'
                  }`}
                />
              );
            })}
          </div>

          <div className="mt-1 flex items-center justify-between text-[10px] tracking-[0.16em] text-codec-green/65">
            <span className={speedPaused ? 'text-codec-amber' : ''}>
              0 [PAUSE]
            </span>
            <span>1.0 DEFAULT</span>
            <span>5 [MAX]</span>
          </div>
        </div>
      </TacticalPanel>

      {/* 3. Solving Telemetry */}
      <TacticalPanel
        title="SOLVING TELEMETRY"
        meta={`TOTAL MOVES: ${moveCount}`}
        deep
      >
        <div className="flex items-center justify-between text-xs tracking-[0.16em]">
          <span
            className={`font-bold ${
              isPaused
                ? 'text-codec-amber phosphor-amber'
                : isError
                  ? 'text-[#ff8080] phosphor-red'
                  : 'text-codec-bright phosphor'
            }`}
          >
            {telemetryStatusText}
          </span>
          <span className="tabular-nums text-codec-bright">
            {playbackProgress.completedMoves} / {playbackProgress.totalMoves} MOVES
          </span>
        </div>

        <CodecProgressBar
          percent={isSolved ? 100 : playbackProgress.progressPercent}
          tone={progressTone}
          className="mt-2"
        />

        <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px] tracking-[0.12em]">
          <div className="flex justify-between border-b border-codec-green/15 pb-1">
            <span className="text-codec-green/55">PROGRESS</span>
            <span className="tabular-nums text-codec-bright">{displayPercent} complete</span>
          </div>
          <div className="flex justify-between border-b border-codec-green/15 pb-1">
            <span className="text-codec-green/55">REMAINING</span>
            <span className="tabular-nums text-codec-bright">
              {playbackProgress.remainingMoves}
            </span>
          </div>
          <div className="flex justify-between border-b border-codec-green/15 pb-1">
            <span className="text-codec-green/55">CURRENT MOVE</span>
            <span className="tabular-nums font-bold text-codec-bright">
              {currentMoveText}
            </span>
          </div>
          <div className="flex justify-between border-b border-codec-green/15 pb-1">
            <span className="text-codec-green/55">ELAPSED</span>
            <span className="tabular-nums text-codec-bright">
              {formatElapsed(elapsedMs)}
            </span>
          </div>
        </div>

        {(scrambleNotation || solutionNotation) && (
          <div className="mt-2.5 flex flex-col gap-2">
            {scrambleNotation && (
              <div>
                <div className="mb-1 flex justify-between text-[10px] tracking-[0.18em] text-codec-green/60">
                  <span>SCRAMBLE SEQUENCE</span>
                  <span>ARMED</span>
                </div>
                <div className="max-h-12 overflow-y-auto border border-codec-green/25 bg-black/70 px-2 py-1 text-[11px] leading-snug text-codec-bright/90 break-words">
                  {scrambleNotation}
                </div>
              </div>
            )}

            {solutionNotation && (
              <div>
                <div className="mb-1 flex justify-between text-[10px] tracking-[0.18em]">
                  <span className="text-codec-green/60">
                    SOLUTION ({solutionMoveCount} MOVES)
                  </span>
                  <span
                    className={
                      solutionVerified ? 'text-codec-green' : 'text-[#ff8080]'
                    }
                  >
                    {solutionVerified ? 'VERIFIED' : 'UNVERIFIED'} ·{' '}
                    {solutionMs.toFixed(0)}ms
                  </span>
                </div>
                <div className="max-h-14 overflow-y-auto border border-codec-green/25 bg-black/70 px-2 py-1 text-[11px] leading-snug text-codec-bright/90 break-words">
                  {solutionNotation}
                </div>
              </div>
            )}
          </div>
        )}
      </TacticalPanel>
    </div>
  );
}
