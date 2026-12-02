import type { SyncRow } from '@simplecrm/shared';

export type Lead = SyncRow & {
  name: string; company?: string | null; phone?: string | null; email?: string | null; interest?: string | null;
  stage: string; temp: string; valueMinor: number; currency: string; nextAction?: string | null;
  note?: string | null; ownerId: string; waOptIn?: boolean; lastInboundAt?: string | null;
};
export type Task = SyncRow & { title: string; dueAt?: string | null; status: 'open' | 'done'; assigneeId: string; leadId?: string | null };
export type Note = SyncRow & { leadId: string; body: string; kind: string; authorId: string };
export type Message = SyncRow & { leadId: string; body: string; direction: 'in' | 'out'; status: string; createdAt?: string; error?: string };

export const money = (minor: number, cur = 'INR') =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: cur, maximumFractionDigits: 0 }).format((minor || 0) / 100);
