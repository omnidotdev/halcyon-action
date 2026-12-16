import { randomUUID } from "node:crypto";
import { appendFileSync } from "node:fs";

/** What the action tells the runner, swappable in tests */
export type Runner = {
  /** Hide a value from the job log */
  mask: (value: string) => void;
  /** Set a step output */
  setOutput: (name: string, value: string) => void;
  /** Print a line to the job log */
  info: (message: string) => void;
  /** Annotate the run with an error */
  error: (message: string) => void;
  /** Annotate the run with a notice */
  notice: (message: string) => void;
  /** Append Markdown to the job summary */
  summary: (markdown: string) => void;
};

/** Escape a workflow command's message */
const escapeData = (value: string) =>
  value.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");

/** Escape a workflow command's property */
const escapeProperty = (value: string) =>
  escapeData(value).replace(/:/g, "%3A").replace(/,/g, "%2C");

/**
 * The GitHub Actions runner: workflow commands on stdout, outputs and the
 * job summary through the files the runner names.
 */
const createRunner = (
  env: Record<string, string | undefined> = process.env,
  write: (line: string) => void = (line) => process.stdout.write(`${line}\n`),
): Runner => ({
  mask: (value) => write(`::add-mask::${escapeData(value)}`),
  setOutput: (name, value) => {
    const file = env.GITHUB_OUTPUT;
    if (!file) {
      write(`${name}=${value}`);
      return;
    }

    const delimiter = `halcyon_${randomUUID()}`;
    appendFileSync(file, `${name}<<${delimiter}\n${value}\n${delimiter}\n`);
  },
  info: (message) => write(message),
  error: (message) =>
    write(`::error title=${escapeProperty("Halcyon")}::${escapeData(message)}`),
  notice: (message) =>
    write(
      `::notice title=${escapeProperty("Halcyon")}::${escapeData(message)}`,
    ),
  summary: (markdown) => {
    const file = env.GITHUB_STEP_SUMMARY;
    if (file) appendFileSync(file, `${markdown}\n`);
  },
});

export default createRunner;
