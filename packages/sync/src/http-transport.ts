import type { PullResponse, PushRequest, PushResponse } from '@simplecrm/shared';
import type { Transport } from './engine';

/** fetch-based transport. `getToken` should refresh the access token when needed. */
export class HttpTransport implements Transport {
  constructor(private baseUrl: string, private getToken: () => Promise<string>) {}

  private async call<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await fetch(this.baseUrl + path, {
      ...init,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${await this.getToken()}`, ...(init?.headers ?? {}) },
    });
    if (res.status === 426) throw Object.assign(new Error('App update required'), { code: 'UPGRADE' });
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { code: 'HTTP', status: res.status });
    return res.json() as Promise<T>;
  }
  push(req: PushRequest) { return this.call<PushResponse>('/v1/sync/push', { method: 'POST', body: JSON.stringify(req) }); }
  pull(cursor: number, limit: number) { return this.call<PullResponse>(`/v1/sync/pull?cursor=${cursor}&limit=${limit}`); }
}
