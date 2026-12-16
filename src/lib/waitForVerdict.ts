import type { Client } from "./client";
import type { Clock } from "./clock";
import type { AuditStatus } from "./types";

/** First wait between status checks */
export const FIRST_POLL_MS = 10_000;

/** Longest wait between status checks */
export const MAX_POLL_MS = 30_000;

/** How much each wait grows */
const BACKOFF = 1.5;

type Options = {
  client: Client;
  clock: Clock;
  id: string;
  /** Epoch ms after which the action stops waiting */
  deadline: number;
  log?: (message: string) => void;
};

/** The last status read, and whether the wait ran out first */
export type WaitResult = {
  status: AuditStatus | null;
  isTimedOut: boolean;
};

/**
 * Poll an audit until its verdict is no longer pending, starting at every
 * 10 seconds and backing off to every 30, or until the deadline passes.
 */
const waitForVerdict = async ({
  client,
  clock,
  id,
  deadline,
  log = () => {},
}: Options): Promise<WaitResult> => {
  let wait = FIRST_POLL_MS;
  let last: AuditStatus | null = null;
  let lastStatus = "";

  for (;;) {
    const remaining = deadline - clock.now();
    if (remaining <= 0) return { status: last, isTimedOut: true };

    await clock.sleep(Math.min(wait, remaining));
    wait = Math.min(wait * BACKOFF, MAX_POLL_MS);

    last = await client.status(id);

    if (last.verdict !== "pending") return { status: last, isTimedOut: false };

    if (last.status !== lastStatus) {
      log(`Audit ${last.status}`);
      lastStatus = last.status;
    }
  }
};

export default waitForVerdict;
