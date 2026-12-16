// src/lib/runner.ts
import { randomUUID } from "node:crypto";
import { appendFileSync } from "node:fs";
var escapeData = (value) => value.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
var escapeProperty = (value) => escapeData(value).replace(/:/g, "%3A").replace(/,/g, "%2C");
var createRunner = (env = process.env, write = (line) => process.stdout.write(`${line}
`)) => ({
  mask: (value) => write(`::add-mask::${escapeData(value)}`),
  setOutput: (name, value) => {
    const file = env.GITHUB_OUTPUT;
    if (!file) {
      write(`${name}=${value}`);
      return;
    }
    const delimiter = `halcyon_${randomUUID()}`;
    appendFileSync(file, `${name}<<${delimiter}
${value}
${delimiter}
`);
  },
  info: (message) => write(message),
  error: (message) => write(`::error title=${escapeProperty("Halcyon")}::${escapeData(message)}`),
  notice: (message) => write(`::notice title=${escapeProperty("Halcyon")}::${escapeData(message)}`),
  summary: (markdown) => {
    const file = env.GITHUB_STEP_SUMMARY;
    if (file)
      appendFileSync(file, `${markdown}
`);
  }
});
var runner_default = createRunner;

// src/lib/errors.ts
class HalcyonError extends Error {
  constructor(message) {
    super(message);
    this.name = "HalcyonError";
  }
}
var errors_default = HalcyonError;

// src/lib/client.ts
var UNAVAILABLE_WINDOW_MS = 2 * 60 * 1000;
var FIRST_RETRY_MS = 2000;
var MAX_RETRY_MS = 15000;
var MAX_RETRY_AFTER_MS = 5 * 60 * 1000;
var USER_AGENT = "halcyon-action (+https://github.com/omnidotdev/halcyon-action)";
var UNAVAILABLE_STATUSES = new Set([502, 503, 504]);
var refusalMessage = async (response) => {
  try {
    const body = await response.json();
    return typeof body.error === "string" ? body.error : null;
  } catch {
    return null;
  }
};
var retryAfterMs = (response) => {
  const header = response.headers.get("retry-after");
  if (!header)
    return null;
  const seconds = Number(header);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : null;
};
var createClient = ({
  apiUrl,
  apiKey,
  clock,
  fetch: fetchImpl = fetch,
  deadline,
  log = () => {}
}) => {
  const request = async (path, init = {}) => {
    let unavailableSince = null;
    let wait = FIRST_RETRY_MS;
    for (;; ) {
      let response = null;
      let failure = null;
      try {
        response = await fetchImpl(`${apiUrl}${path}`, {
          ...init,
          headers: {
            accept: "application/json",
            authorization: `Bearer ${apiKey}`,
            "user-agent": USER_AGENT,
            ...init.body ? { "content-type": "application/json" } : {}
          }
        });
      } catch (err) {
        failure = err;
      }
      if (response?.ok)
        return response;
      if (response?.status === 429) {
        unavailableSince = null;
        wait = FIRST_RETRY_MS;
        const delay = Math.min(retryAfterMs(response) ?? 60000, MAX_RETRY_AFTER_MS);
        if (clock.now() + delay > deadline) {
          throw new errors_default(await refusalMessage(response) ?? "Halcyon is busy. Try again later");
        }
        log(`${await refusalMessage(response) ?? "Halcyon is busy"}. Retrying in ${Math.round(delay / 1000)}s`);
        await clock.sleep(delay);
        continue;
      }
      if (!response || UNAVAILABLE_STATUSES.has(response.status)) {
        unavailableSince ??= clock.now();
        const elapsed = clock.now() - unavailableSince;
        if (elapsed + wait > UNAVAILABLE_WINDOW_MS || clock.now() + wait > deadline) {
          throw new errors_default(response ? `Halcyon is unavailable (HTTP ${response.status}). Try again later` : `Could not reach Halcyon at ${apiUrl}${failure instanceof Error ? ` (${failure.message})` : ""}`);
        }
        log(`Halcyon is starting up${response ? ` (HTTP ${response.status})` : ""}. Retrying in ${Math.round(wait / 1000)}s`);
        await clock.sleep(wait);
        wait = Math.min(wait * 2, MAX_RETRY_MS);
        continue;
      }
      const message = await refusalMessage(response);
      if (response.status === 401) {
        throw new errors_default(`${message ?? "The API key was refused"}. Check that the secret holds a current workspace API key`);
      }
      throw new errors_default(message ?? `Halcyon answered HTTP ${response.status}`);
    }
  };
  return {
    start: async (body) => {
      const response = await request("/v1/audits", {
        method: "POST",
        body: JSON.stringify(body)
      });
      return await response.json();
    },
    status: async (id) => {
      const response = await request(`/v1/audits/${encodeURIComponent(id)}`);
      return await response.json();
    }
  };
};
var client_default = createClient;

