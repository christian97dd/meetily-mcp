# meetily-mcp

An [MCP](https://modelcontextprotocol.io) server for [meetily](https://github.com/christian97dd/meetily), the desktop app that records meetings and transcribes and summarizes them locally. It lets an MCP client such as Claude Code list and read your meetings, summarize them with meetily's own local model, export transcripts, manage speakers and control recording.

> **Requires the meetily fork at [christian97dd/meetily](https://github.com/christian97dd/meetily).** This server talks to the local HTTP API that fork adds; the original meetily doesn't have it.

## How it works

meetily runs a small HTTP API on `127.0.0.1` when you turn it on, protected by a token it stores in its app data folder. This server reads that file on every call, so it keeps working if you change the port or regenerate the token, and exposes the API as MCP tools. Nothing leaves your machine except what the MCP client itself sends to its model provider.

## Setup

1. In meetily, open **Preferences → Local API** and turn it on.
   - **Allow content access** lets tools read transcripts, summaries and search results. Without it, only metadata and actions are available.
   - **Allow deleting meetings** enables `delete_meeting`.
2. Build the server (Node.js 20 or newer):

   ```sh
   git clone https://github.com/christian97dd/meetily-mcp.git
   cd meetily-mcp
   npm install
   npm run build
   ```

3. Add it to your MCP client. With Claude Code:

   ```sh
   claude mcp add meetily -- node /absolute/path/to/meetily-mcp/dist/src/index.js
   ```

### Configuration

The server finds meetily's `local-api.json` in its app data folder (`~/Library/Application Support/com.meetily.ai` on macOS, `%APPDATA%\com.meetily.ai` on Windows, `~/.local/share/com.meetily.ai` on Linux). To point it elsewhere:

| Variable | Use |
| --- | --- |
| `MEETILY_CONFIG_PATH` | Path to a different `local-api.json` |
| `MEETILY_API_URL` + `MEETILY_API_TOKEN` | Use this URL (ending in `/v1`) and token instead of the file |

## Tools

Tools marked **[content]** return what was said in a meeting, which goes to your model provider; prefer `export_transcript` or a summary with `write_to` when you only need the text in a file.

| Tool | What it does |
| --- | --- |
| `get_status` | Whether meetily is reachable, its version, whether it's recording and whether content access is on |
| `list_meetings` | Meetings, newest first, optionally filtered by title |
| `get_meeting` | Details of a meeting without its content: duration, speakers, summary status |
| `get_transcript` **[content]** | The transcript with timestamps and speaker names, as JSON, Markdown or text |
| `get_summary` **[content]** | The meeting's summary |
| `search_transcripts` **[content]** | Searches what was said across meetings |
| `list_templates` | Summary templates available in meetily |
| `summarize_meeting` | Starts a summary with a template on meetily's local model |
| `summarize_and_wait` | Same, waiting for the result (or writing it to a file) |
| `export_transcript` | Writes the transcript to a file without returning it |
| `retranscribe_meeting` | Re-transcribes the recording with a better model |
| `rename_meeting` | Renames a meeting |
| `set_speaker_name` / `suggest_speaker_names` | Names speakers, or suggests names from the calendar |
| `delete_meeting` | Deletes a meeting and its recording (needs **Allow deleting meetings**) |
| `get_recording_status` | Whether meetily is recording or paused |
| `start_recording` / `stop_recording` / `pause_recording` / `resume_recording` | Controls recording |
| `follow_live_transcript` **[content]** | What is being said in the meeting being recorded right now; call it in a loop to follow a meeting live |

## Development

```sh
npm test   # builds and runs the tests
```

## License

[MIT](LICENSE)
