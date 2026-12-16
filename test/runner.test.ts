import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import createRunner from "@/lib/runner";

let dir = "";

afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe("runner", () => {
  test("writes workflow commands, escaping messages", () => {
    const lines: string[] = [];
    const runner = createRunner({}, (line) => lines.push(line));

    runner.mask("hcy_abc");
    runner.error("50% failed\nsee report");

    expect(lines).toEqual([
      "::add-mask::hcy_abc",
      "::error title=Halcyon::50%25 failed%0Asee report",
    ]);
  });

  test("writes outputs and the summary to the runner's files", () => {
    dir = mkdtempSync(join(tmpdir(), "halcyon-action-"));
    const output = join(dir, "output");
    const summary = join(dir, "summary");
    const runner = createRunner(
      { GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary },
      () => {},
    );

    runner.setOutput("verdict", "pass");
    runner.summary("## Halcyon check");

    expect(readFileSync(output, "utf8")).toMatch(
      /^verdict<<(halcyon_[\w-]+)\npass\n\1\n$/,
    );
    expect(readFileSync(summary, "utf8")).toBe("## Halcyon check\n");
  });
});
