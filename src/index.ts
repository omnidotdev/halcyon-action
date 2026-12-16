import createRunner from "@/lib/runner";
import run from "./run";

process.exitCode = await run({ env: process.env, runner: createRunner() });
