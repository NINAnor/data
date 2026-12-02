const AUTH_HEADER = "nina-cf-skip-token";
const SENSITIVE_HEADER_NAME = /authorization|authentication|cookie|token|secret|api[-_]?key/i;
const ERROR_BODY_EXCERPT_LIMIT = 1000;

export function redactHeadersForDebug(headers: HeadersInit | undefined): Record<string, string> {
  return Object.fromEntries(
    [...new Headers(headers)].map(([name, value]) => [
      name,
      SENSITIVE_HEADER_NAME.test(name) ? "[REDACTED]" : value,
    ]),
  );
}

export function formatErrorBodyExcerpt(
  body: string,
  token?: string,
  truncated = body.length > ERROR_BODY_EXCERPT_LIMIT,
): string {
  const redactedBody = token ? body.replaceAll(token, "[REDACTED]") : body;
  const excerpt = redactedBody.slice(0, ERROR_BODY_EXCERPT_LIMIT);
  return truncated ? `${excerpt}… [truncated]` : excerpt;
}

async function readErrorBodyExcerpt(response: Response, token?: string): Promise<string> {
  const reader = response.clone().body?.getReader();
  if (!reader) return "";

  const decoder = new TextDecoder();
  let body = "";
  let truncated = false;
  try {
    while (body.length < ERROR_BODY_EXCERPT_LIMIT) {
      const { done, value } = await reader.read();
      if (done) {
        body += decoder.decode();
        break;
      }

      const chunk = decoder.decode(value, { stream: true });
      const remaining = ERROR_BODY_EXCERPT_LIMIT - body.length;
      body += chunk.slice(0, remaining);
      if (chunk.length > remaining) {
        truncated = true;
        break;
      }
    }
    if (body.length >= ERROR_BODY_EXCERPT_LIMIT) truncated = true;
  } finally {
    if (truncated) await reader.cancel().catch(() => undefined);
  }

  return formatErrorBodyExcerpt(body, token, truncated);
}

export function catalogueFetchOptions(
  url: string,
  apiRoot: string,
  token: string | undefined,
  accept?: string,
): RequestInit {
  const headers: Record<string, string> = {};
  if (accept) headers.Accept = accept;

  const isApiOrigin = new URL(url).origin === new URL(apiRoot).origin;
  const hasToken = Boolean(token && isApiOrigin);
  if (hasToken) headers[AUTH_HEADER] = token!;

  return {
    headers,
    ...(hasToken ? { redirect: "error" as const } : {}),
  };
}

export async function fetchCatalogueResource(
  url: string,
  apiRoot: string,
  accept?: string,
): Promise<Response> {
  const options = catalogueFetchOptions(url, apiRoot, process.env.BYPASS_HEADER_VALUE, accept);
  const debugHeaders = process.env.DEBUG_CATALOGUE_HEADERS !== "false";

  if (debugHeaders) {
    console.info("[catalogue] request", { url, headers: redactHeadersForDebug(options.headers) });
  }

  const response = await fetch(url, options);
  if (debugHeaders) {
    console.info("[catalogue] response", {
      url,
      status: response.status,
      statusText: response.statusText,
      headers: redactHeadersForDebug(response.headers),
    });
    if (!response.ok) {
      try {
        console.info("[catalogue] error response body excerpt", {
          url,
          excerpt: await readErrorBodyExcerpt(response, process.env.BYPASS_HEADER_VALUE),
        });
      } catch {
        console.info("[catalogue] could not read error response body excerpt", { url });
      }
    }
  }
  return response;
}
