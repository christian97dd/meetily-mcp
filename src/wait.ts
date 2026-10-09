import type { SummaryState } from "./client.js";

/** Summary states that won't change anymore. */
const FINAL_STATUSES = new Set(["completed", "failed", "cancelled", "error"]);

export interface WaitOptions {
  timeoutMs: number;
  intervalMs: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

export type WaitResult = { done: true; summary: SummaryState } | { done: false; lastStatus: string };

/** Polls a meeting's summary until it reaches a final state or the timeout passes. */
export async function waitForSummary(
  getSummary: () => Promise<SummaryState>,
  { timeoutMs, intervalMs, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now }: WaitOptions,
): Promise<WaitResult> {
  const deadline = now() + timeoutMs;
  let lastStatus = "unknown";
  // A summary just requested may still report the previous run's state for a moment
  await sleep(intervalMs);
  while (now() < deadline) {
    const summary = await getSummary();
    lastStatus = summary.status;
    if (FINAL_STATUSES.has(summary.status)) return { done: true, summary };
    await sleep(intervalMs);
  }
  return { done: false, lastStatus };
}
