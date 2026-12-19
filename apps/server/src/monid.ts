/**
 * Monid: one key, thousands of pay-per-call APIs. Dial uses Monid's own
 * agent loop (discover → inspect → run) to find a data endpoint for a need
 * ("daily weather forecast by city"), learns its input schema, and runs it.
 * Every run reports what it cost; Dial shows that on the card.
 *
 * Docs: https://monid.ai/docs
 */
import { env } from "./env.js";

const BASE = "https://api.monid.ai/v1";

export interface MonidEndpoint {
  provider: string;
  endpoint: string;
  description?: string;
  price?: { type?: string; amount?: { value: number; currency: string } };
}

export interface MonidRun {
  output: unknown;
  usd: number;
  provider: string;
  endpoint: string;
  runId?: string;
}

export class MonidError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

async function call<T>(path: string, body?: unknown, method = "POST"): Promise<T> {
  if (!env.monid.apiKey) throw new MonidError("MONID_API_KEY is not set");
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${env.monid.apiKey}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  const json = (await res.json().catch(() => ({}))) as T & { message?: string };
  if (!res.ok && res.status !== 202) throw new MonidError(json.message ?? `Monid ${res.status}`, res.status);
  return json;
}

export const monidConfigured = () => !!env.monid.apiKey;

export async function discover(query: string, limit = 5): Promise<MonidEndpoint[]> {
  const r = await call<{ results: MonidEndpoint[] }>("/discover", { query, limit });
  return r.results ?? [];
}

export interface MonidInspect {
  provider: string;
  endpoint: string;
  method?: string;
  input?: {
    pathParams?: Record<string, unknown>;
    queryParams?: { properties?: Record<string, { type?: string; description?: string }>; required?: string[] } & Record<string, unknown>;
    body?: { properties?: Record<string, { type?: string; description?: string }>; required?: string[] } & Record<string, unknown>;
    bodyType?: string;
  };
  price?: MonidEndpoint["price"];
}

export function inspect(provider: string, endpoint: string): Promise<MonidInspect> {
  return call<MonidInspect>("/inspect", { provider, endpoint });
}

interface RunResponse {
  runId?: string;
  status?: string;
  output?: unknown;
  price?: { amount?: { value: number } };
  billing?: { calculatedCost?: { value: number; unit?: string }; actualCost?: { value: number; unit?: string } };
  providerResponse?: { httpStatus?: number; error?: unknown };
}

function costOf(r: RunResponse): number {
  const c = r.billing?.actualCost ?? r.billing?.calculatedCost;
  if (c && typeof c.value === "number") return c.unit === "MICRO_DOLLAR" ? c.value / 1e6 : c.value;
  return r.price?.amount?.value ?? 0;
}

/** Run an endpoint; polls async providers until they finish. */
export async function run(provider: string, endpoint: string, input: Record<string, unknown>): Promise<MonidRun> {
  let r = await call<RunResponse>("/run", { provider, endpoint, input, maxCost: env.monid.maxCostUsd });
  const deadline = Date.now() + 45_000;
  while (r.runId && r.status && !["COMPLETED", "FAILED", "BLOCKED", "STOPPED", "TIMED_OUT"].includes(r.status)) {
    if (Date.now() > deadline) throw new MonidError("Monid run timed out");
    await new Promise((res) => setTimeout(res, 1200));
    r = await call<RunResponse>(`/runs/${r.runId}`, undefined, "GET");
  }
  if (r.status && r.status !== "COMPLETED") throw new MonidError(`Monid run ${r.status.toLowerCase()}`);
  return { output: r.output, usd: costOf(r), provider, endpoint, runId: r.runId };
}

/* ---------------------------------------------------------------- need → endpoint */

const resolved = new Map<string, { ep: MonidEndpoint; schema: MonidInspect }>();

/**
 * Find (once) the best endpoint for a need and learn its inputs. Pinned
 * endpoints can be forced with env MONID_<NEED>_ENDPOINT="provider /path".
 */
export async function resolveNeed(need: string, pinned?: string): Promise<{ ep: MonidEndpoint; schema: MonidInspect }> {
  const hit = resolved.get(need);
  if (hit) return hit;
  let ep: MonidEndpoint | undefined;
  if (pinned) {
    const [provider, endpoint] = pinned.trim().split(/\s+/);
    ep = { provider, endpoint };
  } else {
    // Most relevant first, but never one whose list price is over the cap.
    const results = await discover(need, 8);
    ep = results.find((r) => (r.price?.amount?.value ?? 0) <= env.monid.maxCostUsd);
  }
  if (!ep) throw new MonidError(`No Monid endpoint found for “${need}”`);
  const schema = await inspect(ep.provider, ep.endpoint);
  const entry = { ep, schema };
  resolved.set(need, entry);
  return entry;
}

/** Map our tool args onto whatever the endpoint calls them (q, query, city, location…). */
export function mapInput(schema: MonidInspect, args: Record<string, unknown>): Record<string, unknown> {
  const synonyms: Record<string, string[]> = {
    city: ["city", "location", "q", "query", "place", "address", "name", "search", "keyword"],
    query: ["query", "q", "search", "keyword", "keywords", "term", "text"],
    days: ["days", "forecast_days", "limit", "count"],
  };
  const fill = (props: Record<string, unknown> | undefined) => {
    const out: Record<string, unknown> = {};
    if (!props) return out;
    for (const [ours, value] of Object.entries(args)) {
      const names = synonyms[ours] ?? [ours];
      const key = names.find((n) => n in props) ?? Object.keys(props).find((k) => names.some((n) => k.toLowerCase().includes(n)));
      if (key && !(key in out)) out[key] = value;
    }
    return out;
  };
  const query = fill(schema.input?.queryParams?.properties as Record<string, unknown> | undefined);
  const body = fill(schema.input?.body?.properties as Record<string, unknown> | undefined);
  const input: Record<string, unknown> = {};
  if (Object.keys(query).length) input.queryParams = query;
  if (Object.keys(body).length) Object.assign(input, schema.input?.bodyType ? { body } : body);
  if (!Object.keys(input).length) input.queryParams = args;
  return input;
}
