#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { MeetilyClient } from "./client.js";
import { loadConfig } from "./config.js";
import { SERVER_INSTRUCTIONS } from "./instructions.js";
import { registerTools } from "./tools.js";

const server = new McpServer({ name: "meetily", version: "0.1.0" }, { instructions: SERVER_INSTRUCTIONS });

registerTools(server, new MeetilyClient(() => loadConfig()));

server.registerPrompt(
  "summarize_latest_meeting",
  {
    title: "Summarize the latest meeting",
    description: "Summarizes the most recent meeting with a template, optionally saving it to a file.",
    argsSchema: {
      template_id: z.string().optional().describe("Template id (e.g. daily_es); asked for if omitted"),
      save_to: z.string().optional().describe("Absolute path to save the summary to instead of showing it"),
    },
  },
  ({ template_id, save_to }) => ({
    messages: [
      {
        role: "user",
        content: {
          type: "text",
          text: [
            "Summarize my latest meeting in meetily.",
            "1. Find it with list_meetings (limit 1).",
            template_id
              ? `2. Use the template "${template_id}".`
              : "2. Show me the templates from list_templates and ask which one to use.",
            save_to
              ? `3. Run summarize_and_wait with write_to "${save_to}" and tell me when the file is written.`
              : "3. Run summarize_and_wait and show me the summary.",
          ].join("\n"),
        },
      },
    ],
  }),
);

await server.connect(new StdioServerTransport());
