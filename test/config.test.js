import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

const TOKEN = `anc_${"a".repeat(43)}`;

describe("loadConfig", () => {
  it("reads the API url, the token and a 90 second default timeout", () => {
    expect(
      loadConfig({
        ANCHORLY_API_URL: "https://anchorly.example.com/api/",
        ANCHORLY_TOKEN: ` ${TOKEN} `,
      }),
    ).toEqual({
      apiUrl: "https://anchorly.example.com/api",
      token: TOKEN,
      timeoutMs: 90000,
    });
  });

  it("explains a missing or wrong token without echoing it", () => {
    expect(() =>
      loadConfig({ ANCHORLY_API_URL: "https://anchorly.example.com" }),
    ).toThrow(/ANCHORLY_TOKEN is missing/);

    let message = "";

    try {
      loadConfig({
        ANCHORLY_API_URL: "https://anchorly.example.com",
        ANCHORLY_TOKEN: "eyJhbGciOiJIUzI1NiJ9.secret",
      });
    } catch (error) {
      message = error.message;
    }

    expect(message).toMatch(/starts with anc_/);
    expect(message).not.toContain("secret");
  });

  it("requires an http(s) API url", () => {
    expect(() =>
      loadConfig({ ANCHORLY_API_URL: "ftp://x", ANCHORLY_TOKEN: TOKEN }),
    ).toThrow(/ANCHORLY_API_URL/);
  });
});
