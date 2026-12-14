import { afterEach, describe, expect, it, vi } from 'vitest';

const sentryMock = vi.hoisted(() => ({
  init: vi.fn(),
  captureException: vi.fn(),
}));

vi.mock('@sentry/nestjs', () => sentryMock);

import { WhatsappService } from './whatsapp.service';
import { MetricsService } from '../metrics/metrics.service';

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('WhatsApp queue failure reporting', () => {
  it('logs and reports a terminal failure with the originating request ID', async () => {
    vi.useFakeTimers();
    const requestId = 'req-client-1234';
    const error = new Error('private provider response');
    const db = { tx: vi.fn().mockRejectedValue(error) };
    const log = { error: vi.fn(), warn: vi.fn() };
    const whatsapp = new WhatsappService(db as never, log as never, new MetricsService());

    whatsapp.enqueue('tenant', 'message', requestId);
    await vi.runAllTimersAsync();

    expect(db.tx).toHaveBeenCalledTimes(4);
    expect(log.error).toHaveBeenCalledWith(expect.objectContaining({
      event: 'whatsapp.queue_job.failed',
      requestId,
      attempt: 4,
      errorType: 'Error',
    }));
    expect(sentryMock.captureException).toHaveBeenCalledTimes(1);
    expect(sentryMock.captureException).toHaveBeenCalledWith(error, {
      tags: { request_id: requestId, operation: 'whatsapp_queue_job' },
    });
  });
});
