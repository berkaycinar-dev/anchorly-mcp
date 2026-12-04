import { z } from "zod";

export const TOKEN_PREFIX = "anc_";

// Anchorly's live API (the address the web app's /api proxy forwards to).
// Set ANCHORLY_API_URL to use a self-hosted API instead.
export const DEFAULT_API_URL = "https://anchorly-api-sssx.onrender.com";

const environmentSchema = z.object({
  ANCHORLY_API_URL: z
    .url({
      protocol: /^https?$/,
      error: "ANCHORLY_API_URL must be the http(s) address of the Anchorly API",
    })
    .transform((value) => value.replace(/\/+$/, "")),
  ANCHORLY_TOKEN: z
    .string({ error: "ANCHORLY_TOKEN is missing" })
    .trim()
    .startsWith(TOKEN_PREFIX, {
      error: `ANCHORLY_TOKEN must be a personal access token that starts with ${TOKEN_PREFIX} (Anchorly: Settings > Access tokens)`,
    }),
  ANCHORLY_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(1000)
    .max(300000)
    .default(90000),
});

export function loadConfig(environment = process.env) {
  const result = environmentSchema.safeParse({
    ...environment,
    ANCHORLY_API_URL: environment.ANCHORLY_API_URL ?? DEFAULT_API_URL,
  });

  if (!result.success) {
    throw new Error(`Invalid configuration:\n${z.prettifyError(result.error)}`);
  }

  return {
    apiUrl: result.data.ANCHORLY_API_URL,
    token: result.data.ANCHORLY_TOKEN,
    timeoutMs: result.data.ANCHORLY_TIMEOUT_MS,
  };
}
