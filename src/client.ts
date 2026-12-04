import { ApiConfig, ConfigError } from "./config.js";

/** A failure meant to be shown to the model as-is: it says what happened and what the user can do. */
export class MeetilyError extends Error {
  override name = "MeetilyError";
}

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
type Query = Record<string, string | number | undefined>;

export type TranscriptFormat = "json" | "md" | "txt";

export interface SummaryState {
  id: string;
  status: string;
  error: string | null;
  /** Null when content access is off in meetily, or when there is no summary yet */
  markdown: string | null;
}

export interface LiveLine {
  /** "[mm:ss]" from the start of the recording */
  time: string;
  /** "You", "Others" or "Speaker N" */
  speaker: string | null;
  text: string;
}

export interface LiveBatch {
  lines: LiveLine[];
  /** Cursor for the next call */
  next: number;
  recording: boolean;
}

/** Thin typed wrapper over meetily's local HTTP API (see meetily's src-tauri/src/local_api.rs). */
export class MeetilyClient {
  constructor(
    private readonly config: () => Promise<ApiConfig>,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private async request(method: Method, path: string, options: { query?: Query; body?: unknown } = {}): Promise<unknown> {
    let config: ApiConfig;
    try {
      config = await this.config();
    } catch (e) {
      throw new MeetilyError(e instanceof ConfigError ? e.message : `Could not read meetily's config: ${String(e)}`);
    }

    const url = new URL(config.baseUrl + path);
    for (const [key, value] of Object.entries(options.query ?? {})) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }

    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method,
        headers: {
          Authorization: `Bearer ${config.token}`,
          ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      });
    } catch {
      throw new MeetilyError("meetily is not running (or its local API is not listening). Ask the user to open meetily.");
    }

    const text = await response.text();
    const isJson = response.headers.get("content-type")?.includes("application/json") ?? false;
    const data: unknown = isJson && text ? JSON.parse(text) : text;

    if (response.ok) return data;

    const serverMessage =
      typeof data === "object" && data !== null && "error" in data ? String((data as { error: unknown }).error) : text;
    switch (response.status) {
      case 401:
        throw new MeetilyError(
          "meetily rejected the token. It may have been regenerated; if this keeps happening, toggle Preferences → Local API off and on.",
        );
      case 403:
        throw new MeetilyError(`${serverMessage}. The user can allow it in meetily: Preferences → Local API.`);
      default:
        throw new MeetilyError(serverMessage || `meetily answered HTTP ${response.status}`);
    }
  }

  status() {
    return this.request("GET", "/status");
  }
  listMeetings(query: { q?: string; limit?: number }) {
    return this.request("GET", "/meetings", { query });
  }
  getMeeting(id: string) {
    return this.request("GET", `/meetings/${encodeURIComponent(id)}`);
  }
  getTranscript(id: string, format: TranscriptFormat) {
    return this.request("GET", `/meetings/${encodeURIComponent(id)}/transcript`, { query: { format } });
  }
  async getSummary(id: string): Promise<SummaryState> {
    return (await this.request("GET", `/meetings/${encodeURIComponent(id)}/summary`)) as SummaryState;
  }
  summarize(id: string, body: { template_id: string; custom_prompt?: string; write_to?: string }) {
    return this.request("POST", `/meetings/${encodeURIComponent(id)}/summarize`, { body });
  }
  exportTranscript(id: string, body: { format: "md" | "txt"; path: string }) {
    return this.request("POST", `/meetings/${encodeURIComponent(id)}/export`, { body });
  }
  retranscribe(id: string, body: { model?: string; language?: string }) {
    return this.request("POST", `/meetings/${encodeURIComponent(id)}/retranscribe`, { body });
  }
  renameMeeting(id: string, title: string) {
    return this.request("PATCH", `/meetings/${encodeURIComponent(id)}`, { body: { title } });
  }
  setSpeakerName(id: string, speaker: string, name: string) {
    return this.request("PUT", `/meetings/${encodeURIComponent(id)}/speakers/${encodeURIComponent(speaker)}`, {
      body: { name },
    });
  }
  suggestSpeakerNames(id: string, apply: boolean) {
    return this.request("POST", `/meetings/${encodeURIComponent(id)}/speakers/suggest`, { body: { apply } });
  }
  deleteMeeting(id: string) {
    return this.request("DELETE", `/meetings/${encodeURIComponent(id)}`);
  }
  search(q: string) {
    return this.request("GET", "/search", { query: { q } });
  }
  listTemplates() {
    return this.request("GET", "/templates");
  }
  recordingStatus() {
    return this.request("GET", "/recording");
  }
  /** Long poll: answers once the conversation pauses after new lines, when the recording ends, or after `wait` s. */
  async followLiveTranscript(after: number | undefined, waitSeconds: number): Promise<LiveBatch> {
    return (await this.request("GET", "/recording/transcript/follow", { query: { after, wait: waitSeconds } })) as LiveBatch;
  }
  recordingAction(action: "start" | "stop" | "pause" | "resume") {
    return this.request("POST", `/recording/${action}`);
  }
}
