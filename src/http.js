import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createServer } from "./server.js";

function sendJsonRpcError(response, status, message) {
  if (response.headersSent) {
    return;
  }

  response.statusCode = status;
  response.setHeader("Content-Type", "application/json");
  response.end(
    JSON.stringify({
      jsonrpc: "2.0",
      error: { code: -32000, message },
      id: null,
    }),
  );
}

// Streamable HTTP without sessions, for a host that already checked the
// caller (Anchorly's API mounts this at /mcp behind OAuth). Every POST gets a
// fresh server with the same tools as stdio, bound to the API client that
// getApi returns for that request. GET and DELETE answer 405: there is no
// SSE stream to open and no session to end.
export function createStatelessMcpHandler({ getApi, now, logger = console }) {
  return async function handleMcpRequest(request, response, body) {
    if (request.method !== "POST") {
      response.setHeader("Allow", "POST");
      sendJsonRpcError(response, 405, "Method not allowed");
      return;
    }

    const server = createServer({ api: getApi(request), now });
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    response.on("close", () => {
      transport.close();
      server.close();
    });

    try {
      await server.connect(transport);
      await transport.handleRequest(request, response, body);
    } catch (error) {
      logger.error("anchorly-mcp: request failed", error);
      sendJsonRpcError(response, 500, "Internal server error");
    }
  };
}
