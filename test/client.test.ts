import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MeetilyClient, MeetilyError } from "../src/client.js";
import { ConfigError } from "../src/config.js";

const config = async () => ({ baseUrl: "http://127.0.0.1:47320/v1", token: "secret" });

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("MeetilyClient", () => {
  it("sends the bearer token, query and JSON body", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const client = new MeetilyClient(config, async (url, init) => {
      calls.push({ url: String(url), init: init ?? {} });
      return jsonResponse(200, { ok: true });
    });

    await client.listMeetings({ q: "daily", limit: 5 });
    await client.summarize("m 1", { template_id: "daily_es" });

    assert.equal(calls[0]?.url, "http://127.0.0.1:47320/v1/meetings?q=daily&limit=5");
    assert.equal((calls[0]?.init.headers as Record<string, string>).Authorization, "Bearer secret");
    assert.equal(calls[1]?.url, "http://127.0.0.1:47320/v1/meetings/m%201/summarize");
    assert.equal(calls[1]?.init.method, "POST");
    assert.equal(calls[1]?.init.body, JSON.stringify({ template_id: "daily_es" }));
  });

  it("returns plain text for markdown and text responses", async () => {
    const client = new MeetilyClient(config, async () => new Response("[00:01] You: hola", { status: 200 }));
    assert.equal(await client.getTranscript("m-1", "txt"), "[00:01] You: hola");
  });

  it("says meetily is closed when nothing answers", async () => {
    const client = new MeetilyClient(config, async () => {
      throw new TypeError("fetch failed");
    });
    await assert.rejects(client.status(), (e: unknown) => e instanceof MeetilyError && /not running/.test(e.message));
  });

  it("explains rejected tokens, disabled permissions and other errors", async () => {
    const answer = (status: number, body: unknown) => new MeetilyClient(config, async () => jsonResponse(status, body));

    await assert.rejects(answer(401, { error: "Missing or invalid bearer token" }).status(), /rejected the token/);
    await assert.rejects(
      answer(403, { error: "Content access is disabled in meetily Preferences" }).search("x"),
      /Content access is disabled.*Preferences → Local API/,
    );
    await assert.rejects(answer(409, { error: "Already recording" }).recordingAction("start"), /^MeetilyError: Already recording$/);
  });

  it("passes config problems through with their fix", async () => {
    const client = new MeetilyClient(async () => {
      throw new ConfigError("meetily's local API is turned off.");
    });
    await assert.rejects(client.status(), (e: unknown) => e instanceof MeetilyError && /turned off/.test(e.message));
  });
});
