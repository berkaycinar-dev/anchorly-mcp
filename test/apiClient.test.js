import { describe, expect, it, vi } from "vitest";
import { AnchorlyApiError, createApiClient } from "../src/apiClient.js";
import { API_URL, TOKEN, jsonResponse } from "./helpers.js";

function client(fetch, options = {}) {
  return createApiClient({
    apiUrl: `${API_URL}/`,
    token: TOKEN,
    fetch,
    retryDelayMs: 0,
    ...options,
  });
}

function timeoutError() {
  return Object.assign(new Error("The operation was aborted due to timeout"), {
    name: "TimeoutError",
  });
}

describe("createApiClient", () => {
  it("joins the base url without a double slash and sends a timeout signal", async () => {
    const fetch = vi.fn().mockResolvedValue(jsonResponse(200, []));

    await client(fetch, { timeoutMs: 90000 }).listTasks();

    expect(fetch.mock.calls[0][0]).toBe(`${API_URL}/tasks`);
    expect(fetch.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });

  it("tries once more when the server is waking up", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(503))
      .mockResolvedValueOnce(jsonResponse(200, []));

    await expect(client(fetch).listProjects()).resolves.toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("tries once more after a timeout and explains a second one", async () => {
    const fetch = vi.fn().mockRejectedValue(timeoutError());

    const error = await client(fetch, { timeoutMs: 90000 })
      .listTasks()
      .catch((caught) => caught);

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(error).toBeInstanceOf(AnchorlyApiError);
    expect(error.code).toBe("TIMEOUT");
    expect(error.message).toContain("within 90 seconds");
  });

  it("recovers when the first attempt times out", async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(timeoutError())
      .mockResolvedValueOnce(jsonResponse(200, [{ id: "r1", title: "Read" }]));

    await expect(client(fetch).listRoutines()).resolves.toHaveLength(1);
  });

  it("explains a network failure", async () => {
    const fetch = vi.fn().mockRejectedValue(
      Object.assign(new TypeError("fetch failed"), {
        cause: { code: "ENOTFOUND" },
      }),
    );

    await expect(client(fetch).listTasks()).rejects.toThrow(
      /Could not reach Anchorly at https:\/\/anchorly\.example\.com: ENOTFOUND/,
    );
  });

  it("does not retry client errors", async () => {
    const fetch = vi.fn().mockResolvedValue(
      jsonResponse(401, {
        error: {
          code: "UNAUTHORIZED",
          message: "A valid access token is required",
        },
      }),
    );

    const error = await client(fetch)
      .listTasks()
      .catch((caught) => caught);

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(error.status).toBe(401);
    expect(error.message).toContain("invalid, expired or revoked");
  });

  it("tells remote users to reconnect instead of editing ANCHORLY_TOKEN", async () => {
    const fetch = vi.fn(async () =>
      jsonResponse(401, {
        error: {
          code: "UNAUTHORIZED",
          message: "A valid access token is required",
        },
      }),
    );
    const scopeFetch = vi.fn(async () =>
      jsonResponse(403, {
        error: {
          code: "INSUFFICIENT_SCOPE",
          message:
            "This personal access token does not have the tasks:write scope",
        },
      }),
    );

    await expect(client(fetch, { remote: true }).listTasks()).rejects.toThrow(
      /Reconnect Anchorly in Claude's connector settings/,
    );
    await expect(
      client(scopeFetch, { remote: true }).createTask({}),
    ).rejects.toThrow(/Reconnect Anchorly in Claude and approve/);
  });

  it("lists validation details", async () => {
    const fetch = vi.fn().mockResolvedValue(
      jsonResponse(400, {
        error: {
          code: "VALIDATION_ERROR",
          message: "The request contains invalid data",
          details: [{ path: "body.projectId", message: "Project not found" }],
        },
      }),
    );

    await expect(
      client(fetch).createTask({ id: "x", title: "t", order: 1 }),
    ).rejects.toThrow(
      "Anchorly refused the data: body.projectId: Project not found",
    );
  });

  it("never puts the token in an error message", async () => {
    const fetch = vi.fn().mockRejectedValue(new TypeError("fetch failed"));

    const error = await client(fetch)
      .listTasks()
      .catch((caught) => caught);

    expect(error.message).not.toContain(TOKEN);
  });
});
