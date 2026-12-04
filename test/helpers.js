import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { vi } from "vitest";
import { createApiClient } from "../src/apiClient.js";
import { createServer } from "../src/server.js";

export const API_URL = "https://anchorly.example.com";
export const TOKEN = `anc_${"t".repeat(43)}`;
export const NOW = new Date(2026, 11, 4, 9, 30);

export function jsonResponse(status, body) {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

// Answers requests from a table of "METHOD /path" -> body or (request) => Response.
export function createFetch(routes) {
  return vi.fn(async (url, init) => {
    const path = new URL(url).pathname;
    const key = `${init.method} ${path}`;
    const route = routes[key];

    if (route === undefined) {
      return jsonResponse(404, {
        error: { code: "NOT_FOUND", message: `No mock for ${key}` },
      });
    }

    if (typeof route === "function") {
      return route({ url, init, body: init.body && JSON.parse(init.body) });
    }

    return jsonResponse(200, route);
  });
}

export async function connect(fetch, { retryDelayMs = 0 } = {}) {
  const api = createApiClient({
    apiUrl: API_URL,
    token: TOKEN,
    fetch,
    retryDelayMs,
    now: () => NOW,
  });
  const server = createServer({ api, now: () => NOW });
  const client = new Client({ name: "test", version: "1.0.0" });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();

  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);

  return {
    client,
    async call(name, args = {}) {
      const result = await client.callTool({ name, arguments: args });
      const text = result.content[0]?.text ?? "";

      return {
        ...result,
        text,
        data: result.isError ? null : JSON.parse(text),
      };
    },
  };
}

export function sentRequests(fetch) {
  return fetch.mock.calls.map(([url, init]) => ({
    method: init.method,
    path: new URL(url).pathname,
    headers: init.headers,
    body: init.body ? JSON.parse(init.body) : undefined,
  }));
}

export function task(overrides = {}) {
  return {
    id: "4cbd7450-6231-43eb-96a2-3be6d2b1d532",
    title: "Write report",
    category: "Work",
    date: "",
    completed: false,
    completedAt: null,
    projectId: null,
    description: "",
    steps: [],
    order: 1,
    repeat: "none",
    repeatGroupId: null,
    boardStatus: null,
    important: false,
    dueTime: "",
    attachments: [],
    ...overrides,
  };
}
