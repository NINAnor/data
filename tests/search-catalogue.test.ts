import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { datasetSlug, searchKeywords } from "../src/lib/search-catalogue";
import type { CatalogueRecord } from "../src/types";

test("collects unique search keywords from record keywords and themes", () => {
  const records: CatalogueRecord[] = [
    {
      id: "record-1",
      properties: {
        type: "dataset",
        keywords: ["Alpha", "shared", ""],
        themes: [{ concepts: [{ id: "Theme" }, { id: "shared" }] }],
      },
    },
    {
      id: "record-2",
      properties: { type: "dataset", keywords: ["alpha", "Beta"] },
    },
  ];

  assert.deepEqual(searchKeywords(records), ["Alpha", "alpha", "Beta", "shared", "Theme"]);
});

test("matches static dataset slugs in the browser", async () => {
  const identifier = "Natur åpen data / 2026";
  const label = identifier
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
  const suffix = createHash("sha256").update(identifier, "utf8").digest("hex").slice(0, 10);

  assert.equal(await datasetSlug(identifier), `${label}-${suffix}`);
});
