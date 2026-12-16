import type { Outcome } from "./outcome";
import type { AuditStatus } from "./types";

const VERDICT_LABELS: Record<Outcome["verdict"], string> = {
  pass: "Passed",
  fail: "Failed",
  error: "Error",
};

/** Escape a value for a Markdown table cell */
const cell = (value: string) =>
  value.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");

/**
 * The job summary: the verdict, score and counts, then up to 20 of the
 * findings that count against the verdict.
 */
const renderSummary = (
  outcome: Outcome,
  status: AuditStatus | null,
  reportUrl: string | null,
): string => {
  const lines = ["## Halcyon check", "", outcome.message, ""];

  if (status) {
    lines.push(
      "| | |",
      "| --- | --- |",
      `| Verdict | ${VERDICT_LABELS[outcome.verdict]} |`,
      `| URL | ${cell(status.url)} |`,
      `| Score | ${status.score ?? "Not scored"} |`,
      `| Serious findings counted | ${status.newSerious} |`,
      `| Pages checked | ${status.pagesChecked}${status.failedPages ? ` (${status.failedPages} could not load)` : ""} |`,
      `| Compared with | ${status.baseline ? `Audit of ${status.baseline.completedAt?.slice(0, 10) ?? "an earlier date"}` : "No earlier audit, so every serious finding counts"} |`,
      "",
    );

    if (status.findings.length) {
      lines.push(
        "| Severity | Rule | Page | Finding |",
        "| --- | --- | --- | --- |",
        ...status.findings.map(
          (found) =>
            `| ${cell(found.severity)} | \`${cell(found.ruleId)}\` | ${cell(found.pagePath)} | ${cell(found.summary)} |`,
        ),
        "",
      );

      if (status.newSerious > status.findings.length) {
        lines.push(
          `Showing ${status.findings.length} of ${status.newSerious}. The report lists every finding.`,
          "",
        );
      }
    }
  }

  if (reportUrl) lines.push(`[Open the full report](${reportUrl})`, "");

  return lines.join("\n");
};

export default renderSummary;
