import { describe, expect, test } from "bun:test";

import createClient from "@/lib/client";
import waitForVerdict, {
  FIRST_POLL_MS,
  MAX_POLL_MS,
} from "@/lib/waitForVerdict";
import { auditStatus, fakeClock, mockApi } from "./helpers";

const ID = "6f1c2b9e-0000-4000-8000-000000000001";

const setup = (
  statuses: Parameters<typeof mockApi>[0],
  timeoutMs = 20 * 60 * 1000,
) => {
  const time = fakeClock();
  const api = mockApi(statuses);
  const deadline = time.clock.now() + timeoutMs;
  const client = createClient({
    apiUrl: "https://api.halcyon.test",
    apiKey: "hcy_test",
    clock: time.clock,
    fetch: api.fetch,
    deadline,
  });

  return { time, api, client, deadline };
};

describe("waitForVerdict", () => {
  test("polls until the verdict is no longer pending", async () => {
    const pending = auditStatus({ status: "running", verdict: "pending" });
    const { time, api, client, deadline } = setup([
      pending,
      pending,
      auditStatus({ verdict: "fail", newSerious: 2 }),
    ]);

    const result = await waitForVerdict({
      client,
      clock: time.clock,
      id: ID,
      deadline,
    });

    expect(result.isTimedOut).toBe(false);
    expect(result.status?.verdict).toBe("fail");
    expect(api.requests).toHaveLength(3);
    expect(api.requests[0]?.url).toBe(
      `https://api.halcyon.test/v1/audits/${ID}`,
    );
  });

  test("starts at 10 seconds and backs off to 30", async () => {
    const pending = auditStatus({ status: "running", verdict: "pending" });
    const { time, client, deadline } = setup([
      ...Array.from({ length: 6 }, () => pending),
      auditStatus(),
    ]);

    await waitForVerdict({ client, clock: time.clock, id: ID, deadline });

    expect(time.sleeps[0]).toBe(FIRST_POLL_MS);
    expect(time.sleeps[1]).toBe(15_000);
    expect(time.sleeps[2]).toBe(22_500);
    expect(time.sleeps.slice(3)).toEqual([
      MAX_POLL_MS,
      MAX_POLL_MS,
      MAX_POLL_MS,
      MAX_POLL_MS,
    ]);
  });

  test("stops at the deadline with the last status", async () => {
    const pending = auditStatus({ status: "running", verdict: "pending" });
    const { time, client, deadline } = setup([pending], 2 * 60 * 1000);

    const result = await waitForVerdict({
      client,
      clock: time.clock,
      id: ID,
      deadline,
    });

    expect(result.isTimedOut).toBe(true);
    expect(result.status?.verdict).toBe("pending");
    expect(time.elapsed()).toBe(2 * 60 * 1000);
  });

  test("logs each change of status once", async () => {
    const queued = auditStatus({ status: "queued", verdict: "pending" });
    const running = auditStatus({ status: "running", verdict: "pending" });
    const { time, client, deadline } = setup([
      queued,
      queued,
      running,
      running,
      auditStatus(),
    ]);
    const logs: string[] = [];

    await waitForVerdict({
      client,
      clock: time.clock,
      id: ID,
      deadline,
      log: (message) => logs.push(message),
    });

    expect(logs).toEqual(["Audit queued", "Audit running"]);
  });
});
