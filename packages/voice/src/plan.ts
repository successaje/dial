/**
 * Evaluated OpenUI element tree → audio plan.
 *
 * One function per component family. Each one decides how that component is
 * heard: spoken, offered as a keypad option, navigated row by row, or summed up
 * with a tone. Unknown components are never silent: their text is read with a
 * short fallback.
 */
import { toSpeech, spokenList, sentence, numberToWords } from "./speech.js";
import type {
  ActionControl,
  ActionPlanLike,
  AudioPlan,
  ChartNode,
  ChoiceControl,
  FieldTarget,
  FormControlNode,
  PlanNode,
  TableNode,
  TextControl,
  ToggleControl,
} from "./types.js";

export interface ElementLike {
  type: "element";
  typeName: string;
  props: Record<string, unknown>;
  partial?: boolean;
  componentId?: string;
  statementId?: string;
}

export interface PlanContext {
  /** Read a `$variable`. */
  readBinding(name: string): unknown;
  /** Read a form field (or a top-level field when formName is undefined). */
  readField(formName: string | undefined, name: string): unknown;
  /** When true, partial elements are skipped (streaming). Default true. */
  skipPartial?: boolean;
}

export function isElement(v: unknown): v is ElementLike {
  return !!v && typeof v === "object" && (v as ElementLike).type === "element" && typeof (v as ElementLike).typeName === "string";
}

interface ReactiveRef {
  __reactive: "assign";
  target: string;
}

function isReactive(v: unknown): v is ReactiveRef {
  return !!v && typeof v === "object" && (v as ReactiveRef).__reactive === "assign" && typeof (v as ReactiveRef).target === "string";
}

const str = (v: unknown): string => (v === null || v === undefined ? "" : typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : "");

/* ---------------------------------------------------------------- text extraction */

/** Props that carry words a person would read on screen. Order matters. */
const TEXT_PROPS = ["title", "heading", "label", "trigger", "text", "textMarkdown", "value", "subtitle", "description", "details", "body", "subtext", "left", "right", "alt", "name"];

