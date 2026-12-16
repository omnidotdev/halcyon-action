import { describe, expect, test } from "bun:test";

import readInputs, { DEFAULT_API_URL } from "@/lib/inputs";

const env = (inputs: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(inputs).map(([name, value]) => [
      `INPUT_${name.toUpperCase()}`,
      value,
    ]),
  );

describe("readInputs", () => {
  test("reads the inputs with defaults", () => {
    expect(
      readInputs(env({ "api-key": "hcy_x", url: "https://example.com" })),
    ).toEqual({
      apiKey: "hcy_x",
      url: "https://example.com",
      site: null,
      failOn: null,
      maxPages: null,
      timeoutMinutes: 20,
      apiUrl: DEFAULT_API_URL,
    });
  });

  test("reads every input", () => {
    expect(
      readInputs(
        env({
          "api-key": "hcy_x",
          url: "https://pr-12.preview.example.com",
          site: "docs",
          "fail-on": "any-serious",
          "max-pages": "25",
          "timeout-minutes": "5",
          "api-url": "https://api.halcyon.test/",
        }),
      ),
    ).toEqual({
      apiKey: "hcy_x",
      url: "https://pr-12.preview.example.com",
      site: "docs",
      failOn: "any-serious",
      maxPages: 25,
      timeoutMinutes: 5,
      apiUrl: "https://api.halcyon.test",
    });
  });

  test("a site alone is enough", () => {
    expect(readInputs(env({ "api-key": "hcy_x", site: "docs" })).site).toBe(
      "docs",
    );
  });

  test("refuses missing or invalid inputs", () => {
    expect(() => readInputs(env({ url: "https://example.com" }))).toThrow(
      "api-key is required",
    );
    expect(() => readInputs(env({ "api-key": "hcy_x" }))).toThrow(
      "Pass the url to audit",
    );
    expect(() =>
      readInputs(env({ "api-key": "hcy_x", site: "d", "fail-on": "always" })),
    ).toThrow("fail-on must be one of new-serious, any-serious, never");
    expect(() =>
      readInputs(env({ "api-key": "hcy_x", site: "d", "max-pages": "0" })),
    ).toThrow("max-pages must be a whole number above 0");
    expect(() =>
      readInputs(
        env({ "api-key": "hcy_x", site: "d", "timeout-minutes": "1.5" }),
      ),
    ).toThrow("timeout-minutes must be a whole number above 0");
  });

  test("only sends a key over https, or http to localhost", () => {
    expect(() =>
      readInputs(
        env({
          "api-key": "hcy_x",
          site: "d",
          "api-url": "http://api.example.com",
        }),
      ),
    ).toThrow("api-url must use https");
    expect(
      readInputs(
        env({
          "api-key": "hcy_x",
          site: "d",
          "api-url": "http://localhost:4000",
        }),
      ).apiUrl,
    ).toBe("http://localhost:4000");
  });
});
