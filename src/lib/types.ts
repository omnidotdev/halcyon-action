/** What fails a CI audit's verdict */
export const FAIL_ON = ["new-serious", "any-serious", "never"] as const;

export type FailOn = (typeof FAIL_ON)[number];

/** A CI audit's verdict: still running, passed, failed, or could not run */
export type Verdict = "pending" | "pass" | "fail" | "error";

/** What `POST /v1/audits` takes */
export type StartRequest = {
  url?: string;
  site?: string;
  failOn?: FailOn;
  maxPages?: number;
};

/** A started CI audit, as `POST /v1/audits` answers */
export type StartedAudit = {
  id: string;
  status: string;
  /** Path of the audit's status on the API */
  statusUrl: string;
  /** The audit's page on the Halcyon app */
  appUrl: string;
};

/** A finding a status response lists */
export type AuditFinding = {
  domain: string;
  ruleId: string;
  severity: string;
  pagePath: string;
  summary: string;
};

/** A CI audit's status, as `GET /v1/audits/:id` answers */
export type AuditStatus = {
  id: string;
  url: string;
  status: string;
  error: string | null;
  failOn: FailOn;
  score: number | null;
  counts: {
    pages: number;
    violations: number;
    passes: number;
    new: number | null;
    resolved: number | null;
  };
  pagesChecked: number;
  failedPages: number;
  baseline: { id: string; completedAt: string | null } | null;
  newSerious: number;
  verdict: Verdict;
  findings: AuditFinding[];
  appUrl: string;
  createdAt: string;
  completedAt: string | null;
};
