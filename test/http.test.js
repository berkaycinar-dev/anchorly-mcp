import { createServer as createHttpServer } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApiClient } from "../src/apiClient.js";
import * as library from "../src/library.js";
import { API_URL, NOW, createFetch, task } from "./helpers.js";

const TOKEN = `anco_${"v".repeat(43)}`;

function readBody(request) {
  return new Promise((resolve) => {
    let text = "";
    request.on("data", (chunk) => {
      text += chunk;
    });
    request.on("end", () => resolve(text ? JSON.parse(text) : undefined));
  });
}

describe("stateless MCP handler", () => {
  let httpServer;
  let baseUrl;
  let fetch;
  let getApi;

  beforeEach(async () => {
    fetch = createFetch({
      "GET /tasks": [task({ title: "From the API" })],
      "GET /projects": [],
    });
    // The host decides who the caller is; here every request is TOKEN.
    getApi = vi.fn(() =>
      createApiClient({
        apiUrl: API_URL,
        token: TOKEN,
        fetch,
        retryDelayMs: 0,
        now: () => NOW,
        remote: true,
      }),
    );
    const handle = library.createStatelessMcpHandler({
      getApi,
      now: () => NOW,
      logger: { error: vi.fn() },
    });

    httpServer = createHttpServer(async (request, response) => {
      handle(request, response, await readBody(request));
    });
    await new Promise((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${httpServer.address().port}/mcp`;
  });

  afterEach(async () => {
    await new Promise((resolve) => httpServer.close(resolve));
  });

  it("exports what Anchorly's API needs", () => {
    expect(Object.keys(library).sort()).toEqual([
      "AnchorlyApiError",
      "SERVER_NAME",
      "SERVER_VERSION",
      "createApiClient",
      "createServer",
      "createStatelessMcpHandler",
    ]);
  });

  it("serves the stdio tools and calls the API with the request's client", async () => {
    const client = new Client({ name: "test", version: "1.0.0" });

    await client.connect(new StreamableHTTPClientTransport(new URL(baseUrl)));

    const { tools } = await client.listTools();
    const result = await client.callTool({ name: "list_tasks", arguments: {} });

    expect(tools).toHaveLength(14);
    expect(JSON.parse(result.content[0].text).tasks[0].title).toBe(
      "From the API",
    );
    expect(getApi).toHaveBeenCalled();
    expect(
      fetch.mock.calls.some(
        ([url, init]) =>
          new URL(url).pathname === "/tasks" &&
          init.headers.Authorization === `Bearer ${TOKEN}`,
      ),
    ).toBe(true);

    await client.close();
  });

  it("has no SSE stream or session to open or end", async () => {
    for (const method of ["GET", "DELETE"]) {
      const response = await globalThis.fetch(baseUrl, {
        method,
        headers: { Accept: "text/event-stream" },
      });

      expect(response.status).toBe(405);
      expect(response.headers.get("allow")).toBe("POST");
    }
  });
});
