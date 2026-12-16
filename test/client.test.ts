import { describe, expect, test } from "bun:test";

import createClient, { UNAVAILABLE_WINDOW_MS } from "@/lib/client";
import HalcyonError from "@/lib/errors";
import { fakeClock, json } from "./helpers";

const STARTED = {
  id: "a1",
  status: "queued",
  statusUrl: "/v1/audits/a1",
  appUrl: "https://halcyon.omni.dev/audits/a1",
};

/** A fetch answering each call with the next response (the last repeats) */
const sequence = (responses: Array<Response | Error>) => {
  const requests: Request[] = [];
  let index = 0;

  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    requests.push(new Request(input, init));
    const next = responses[Math.min(index, responses.length - 1)];
    index += 1;

    if (next instanceof Error) throw next;

    return next?.clone();
  }) as typeof fetch;

  return { fetch: fetchImpl, requests };
};

const clientWith = (
  responses: Array<Response | Error>,
  deadlineMs = 20 * 60 * 1000,
) => {
  const time = fakeClock();
  const api = sequence(responses);
  const client = createClient({
    apiUrl: "https://api.halcyon.test",
    apiKey: "hcy_secret",
    clock: time.clock,
    fetch: api.fetch,
    deadline: time.clock.now() + deadlineMs,
  });

  return { time, api, client };
};

describe("client", () => {
  test("sends the key only as a bearer token, and the body as JSON", async () => {
    const { api, client } = clientWith([json(STARTED, 202)]);

    await client.start({ url: "https://preview.example.com", site: "docs" });

    const [request] = api.requests;
    expect(request?.method).toBe("POST");
    expect(request?.url).toBe("https://api.halcyon.test/v1/audits");
    expect(request?.headers.get("authorization")).toBe("Bearer hcy_secret");
    expect(request?.headers.get("content-type")).toBe("application/json");
    expect(request?.url).not.toContain("hcy_");
    expect(await request?.json()).toEqual({
      url: "https://preview.example.com",
      site: "docs",
    });
  });

  test("retries 502 and 503 while the API wakes up", async () => {
    const { api, client, time } = clientWith([
      new Response("", { status: 503 }),
      new Response("", { status: 502 }),
      json(STARTED, 202),
    ]);

    const started = await client.start({ url: "https://example.com" });

    expect(started.id).toBe("a1");
    expect(api.requests).toHaveLength(3);
    expect(time.sleeps).toEqual([2000, 4000]);
  });

  test("retries a request that cannot connect", async () => {
    const { client } = clientWith([
      new TypeError("fetch failed"),
      json(STARTED, 202),
    ]);

    expect((await client.start({ url: "https://example.com" })).id).toBe("a1");
  });

  test("gives up after two minutes of 503s", async () => {
    const { client, time } = clientWith([new Response("", { status: 503 })]);

    const error = await client
      .start({ url: "https://example.com" })
      .catch((err) => err);

    expect(error).toBeInstanceOf(HalcyonError);
    expect(error.message).toContain("unavailable (HTTP 503)");
    expect(time.elapsed()).toBeLessThanOrEqual(UNAVAILABLE_WINDOW_MS);
    expect(time.elapsed()).toBeGreaterThan(UNAVAILABLE_WINDOW_MS / 2);
  });

  test("waits for Retry-After on a 429, then retries", async () => {
    const { client, time } = clientWith([
      json(
        {
          error: "A workspace can run 2 CI audits at once",
          code: "RATE_LIMITED",
        },
        429,
        { "retry-after": "60" },
      ),
      json(STARTED, 202),
    ]);

    expect((await client.start({ url: "https://example.com" })).id).toBe("a1");
    expect(time.sleeps).toEqual([60_000]);
  });

  test("a 429 past the deadline throws the API's message", async () => {
    const { client } = clientWith(
      [
        json(
          { error: "Audits are busy right now", code: "RATE_LIMITED" },
          429,
          {
            "retry-after": "60",
          },
        ),
      ],
      30_000,
    );

    await expect(client.start({ url: "https://example.com" })).rejects.toThrow(
      "Audits are busy right now",
    );
  });

  test("a refused key says to check the secret", async () => {
    const { client } = clientWith([
      json(
        { error: "Invalid or revoked API key", code: "UNAUTHENTICATED" },
        401,
      ),
    ]);

    await expect(client.status("a1")).rejects.toThrow(
      "Invalid or revoked API key. Check that the secret holds a current workspace API key",
    );
  });

  test("other refusals throw the API's message without retrying", async () => {
    const { client, api } = clientWith([
      json({ error: "Site not found", code: "NOT_FOUND" }, 404),
    ]);

    await expect(client.start({ site: "nope" })).rejects.toThrow(
      "Site not found",
    );
    expect(api.requests).toHaveLength(1);
  });
});
