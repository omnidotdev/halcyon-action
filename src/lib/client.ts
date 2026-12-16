import HalcyonError from "./errors";

import type { Clock } from "./clock";
import type { AuditStatus, StartedAudit, StartRequest } from "./types";

/** How long the API may answer 502 or 503 (asleep or restarting) */
export const UNAVAILABLE_WINDOW_MS = 2 * 60 * 1000;

/** First wait after an unavailable answer; it doubles up to the cap */
const FIRST_RETRY_MS = 2000;

const MAX_RETRY_MS = 15_000;

/** Longest a 429's Retry-After is honored for */
const MAX_RETRY_AFTER_MS = 5 * 60 * 1000;

const USER_AGENT =
  "halcyon-action (+https://github.com/omnidotdev/halcyon-action)";

/** Statuses that mean the API is asleep, starting or restarting */
const UNAVAILABLE_STATUSES = new Set([502, 503, 504]);

type Options = {
  apiUrl: string;
  apiKey: string;
  clock: Clock;
  fetch?: typeof fetch;
  /** Deadline (epoch ms) after which no request is retried */
  deadline: number;
  log?: (message: string) => void;
};

/** The error message of a refusal body, when it carries one */
const refusalMessage = async (response: Response): Promise<string | null> => {
  try {
    const body = (await response.json()) as { error?: unknown };

    return typeof body.error === "string" ? body.error : null;
  } catch {
    return null;
  }
};

/** Seconds a Retry-After header asks for, in ms; null when absent */
const retryAfterMs = (response: Response): number | null => {
  const header = response.headers.get("retry-after");
  if (!header) return null;

  const seconds = Number(header);

  return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : null;
};

/**
 * A client for Halcyon's CI endpoints. A request answered 502, 503 or 504,
 * or one that cannot connect, is retried with backoff for up to two minutes,
 * since the API sleeps when idle. A 429 waits for its Retry-After. Any other
 * refusal throws its message.
 */
const createClient = ({
  apiUrl,
  apiKey,
  clock,
  fetch: fetchImpl = fetch,
  deadline,
  log = () => {},
}: Options) => {
  const request = async (path: string, init: RequestInit = {}) => {
    let unavailableSince: number | null = null;
    let wait = FIRST_RETRY_MS;

    for (;;) {
      let response: Response | null = null;
      let failure: unknown = null;

      try {
        response = await fetchImpl(`${apiUrl}${path}`, {
          ...init,
          headers: {
            accept: "application/json",
            authorization: `Bearer ${apiKey}`,
            "user-agent": USER_AGENT,
            ...(init.body ? { "content-type": "application/json" } : {}),
          },
        });
      } catch (err) {
        failure = err;
      }

      if (response?.ok) return response;

      if (response?.status === 429) {
        unavailableSince = null;
        wait = FIRST_RETRY_MS;

        const delay = Math.min(
          retryAfterMs(response) ?? 60_000,
          MAX_RETRY_AFTER_MS,
        );

        if (clock.now() + delay > deadline) {
          throw new HalcyonError(
            (await refusalMessage(response)) ??
              "Halcyon is busy. Try again later",
          );
        }

        log(
          `${(await refusalMessage(response)) ?? "Halcyon is busy"}. Retrying in ${Math.round(delay / 1000)}s`,
        );
        await clock.sleep(delay);
        continue;
      }

      if (!response || UNAVAILABLE_STATUSES.has(response.status)) {
        unavailableSince ??= clock.now();

        const elapsed = clock.now() - unavailableSince;

        if (
          elapsed + wait > UNAVAILABLE_WINDOW_MS ||
          clock.now() + wait > deadline
        ) {
          throw new HalcyonError(
            response
              ? `Halcyon is unavailable (HTTP ${response.status}). Try again later`
              : `Could not reach Halcyon at ${apiUrl}${failure instanceof Error ? ` (${failure.message})` : ""}`,
          );
        }

        log(
          `Halcyon is starting up${response ? ` (HTTP ${response.status})` : ""}. Retrying in ${Math.round(wait / 1000)}s`,
        );
        await clock.sleep(wait);
        wait = Math.min(wait * 2, MAX_RETRY_MS);
        continue;
      }

      const message = await refusalMessage(response);

      if (response.status === 401) {
        throw new HalcyonError(
          `${message ?? "The API key was refused"}. Check that the secret holds a current workspace API key`,
        );
      }

      throw new HalcyonError(
        message ?? `Halcyon answered HTTP ${response.status}`,
      );
    }
  };

  return {
    /** Start a CI audit */
    start: async (body: StartRequest): Promise<StartedAudit> => {
      const response = await request("/v1/audits", {
        method: "POST",
        body: JSON.stringify(body),
      });

      return (await response.json()) as StartedAudit;
    },
    /** Read a CI audit's status and verdict */
    status: async (id: string): Promise<AuditStatus> => {
      const response = await request(`/v1/audits/${encodeURIComponent(id)}`);

      return (await response.json()) as AuditStatus;
    },
  };
};

export type Client = ReturnType<typeof createClient>;

export default createClient;