// src/lib/clock.ts
var systemClock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms))
};
var clock_default = systemClock;

// src/lib/types.ts
var FAIL_ON = ["new-serious", "any-serious", "never"];

// src/lib/inputs.ts
var DEFAULT_API_URL = "https://api.halcyon.omni.dev";
var DEFAULT_TIMEOUT_MINUTES = 20;
var LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
var readInput = (env, name) => env[`INPUT_${name.replace(/ /g, "_").toUpperCase()}`]?.trim() ?? "";
var positiveInteger = (name, value) => {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new errors_default(`${name} must be a whole number above 0`);
  }
  return parsed;
};
var apiUrlOf = (value) => {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new errors_default("api-url must be a URL");
  }
  const isLocal = LOCAL_HOSTS.has(parsed.hostname);
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLocal)) {
    throw new errors_default("api-url must use https");
  }
  return parsed.toString().replace(/\/+$/, "");
};
var readInputs = (env) => {
  const apiKey = readInput(env, "api-key");
  if (!apiKey) {
    throw new errors_default("api-key is required: pass a workspace API key from a secret");
  }
  const url = readInput(env, "url") || null;
  const site = readInput(env, "site") || null;
  if (!url && !site) {
    throw new errors_default("Pass the url to audit, a site slug, or both");
  }
  const failOnInput = readInput(env, "fail-on");
  if (failOnInput && !FAIL_ON.includes(failOnInput)) {
    throw new errors_default(`fail-on must be one of ${FAIL_ON.join(", ")}`);
  }
  const maxPagesInput = readInput(env, "max-pages");
  const timeoutInput = readInput(env, "timeout-minutes");
  return {
    apiKey,
    url,
    site,
    failOn: failOnInput || null,
    maxPages: maxPagesInput ? positiveInteger("max-pages", maxPagesInput) : null,
    timeoutMinutes: timeoutInput ? positiveInteger("timeout-minutes", timeoutInput) : DEFAULT_TIMEOUT_MINUTES,
    apiUrl: apiUrlOf(readInput(env, "api-url") || DEFAULT_API_URL)
  };
};
var inputs_default = readInputs;

// src/lib/outcome.ts
var EXIT_PASS = 0;
var EXIT_FAIL = 1;
var EXIT_ERROR = 2;
var outcomeOf = ({
  verdict,
  newSerious,
  error,
  isTimedOut = false,
  timeoutMinutes
}) => {
  if (verdict === "pass") {
    return {
      verdict,
      exitCode: EXIT_PASS,
      message: newSerious > 0 ? `Halcyon check passed (${newSerious} serious ${newSerious === 1 ? "finding" : "findings"} not blocking)` : "Halcyon check passed"
    };
  }
  if (verdict === "fail") {
    return {
      verdict,
      exitCode: EXIT_FAIL,
      message: `Halcyon found ${newSerious} new serious ${newSerious === 1 ? "issue" : "issues"}`
    };
  }
  if (verdict === "pending" || isTimedOut) {
    return {
      verdict: "error",
      exitCode: EXIT_ERROR,
      message: `The audit did not finish within ${timeoutMinutes ?? "the allowed"} minutes. It keeps running; see the report for its result`
    };
  }
  return {
    verdict: "error",
    exitCode: EXIT_ERROR,
    message: error ? `Halcyon could not check the site: ${error}` : "Halcyon could not check the site"
  };
};
var outcome_default = outcomeOf;

