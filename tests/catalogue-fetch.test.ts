import assert from "node:assert/strict";
import test from "node:test";
import {
  catalogueFetchOptions,
  fetchCatalogueResource,
  formatErrorBodyExcerpt,
  redactHeadersForDebug,
} from "../src/lib/catalogue-fetch";

test("formats bounded error body excerpts and redacts the configured token", () => {
  assert.equal(formatErrorBodyExcerpt("Denied: test-secret", "test-secret"), "Denied: [REDACTED]");
  assert.equal(formatErrorBodyExcerpt("x".repeat(1001)).endsWith("… [truncated]"), true);
  assert.equal(formatErrorBodyExcerpt("x".repeat(1001)).slice(0, 1000), "x".repeat(1000));
});

test("logs a redacted error body excerpt without consuming the response", async () => {
  const originalFetch = globalThis.fetch;
  const originalInfo = console.info;
  const originalDebug = process.env.DEBUG_CATALOGUE_HEADERS;
  const originalToken = process.env.BYPASS_HEADER_VALUE;
  const logs: string[] = [];

  process.env.DEBUG_CATALOGUE_HEADERS = "true";
  process.env.BYPASS_HEADER_VALUE = "test-secret";
  globalThis.fetch = async () =>
    new Response("Denied: test-secret", {
      status: 403,
      headers: { "content-type": "text/plain" },
    });
  console.info = (...args: unknown[]) =>
    logs.push(args.map((arg) => JSON.stringify(arg) ?? String(arg)).join(" "));

  try {
    const response = await fetchCatalogueResource(
      "https://csw.nina.no/collections",
      "https://csw.nina.no",
    );

    assert.equal(await response.text(), "Denied: test-secret");
    assert.match(logs.join("\n"), /error response body excerpt/);
    assert.match(logs.join("\n"), /Denied: \[REDACTED\]/);
  } finally {
    globalThis.fetch = originalFetch;
    console.info = originalInfo;
    if (originalDebug === undefined) delete process.env.DEBUG_CATALOGUE_HEADERS;
    else process.env.DEBUG_CATALOGUE_HEADERS = originalDebug;
    if (originalToken === undefined) delete process.env.BYPASS_HEADER_VALUE;
    else process.env.BYPASS_HEADER_VALUE = originalToken;
  }
});

test("redacts sensitive values from catalogue header diagnostics", () => {
  assert.deepEqual(
    redactHeadersForDebug(
      new Headers({
        Accept: "application/json",
        "nina-cf-skip-token": "test-secret",
        "set-cookie": "session=test-secret",
        "x-cf-ray": "test-ray",
      }),
    ),
    {
      accept: "application/json",
      "nina-cf-skip-token": "[REDACTED]",
      "set-cookie": "[REDACTED]",
      "x-cf-ray": "test-ray",
    },
  );
});

test("adds the CI auth header only for the configured catalogue origin", () => {
  const options = catalogueFetchOptions(
    "https://csw.nina.no/collections?f=json",
    "https://csw.nina.no",
    "test-secret",
    "application/json",
  );

  assert.deepEqual(options.headers, {
    Accept: "application/json",
    "nina-cf-skip-token": "test-secret",
  });
  assert.equal(options.redirect, "error");
});

test("does not send the CI auth header to a linked external origin", () => {
  const options = catalogueFetchOptions(
    "https://external.example/metadata.xml",
    "https://csw.nina.no",
    "test-secret",
    "application/xml",
  );

  assert.deepEqual(options.headers, { Accept: "application/xml" });
  assert.equal(options.redirect, undefined);
});
