export type MoveTask = () => Promise<void>;

export interface MoveQueueStats {
  pending: number;
  processing: boolean;
  cancelled: boolean;
}

export class MoveQueue {
  private queue: MoveTask[] = [];
  private processing = false;
  private generation = 0;

  enqueue(task: MoveTask): void {
    this.queue.push(task);
    void this.process();
  }

  enqueueMany(tasks: MoveTask[]): void {
    this.queue.push(...tasks);
    void this.process();
  }

  private async process(): Promise<void> {
    if (this.processing) {
      return;
    }

    this.processing = true;
    const myGen = this.generation;

    try {
      while (this.queue.length > 0 && this.generation === myGen) {
        const task = this.queue.shift()!;
        await task();
      }
    } finally {
      if (this.generation === myGen) {
        this.processing = false;
      }
    }
  }

  clear(): void {
    this.generation++;
    this.queue = [];
    this.processing = false;
  }

  get stats(): MoveQueueStats {
    return {
      pending: this.queue.length,
      processing: this.processing,
      cancelled: false,
    };
  }
}
