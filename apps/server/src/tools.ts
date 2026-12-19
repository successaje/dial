/**
 * Tools behind OpenUI Query(). The model writes `Query("weather_forecast", {city: "Kano"})`;
 * the runtime (on the server for the call, in the browser for the screen)
 * runs it here. Numbers on a card come from these, never from the model.
 *
 * Results are cached per session, so the web render and the voice render of
 * the same answer share one lookup and one cost.
 */
import type { ToolSpec } from "@openuidev/lang-core";
import { env } from "./env.js";
import { mapInput, monidConfigured, resolveNeed, run as monidRun } from "./monid.js";

export interface ToolResult {
  data: unknown;
  source: string;
  usd: number;
  provider?: string;
  endpoint?: string;
}

export interface Tool {
  spec: ToolSpec;
  run(args: Record<string, unknown>): Promise<ToolResult>;
}

/* ---------------------------------------------------------------- business data */

const PHARMACY = [
  { drug: "Amoxicillin 500mg", form: "Capsules, 21", price_ngn: 2500, in_stock: 34 },
  { drug: "Paracetamol 500mg", form: "Tablets, 24", price_ngn: 300, in_stock: 120 },
  { drug: "Coartem 80/480", form: "Tablets, 6", price_ngn: 3200, in_stock: 8 },
  { drug: "Metformin 500mg", form: "Tablets, 30", price_ngn: 1800, in_stock: 0 },
  { drug: "ORS sachets", form: "Pack of 10", price_ngn: 1200, in_stock: 46 },
  { drug: "Ventolin inhaler", form: "100mcg", price_ngn: 4800, in_stock: 5 },
];

const pharmacyStock: Tool = {
  spec: {
    name: "pharmacy_stock",
    description: "The pharmacy's live stock and prices in naira. Optional `drug` filters by name (case-insensitive substring).",
    inputSchema: { type: "object", properties: { drug: { type: "string" } } },
    outputSchema: {
      type: "object",
      properties: {
        rows: {
          type: "array",
          items: { type: "object", properties: { drug: { type: "string" }, form: { type: "string" }, price_ngn: { type: "number" }, price: { type: "string" }, in_stock: { type: "number" }, status: { type: "string" } } },
        },
      },
    },
  },
  async run(args) {
    const q = String(args.drug ?? "").toLowerCase();
    const rows = PHARMACY.filter((r) => !q || r.drug.toLowerCase().includes(q)).map((r) => ({
      ...r,
      price: `₦${r.price_ngn.toLocaleString("en-US")}`,
      status: r.in_stock === 0 ? "Out of stock" : r.in_stock < 10 ? "Low stock" : "In stock",
    }));
    return { data: { rows }, source: "Pharmacy inventory", usd: 0 };
  },
};

/* ---------------------------------------------------------------- weather (Monid, with a free fallback) */

interface Day {
  date: string;
  day: string;
  max_c: number;
  min_c: number;
  rain_chance: number;
  rain_mm: number;
}