/** Collect the readable words of any element, for fallbacks, table cells and card items. */
export function textOf(v: unknown, depth = 0): string {
  if (depth > 6 || v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number") return String(v);
  if (typeof v === "boolean") return "";
  if (Array.isArray(v)) return v.map((x) => textOf(x, depth + 1)).filter(Boolean).join(", ");
  if (isReactive(v)) return "";
  if (isElement(v)) {
    const p = v.props ?? {};
    switch (v.typeName) {
      case "Icon":
      case "Separator":
        return "";
      case "Image":
      case "ImageBlock":
        return p.alt ? `image: ${str(p.alt)}` : "";
      case "MetricIndicatorInline":
      case "MetricIndicatorWithStrikethrough": {
        const trend = p.trend as { direction?: string; value?: number } | undefined;
        const t = trend && typeof trend.value === "number" ? `, ${trend.direction === "down" ? "down" : "up"} ${trend.value} percent` : "";
        const prev = p.previousValue ? `, was ${str(p.previousValue)}` : "";
        return [str(p.value) + prev + t, str(p.subtext)].filter(Boolean).join(", ");
      }
      case "Tag":
        return str(p.text);
    }
    const parts: string[] = [];
    const seen = new Set<string>();
    for (const key of TEXT_PROPS) {
      if (key === "name" && parts.length) continue; // `name` is usually an id; only use it as a last resort
      const s = typeof p[key] === "string" ? (p[key] as string) : isElement(p[key]) ? textOf(p[key], depth + 1) : "";
      if (s && !seen.has(s)) {
        seen.add(s);
        parts.push(s);
      }
    }
    // Nested element props (lhs/rhs/top/bottom/header/footer/children/items/body arrays)
    for (const [key, val] of Object.entries(p)) {
      if (TEXT_PROPS.includes(key) && typeof val === "string") continue;
      if (["action", "icon", "topContent", "src", "bgImageSrc", "image"].includes(key)) continue;
      if (isElement(val) || Array.isArray(val) || (val && typeof val === "object" && !isReactive(val))) {
        const s = Array.isArray(val) || isElement(val) ? textOf(val, depth + 1) : textOfObject(val as Record<string, unknown>, depth + 1);
        if (s && !seen.has(s)) {
          seen.add(s);
          parts.push(s);
        }
      }
    }
    return parts.join(", ");
  }
  if (typeof v === "object") return textOfObject(v as Record<string, unknown>, depth + 1);
  return "";
}

function textOfObject(o: Record<string, unknown>, depth: number): string {
  const parts: string[] = [];
  for (const key of ["title", "label", "left", "right", "value", "details", "price", "button", "text"]) {
    if (key in o) {
      const s = textOf(o[key], depth);
      if (s) parts.push(s);
    }
  }
  return parts.join(", ");
}

/* ---------------------------------------------------------------- compile */

interface Walk {
  ctx: PlanContext;
  nodes: PlanNode[];
  unsupported: Set<string>;
  formName?: string;
  /** `$variables` that some button's action sets: their toggles become read-only. */
  driven: Set<string>;
  /** Counter for elements without a componentId (inline in arrays). */
  seq: { n: number };
}

function idOf(el: ElementLike, w: Walk, suffix = ""): string {
  const base = el.componentId ?? el.statementId ?? `${el.typeName}#${w.seq.n++}`;
  return suffix ? `${base}:${suffix}` : base;
}

function say(w: Walk, el: ElementLike, text: string, role: "heading" | "body" | "status" = "body", suffix = "") {
  const t = toSpeech(text);
  if (t) w.nodes.push({ kind: "say", id: idOf(el, w, suffix), source: el.typeName, text: sentence(t), role });
}

function children(v: unknown): unknown[] {
  if (Array.isArray(v)) return v.flat(3);
  return v === null || v === undefined ? [] : [v];
}

function targetFor(el: ElementLike, w: Walk): FieldTarget {
  const value = el.props.value;
  if (isReactive(value)) return { kind: "binding", name: value.target };
  return { kind: "field", formName: w.formName, componentType: el.typeName, name: str(el.props.name) };
}

function readTarget(t: FieldTarget, w: Walk): unknown {
  return t.kind === "binding" ? w.ctx.readBinding(t.name) : w.ctx.readField(t.formName, t.name);
}

/** Find every `$var` a button's action sets, anywhere in the tree. */
function collectDriven(v: unknown, out: Set<string>, depth = 0) {
  if (depth > 40 || v === null || typeof v !== "object") return;
  if (Array.isArray(v)) {
    for (const x of v) collectDriven(x, out, depth + 1);
    return;
  }
  if (isElement(v)) {
    if (v.typeName === "Button" || v.typeName === "IconButton" || v.typeName === "ListItem") {
      const a = v.props.action as ActionPlanLike | undefined;
      for (const s of a?.steps ?? []) if ((s.type === "set" || s.type === "reset") && typeof s.target === "string") out.add(s.target);
      for (const s of a?.steps ?? []) if (s.type === "reset" && Array.isArray((s as { targets?: unknown }).targets)) for (const t of (s as unknown as { targets: string[] }).targets) out.add(t);
    }
    for (const val of Object.values(v.props ?? {})) collectDriven(val, out, depth + 1);
    return;
  }
  for (const val of Object.values(v)) collectDriven(val, out, depth + 1);
}

export function compilePlan(root: unknown, ctx: PlanContext, opts: { streaming?: boolean } = {}): AudioPlan {
  const driven = new Set<string>();
  collectDriven(root, driven);
  const w: Walk = { ctx, nodes: [], unsupported: new Set(), driven, seq: { n: 0 } };
  visit(root, w);
  return { nodes: w.nodes, streaming: !!opts.streaming, unsupported: [...w.unsupported] };
}

function visit(v: unknown, w: Walk): void {
  if (v === null || v === undefined || v === false) return;
  if (Array.isArray(v)) {
    for (const x of v) visit(x, w);
    return;
  }
  if (typeof v === "string" || typeof v === "number") {
    const t = toSpeech(String(v));
    if (t) w.nodes.push({ kind: "say", id: `text#${w.seq.n++}`, source: "text", text: sentence(t) });
    return;
  }
  if (!isElement(v)) return;
  // Never speak a half-parsed element: its strings and numbers may be cut off.
  if (v.partial && w.ctx.skipPartial !== false) return;
  const handler = HANDLERS[v.typeName];
  if (handler) handler(v, w);
  else fallback(v, w);
}

function fallback(el: ElementLike, w: Walk) {
  w.unsupported.add(el.typeName);
  const t = textOf(el);
  say(w, el, t ? t : `There is a ${el.typeName.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase()} on screen`, "body");
}

type Handler = (el: ElementLike, w: Walk) => void;

const container: Handler = (el, w) => {
  visit(children(el.props.children), w);
};

/* ----- charts */

function chartSummary(title: string | undefined, labels: string[], series: Array<{ name: string; values: number[] }>): string {
  const main = series[0];
  if (!main || !main.values.length) return `${title ? `${title}: ` : ""}a chart with no data yet.`;
  const vals = main.values.map((x) => (typeof x === "number" && Number.isFinite(x) ? x : NaN));
  const valid = vals.map((x, i) => ({ x, i })).filter((p) => !Number.isNaN(p.x));
  if (!valid.length) return `${title ? `${title}: ` : ""}a chart with no numbers yet.`;
  const hi = valid.reduce((a, b) => (b.x > a.x ? b : a));
  const lo = valid.reduce((a, b) => (b.x < a.x ? b : a));
  const first = valid[0].x;
  const last = valid[valid.length - 1].x;
  const trend = valid.length < 3 ? "" : last > first * 1.05 ? "rising overall" : last < first * 0.95 ? "falling overall" : "roughly flat";
  const label = (i: number) => labels[i] ?? `point ${i + 1}`;
  const subject = series.length > 1 ? `${main.name}` : title || main.name || "the chart";
  const parts = [
    `${subject}: highest is ${label(hi.i)} at ${fmt(hi.x)}`,
    `lowest is ${label(lo.i)} at ${fmt(lo.x)}`,
  ];
  if (trend) parts.push(trend);
  let s = parts.join(", ") + ".";
  if (series.length > 1) s += ` ${series.length} series in total: ${spokenList(series.map((x) => x.name))}.`;
  return title && series.length > 1 ? `${title}. ${s}` : s;
}

function fmt(n: number): string {
  return Number.isInteger(n) ? n.toLocaleString("en-US") : n.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

const seriesChart: Handler = (el, w) => {
  const labels = (Array.isArray(el.props.labels) ? el.props.labels : []).map(str);
  const series = (Array.isArray(el.props.series) ? el.props.series : [])
    .filter(isElement)
    .map((s) => ({ name: str(s.props.category), values: (Array.isArray(s.props.values) ? s.props.values : []).map(Number) }));
  const title = str(el.props.yLabel) || undefined;
  pushChart(el, w, title, labels, series);
};

const oneDChart: Handler = (el, w) => {
  const labels = (Array.isArray(el.props.labels) ? el.props.labels : []).map(str);
  const values = (Array.isArray(el.props.values) ? el.props.values : []).map(Number);
  pushChart(el, w, undefined, labels, [{ name: "", values }], el.typeName === "PieChart" || el.typeName === "SingleStackedBarChart" || el.typeName === "RadialChart");
};

function pushChart(el: ElementLike, w: Walk, title: string | undefined, labels: string[], series: Array<{ name: string; values: number[] }>, shares = false) {
  let summary = chartSummary(title, labels, series);
  if (shares && series[0]?.values.length) {
    const total = series[0].values.reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0);
    const top = series[0].values.map((x, i) => ({ x, i })).sort((a, b) => b.x - a.x)[0];
    if (total > 0 && top) summary = `${labels[top.i] ?? "The largest share"} is the largest share, ${Math.round((top.x / total) * 100)} percent of ${fmt(total)}. ${summary}`;
  }
  const node: ChartNode = {
    kind: "chart",
    id: idOf(el, w),
    source: el.typeName,
    title,
    summary: toSpeech(summary),
    values: series[0]?.values.filter((x) => Number.isFinite(x)) ?? [],
    labels,
  };
  w.nodes.push(node);
}

const scatter: Handler = (el, w) => {
  const sets = (Array.isArray(el.props.datasets) ? el.props.datasets : []).filter(isElement);
  const points = sets.flatMap((s) => (Array.isArray(s.props.points) ? s.props.points : []).filter(isElement).map((p) => ({ x: Number(p.props.x), y: Number(p.props.y) })));
  if (!points.length) return say(w, el, "A scatter chart with no points yet");
  const sorted = [...points].sort((a, b) => a.x - b.x);
  const n = sorted.length;
  const mx = sorted.reduce((a, p) => a + p.x, 0) / n;
  const my = sorted.reduce((a, p) => a + p.y, 0) / n;
  const cov = sorted.reduce((a, p) => a + (p.x - mx) * (p.y - my), 0);
  const vx = sorted.reduce((a, p) => a + (p.x - mx) ** 2, 0);
  const vy = sorted.reduce((a, p) => a + (p.y - my) ** 2, 0);
  const r = vx && vy ? cov / Math.sqrt(vx * vy) : 0;
  const rel = Math.abs(r) < 0.3 ? "no clear relationship" : r > 0 ? (r > 0.7 ? "a strong positive relationship" : "a positive relationship") : r < -0.7 ? "a strong negative relationship" : "a negative relationship";
  const xl = str(el.props.xLabel) || "x";
  const yl = str(el.props.yLabel) || "y";
  w.nodes.push({
    kind: "chart",
    id: idOf(el, w),
    source: el.typeName,
    summary: toSpeech(`Scatter chart of ${yl} against ${xl}, ${n} points in ${sets.length} ${sets.length === 1 ? "set" : "sets"}, showing ${rel}.`),
    values: sorted.map((p) => p.y),
    labels: sorted.map((p) => String(p.x)),
  });
};

/* ----- tables */

const table: Handler = (el, w) => {
  const cols = (Array.isArray(el.props.columns) ? el.props.columns : []).filter(isElement);
  const columns = cols.map((c) => str(c.props.label));
  const data = cols.map((c) => (Array.isArray(c.props.data) ? c.props.data : []));
  const nRows = Math.max(0, ...data.map((d) => d.length));
  const rows: string[][] = [];
  for (let r = 0; r < nRows; r++) rows.push(data.map((d, ci) => (cols[ci]?.props.type === "action" ? "" : toSpeech(textOf(d[r])))));
  const node: TableNode = { kind: "table", id: idOf(el, w), source: el.typeName, columns, rows };
  w.nodes.push(node);
  // Row action buttons become options of their own.
  cols.forEach((c, ci) => {
    if (c.props.type !== "action" && !data[ci]?.some(isElement)) return;
    data[ci]?.forEach((cell, ri) => {
      if (isElement(cell) && (cell.typeName === "Button" || cell.typeName === "IconButton")) {
        pushButton(cell, w, `${rows[ri]?.[0] ?? `row ${ri + 1}`}: ${str(cell.props.label ?? cell.props.name)}`);
      }
    });
  });
};

const editableTable: Handler = (el, w) => {
  const cols = (Array.isArray(el.props.columns) ? el.props.columns : []) as Array<{ header?: string; key?: string; type?: string; options?: Array<{ value: string; label: string }> }>;
  const data = (Array.isArray(el.props.data) ? el.props.data : []) as Array<{ values?: Array<string | number> }>;
  const columns = cols.map((c) => c.header ?? c.key ?? "");
  const rows = data.map((r) =>
    (r.values ?? []).map((v, i) => {
      const opt = cols[i]?.options?.find((o) => o.value === v);
      return toSpeech(opt ? opt.label : str(v));
    }),
  );
  w.nodes.push({ kind: "table", id: idOf(el, w), source: el.typeName, columns, rows, title: str(el.props.name) || undefined });
};

/* ----- buttons */

function pushButton(el: ElementLike, w: Walk, labelOverride?: string) {
  const label = labelOverride ?? str(el.props.label ?? el.props.name);
  if (!label) return;
  const node: ActionControl = {
    kind: "action",
    id: idOf(el, w),
    source: el.typeName,
    label: toSpeech(label),
    action: el.props.action as ActionPlanLike | undefined,
    formName: w.formName,
    variant: str(el.props.variant) || undefined,
  };
  w.nodes.push(node);
}

/* ----- inputs */

function toggleItems(el: ElementLike, w: Walk): ToggleControl[] {
  const target = targetFor(el, w);
  const current = (readTarget(target, w) ?? {}) as Record<string, unknown>;
  const items = (Array.isArray(el.props.items) ? el.props.items : []).filter(isElement);
  const readOnly = target.kind === "binding" && w.driven.has(target.name);
  return items.map((item) => {
    const key = str(item.props.name) || str(item.props.label);
    const on = typeof current === "object" && current && key in current ? !!current[key] : !!item.props.defaultChecked;
    return {
      kind: "toggle",
      id: idOf(el, w, key),
      source: el.typeName,
      label: toSpeech(str(item.props.label) || key),
      on,
      target,
      itemKey: key,
      readOnly,
    } satisfies ToggleControl;
  });
}

function choiceOf(el: ElementLike, w: Walk, label: string): ChoiceControl {
  const target = targetFor(el, w);
  const items = (Array.isArray(el.props.items) ? el.props.items : []).filter(isElement);
  const options = items.map((it) => ({
    value: str(it.props.value),
    label: toSpeech(
      [str(it.props.label ?? it.props.title), it.typeName === "RadioItem" ? "" : str(it.props.subtitle)].filter(Boolean).join(", ") || str(it.props.value),
    ),
  }));
  const multiple = str(el.props.type) === "multiple";
  const raw = readTarget(target, w) ?? el.props.defaultValue;
  const selected = Array.isArray(raw) ? raw.map(str) : raw === undefined || raw === null || raw === "" ? [] : [str(raw)];
  const readOnly = target.kind === "binding" && w.driven.has(target.name);
  return { kind: "choice", id: idOf(el, w), source: el.typeName, label: toSpeech(label), options, selected, multiple, target, readOnly };
}

function textInput(el: ElementLike, w: Walk, label: string): TextControl {
  const target = targetFor(el, w);
  const type = str(el.props.type);
  const name = str(el.props.name).toLowerCase();
  const rules = (el.props.rules ?? {}) as { numeric?: boolean; min?: number; max?: number };
  const numeric = type === "number" || rules.numeric || /phone|tel|mobile|pin|otp|code|digits|amount|quantity|qty|age|count/.test(name);
  const raw = readTarget(target, w);
  return {
    kind: "text",
    id: idOf(el, w),
    source: el.typeName,
    label: toSpeech(label || str(el.props.placeholder) || str(el.props.name)),
    mode: numeric ? "digits" : "speech",
    value: str(raw),
    target,
    min: typeof rules.min === "number" ? rules.min : undefined,
    max: typeof rules.max === "number" ? rules.max : undefined,
  };
}

function sliderInput(el: ElementLike, w: Walk, label: string): TextControl {
  const target = targetFor(el, w);
  const raw = readTarget(target, w) ?? el.props.defaultValue;
  const v = Array.isArray(raw) ? raw[0] : raw;
  return {
    kind: "text",
    id: idOf(el, w),
    source: el.typeName,
    label: toSpeech(label || str(el.props.label) || str(el.props.name)),
    mode: "digits",
    value: str(v),
    target,
    min: Number(el.props.min),
    max: Number(el.props.max),
    asArray: true,
  };
}

/** Turn one input element into its controls. Returns [] for unknown inputs. */
function inputControls(el: ElementLike, w: Walk, label: string): Array<ToggleControl | ChoiceControl | TextControl> {
  switch (el.typeName) {
    case "Input":
    case "TextArea":
      return [textInput(el, w, label)];
    case "DatePicker": {
      const c = textInput(el, w, label || "date");
      return [{ ...c, mode: "speech" }];
    }
    case "Slider":
      return [sliderInput(el, w, label)];
    case "Select":
    case "RadioGroup":
    case "Chips":
    case "OptionCards":
      return [choiceOf(el, w, label || str(el.props.placeholder) || str(el.props.name))];
    case "CheckBoxGroup":
    case "SwitchGroup":
      return toggleItems(el, w);
  }
  return [];
}

const standaloneInput: Handler = (el, w) => {
  const controls = inputControls(el, w, "");
  for (const c of controls) {
    w.nodes.push(c);
  }
};

const form: Handler = (el, w) => {
  const name = str(el.props.name);
  const inner: Walk = { ...w, nodes: [], formName: name };
  const fields: FormControlNode["fields"] = [];
  for (const fc of children(el.props.fields)) {
    if (!isElement(fc) || (fc.partial && w.ctx.skipPartial !== false)) continue;
    if (fc.typeName === "FormControl") {
      const input = fc.props.input;
      if (isElement(input) && !(input.partial && w.ctx.skipPartial !== false)) {
        const label = str(fc.props.label);
        const cs = inputControls(input, inner, label);
        if (cs.length) fields.push(...cs);
        else fields.push({ ...textInput(input, inner, label), mode: "speech" });
      }
    } else if (isElement(fc)) {
      fields.push(...inputControls(fc, inner, ""));
    }
  }
  const buttons: ActionControl[] = [];
  const btnWalk: Walk = { ...inner, nodes: [] };
  visit(el.props.buttons, btnWalk);
  for (const n of btnWalk.nodes) if (n.kind === "action") buttons.push(n);
  const label = toSpeech(name.replace(/[-_]/g, " ")) || "the form";
  w.nodes.push({ kind: "form", id: idOf(el, w), source: "Form", name, label, fields, buttons });
};

/* ----- branches */

const branch: Handler = (el, w) => {
  const items = children(el.props.items).filter(isElement);
  const options = items.map((it) => {
    const sub: Walk = { ...w, nodes: [] };
    visit(children(it.props.content), sub);
    return { id: idOf(it, w), label: toSpeech(str(it.props.trigger) || str(it.props.value)), plan: { nodes: sub.nodes, streaming: false, unsupported: [] } };
  });
  if (!options.length) return;
  w.nodes.push({ kind: "branch", id: idOf(el, w), source: el.typeName, label: el.typeName === "Tabs" ? "tabs" : "sections", options });
};

/* ----- card blocks */

const cardBlock: Handler = (el, w) => {
  const items = children(el.props.items).filter(isElement);
  items.forEach((it, i) => {
    const footer = it.props.footer as { price?: unknown; button?: unknown } | undefined;
    const { footer: _f, ...rest } = it.props;
    const text = textOf({ ...it, props: rest });
    const price = footer?.price ? textOf(footer.price) : "";
    say(w, it, [text, price].filter(Boolean).join(", "), "body", "");
    if (footer && isElement(footer.button)) pushButton(footer.button, w, `${str(footer.button.props.label)}, ${textOf(it.props.header ?? it.props.top ?? it.props.title) || `item ${i + 1}`}`);
  });
  if (el.props.action && items.length) {
    // A shared action: offer it once per item, labelled by item.
    items.forEach((it, i) => {
      const label = textOf(it.props.header ?? it.props.top ?? it.props.title ?? it.props.lhs ?? it.props.body) || `item ${i + 1}`;
      w.nodes.push({ kind: "action", id: idOf(it, w, "open"), source: el.typeName, label: toSpeech(label), action: el.props.action as ActionPlanLike });
    });
  }
};

/* ----- handler table */

export const HANDLERS: Record<string, Handler> = {
  Stack: container,
  Card: container,
  Carousel: (el, w) => visit(children(el.props.children), w),
  Slice: (el, w) => say(w, el, `${str(el.props.category)}: ${str(el.props.value)}`),
  Modal: (el, w) => {
    const open = el.props.open;
    const isOpen = isReactive(open) ? !!w.ctx.readBinding(open.target) : open !== false;
    if (!isOpen) return;
    say(w, el, str(el.props.title), "heading", "title");
    visit(children(el.props.children), w);
  },
  Tabs: branch,
  Accordion: branch,
  TabItem: (el, w) => visit(children(el.props.content), w),
  AccordionItem: (el, w) => visit(children(el.props.content), w),
  Separator: () => {},
  CardHeader: (el, w) => say(w, el, [str(el.props.title), str(el.props.subtitle)].filter(Boolean).map(sentence).join(" "), "heading"),
  InlineHeader: (el, w) => say(w, el, [str(el.props.heading), str(el.props.description)].filter(Boolean).map(sentence).join(" "), "heading"),
  TextContent: (el, w) => say(w, el, str(el.props.text), /heavy|large/.test(str(el.props.size)) && str(el.props.text).length < 80 ? "heading" : "body"),
  MarkDownRenderer: (el, w) => say(w, el, str(el.props.textMarkdown)),
  Label: (el, w) => say(w, el, str(el.props.text)),
  Text: (el, w) => say(w, el, textOf(el)),
  BoldText: (el, w) => say(w, el, textOf(el)),
  IconText: (el, w) => say(w, el, textOf(el)),
  ImageText: (el, w) => say(w, el, textOf(el)),
  ImageTextLarge: (el, w) => say(w, el, textOf(el)),
  MetricIndicatorInline: (el, w) => say(w, el, textOf(el)),
  MetricIndicatorWithStrikethrough: (el, w) => say(w, el, textOf(el)),
  Callout: (el, w) => {
    const vis = el.props.visible;
    if (isReactive(vis) && w.ctx.readBinding(vis.target) === false) return;
    const prefix: Record<string, string> = { warning: "Warning", error: "Problem", success: "Done", info: "Note", neutral: "" };
    const p = prefix[str(el.props.variant)] ?? "";
    say(w, el, [p && `${p}:`, sentence(str(el.props.title)), str(el.props.description)].filter(Boolean).join(" "), "status");
  },
  TextCallout: (el, w) => {
    const prefix: Record<string, string> = { warning: "Warning", danger: "Problem", success: "Done", info: "Note", neutral: "" };
    const p = prefix[str(el.props.variant)] ?? "";
    say(w, el, [p && `${p}:`, sentence(str(el.props.title)), str(el.props.description)].filter(Boolean).join(" "), "status");
  },
  Image: (el, w) => say(w, el, el.props.alt ? `Image: ${str(el.props.alt)}` : ""),
  ImageBlock: (el, w) => say(w, el, el.props.alt ? `Image: ${str(el.props.alt)}` : "An image is shown on screen"),
  ImageGallery: (el, w) => {
    const imgs = (Array.isArray(el.props.images) ? el.props.images : []) as Array<{ alt?: string; details?: string }>;
    const alts = imgs.map((i) => i.alt || i.details || "").filter(Boolean);
    say(w, el, `${numberToWords(imgs.length)} ${imgs.length === 1 ? "image" : "images"}${alts.length ? `: ${spokenList(alts)}` : " on screen"}`);
  },
  CodeBlock: (el, w) => {
    const lines = str(el.props.codeString).split("\n").length;
    say(w, el, `A ${str(el.props.language) || "code"} snippet, ${numberToWords(lines)} ${lines === 1 ? "line" : "lines"}, is shown on screen`);
  },
  Icon: () => {},
  Tag: (el, w) => say(w, el, str(el.props.text)),
  TagBlock: (el, w) => {
    const tags = (Array.isArray(el.props.tags) ? el.props.tags : []).map(str).filter(Boolean);
    if (tags.length) say(w, el, `Tags: ${spokenList(tags)}`);
  },
  Steps: (el, w) => {
    const items = children(el.props.items).filter(isElement);
    say(w, el, `${numberToWords(items.length)} steps`, "heading", "count");
    items.forEach((it, i) => say(w, it, `Step ${i + 1}: ${sentence(str(it.props.title))} ${str(it.props.details)}`));
  },
  StepsItem: (el, w) => say(w, el, `${sentence(str(el.props.title))} ${str(el.props.details)}`),
  EntityList: (el, w) => {
    const rows = (Array.isArray(el.props.rows) ? el.props.rows : []) as Array<{ left?: string; right?: string }>;
    const header = el.props.header as { left?: string; right?: string } | undefined;
    const footer = el.props.footer as { left?: string; right?: string } | undefined;
    if (header) say(w, el, `${str(header.left)}, ${str(header.right)}`, "heading", "h");
    rows.forEach((r, i) => say(w, el, `${str(r.left)}: ${str(r.right)}`, "body", `r${i}`));
    if (footer) say(w, el, `${str(footer.left)}: ${str(footer.right)}`, "body", "f");
  },
  ListBlock: (el, w) => {
    const items = children(el.props.items).filter(isElement);
    items.forEach((it, i) => {
      const text = [str(it.props.title), str(it.props.subtitle)].filter(Boolean).join(", ");
      if (it.props.action) {
        w.nodes.push({ kind: "action", id: idOf(it, w), source: "ListItem", label: toSpeech(str(it.props.actionLabel) ? `${str(it.props.actionLabel)}, ${str(it.props.title)}` : str(it.props.title)), action: it.props.action as ActionPlanLike });
      } else say(w, it, el.props.variant === "number" ? `${i + 1}: ${text}` : text);
    });
  },
  ListItem: (el, w) => say(w, el, [str(el.props.title), str(el.props.subtitle)].filter(Boolean).join(", ")),
  SnippetCardBlock: cardBlock,
  OverviewCardBlock: cardBlock,
  ContextCardBlock: cardBlock,
  CompositeCardBlock: cardBlock,
  VisualCardBlock: cardBlock,
  Table: table,
  EditableTable: editableTable,
  BarChart: seriesChart,
  LineChart: seriesChart,
  AreaChart: seriesChart,
  RadarChart: seriesChart,
  HorizontalBarChart: seriesChart,
  PieChart: oneDChart,
  RadialChart: oneDChart,
  SingleStackedBarChart: oneDChart,
  ScatterChart: scatter,
  Button: (el, w) => pushButton(el, w),
  IconButton: (el, w) => pushButton(el, w),
  Buttons: (el, w) => visit(children(el.props.buttons), w),
  FollowUpBlock: (el, w) => visit(children(el.props.items ?? el.props.children), w),
  FollowUpItem: (el, w) => pushButton(el, w, str(el.props.text ?? el.props.label)),
  Form: form,
  FormControl: (el, w) => {
    const input = el.props.input;
    if (isElement(input)) for (const c of inputControls(input, w, str(el.props.label))) w.nodes.push(c);
  },
  Input: standaloneInput,
  TextArea: standaloneInput,
  Select: standaloneInput,
  DatePicker: standaloneInput,
  Slider: standaloneInput,
  CheckBoxGroup: standaloneInput,
  RadioGroup: standaloneInput,
  SwitchGroup: standaloneInput,
  Chips: standaloneInput,
  OptionCards: standaloneInput,
};
