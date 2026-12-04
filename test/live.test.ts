import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MeetilyClient } from "../src/client.js";
import { formatLiveBatch } from "../src/live.js";

describe("formatLiveBatch", () => {
  it("lists the lines and says how to continue", () => {
    const text = formatLiveBatch({
      lines: [
        { time: "[00:40]", speaker: "Others", text: "¿Cómo está el clima hoy?" },
        { time: "[00:44]", speaker: null, text: "sin hablante" },
      ],
      next: 12,
      recording: true,
    });
    assert.equal(
      text,
      "[00:40] Others: ¿Cómo está el clima hoy?\n[00:44] sin hablante\n\nnext: 12 — call follow_live_transcript again with after=12 to keep following.",
    );
  });

  it("says when there is nothing new and when the recording ended", () => {
    assert.equal(formatLiveBatch({ lines: [], next: 3, recording: false }), "(nothing new worth reading)\n\nThe recording ended: stop following.");
  });
});

describe("MeetilyClient.followLiveTranscript", () => {
  it("asks for what comes after the cursor and how long to wait", async () => {
    let requested = "";
    const client = new MeetilyClient(
      async () => ({ baseUrl: "http://127.0.0.1:47320/v1", token: "secret" }),
      async (url) => {
        requested = String(url);
        return new Response(JSON.stringify({ lines: [], next: 7, recording: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    );

    const batch = await client.followLiveTranscript(5, 25);

    assert.equal(requested, "http://127.0.0.1:47320/v1/recording/transcript/follow?after=5&wait=25");
    assert.deepEqual(batch, { lines: [], next: 7, recording: true });
  });
});
