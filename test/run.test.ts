import { describe, expect, test } from "bun:test";

import { EXIT_ERROR, EXIT_FAIL, EXIT_PASS } from "@/lib/outcome";
import run from "@/run";
import { auditStatus, fakeClock, fakeRunner, json, mockApi } from "./helpers";

const ENV = {
  "INPUT_API-KEY": "hcy_secretvalue",
  INPUT_URL: "https://pr-7.preview.example.com",
  INPUT_SITE: "docs",
  "INPUT_FAIL-ON": "",
  "INPUT_MAX-PAGES": "",
  "INPUT_TIMEOUT-MINUTES": "20",
  "INPUT_API-URL": "https://api.halcyon.test",
};

const runWith = async (
  statuses: Parameters<typeof mockApi>[0],
  env: Record<string, string> = ENV,
  start?: Parameters<typeof mockApi>[1],
) => {
  const time = fakeClock();
  const api = mockApi(statuses, start);
  const report = fakeRunner();
  const exitCode = await run({
    env,
    runner: report.runner,
    clock: time.clock,
    fetch: api.fetch,
  });

  return { exitCode, api, report, time };
};

describe("run", () => {
  test("masks the key before anything else", async () => {
    const { report } = await runWith([auditStatus()]);

    expect(report.masked).toEqual(["hcy_secretvalue"]);
    expect(report.logs.join("\n")).not.toContain("hcy_secretvalue");
  });

  test("starts the audit with the inputs and passes", async () => {
    const pending = auditStatus({ status: "running", verdict: "pending" });
    const { exitCode, api, report } = await runWith([pending, auditStatus()], {
      ...ENV,
      "INPUT_FAIL-ON": "any-serious",
      "INPUT_MAX-PAGES": "15",
    });

    expect(exitCode).toBe(EXIT_PASS);
    expect(await api.requests[0]?.json()).toEqual({
      url: "https://pr-7.preview.example.com",
      site: "docs",
      failOn: "any-serious",
      maxPages: 15,
    });
    expect(report.outputs).toEqual({
      "audit-id": "6f1c2b9e-0000-4000-8000-000000000001",
      "report-url":
        "https://halcyon.omni.dev/audits/6f1c2b9e-0000-4000-8000-000000000001",
      verdict: "pass",
      score: "92",
      "new-serious": "0",
    });
    expect(report.notices).toEqual(["Halcyon check passed"]);
    expect(report.errors).toEqual([]);
    expect(report.summaries[0]).toContain("| Verdict | Passed |");
  });

  test("fails with exit 1 and lists the new serious findings", async () => {
    const { exitCode, report } = await runWith([
      auditStatus({
        verdict: "fail",
        score: 71,
        newSerious: 2,
        findings: [
          {
            domain: "accessibility",
            ruleId: "image-alt",
            severity: "critical",
            pagePath: "/pricing",
            summary: "Images need alternative text | 2 images",
          },
          {
            domain: "accessibility",
            ruleId: "color-contrast",
            severity: "serious",
            pagePath: "/",
            summary: "Text needs enough contrast",
          },
        ],
      }),
    ]);

    expect(exitCode).toBe(EXIT_FAIL);
    expect(report.outputs.verdict).toBe("fail");
    expect(report.outputs["new-serious"]).toBe("2");
    expect(report.errors).toEqual(["Halcyon found 2 new serious issues"]);
    expect(report.summaries[0]).toContain(
      "| critical | `image-alt` | /pricing | Images need alternative text \\| 2 images |",
    );
  });

  test("an audit that could not run is an error, exit 2", async () => {
    const { exitCode, report } = await runWith([
      auditStatus({
        verdict: "error",
        score: null,
        error:
          "The audited URL redirected to another site, such as a sign-in page",
      }),
    ]);

    expect(exitCode).toBe(EXIT_ERROR);
    expect(report.outputs.verdict).toBe("error");
    expect(report.outputs.score).toBe("");
    expect(report.errors[0]).toContain("redirected to another site");
  });

  test("a verdict still pending at the timeout is an error, exit 2", async () => {
    const { exitCode, report, time } = await runWith(
      [auditStatus({ status: "running", verdict: "pending" })],
      { ...ENV, "INPUT_TIMEOUT-MINUTES": "3" },
    );

    expect(exitCode).toBe(EXIT_ERROR);
    expect(time.elapsed()).toBe(3 * 60 * 1000);
    expect(report.outputs.verdict).toBe("error");
    expect(report.outputs["audit-id"]).toBe(
      "6f1c2b9e-0000-4000-8000-000000000001",
    );
    expect(report.errors[0]).toContain("did not finish within 3 minutes");
  });

  test("a refused key is an error, exit 2, with outputs set", async () => {
    const { exitCode, report } = await runWith([auditStatus()], ENV, () =>
      json(
        { error: "Invalid or revoked API key", code: "UNAUTHENTICATED" },
        401,
      ),
    );

    expect(exitCode).toBe(EXIT_ERROR);
    expect(report.outputs.verdict).toBe("error");
    expect(report.errors[0]).toContain("Invalid or revoked API key");
    expect(report.summaries[0]).toContain("## Halcyon check");
  });

  test("an invalid input is an error before any request", async () => {
    const { exitCode, api, report } = await runWith([auditStatus()], {
      ...ENV,
      "INPUT_FAIL-ON": "sometimes",
    });

    expect(exitCode).toBe(EXIT_ERROR);
    expect(api.requests).toHaveLength(0);
    expect(report.errors[0]).toContain("fail-on must be one of");
  });

  test("rides out a sleeping API on start", async () => {
    let calls = 0;
    const { exitCode, time } = await runWith([auditStatus()], ENV, () => {
      calls += 1;
      return calls < 3
        ? new Response("", { status: 503 })
        : json(
            {
              id: "6f1c2b9e-0000-4000-8000-000000000001",
              status: "queued",
              statusUrl: "/v1/audits/6f1c2b9e-0000-4000-8000-000000000001",
              appUrl:
                "https://halcyon.omni.dev/audits/6f1c2b9e-0000-4000-8000-000000000001",
            },
            202,
          );
    });

    expect(exitCode).toBe(EXIT_PASS);
    expect(calls).toBe(3);
    expect(time.sleeps.slice(0, 2)).toEqual([2000, 4000]);
  });
});
