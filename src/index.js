#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createApiClient } from "./apiClient.js";
import { loadConfig } from "./config.js";
import { createServer } from "./server.js";

// stdout carries the MCP protocol; anything for people goes to stderr.
let config;

try {
  config = loadConfig();
} catch (error) {
  console.error(`anchorly-mcp: ${error.message}`);
  process.exit(1);
}

const api = createApiClient(config);
const server = createServer({ api });

await server.connect(new StdioServerTransport());
console.error(`anchorly-mcp: connected, using ${config.apiUrl}`);
