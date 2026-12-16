import HalcyonError from "./errors";
import { FAIL_ON } from "./types";

import type { FailOn } from "./types";

/** Default Halcyon API */
export const DEFAULT_API_URL = "https://api.halcyon.omni.dev";

/** Default minutes to wait for a verdict */
const DEFAULT_TIMEOUT_MINUTES = 20;

/** The action's inputs, checked */
export type Inputs = {
  apiKey: string;
  url: string | null;
  site: string | null;
  failOn: FailOn | null;
  maxPages: number | null;
  timeoutMinutes: number;
  apiUrl: string;
};

/** Hosts a key may be sent to over plain http, for local testing */
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Read an input the way the runner passes it: `INPUT_` plus the name in
 * upper case, spaces as underscores and hyphens kept.
 */
const readInput = (env: Record<string, string | undefined>, name: string) =>
  env[`INPUT_${name.replace(/ /g, "_").toUpperCase()}`]?.trim() ?? "";

/** Read a positive whole number, or refuse it */
const positiveInteger = (name: string, value: string): number => {
  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new HalcyonError(`${name} must be a whole number above 0`);
  }

  return parsed;
};

/** Check the API URL, so a key is only ever sent over https */
const apiUrlOf = (value: string): string => {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new HalcyonError("api-url must be a URL");
  }

  const isLocal = LOCAL_HOSTS.has(parsed.hostname);

  if (
    parsed.protocol !== "https:" &&
    !(parsed.protocol === "http:" && isLocal)
  ) {
    throw new HalcyonError("api-url must use https");
  }

  return parsed.toString().replace(/\/+$/, "");
};

/**
 * Read and check the action's inputs from the environment.
 * @throws HalcyonError when an input is missing or invalid.
 */
const readInputs = (env: Record<string, string | undefined>): Inputs => {
  const apiKey = readInput(env, "api-key");
  if (!apiKey) {
    throw new HalcyonError(
      "api-key is required: pass a workspace API key from a secret",
    );
  }

  const url = readInput(env, "url") || null;
  const site = readInput(env, "site") || null;
  if (!url && !site) {
    throw new HalcyonError("Pass the url to audit, a site slug, or both");
  }

  const failOnInput = readInput(env, "fail-on");
  if (failOnInput && !(FAIL_ON as readonly string[]).includes(failOnInput)) {
    throw new HalcyonError(`fail-on must be one of ${FAIL_ON.join(", ")}`);
  }

  const maxPagesInput = readInput(env, "max-pages");
  const timeoutInput = readInput(env, "timeout-minutes");

  return {
    apiKey,
    url,
    site,
    failOn: (failOnInput || null) as FailOn | null,
    maxPages: maxPagesInput
      ? positiveInteger("max-pages", maxPagesInput)
      : null,
    timeoutMinutes: timeoutInput
      ? positiveInteger("timeout-minutes", timeoutInput)
      : DEFAULT_TIMEOUT_MINUTES,
    apiUrl: apiUrlOf(readInput(env, "api-url") || DEFAULT_API_URL),
  };
};

export default readInputs;
