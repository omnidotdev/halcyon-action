import { describe, expect, test } from "bun:test";

import outcomeOf, { EXIT_ERROR, EXIT_FAIL, EXIT_PASS } from "@/lib/outcome";

describe("outcomeOf", () => {
  test("pass exits 0", () => {
    const outcome = outcomeOf({ verdict: "pass", newSerious: 0 });

    expect(outcome.exitCode).toBe(EXIT_PASS);
    expect(outcome.verdict).toBe("pass");
    expect(outcome.message).toBe("Halcyon check passed");
  });

  test("pass with findings that do not block (fail-on never) exits 0", () => {
    const outcome = outcomeOf({ verdict: "pass", newSerious: 3 });

    expect(outcome.exitCode).toBe(EXIT_PASS);
    expect(outcome.message).toContain("3 serious findings not blocking");
  });

  test("fail exits 1 and counts the issues", () => {
    expect(outcomeOf({ verdict: "fail", newSerious: 1 })).toEqual({
      verdict: "fail",
      exitCode: EXIT_FAIL,
      message: "Halcyon found 1 new serious issue",
    });
    expect(outcomeOf({ verdict: "fail", newSerious: 4 }).message).toBe(
      "Halcyon found 4 new serious issues",
    );
  });

  test("error exits 2 with the API's reason", () => {
    const outcome = outcomeOf({
      verdict: "error",
      newSerious: 0,
      error: "The audited URL answered with HTTP 500",
    });

    expect(outcome.exitCode).toBe(EXIT_ERROR);
    expect(outcome.verdict).toBe("error");
    expect(outcome.message).toBe(
      "Halcyon could not check the site: The audited URL answered with HTTP 500",
    );
  });

  test("error without a reason still exits 2", () => {
    expect(outcomeOf({ verdict: "error", newSerious: 0 }).exitCode).toBe(
      EXIT_ERROR,
    );
  });

  test("a verdict still pending when the wait ran out is an error", () => {
    const outcome = outcomeOf({
      verdict: "pending",
      newSerious: 0,
      isTimedOut: true,
      timeoutMinutes: 20,
    });

    expect(outcome.exitCode).toBe(EXIT_ERROR);
    expect(outcome.verdict).toBe("error");
    expect(outcome.message).toContain("within 20 minutes");
  });
});
