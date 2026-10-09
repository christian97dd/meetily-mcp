import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ConfigError, defaultConfigPath, loadConfig } from "../src/config.js";

const file = (settings: unknown) => async () => JSON.stringify({ settings });

describe("loadConfig", () => {
  it("builds the URL from the stored port and token", async () => {
    const config = await loadConfig({}, file({ enabled: true, port: 47320, token: "t0k" }));
    assert.deepEqual(config, { baseUrl: "http://127.0.0.1:47320/v1", token: "t0k" });
  });

  it("lets environment variables override the file", async () => {
    const config = await loadConfig({ MEETILY_API_URL: "http://127.0.0.1:9/v1/", MEETILY_API_TOKEN: "env" }, async () => {
      throw new Error("must not read the file");
    });
    assert.deepEqual(config, { baseUrl: "http://127.0.0.1:9/v1", token: "env" });
  });

  it("explains how to fix a missing file, a disabled API and an incomplete config", async () => {
    await assert.rejects(
      loadConfig({ MEETILY_CONFIG_PATH: "/nope.json" }, async () => {
        throw new Error("ENOENT");
      }),
      (e: unknown) => e instanceof ConfigError && /Preferences → Local API/.test(e.message) && /\/nope\.json/.test(e.message),
    );
    await assert.rejects(loadConfig({}, file({ enabled: false, port: 1, token: "t" })), /turned off/);
    await assert.rejects(loadConfig({}, file({ enabled: true, port: 1 })), /no token or port/);
    await assert.rejects(loadConfig({}, async () => "{not json"), /not valid JSON/);
  });
});

describe("defaultConfigPath", () => {
  it("uses each platform's app data folder", () => {
    assert.match(defaultConfigPath("darwin", {}), /Library\/Application Support\/com\.meetily\.ai\/local-api\.json$/);
    assert.match(defaultConfigPath("linux", { XDG_DATA_HOME: "/data" }), /^\/data\/com\.meetily\.ai\/local-api\.json$/);
    assert.match(defaultConfigPath("win32", { APPDATA: "C:/Roaming" }), /^C:\/Roaming[\\/]com\.meetily\.ai[\\/]local-api\.json$/);
  });
});
