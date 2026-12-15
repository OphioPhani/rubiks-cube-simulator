import type { CubieState, Move } from './cubeState';
import { isSolved } from './cubeState';
import type { PlaybackProgress } from './playbackState';
import { createPlaybackProgress } from './playbackState';
import { ANIMATION_CONFIG } from './rotationEngine';
import { verifySolution } from './solver/solutionVerifier';

export interface SolutionPlaybackOptions {
  initialCubies: CubieState[];
  moves: readonly Move[];
  executeMove: (move: Move, index: number) => Promise<CubieState[] | null>;
  interMoveDelayMs?: number;
  onProgress?: (progress: PlaybackProgress) => void;
  onMoveComplete?: (cubies: CubieState[], progress: PlaybackProgress) => void;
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
  private delayTimer: ReturnType<typeof setTimeout> | null = null;
  private delayResolver: (() => void) | null = null;

  get isPlaying(): boolean {
    return this.playing;
  }

  cancel(): void {
    this.cancelled = true;
    if (this.delayTimer !== null) {
      clearTimeout(this.delayTimer);
      this.delayTimer = null;
    }
    if (this.delayResolver) {
      const resolve = this.delayResolver;
      this.delayResolver = null;
      resolve();
    }
  }

  private waitDelay(ms: number): Promise<void> {
    if (ms <= 0 || this.cancelled) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.delayResolver = resolve;
      this.delayTimer = setTimeout(() => {
        this.delayTimer = null;
        this.delayResolver = null;
        resolve();
      }, ms);
    });
  }

  async play(options: SolutionPlaybackOptions): Promise<PlaybackRunResult> {
    const {
      initialCubies,
      moves,
      executeMove,
      interMoveDelayMs = ANIMATION_CONFIG.solveInterMoveDelayMs,
      onProgress,
      onMoveComplete,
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
    const verification = verifySolution(initialCubies, movesCopy);
    if (!verification.verified) {
      const progress = createPlaybackProgress(movesCopy, 0, false);
      return {
        status: 'invalid',
        finalCubies: initialCubies,
        progress,
        error:
          verification.error ??
          (movesCopy.length === 0
            ? 'Empty solution cannot solve a scrambled cube'
            : 'Solution failed verification'),
      };
    }

    if (movesCopy.length === 0 && isSolved(initialCubies)) {
      const doneProgress = createPlaybackProgress([], 0, false);
      onProgress?.(doneProgress);
      return {
        status: 'completed',
        finalCubies: initialCubies,
        progress: doneProgress,
      };
    }

    this.playing = true;
    this.cancelled = false;

    let currentCubies = initialCubies;
    let completed = 0;

    try {
      onProgress?.(createPlaybackProgress(movesCopy, 0, true));

      for (let i = 0; i < movesCopy.length; i++) {
        if (this.cancelled) {
          const cancelledProgress = createPlaybackProgress(movesCopy, completed, false);
          onProgress?.(cancelledProgress);
          return {
            status: 'cancelled',
            finalCubies: currentCubies,
            progress: cancelledProgress,
          };
        }

        const nextCubies = await executeMove(movesCopy[i], i);
        if (this.cancelled || nextCubies === null) {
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

        if (stillPlaying && interMoveDelayMs > 0) {
          await this.waitDelay(interMoveDelayMs);
        }
      }

      const finalProgress = createPlaybackProgress(movesCopy, movesCopy.length, false);
      return {
        status: 'completed',
        finalCubies: currentCubies,
        progress: finalProgress,
      };
    } finally {
      this.playing = false;
      this.cancelled = false;
      if (this.delayTimer !== null) {
        clearTimeout(this.delayTimer);
        this.delayTimer = null;
      }
      this.delayResolver = null;
    }
  }
}
