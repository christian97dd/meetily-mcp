import { existsSync } from "node:fs";
import { isAbsolute } from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { MeetilyClient, MeetilyError } from "./client.js";
import { formatLiveBatch } from "./live.js";
import { waitForSummary } from "./wait.js";

/** Below the MCP clients' usual tool timeouts, long enough to catch a pause in the conversation. */
const LIVE_WAIT_SECONDS = 25;

const meetingId = z.string().min(1).describe('Meeting id, as returned by list_meetings (e.g. "meeting-3efa48a2-…")');
const absolutePath = z
  .string()
  .refine(isAbsolute, "must be an absolute path")
  .describe("Absolute path of the file to write; its folder must already exist");

function text(value: unknown): CallToolResult {
  return { content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }] };
}

/** Runs a tool body, turning meetily errors into a readable tool error instead of a protocol failure. */
async function run(body: () => Promise<unknown>): Promise<CallToolResult> {
  try {
    return text(await body());
  } catch (e) {
    const message = e instanceof MeetilyError ? e.message : `Unexpected error: ${e instanceof Error ? e.message : String(e)}`;
    return { isError: true, content: [{ type: "text", text: message }] };
  }
}

const readOnly = { readOnlyHint: true, openWorldHint: false } as const;
const changes = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;

export function registerTools(server: McpServer, client: MeetilyClient): void {
  // ---------- App and meetings ----------

  server.registerTool(
    "get_status",
    {
      title: "meetily status",
      description:
        "Checks that meetily is running and reachable, and reports its version, whether it is recording and whether content access is allowed. Call it first when another tool says meetily is unavailable.",
      annotations: readOnly,
    },
    () => run(() => client.status()),
  );

  server.registerTool(
    "list_meetings",
    {
      title: "List meetings",
      description:
        "Lists recorded meetings, newest first, with id, title and creation date (UTC). Filters by title only; to find a meeting by what was said use search_transcripts.",
      inputSchema: {
        title_contains: z.string().optional().describe("Case-insensitive text the title must contain"),
        limit: z.number().int().min(1).max(200).optional().describe("Maximum meetings to return (default 50)"),
      },
      annotations: readOnly,
    },
    ({ title_contains, limit }) => run(() => client.listMeetings({ q: title_contains, limit })),
  );

  server.registerTool(
    "get_meeting",
    {
      title: "Meeting details",
      description:
        "Details of one meeting without its content: title, date, duration, segment count, speakers with their display names, summary status (idle, processing, completed, failed), whether it has separate mic/system tracks and whether a re-transcription is running.",
      inputSchema: { meeting_id: meetingId },
      annotations: readOnly,
    },
    ({ meeting_id }) => run(() => client.getMeeting(meeting_id)),
  );

  // ---------- Content [returns content] ----------

  server.registerTool(
    "get_transcript",
    {
      title: "Get transcript [returns content]",
      description:
        '[returns content] Returns the meeting transcript with timestamps and speaker names. "json" gives segments with start/end seconds and speaker; "md" and "txt" give readable lines like "[02:15] Ana: …". Long meetings are long: if the user only wants it saved, use export_transcript instead. Needs content access enabled in meetily.',
      inputSchema: {
        meeting_id: meetingId,
        format: z.enum(["json", "md", "txt"]).optional().describe('Output format (default "txt")'),
      },
      annotations: readOnly,
    },
    ({ meeting_id, format }) => run(() => client.getTranscript(meeting_id, format ?? "txt")),
  );

  server.registerTool(
    "get_summary",
    {
      title: "Get summary [returns content]",
      description:
        "[returns content] Returns the meeting's summary status and, when it is completed and content access is allowed, its markdown. Use it to check a summary started with summarize_meeting.",
      inputSchema: { meeting_id: meetingId },
      annotations: readOnly,
    },
    ({ meeting_id }) => run(() => client.getSummary(meeting_id)),
  );

  server.registerTool(
    "search_transcripts",
    {
      title: "Search transcripts [returns content]",
      description:
        "[returns content] Finds meetings where the given text was said (case-insensitive) and returns each match with the surrounding sentence. Needs content access enabled in meetily.",
      inputSchema: { query: z.string().min(1).describe("Text to look for in what was said") },
      annotations: readOnly,
    },
    ({ query }) => run(() => client.search(query)),
  );

  // ---------- Summaries and exports ----------

  server.registerTool(
    "list_templates",
    {
      title: "List summary templates",
      description:
        'Lists the summary templates (id, name, description). Pass the id to summarize_meeting or summarize_and_wait. Spanish templates end in "_es".',
      annotations: readOnly,
    },
    () => run(() => client.listTemplates()),
  );

  server.registerTool(
    "summarize_meeting",
    {
      title: "Start a summary",
      description:
        "Starts summarizing a meeting with the user's local model and a template, then returns right away while it runs (seconds to a few minutes). With write_to, meetily writes the markdown to that file when done and the content never reaches you. Replaces the meeting's previous summary. To wait for the result, use summarize_and_wait instead.",
      inputSchema: {
        meeting_id: meetingId,
        template_id: z.string().min(1).describe("Template id from list_templates (e.g. daily_es)"),
        custom_prompt: z.string().optional().describe("Extra context for the summary: who attended, the goal of the meeting…"),
        write_to: absolutePath.optional(),
      },
      annotations: changes,
    },
    ({ meeting_id, template_id, custom_prompt, write_to }) =>
      run(() => client.summarize(meeting_id, { template_id, custom_prompt, write_to })),
  );

  // Composite: polling a long job one call at a time wastes turns and is easy to get wrong
  server.registerTool(
    "summarize_and_wait",
    {
      title: "Summarize and wait",
      description:
        "Summarizes a meeting with the user's local model and waits until it finishes (or the timeout passes). Without write_to it returns the markdown [returns content] when content access is allowed; with write_to the file is written and only its path is returned. Replaces the meeting's previous summary.",
      inputSchema: {
        meeting_id: meetingId,
        template_id: z.string().min(1).describe("Template id from list_templates (e.g. daily_es)"),
        custom_prompt: z.string().optional().describe("Extra context for the summary: who attended, the goal of the meeting…"),
        write_to: absolutePath.optional(),
        timeout_seconds: z
          .number()
          .int()
          .min(10)
          .max(1800)
          .optional()
          .describe("How long to wait before returning while it still runs (default 300)"),
      },
      annotations: changes,
    },
    ({ meeting_id, template_id, custom_prompt, write_to, timeout_seconds }) =>
      run(async () => {
        await client.summarize(meeting_id, { template_id, custom_prompt, write_to });
        const result = await waitForSummary(() => client.getSummary(meeting_id), {
          timeoutMs: (timeout_seconds ?? 300) * 1000,
          intervalMs: 3000,
        });
        if (!result.done) {
          return {
            status: result.lastStatus,
            finished: false,
            note: "Still running in meetily. Check later with get_summary; with write_to the file is written when it finishes.",
          };
        }
        const { status, error, markdown } = result.summary;
        if (status !== "completed") return { status, finished: true, error };
        if (write_to) {
          // meetily writes the file right after marking the summary completed
          for (let i = 0; i < 10 && !existsSync(write_to); i++) await new Promise((r) => setTimeout(r, 500));
          return { status, finished: true, written_to: write_to, file_exists: existsSync(write_to) };
        }
        return markdown !== null
          ? { status, finished: true, markdown }
          : { status, finished: true, note: "Content access is off in meetily, so the summary isn't returned. Use write_to to save it to a file." };
      }),
  );

  server.registerTool(
    "export_transcript",
    {
      title: "Export transcript to a file",
      description:
        "Writes the meeting transcript, with timestamps and speaker names, to a .md or .txt file. The content does not reach you, so prefer this over get_transcript when the user only wants the file.",
      inputSchema: {
        meeting_id: meetingId,
        format: z.enum(["md", "txt"]).describe("File format"),
        path: absolutePath,
      },
      annotations: changes,
    },
    ({ meeting_id, format, path }) => run(() => client.exportTranscript(meeting_id, { format, path })),
  );

  // ---------- Editing meetings ----------

  server.registerTool(
    "retranscribe_meeting",
    {
      title: "Re-transcribe a meeting",
      description:
        "Transcribes the meeting's recording again in the background, usually with a larger model for better accuracy, replacing the current transcript. Meetings with separate tracks keep their speakers and names; older ones lose speaker labels. Fails while recording or while another re-transcription runs; check progress with get_meeting (retranscribing).",
      inputSchema: {
        meeting_id: meetingId,
        model: z.string().optional().describe('Whisper model, e.g. "large-v3" (default: the configured one)'),
        language: z.string().optional().describe('Language code, e.g. "es" (default: the app preference)'),
      },
      annotations: changes,
    },
    ({ meeting_id, model, language }) => run(() => client.retranscribe(meeting_id, { model, language })),
  );

  server.registerTool(
    "rename_meeting",
    {
      title: "Rename a meeting",
      description: "Changes a meeting's title.",
      inputSchema: { meeting_id: meetingId, title: z.string().trim().min(1).describe("New title") },
      annotations: { ...changes, idempotentHint: true },
    },
    ({ meeting_id, title }) => run(() => client.renameMeeting(meeting_id, title)),
  );

  server.registerTool(
    "set_speaker_name",
    {
      title: "Name a speaker",
      description:
        'Sets the display name of one speaker in a meeting (used in the transcript, exports and new summaries). An empty name restores the default label ("You", "Speaker N").',
      inputSchema: {
        meeting_id: meetingId,
        speaker: z
          .string()
          .regex(/^(mic|system|system-\d+)$/)
          .describe('Speaker key from get_meeting: "mic" (the user), "system" or "system-N"'),
        name: z.string().describe("Display name, or empty to restore the default"),
      },
      annotations: { ...changes, idempotentHint: true },
    },
    ({ meeting_id, speaker, name }) => run(() => client.setSpeakerName(meeting_id, speaker, name)),
  );

  server.registerTool(
    "suggest_speaker_names",
    {
      title: "Suggest speaker names",
      description:
        "Matches the meeting's speakers to the invitees of the calendar event that overlapped it, using how people address each other. With apply=true the names are saved (speakers already named are kept) and only a count is returned; with apply=false the suggestions are returned [returns content] and need content access. Requires calendar naming enabled in meetily.",
      inputSchema: {
        meeting_id: meetingId,
        apply: z.boolean().optional().describe("Save the suggestions instead of returning them (default false)"),
      },
      annotations: changes,
    },
    ({ meeting_id, apply }) => run(() => client.suggestSpeakerNames(meeting_id, apply ?? false)),
  );

  server.registerTool(
    "delete_meeting",
    {
      title: "Delete a meeting",
      description:
        "Permanently deletes a meeting: transcript, summary, speaker names and its recording files. It can't be undone; confirm with the user before calling it. Needs deleting enabled in meetily.",
      inputSchema: { meeting_id: meetingId },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    ({ meeting_id }) => run(() => client.deleteMeeting(meeting_id)),
  );

  // ---------- Recording ----------

  server.registerTool(
    "get_recording_status",
    {
      title: "Recording status",
      description: "Whether meetily is recording or paused right now, and for how long.",
      annotations: readOnly,
    },
    () => run(() => client.recordingStatus()),
  );

  server.registerTool(
    "follow_live_transcript",
    {
      title: "Follow the live transcript [returns content]",
      description:
        '[returns content] Returns what is said next in the meeting being recorded right now, as lines like "[02:15] Others: …" (greetings and small talk left out). Waits up to ~25 s for a pause in the conversation, so it may return nothing new. Pass the returned `next` as `after` to continue where you left off; omit `after` to start from the beginning of the recording. To follow a meeting, call it in a loop and answer in between what is worth answering; stop when it says the recording ended. Needs content access enabled in meetily.',
      inputSchema: {
        after: z.number().int().min(0).optional().describe("`next` from the previous call"),
      },
      annotations: readOnly,
    },
    ({ after }) => run(async () => formatLiveBatch(await client.followLiveTranscript(after, LIVE_WAIT_SECONDS))),
  );

  for (const [action, title, description] of [
    ["start", "Start recording", "Starts a new recording of the microphone and system audio, as if pressing Record in meetily. The meeting is created when the recording stops."],
    ["stop", "Stop recording", "Stops the current recording and saves it as a meeting (and starts its re-transcription and naming if the user enabled them)."],
    ["pause", "Pause recording", "Pauses the current recording without ending it."],
    ["resume", "Resume recording", "Resumes a paused recording."],
  ] as const) {
    server.registerTool(
      `${action}_recording`,
      { title, description, annotations: changes },
      () => run(() => client.recordingAction(action)),
    );
  }
}
