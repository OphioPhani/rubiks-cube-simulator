import type { CubieState, Move } from './cubeState';
import { isSolved } from './cubeState';
import type { PlaybackProgress } from './playbackState';
import { createPlaybackProgress } from './playbackState';
import { verifySolution } from './solver/solutionVerifier';
import {
  DEFAULT_SPEED,
  getSpeedTiming,
  isPausedSpeed,
  normalizeSpeed,
} from './speedControl';

export interface SolutionPlaybackOptions {
  initialCubies: CubieState[];
  moves: readonly Move[];
  startIndex?: number;
  executeMove: (move: Move, index: number) => Promise<CubieState[] | null>;
  initialSpeed?: number;
  interMoveDelayMs?: number;
  useDynamicDelay?: boolean;
  onProgress?: (progress: PlaybackProgress) => void;
  onMoveComplete?: (cubies: CubieState[], progress: PlaybackProgress) => void;
  onPauseChange?: (paused: boolean) => void;
}

export interface PlaybackRunResult {
  status: 'completed' | 'cancelled' | 'invalid' | 'busy';
  finalCubies: CubieState[];
  progress: PlaybackProgress;
  error?: string;
}

export class SolutionPlayer {
  private playing = false;
  private cancelled = false;
  private runId = 0;
  private speed = DEFAULT_SPEED;
  private paused = false;
  private useDynamicDelay = true;
  private fixedInterMoveDelayMs = 0;

  private resumeResolver: (() => void) | null = null;
  private onPauseChangeCallback: ((paused: boolean) => void) | undefined;

  private delayTimer: ReturnType<typeof setTimeout> | null = null;
  private delayResolver: (() => void) | null = null;
  private delayRemainingFraction = 0;
  private delayTargetMs = 0;
  private delayStartedAt = 0;

  get isPlaying(): boolean {
    return this.playing;
  }

  get isPaused(): boolean {
    return this.paused;
  }

  get currentSpeed(): number {
    return this.speed;
  }

  setSpeed(nextSpeed: number): void {
    const normalized = normalizeSpeed(nextSpeed);
    const wasPaused = this.paused;
    this.speed = normalized;
    this.paused = isPausedSpeed(normalized);

    if (!this.playing) {
      return;
    }

    if (wasPaused !== this.paused) {
      this.onPauseChangeCallback?.(this.paused);
    }

    if (this.paused) {
      // Pausing during an active inter-move delay freezes remaining delay fraction
      if (this.delayTimer !== null) {
        clearTimeout(this.delayTimer);
        this.delayTimer = null;
        if (this.delayTargetMs > 0) {
          const elapsed = Math.max(0, Date.now() - this.delayStartedAt);
          this.delayRemainingFraction = Math.max(
            0,
            this.delayRemainingFraction * (1 - Math.min(1, elapsed / this.delayTargetMs))
          );
        }
      }
      return;
    }

    // Resumed or speed changed while active
    if (this.resumeResolver) {
      const resolve = this.resumeResolver;
      this.resumeResolver = null;
      resolve();
    }

    if (this.delayResolver) {
      if (this.delayTimer !== null) {
        clearTimeout(this.delayTimer);
        this.delayTimer = null;
        if (this.delayTargetMs > 0) {
          const elapsed = Math.max(0, Date.now() - this.delayStartedAt);
          this.delayRemainingFraction = Math.max(
            0,
            this.delayRemainingFraction * (1 - Math.min(1, elapsed / this.delayTargetMs))
          );
        }
      }
      this.scheduleRemainingDelay();
    }
  }

  cancel(): void {
    this.runId++;
    this.playing = false;
    this.cancelled = true;
    this.paused = false;
    this.onPauseChangeCallback = undefined;
    if (this.delayTimer !== null) {
      clearTimeout(this.delayTimer);
      this.delayTimer = null;
    }
    this.delayRemainingFraction = 0;
    this.delayTargetMs = 0;
    if (this.resumeResolver) {
      const resolve = this.resumeResolver;
      this.resumeResolver = null;
      resolve();
    }
    if (this.delayResolver) {
      const resolve = this.delayResolver;
      this.delayResolver = null;
      resolve();
    }
  }

