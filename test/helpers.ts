import type { Clock } from "@/lib/clock";
import type { Runner } from "@/lib/runner";
import type { AuditStatus } from "@/lib/types";

/** A clock whose sleeps advance time at once, recording each wait */
export const fakeClock = (start = 1_000_000) => {
  let time = start;
  const sleeps: number[] = [];

  const clock: Clock = {
    now: () => time,
    sleep: async (ms) => {
      sleeps.push(ms);
      time += ms;
    },
  };

  return { clock, sleeps, elapsed: () => time - start };
};

/** A runner that records what the action reports */
export const fakeRunner = () => {
  const outputs: Record<string, string> = {};
  const masked: string[] = [];
  const errors: string[] = [];
  const notices: string[] = [];
  const logs: string[] = [];
  const summaries: string[] = [];

  const runner: Runner = {
    mask: (value) => masked.push(value),
    setOutput: (name, value) => {
      outputs[name] = value;
    },
    info: (message) => logs.push(message),
    error: (message) => errors.push(message),
    notice: (message) => notices.push(message),
    summary: (markdown) => summaries.push(markdown),
  };

  return { runner, outputs, masked, errors, notices, logs, summaries };
};

/** A JSON response */
export const json = (
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });

/** A status response, defaulting to a passed audit */
export const auditStatus = (
  overrides: Partial<AuditStatus> = {},
): AuditStatus => ({
  id: "6f1c2b9e-0000-4000-8000-000000000001",
  url: "https://preview.example.com/",
  status: "completed",
  error: null,
  failOn: "new-serious",
  score: 92,
  counts: { pages: 4, violations: 3, passes: 40, new: 0, resolved: 1 },
  pagesChecked: 4,
  failedPages: 0,
  baseline: { id: "base", completedAt: "2026-12-01T10:00:00.000Z" },
  newSerious: 0,
  verdict: "pass",
  findings: [],
  appUrl:
    "https://halcyon.omni.dev/audits/6f1c2b9e-0000-4000-8000-000000000001",
  createdAt: "2026-12-16T10:00:00.000Z",
  completedAt: "2026-12-16T10:02:00.000Z",
  ...overrides,
});

type Route = (request: Request) => Response | Promise<Response>;

/**
 * A mocked Halcyon API: the POST answers a started audit and each GET takes
 * the next status in turn (the last repeats). Records every request
 */
export const mockApi = (
  statuses: Array<AuditStatus | Response>,
  start: Route = () =>
    json(
      {
        id: "6f1c2b9e-0000-4000-8000-000000000001",
        status: "queued",
        statusUrl: "/v1/audits/6f1c2b9e-0000-4000-8000-000000000001",
        appUrl:
          "https://halcyon.omni.dev/audits/6f1c2b9e-0000-4000-8000-000000000001",
      },
      202,
    ),
) => {
  const requests: Request[] = [];
  let index = 0;

  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    requests.push(request);

    if (request.method === "POST") return start(request);

    const next = statuses[Math.min(index, statuses.length - 1)];
    index += 1;

    return next instanceof Response ? next.clone() : json(next);
  }) as typeof fetch;

  return { fetch: fetchImpl, requests };
};
