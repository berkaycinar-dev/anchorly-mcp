import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerTools } from "./tools.js";

export const SERVER_NAME = "anchorly";
export const SERVER_VERSION = "0.1.0";

export function createServer({ api, now }) {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    {
      instructions:
        "Tools for the user's Anchorly account: tasks, projects, daily routines and the calendar (dated tasks). Dates are YYYY-MM-DD. No tool deletes tasks, projects or routines; ask the user to delete those in the app. The one exception is stop_series, which ends a repeating series and removes only its unfinished copies after the end date.",
    },
  );

  registerTools(server, api, { now });
  return server;
}