async function openMeteo(city: string): Promise<{ city: string; days: Day[] }> {
  const geo = (await (await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1`, { signal: AbortSignal.timeout(10_000) })).json()) as {
    results?: Array<{ latitude: number; longitude: number; name: string; country?: string }>;
  };
  const place = geo.results?.[0];
  if (!place) throw new Error(`Unknown place: ${city}`);
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum&forecast_days=7&timezone=auto`;
  const f = (await (await fetch(url, { signal: AbortSignal.timeout(10_000) })).json()) as {
    daily: { time: string[]; temperature_2m_max: number[]; temperature_2m_min: number[]; precipitation_probability_max: number[]; precipitation_sum: number[] };
  };
  return { city: place.name, days: toDays(f.daily) };
}

function toDays(d: { time: string[]; temperature_2m_max: number[]; temperature_2m_min: number[]; precipitation_probability_max: number[]; precipitation_sum: number[] }): Day[] {
  return d.time.map((t, i) => ({
    date: t,
    day: new Date(`${t}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" }),
    max_c: Math.round(d.temperature_2m_max[i]),
    min_c: Math.round(d.temperature_2m_min[i]),
    rain_chance: d.precipitation_probability_max?.[i] ?? 0,
    rain_mm: Math.round((d.precipitation_sum?.[i] ?? 0) * 10) / 10,
  }));
}

/** Best-effort: find daily arrays in whatever a Monid weather provider returns. */
function normaliseWeather(city: string, out: unknown): { city: string; days: Day[] } | null {
  const o = out as Record<string, unknown> | undefined;
  const daily = (o?.daily ?? (o?.data as Record<string, unknown> | undefined)?.daily) as Record<string, unknown> | undefined;
  if (daily && Array.isArray(daily.time)) return { city, days: toDays(daily as never) };
  const list = (o?.forecast as Record<string, unknown> | undefined)?.forecastday ?? o?.days ?? o?.rows ?? o?.list;
  if (Array.isArray(list)) {
    const days = list.slice(0, 7).map((x: Record<string, any>) => {
      const day = x.day ?? x;
      const date = String(x.date ?? x.datetime ?? x.dt_txt ?? "").slice(0, 10);
      return {
        date,
        day: date ? new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", timeZone: "UTC" }) : "",
        max_c: Math.round(Number(day.maxtemp_c ?? day.tempmax ?? day.temp_max ?? day.main?.temp_max ?? 0)),
        min_c: Math.round(Number(day.mintemp_c ?? day.tempmin ?? day.temp_min ?? day.main?.temp_min ?? 0)),
        rain_chance: Number(day.daily_chance_of_rain ?? day.precipprob ?? day.precipitation_chance ?? (x.pop !== undefined ? x.pop * 100 : 0)),
        rain_mm: Number(day.totalprecip_mm ?? day.precip ?? day.precipitation_mm ?? 0),
      };
    });
    if (days.length) return { city, days };
  }
  return null;
}

const weather: Tool = {
  spec: {
    name: "weather_forecast",
    description: "Live 7-day forecast for a city: daily max/min temperature in °C, chance of rain (%) and rain (mm). Paid lookup through Monid when configured.",
    inputSchema: { type: "object", properties: { city: { type: "string" } }, required: ["city"] },
    outputSchema: {
      type: "object",
      properties: {
        city: { type: "string" },
        days: { type: "array", items: { type: "object", properties: { date: { type: "string" }, day: { type: "string" }, max_c: { type: "number" }, min_c: { type: "number" }, rain_chance: { type: "number" }, rain_mm: { type: "number" } } } },
      },
    },
  },
  async run(args) {
    const city = String(args.city ?? "Lagos");
    if (monidConfigured()) {
      try {
        const { ep, schema } = await resolveNeed("daily weather forecast for a city", process.env.MONID_WEATHER_ENDPOINT);
        const r = await monidRun(ep.provider, ep.endpoint, mapInput(schema, { city, days: 7 }));
        const data = normaliseWeather(city, r.output);
        if (data) return { data, source: "monid", usd: r.usd, provider: r.provider, endpoint: r.endpoint };
        console.warn("[monid] weather output had an unexpected shape; using Open-Meteo");
      } catch (err) {
        console.warn("[monid] weather failed:", (err as Error).message);
      }
    }
    return { data: await openMeteo(city), source: "Open-Meteo", usd: 0 };
  },
};

/* ---------------------------------------------------------------- web search (Monid) */

const webSearch: Tool = {
  spec: {
    name: "web_search",
    description: "Search the web for current facts (opening hours, addresses, prices). Returns up to 5 results. Paid lookup through Monid.",
    inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
    outputSchema: { type: "object", properties: { results: { type: "array", items: { type: "object", properties: { title: { type: "string" }, snippet: { type: "string" }, url: { type: "string" } } } } } },
  },
  async run(args) {
    if (!monidConfigured()) return { data: { results: [] }, source: "unavailable (set MONID_API_KEY)", usd: 0 };
    const { ep, schema } = await resolveNeed("web search engine results for a query", process.env.MONID_SEARCH_ENDPOINT);
    const r = await monidRun(ep.provider, ep.endpoint, mapInput(schema, { query: String(args.query ?? "") }));
    const arr = findArray(r.output) ?? [];
    const results = arr.slice(0, 5).map((x: Record<string, any>) => ({
      title: String(x.title ?? x.name ?? ""),
      snippet: String(x.snippet ?? x.description ?? x.text ?? x.content ?? "").slice(0, 240),
      url: String(x.url ?? x.link ?? ""),
    }));
    return { data: { results }, source: "monid", usd: r.usd, provider: r.provider, endpoint: r.endpoint };
  },
};

function findArray(v: unknown, depth = 0): any[] | undefined {
  if (depth > 4 || !v || typeof v !== "object") return undefined;
  if (Array.isArray(v)) return v.length && typeof v[0] === "object" ? v : undefined;
  for (const val of Object.values(v)) {
    const a = findArray(val, depth + 1);
    if (a) return a;
  }
  return undefined;
}

export const TOOLS: Record<string, Tool> = {
  pharmacy_stock: pharmacyStock,
  weather_forecast: weather,
  web_search: webSearch,
};

export const toolSpecs = (names?: string[]) => Object.values(TOOLS).filter((t) => !names || names.includes(t.spec.name)).map((t) => t.spec);

void env;
