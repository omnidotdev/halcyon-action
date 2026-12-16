import type { Verdict } from "./types";

/** Exit code when the check passed */
export const EXIT_PASS = 0;

/** Exit code when the audit found blocking issues */
export const EXIT_FAIL = 1;

/** Exit code when the check could not run or finish */
export const EXIT_ERROR = 2;

/** How a run ends: its reported verdict, exit code and message */
export type Outcome = {
  /** The verdict the action reports; a timeout reports error */
  verdict: Exclude<Verdict, "pending">;
  exitCode: number;
  message: string;
};

type Input = {
  verdict: Verdict;
  newSerious: number;
  /** Why the audit could not run, from the API */
  error?: string | null;
  isTimedOut?: boolean;
  timeoutMinutes?: number;
};

/**
 * Map a verdict to the run's outcome: pass exits 0, fail exits 1, and an
 * error, or a verdict still pending when the wait ran out, exits 2.
 */
const outcomeOf = ({
  verdict,
  newSerious,
  error,
  isTimedOut = false,
  timeoutMinutes,
}: Input): Outcome => {
  if (verdict === "pass") {
    return {
      verdict,
      exitCode: EXIT_PASS,
      message:
        newSerious > 0
          ? `Halcyon check passed (${newSerious} serious ${newSerious === 1 ? "finding" : "findings"} not blocking)`
          : "Halcyon check passed",
    };
  }

  if (verdict === "fail") {
    return {
      verdict,
      exitCode: EXIT_FAIL,
      message: `Halcyon found ${newSerious} new serious ${newSerious === 1 ? "issue" : "issues"}`,
    };
  }

  if (verdict === "pending" || isTimedOut) {
    return {
      verdict: "error",
      exitCode: EXIT_ERROR,
      message: `The audit did not finish within ${timeoutMinutes ?? "the allowed"} minutes. It keeps running; see the report for its result`,
    };
  }

  return {
    verdict: "error",
    exitCode: EXIT_ERROR,
    message: error
      ? `Halcyon could not check the site: ${error}`
      : "Halcyon could not check the site",
  };
};

export default outcomeOf;
