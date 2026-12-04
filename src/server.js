import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerTools } from "./tools.js";

export const SERVER_NAME = "anchorly";
export const SERVER_VERSION = "0.1.0";

export function createServer({ api, now }) {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    {
      instructions:
        "Tools for the user's Anchorly account: tasks, projects, daily routines and the calendar (dated tasks). Dates are YYYY-MM-DD. There is no delete tool; ask the user to delete in the app.",
    },
  );

  registerTools(server, api, { now });
  return server;
}
