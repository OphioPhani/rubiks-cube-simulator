import { moveToNotation, type Move } from '../../lib/cubeState';
import type { CubeAppStatus } from '../../lib/playbackState';
import { TacticalPanel } from './primitives';

interface MoveHistoryBarProps {
  moves: readonly Move[];
  moveLabels?: readonly string[];
  completedMoves: number;
  status: CubeAppStatus;
  activeSegmentIndex?: number | null;
  onSelectMove: (targetCompletedCount: number) => void;
}

export function MoveHistoryBar({
  moves,
  moveLabels,
  completedMoves,
  status,
  activeSegmentIndex = null,
  onSelectMove,
}: MoveHistoryBarProps) {
  const labels = moveLabels ?? moves.map(moveToNotation);
  const total = labels.length;
  const navigationDisabled = status === 'Shuffling' || status === 'Calculating';
  const isPlaying = status === 'Solving' || status === 'Paused';
  const isPaused = status === 'Paused';

  return (
    <TacticalPanel
      title="MOVE HISTORY"
      meta={
        total > 0
          ? `${completedMoves}/${total} · SELECT MOVE`
          : 'STANDBY // NO SEQUENCE'
      }
      className="min-w-0"
      deep
    >
      {total === 0 ? (
        <div
          className="border border-codec-green/20 bg-black/65 px-3 py-2 text-[11px] tracking-[0.16em] text-codec-green/55"
          data-testid="move-history-empty"
        >
          AWAITING CALCULATED SOLUTION — CLICK SHUFFLE THEN SOLVE
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2 text-[10px] tracking-[0.16em] text-codec-green/65">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 border border-codec-green/70 bg-codec-green/25" />
                COMPLETED
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className={`inline-block h-2 w-2 ${
                    isPaused ? 'bg-codec-amber' : 'bg-codec-green'
                  }`}
                />
                ACTIVE
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 border border-codec-green/25 bg-black/80" />
                UPCOMING
              </span>
            </div>

            <button
              type="button"
              disabled={navigationDisabled}
              onClick={() => onSelectMove(0)}
              data-testid="move-history-reset"
              title="Jump to initial scrambled state (0 moves applied)"
              aria-label="Jump to initial scrambled state (0 moves)"
              className={`codec-btn shrink-0 whitespace-nowrap select-none px-2 py-0.5 text-[10px] ${
                completedMoves === 0
                  ? 'border-codec-bright bg-codec-green/20 text-codec-bright'
                  : ''
              }`}
            >
              [ 0 / {total} ]
            </button>
          </div>

          <div
            className="overflow-x-auto pb-1"
            role="group"
            aria-label="Solution move history segments"
          >
            <div
              className="grid gap-1"
              style={{
                gridTemplateColumns: `repeat(${total}, minmax(30px, 1fr))`,
              }}
              data-testid="move-history-bar"
            >
              {labels.map((notation, i) => {
                const isCompleted = i < completedMoves;
                const isActive =
                  activeSegmentIndex !== null
                    ? i === activeSegmentIndex
                    : isPlaying && i === completedMoves;
                const segmentState = isActive
                  ? 'active'
                  : isCompleted
                    ? 'completed'
                    : 'upcoming';

                const styleClass = isActive
                  ? isPaused
                    ? 'border-codec-amber bg-codec-amber text-codec-black font-bold shadow-[0_0_10px_rgba(255,176,0,0.65)]'
                    : 'border-codec-bright bg-codec-green text-codec-black font-bold shadow-[0_0_10px_rgba(51,255,119,0.75)]'
                  : isCompleted
                    ? 'border-codec-green/70 bg-codec-green/20 text-codec-bright hover:bg-codec-green/35'
                    : 'border-codec-green/25 bg-black/75 text-codec-green/60 hover:border-codec-green/80 hover:text-codec-bright';

                return (
                  <button
                    key={`${i}-${notation}`}
                    type="button"
                    disabled={navigationDisabled}
                    onClick={() => onSelectMove(i + 1)}
                    data-testid="move-segment"
                    data-move-index={i}
                    data-state={segmentState}
                    aria-label={`Move ${i + 1} of ${total}: ${notation}`}
                    title={`Jump to move ${i + 1}/${total}: ${notation}`}
                    className={`flex select-none flex-col items-center justify-center border px-1 py-1 leading-none transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-codec-bright ${styleClass}`}
                  >
                    <span className="text-[11px] tracking-[0.06em]">{notation}</span>
                    <span
                      className={`mt-0.5 text-[8px] tabular-nums ${
                        isActive ? 'text-codec-black/80' : 'opacity-55'
                      }`}
                    >
                      {i + 1}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </TacticalPanel>
  );
}
