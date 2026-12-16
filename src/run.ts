import createClient from "@/lib/client";
import systemClock from "@/lib/clock";
import HalcyonError from "@/lib/errors";
import readInputs from "@/lib/inputs";
import outcomeOf, { EXIT_ERROR } from "@/lib/outcome";
import renderSummary from "@/lib/summary";
import waitForVerdict from "@/lib/waitForVerdict";

import type { Clock } from "@/lib/clock";
import type { Runner } from "@/lib/runner";
import type { AuditStatus } from "@/lib/types";

type Deps = {
  env: Record<string, string | undefined>;
  runner: Runner;
  clock?: Clock;
  fetch?: typeof fetch;
};

/** A message safe for the job log, for any failure */
const messageOf = (err: unknown) =>
  err instanceof HalcyonError
    ? err.message
    : `Unexpected error: ${err instanceof Error ? err.message : String(err)}`;

/**
 * Run the action: start a CI audit, wait for its verdict, report it, and
 * answer the exit code (0 pass, 1 fail, 2 error).
 */
const run = async ({
  env,
  runner,
  clock = systemClock,
  fetch,
}: Deps): Promise<number> => {
  // Mask the key before anything can print it
  const rawKey = env["INPUT_API-KEY"]?.trim();
  if (rawKey) runner.mask(rawKey);

  let status: AuditStatus | null = null;
  let reportUrl: string | null = null;

  try {
    const inputs = readInputs(env);
    const deadline = clock.now() + inputs.timeoutMinutes * 60 * 1000;
    const client = createClient({
      apiUrl: inputs.apiUrl,
      apiKey: inputs.apiKey,
      clock,
      fetch,
      deadline,
      log: runner.info,
    });

    const started = await client.start({
      ...(inputs.url ? { url: inputs.url } : {}),
      ...(inputs.site ? { site: inputs.site } : {}),
      ...(inputs.failOn ? { failOn: inputs.failOn } : {}),
      ...(inputs.maxPages ? { maxPages: inputs.maxPages } : {}),
    });

    reportUrl = started.appUrl;
    runner.setOutput("audit-id", started.id);
    runner.setOutput("report-url", started.appUrl);
    runner.info(`Started Halcyon audit ${started.id}: ${started.appUrl}`);

    const waited = await waitForVerdict({
      client,
      clock,
      id: started.id,
      deadline,
      log: runner.info,
    });
    status = waited.status;

    const outcome = outcomeOf({
      verdict: status?.verdict ?? "pending",
      newSerious: status?.newSerious ?? 0,
      error: status?.error,
      isTimedOut: waited.isTimedOut,
      timeoutMinutes: inputs.timeoutMinutes,
    });

    runner.setOutput("verdict", outcome.verdict);
    runner.setOutput(
      "score",
      status?.score == null ? "" : String(status.score),
    );
    runner.setOutput("new-serious", String(status?.newSerious ?? 0));

    if (outcome.verdict === "pass") runner.notice(outcome.message);
    else runner.error(outcome.message);

    for (const found of status?.findings ?? []) {
      runner.info(
        `  ${found.severity}  ${found.ruleId}  ${found.pagePath}  ${found.summary}`,
      );
    }

    runner.summary(renderSummary(outcome, status, reportUrl));

    return outcome.exitCode;
  } catch (err) {
    const message = messageOf(err);

    runner.setOutput("verdict", "error");
    runner.error(message);
    runner.summary(
      renderSummary(
        { verdict: "error", exitCode: EXIT_ERROR, message },
        status,
        reportUrl,
      ),
    );

    return EXIT_ERROR;
  }
};

export default run;
