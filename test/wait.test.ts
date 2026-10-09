import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SummaryState } from "../src/client.js";
import { waitForSummary } from "../src/wait.js";

/** Fake clock: sleeping advances time instantly. */
function clock() {
  let t = 0;
  return { now: () => t, sleep: async (ms: number) => void (t += ms) };
}

const state = (status: string): SummaryState => ({ id: "m-1", status, error: null, markdown: status === "completed" ? "## Hi" : null });

describe("waitForSummary", () => {
  it("returns as soon as the summary is final", async () => {
    const statuses = ["processing", "processing", "completed"];
    const result = await waitForSummary(async () => state(statuses.shift() ?? "completed"), {
      timeoutMs: 60_000,
      intervalMs: 1000,
      ...clock(),
    });
    assert.deepEqual(result, { done: true, summary: state("completed") });
    assert.equal(statuses.length, 0);
  });

  it("treats failures as final too", async () => {
    const result = await waitForSummary(async () => state("failed"), { timeoutMs: 60_000, intervalMs: 1000, ...clock() });
    assert.equal(result.done && result.summary.status, "failed");
  });

  it("gives up after the timeout with the last status seen", async () => {
    const result = await waitForSummary(async () => state("processing"), { timeoutMs: 5000, intervalMs: 1000, ...clock() });
    assert.deepEqual(result, { done: false, lastStatus: "processing" });
  });
});
