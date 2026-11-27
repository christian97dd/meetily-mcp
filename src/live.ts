import type { LiveBatch } from "./client.js";

/** A batch of the live transcript as the model reads it: the lines, then how to continue. */
export function formatLiveBatch(batch: LiveBatch): string {
  const lines = batch.lines.map((line) => (line.speaker ? `${line.time} ${line.speaker}: ${line.text}` : `${line.time} ${line.text}`));
  const body = lines.length > 0 ? lines.join("\n") : "(nothing new worth reading)";
  const footer = batch.recording
    ? `next: ${batch.next} — call follow_live_transcript again with after=${batch.next} to keep following.`
    : "The recording ended: stop following.";
  return `${body}\n\n${footer}`;
}
