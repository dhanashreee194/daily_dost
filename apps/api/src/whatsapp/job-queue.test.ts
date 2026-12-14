import { afterEach, describe, expect, it, vi } from 'vitest';
import { JobQueue } from './job-queue';

afterEach(() => vi.useRealTimers());

describe('JobQueue', () => {
  it('tracks only pending work across enqueue, execution, retry, and terminal failure', async () => {
    vi.useFakeTimers();
    const depths: number[] = [];
    const queue = new JobQueue(async (_data: string, attempt: number) => {
      if (attempt < 2) throw new Error('retry');
      throw new Error('terminal');
    }, 2, vi.fn(), (pending) => depths.push(pending));

    queue.add('job');
    expect(depths).toEqual([1]);
    await vi.runAllTimersAsync();

    expect(depths).toEqual([1, 0, 1, 0]);
  });

  it('removes a completed job from pending depth when execution starts', async () => {
    vi.useFakeTimers();
    const depths: number[] = [];
    const queue = new JobQueue(async () => {}, 1, undefined, (pending) => depths.push(pending));

    queue.add('job');
    await vi.runAllTimersAsync();

    expect(depths).toEqual([1, 0]);
  });

  it('preserves request metadata and reports terminal failures with it', async () => {
    vi.useFakeTimers();
    const request = { tenantId: 'tenant', messageId: 'message', requestId: 'req-client-1234' };
    const error = new Error('private failure details');
    const onFinalFailure = vi.fn();
    const queue = new JobQueue(async () => { throw error; }, 1, onFinalFailure);

    queue.add(request);
    await vi.runAllTimersAsync();

    expect(onFinalFailure).toHaveBeenCalledWith(error, request, 1);
  });
});
