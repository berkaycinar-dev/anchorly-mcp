export const USER_AGENT = "anchorly-mcp/0.1.0";

// Statuses worth one more try: the free hosting plan answers with these
// while the server is waking up.
const RETRY_STATUSES = new Set([502, 503, 504]);

export class AnchorlyApiError extends Error {
  constructor(message, { status = null, code = null } = {}) {
    super(message);
    this.name = "AnchorlyApiError";
    this.status = status;
    this.code = code;
  }
}

function describeFailure(status, body, { remote }) {
  const code = body?.error?.code ?? null;
  const serverMessage = body?.error?.message;

  if (status === 401) {
    return remote
      ? "Anchorly rejected the connection: it was disconnected or has expired. Reconnect Anchorly in Claude's connector settings."
      : "Anchorly rejected the token: it is invalid, expired or revoked. Create a new one in Anchorly under Settings > Access tokens and update ANCHORLY_TOKEN.";
  }

  if (code === "INSUFFICIENT_SCOPE") {
    return remote
      ? `${serverMessage}. Reconnect Anchorly in Claude and approve this permission.`
      : `${serverMessage}. Create a token with this scope in Anchorly under Settings > Access tokens.`;
  }

  if (code === "SESSION_REQUIRED") {
    return "This action is not available with a personal access token.";
  }

  if (status === 404) {
    return serverMessage ?? "Not found in this Anchorly account.";
  }

  if (status === 429) {
    return "Too many requests to Anchorly. Wait a few minutes and try again.";
  }

  if (code === "VALIDATION_ERROR") {
    const details = (body.error.details ?? [])
      .map((detail) => `${detail.path}: ${detail.message}`)
      .join("; ");

    return details
      ? `Anchorly refused the data: ${details}`
      : "Anchorly refused the data.";
  }

  return `Anchorly answered with HTTP ${status}${serverMessage ? `: ${serverMessage}` : ""}.`;
}

async function readJson(response) {
  const text = await response.text();

  if (!text) {
    return null;
  }

  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function createApiClient({
  apiUrl,
  token,
  timeoutMs = 90000,
  retryDelayMs = 2000,
  fetch: fetchImpl = globalThis.fetch,
  now = () => new Date(),
  // true when the token came from an OAuth sign-in (Anchorly's remote MCP
  // endpoint) rather than ANCHORLY_TOKEN; only changes the error messages.
  remote = false,
}) {
  const baseUrl = apiUrl.replace(/\/+$/, "");

  async function send(method, path, body) {
    const headers = {
      Accept: "application/json",
      Authorization: `Bearer ${token}`,
      "User-Agent": USER_AGENT,
    };

    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    if (method !== "GET") {
      // Lets the API's last-write-wins rule compare this change with edits
      // made in the app.
      headers["X-Client-Time"] = now().toISOString();
    }

    return fetchImpl(`${baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  }

  function isTimeout(error) {
    return error?.name === "TimeoutError" || error?.name === "AbortError";
  }

  async function sendWithRetry(method, path, body) {
    // Every write the tools send is safe to repeat: creates use a
    // client-generated id and updates set absolute values.
    for (let attempt = 0; ; attempt += 1) {
      const isLastAttempt = attempt === 1;

      try {
        const response = await send(method, path, body);

        if (!RETRY_STATUSES.has(response.status) || isLastAttempt) {
          return response;
        }
      } catch (error) {
        if (isLastAttempt) {
          if (isTimeout(error)) {
            throw new AnchorlyApiError(
              `Anchorly did not answer within ${Math.round(timeoutMs / 1000)} seconds, twice. The server may still be starting after a pause; try again in a minute.`,
              { code: "TIMEOUT" },
            );
          }

          throw new AnchorlyApiError(
            `Could not reach Anchorly at ${baseUrl}: ${error.cause?.code ?? error.message}. Check ANCHORLY_API_URL and the network.`,
            { code: "NETWORK_ERROR" },
          );
        }
      }

      if (retryDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
      }
    }
  }

  async function request(method, path, { body } = {}) {
    const response = await sendWithRetry(method, path, body);
    const data = await readJson(response);

    if (!response.ok) {
      throw new AnchorlyApiError(
        describeFailure(response.status, data, { remote }),
        {
          status: response.status,
          code: data?.error?.code ?? null,
        },
      );
    }

    return data;
  }

  return {
    listTasks: () => request("GET", "/tasks"),
    createTask: (task) => request("POST", "/tasks", { body: task }),
    updateTask: (id, patch) =>
      request("PATCH", `/tasks/${encodeURIComponent(id)}`, { body: patch }),
    bulkTasks: (operations) =>
      request("POST", "/tasks/bulk", { body: { operations } }),
    stopSeries: (repeatGroupId, endDate) =>
      request(
        "POST",
        `/tasks/series/${encodeURIComponent(repeatGroupId)}/stop`,
        { body: { endDate } },
      ),
    listProjects: () => request("GET", "/projects"),
    createProject: (project) => request("POST", "/projects", { body: project }),
    updateProject: (id, patch) =>
      request("PATCH", `/projects/${encodeURIComponent(id)}`, { body: patch }),
    listRoutines: () => request("GET", "/routines"),
    listRoutineChecks: () => request("GET", "/routines/checks"),
    createRoutine: (routine) => request("POST", "/routines", { body: routine }),
    updateRoutine: (id, patch) =>
      request("PATCH", `/routines/${encodeURIComponent(id)}`, { body: patch }),
    reorderRoutines: (orderedIds) =>
      request("POST", "/routines/reorder", { body: { orderedIds } }),
    setRoutineCheck: (id, day, checked) =>
      request(
        "PUT",
        `/routines/${encodeURIComponent(id)}/checks/${encodeURIComponent(day)}`,
        { body: { checked } },
      ),
  };
}
