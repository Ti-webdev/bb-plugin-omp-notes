import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import type { Note } from './contract';

export function summaryRequest(group: Note[], override: string) {
  const last = group.at(-1);
  if (!last || override === 'off') return;
  const model = override || (last.provider && last.model && `${last.provider}/${last.model}`);
  if (!model) return;
  // Do not forward notes from a different provider after an advisor fallback.
  if (!override && group.some(n => n.provider !== last.provider)) return;
  const notes = group.slice(-128).map(n => n.text.slice(0, Math.floor(16000 / Math.min(group.length, 128))));
  return { model, advisor: last.advisor, notes };
}

export function summaryKey(threadId: string, request: object) {
  return `summary:${threadId}:` + createHash('sha256').update(JSON.stringify(request)).digest('hex');
}

// BB closes HTTP calls after 75 s. Only expire the UI wait, not the shared generation.
export async function waitForSummary(work: Promise<string>, waitMs = 15_000) {
  const timer = new AbortController();
  try {
    return await Promise.race([work, delay(waitMs, { pending: true as const }, { signal: timer.signal })]);
  } finally {
    timer.abort();
  }
}
