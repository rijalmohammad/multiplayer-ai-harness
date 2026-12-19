/** Runs async tasks one at a time per key, in submission order. */
export class KeyedQueue {
  private tails = new Map<string, Promise<unknown>>();
  private counts = new Map<string, number>();

  /** Tasks queued or running for the key. */
  pending(key: string): number {
    return this.counts.get(key) ?? 0;
  }

  run<T>(key: string, task: () => Promise<T>): Promise<T> {
    this.counts.set(key, this.pending(key) + 1);
    const prev = this.tails.get(key) ?? Promise.resolve();
    const next = prev.catch(() => {}).then(task);
    this.tails.set(key, next);
    const done = () => {
      const left = this.pending(key) - 1;
      if (left <= 0) this.counts.delete(key);
      else this.counts.set(key, left);
      if (this.tails.get(key) === next) this.tails.delete(key);
    };
    next.then(done, done);
    return next;
  }
}