  private waitWhilePaused(): Promise<void> {
    if (!this.paused || this.cancelled) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.resumeResolver = resolve;
    });
  }

  private getActiveInterMoveDelayMs(): number {
    if (!this.useDynamicDelay) {
      return this.fixedInterMoveDelayMs;
    }
    const timing = getSpeedTiming(this.speed);
    return timing.paused ? Infinity : timing.interMoveDelayMs;
  }

  private scheduleRemainingDelay(): void {
    if (!this.delayResolver || this.cancelled) {
      return;
    }
    if (this.paused) {
      return;
    }

    const targetMs = this.getActiveInterMoveDelayMs();
    const waitMs = Math.round(targetMs * this.delayRemainingFraction);
    if (!Number.isFinite(waitMs) || waitMs <= 0) {
      const resolve = this.delayResolver;
      this.delayResolver = null;
      this.delayRemainingFraction = 0;
      this.delayTargetMs = 0;
      resolve();
      return;
    }

    this.delayTargetMs = waitMs;
    this.delayStartedAt = Date.now();
    this.delayTimer = setTimeout(() => {
      this.delayTimer = null;
      const resolve = this.delayResolver;
      this.delayResolver = null;
      this.delayRemainingFraction = 0;
      this.delayTargetMs = 0;
      resolve?.();
    }, waitMs);
  }

  private waitInterMoveDelay(): Promise<void> {
    if (this.cancelled) {
      return Promise.resolve();
    }
    const initialTarget = this.getActiveInterMoveDelayMs();
    if (initialTarget === 0 && !this.paused) {
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      this.delayRemainingFraction = 1;
      this.delayResolver = resolve;
      this.scheduleRemainingDelay();
    });
  }

  async play(options: SolutionPlaybackOptions): Promise<PlaybackRunResult> {
    const {
      initialCubies,
      moves,
      startIndex = 0,
      executeMove,
      initialSpeed = DEFAULT_SPEED,
      interMoveDelayMs,
      useDynamicDelay,
      onProgress,
      onMoveComplete,
      onPauseChange,
    } = options;

    if (this.playing) {
      const progress = createPlaybackProgress(moves, 0, true);
      return {
        status: 'busy',
        finalCubies: initialCubies,
        progress,
        error: 'Playback is already in progress',
      };
    }

    const movesCopy = moves.map((m) => ({ ...m }));
    const clampedStart = Math.max(0, Math.min(startIndex, movesCopy.length));
    const suffixMoves = movesCopy.slice(clampedStart);
    const verification = verifySolution(initialCubies, suffixMoves);
    if (!verification.verified) {
      const progress = createPlaybackProgress(movesCopy, clampedStart, false);
      return {
        status: 'invalid',
        finalCubies: initialCubies,
        progress,
        error:
          verification.error ??
          (suffixMoves.length === 0
            ? 'Empty solution cannot solve a scrambled cube'
            : 'Solution failed verification'),
      };
    }

    if (suffixMoves.length === 0 && isSolved(initialCubies)) {
      const doneProgress = createPlaybackProgress(movesCopy, movesCopy.length, false);
      onProgress?.(doneProgress);
      return {
        status: 'completed',
        finalCubies: initialCubies,
        progress: doneProgress,
      };
    }

    const myRunId = ++this.runId;
    this.playing = true;
    this.cancelled = false;
    this.speed = normalizeSpeed(initialSpeed);
    this.paused = isPausedSpeed(this.speed);
    this.onPauseChangeCallback = onPauseChange;
    this.useDynamicDelay = useDynamicDelay ?? interMoveDelayMs === undefined;
    this.fixedInterMoveDelayMs = interMoveDelayMs ?? 0;

    let currentCubies = initialCubies;
    let completed = clampedStart;

    try {
      onProgress?.(createPlaybackProgress(movesCopy, completed, true));

      if (this.paused) {
        onPauseChange?.(true);
        await this.waitWhilePaused();
      }

      for (let i = clampedStart; i < movesCopy.length; i++) {
        if (this.cancelled || this.runId !== myRunId) {
          const cancelledProgress = createPlaybackProgress(movesCopy, completed, false);
          onProgress?.(cancelledProgress);
          return {
            status: 'cancelled',
            finalCubies: currentCubies,
            progress: cancelledProgress,
          };
        }

        if (this.paused) {
          await this.waitWhilePaused();
          if (this.cancelled || this.runId !== myRunId) {
            const cancelledProgress = createPlaybackProgress(movesCopy, completed, false);
            onProgress?.(cancelledProgress);
            return {
              status: 'cancelled',
              finalCubies: currentCubies,
              progress: cancelledProgress,
            };
          }
        }

        const nextCubies = await executeMove(movesCopy[i], i);
        if (this.cancelled || this.runId !== myRunId || nextCubies === null) {
          const cancelledProgress = createPlaybackProgress(movesCopy, completed, false);
          onProgress?.(cancelledProgress);
          return {
            status: 'cancelled',
            finalCubies: currentCubies,
            progress: cancelledProgress,
          };
        }

        currentCubies = nextCubies;
        completed = i + 1;
        const stillPlaying = completed < movesCopy.length;
        const progress = createPlaybackProgress(movesCopy, completed, stillPlaying);

        onMoveComplete?.(currentCubies, progress);
        onProgress?.(progress);

        if (stillPlaying) {
          await this.waitInterMoveDelay();
        }
      }

      const finalProgress = createPlaybackProgress(movesCopy, movesCopy.length, false);
      return {
        status: 'completed',
        finalCubies: currentCubies,
        progress: finalProgress,
      };
    } finally {
      if (this.runId === myRunId) {
        this.playing = false;
        this.paused = false;
        this.cancelled = false;
        this.onPauseChangeCallback = undefined;
        this.resumeResolver = null;
        if (this.delayTimer !== null) {
          clearTimeout(this.delayTimer);
          this.delayTimer = null;
        }
        this.delayResolver = null;
        this.delayRemainingFraction = 0;
        this.delayTargetMs = 0;
      }
    }
  }
}
