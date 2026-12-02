import { sharedFetch, type OgcApiEndpoint } from "@camptocamp/ogc-client";
import type { CatalogueRecord, RecordsDocument } from "../types";

const PAGE_SIZE = 10000;

function isCatalogueRecord(value: unknown): value is CatalogueRecord {
  return (
    value !== null &&
    typeof value === "object" &&
    "id" in value &&
    typeof value.id === "string" &&
    "properties" in value &&
    value.properties !== null &&
    typeof value.properties === "object"
  );
}

export async function loadSearchRecords(
  endpoint: OgcApiEndpoint,
  collectionId: string,
): Promise<CatalogueRecord[]> {
  const itemsUrl = new URL(
    await endpoint.getCollectionItemsUrl(collectionId, {
      asJson: true,
      limit: PAGE_SIZE,
      offset: 0,
      sortBy: ["-updated"],
    }),
  );
  const records: CatalogueRecord[] = [];
  let offset = 0;

  while (true) {
    const url = new URL(itemsUrl);
    url.searchParams.set("offset", String(offset));
    const response = await sharedFetch(url.toString(), "GET", true);
    if (!response.ok) {
      throw new Error(`Catalogue request failed (${response.status}): ${url}`);
    }

    const page = (await response.json()) as RecordsDocument;
    const features = Array.isArray(page.features) ? page.features.filter(isCatalogueRecord) : [];
    records.push(...features.filter((record) => record.properties.type === "dataset"));
    offset += features.length;
    if (
      !features.length ||
      features.length < PAGE_SIZE ||
      (page.numberMatched != null && offset >= page.numberMatched)
    ) {
      return records;
    }
  }
}

export function searchKeywords(records: CatalogueRecord[]): string[] {
  const keywords = records.flatMap((record) => {
    const properties = record.properties;
    const rawKeywords = Array.isArray(properties.keywords)
      ? properties.keywords.filter((value): value is string => typeof value === "string")
      : [];
    const themes = Array.isArray(properties.themes)
      ? properties.themes.flatMap((theme) =>
          Array.isArray(theme.concepts)
            ? theme.concepts.flatMap((concept) =>
                typeof concept.id === "string" ? [concept.id] : [],
              )
            : [],
        )
      : [];
    return [...rawKeywords, ...themes].filter((keyword) => keyword.trim());
  });

  return [...new Set(keywords)].sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: "base" }),
  );
}

export async function datasetSlug(identifier: string): Promise<string> {
  const label =
    identifier
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 80) || "dataset";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(identifier));
  const suffix = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 10);
  return `${label}-${suffix}`;
}

export async function loadRecordPreview(
  record: CatalogueRecord,
  catalogueUrl: string,
): Promise<string> {
  const href = record.links?.find((link) => link.rel === "self")?.href;
  if (!href) return "";

  const url = new URL(href, `${catalogueUrl.replace(/\/$/, "")}/`);
  url.searchParams.set("f", "xml");
  const response = await fetch(url, { headers: { Accept: "application/xml" } });
  if (!response.ok) return "";

  const document = new DOMParser().parseFromString(await response.text(), "application/xml");
  if (document.querySelector("parsererror")) return "";
  const graphic = document.getElementsByTagNameNS("*", "MD_BrowseGraphic")[0];
  return graphic?.getElementsByTagNameNS("*", "fileName")[0]?.textContent?.trim() ?? "";
}
