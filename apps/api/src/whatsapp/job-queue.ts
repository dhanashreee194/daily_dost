/**
 * Minimal in-process job queue with retry/backoff so the module works with zero infra.
 * M8: replace the body of `add` with BullMQ (`new Queue('whatsapp', {connection: REDIS_URL})`)
 * and move `process` into a Worker; the interface stays the same.
 */
export class JobQueue<T> {
  private pendingCount = 0;

  constructor(
    private handler: (data: T, attempt: number) => Promise<void>,
    private maxAttempts = 4,
    private onFinalFailure?: (error: unknown, data: T, attempt: number) => void,
    private onPendingDepthChange?: (pending: number) => void,
  ) {}

  add(data: T, attempt = 1): void {
    this.pendingCount += 1;
    this.onPendingDepthChange?.(this.pendingCount);
    setTimeout(async () => {
      this.pendingCount -= 1;
      this.onPendingDepthChange?.(this.pendingCount);
      try { await this.handler(data, attempt); }
      catch (e) {
        if (attempt < this.maxAttempts) this.add(data, attempt + 1);
        else this.onFinalFailure?.(e, data, attempt);
      }
    }, attempt === 1 ? 0 : 2 ** attempt * 1000);
  }
}
