import { afterEach, describe, expect, it, vi } from 'vitest';
import { JobQueue } from './job-queue';

afterEach(() => vi.useRealTimers());

describe('JobQueue', () => {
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