// src/lib/summary.ts
var VERDICT_LABELS = {
  pass: "Passed",
  fail: "Failed",
  error: "Error"
};
var cell = (value) => value.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
var renderSummary = (outcome, status, reportUrl) => {
  const lines = ["## Halcyon check", "", outcome.message, ""];
  if (status) {
    lines.push("| | |", "| --- | --- |", `| Verdict | ${VERDICT_LABELS[outcome.verdict]} |`, `| URL | ${cell(status.url)} |`, `| Score | ${status.score ?? "Not scored"} |`, `| Serious findings counted | ${status.newSerious} |`, `| Pages checked | ${status.pagesChecked}${status.failedPages ? ` (${status.failedPages} could not load)` : ""} |`, `| Compared with | ${status.baseline ? `Audit of ${status.baseline.completedAt?.slice(0, 10) ?? "an earlier date"}` : "No earlier audit, so every serious finding counts"} |`, "");
    if (status.findings.length) {
      lines.push("| Severity | Rule | Page | Finding |", "| --- | --- | --- | --- |", ...status.findings.map((found) => `| ${cell(found.severity)} | \`${cell(found.ruleId)}\` | ${cell(found.pagePath)} | ${cell(found.summary)} |`), "");
      if (status.newSerious > status.findings.length) {
        lines.push(`Showing ${status.findings.length} of ${status.newSerious}. The report lists every finding.`, "");
      }
    }
  }
  if (reportUrl)
    lines.push(`[Open the full report](${reportUrl})`, "");
  return lines.join(`
`);
};
var summary_default = renderSummary;

// src/lib/waitForVerdict.ts
var FIRST_POLL_MS = 1e4;
var MAX_POLL_MS = 30000;
var BACKOFF = 1.5;
var waitForVerdict = async ({
  client,
  clock,
  id,
  deadline,
  log = () => {}
}) => {
  let wait = FIRST_POLL_MS;
  let last = null;
  let lastStatus = "";
  for (;; ) {
    const remaining = deadline - clock.now();
    if (remaining <= 0)
      return { status: last, isTimedOut: true };
    await clock.sleep(Math.min(wait, remaining));
    wait = Math.min(wait * BACKOFF, MAX_POLL_MS);
    last = await client.status(id);
    if (last.verdict !== "pending")
      return { status: last, isTimedOut: false };
    if (last.status !== lastStatus) {
      log(`Audit ${last.status}`);
      lastStatus = last.status;
    }
  }
};
var waitForVerdict_default = waitForVerdict;

// src/run.ts
var messageOf = (err) => err instanceof errors_default ? err.message : `Unexpected error: ${err instanceof Error ? err.message : String(err)}`;
var run = async ({
  env,
  runner,
  clock = clock_default,
  fetch: fetch2
}) => {
  const rawKey = env["INPUT_API-KEY"]?.trim();
  if (rawKey)
    runner.mask(rawKey);
  let status = null;
  let reportUrl = null;
  try {
    const inputs = inputs_default(env);
    const deadline = clock.now() + inputs.timeoutMinutes * 60 * 1000;
    const client = client_default({
      apiUrl: inputs.apiUrl,
      apiKey: inputs.apiKey,
      clock,
      fetch: fetch2,
      deadline,
      log: runner.info
    });
    const started = await client.start({
      ...inputs.url ? { url: inputs.url } : {},
      ...inputs.site ? { site: inputs.site } : {},
      ...inputs.failOn ? { failOn: inputs.failOn } : {},
      ...inputs.maxPages ? { maxPages: inputs.maxPages } : {}
    });
    reportUrl = started.appUrl;
    runner.setOutput("audit-id", started.id);
    runner.setOutput("report-url", started.appUrl);
    runner.info(`Started Halcyon audit ${started.id}: ${started.appUrl}`);
    const waited = await waitForVerdict_default({
      client,
      clock,
      id: started.id,
      deadline,
      log: runner.info
    });
    status = waited.status;
    const outcome = outcome_default({
      verdict: status?.verdict ?? "pending",
      newSerious: status?.newSerious ?? 0,
      error: status?.error,
      isTimedOut: waited.isTimedOut,
      timeoutMinutes: inputs.timeoutMinutes
    });
    runner.setOutput("verdict", outcome.verdict);
    runner.setOutput("score", status?.score == null ? "" : String(status.score));
    runner.setOutput("new-serious", String(status?.newSerious ?? 0));
    if (outcome.verdict === "pass")
      runner.notice(outcome.message);
    else
      runner.error(outcome.message);
    for (const found of status?.findings ?? []) {
      runner.info(`  ${found.severity}  ${found.ruleId}  ${found.pagePath}  ${found.summary}`);
    }
    runner.summary(summary_default(outcome, status, reportUrl));
    return outcome.exitCode;
  } catch (err) {
    const message = messageOf(err);
    runner.setOutput("verdict", "error");
    runner.error(message);
    runner.summary(summary_default({ verdict: "error", exitCode: EXIT_ERROR, message }, status, reportUrl));
    return EXIT_ERROR;
  }
};
var run_default = run;

// src/index.ts
process.exitCode = await run_default({ env: process.env, runner: runner_default() });
