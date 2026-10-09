import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

/** Where and how to reach meetily's local API. */
export interface ApiConfig {
  baseUrl: string;
  token: string;
}

/** The API isn't reachable for a reason the user can fix in meetily. */
export class ConfigError extends Error {
  override name = "ConfigError";
}

const APP_ID = "com.meetily.ai";
const CONFIG_FILE = "local-api.json";

/** meetily (Tauri) keeps its data in the platform's app data dir; the local API writes its port and token there. */
export function defaultConfigPath(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): string {
  const home = homedir();
  switch (platform) {
    case "darwin":
      return join(home, "Library", "Application Support", APP_ID, CONFIG_FILE);
    case "win32":
      return join(env.APPDATA ?? join(home, "AppData", "Roaming"), APP_ID, CONFIG_FILE);
    default:
      return join(env.XDG_DATA_HOME ?? join(home, ".local", "share"), APP_ID, CONFIG_FILE);
  }
}

interface StoredSettings {
  enabled?: boolean;
  port?: number;
  token?: string;
}

/**
 * Reads the config on every call: the user may toggle the API or regenerate the token while this server runs.
 * MEETILY_API_URL + MEETILY_API_TOKEN override the file; MEETILY_CONFIG_PATH points to a different file.
 */
export async function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  read: (path: string) => Promise<string> = (path) => readFile(path, "utf8"),
): Promise<ApiConfig> {
  if (env.MEETILY_API_URL && env.MEETILY_API_TOKEN) {
    return { baseUrl: env.MEETILY_API_URL.replace(/\/+$/, ""), token: env.MEETILY_API_TOKEN };
  }

  const path = env.MEETILY_CONFIG_PATH ?? defaultConfigPath();
  let raw: string;
  try {
    raw = await read(path);
  } catch {
    throw new ConfigError(
      `meetily's local API config was not found at ${path}. Open meetily and turn on Preferences → Local API.`,
    );
  }

  let settings: StoredSettings | undefined;
  try {
    settings = (JSON.parse(raw) as { settings?: StoredSettings }).settings;
  } catch {
    throw new ConfigError(`meetily's local API config at ${path} is not valid JSON.`);
  }
  if (!settings?.enabled) {
    throw new ConfigError("meetily's local API is turned off. Turn it on in meetily: Preferences → Local API.");
  }
  if (!settings.token || !settings.port) {
    throw new ConfigError("meetily's local API config has no token or port. Toggle Preferences → Local API off and on.");
  }
  return { baseUrl: `http://127.0.0.1:${settings.port}/v1`, token: settings.token };
}
