/**
 * The bridge to OpenUI: one rendered message, driven by lang-core's own
 * renderer runtime (`@openuidev/lang-core/runtime`), the same layer the
 * Vue/Svelte/Angular renderers sit on. We get parsing, `$state`, queries,
 * mutations and actions exactly as a screen renderer does, and draw it as sound.
 */
import { createRendererRuntime, type RendererRuntime, type ToolProviderInput } from "@openuidev/lang-core/runtime";
import type { Library } from "@openuidev/lang-core";
import { compilePlan } from "./plan.js";
import type { ActionControl, AudioPlan, FieldTarget } from "./types.js";

export type OpenUIState = Record<string, unknown>;

export interface ActionEventLike {
  type: string;
  params: Record<string, unknown>;
  humanFriendlyMessage: string;
  formState?: Record<string, unknown>;
  formName?: string;
}

export interface MessageOptions {
  id: string;
  library: Library<any, any>;
  response?: string;
  streaming?: boolean;
  state?: OpenUIState;
  toolProvider?: ToolProviderInput;
  /** Every state change made on this side (voice keypress), with the full state map. */
  onStateChange?: (state: OpenUIState) => void;
  /** @ToAssistant, @OpenUrl and custom actions. */
  onAction?: (event: ActionEventLike) => void;
  onError?: (errors: unknown[]) => void;
}

/** One OpenUI message rendered for the ear. */
export class OpenUIMessage {
  readonly id: string;
  private runtime: RendererRuntime;
  private response: string;
  private streaming: boolean;
  private remote: OpenUIState | undefined;
  private state: OpenUIState = {};
  private applying = false;
  private quiet = 0;
  private listeners = new Set<() => void>();

  constructor(private opts: MessageOptions) {
    this.id = opts.id;
    this.response = opts.response ?? "";
    this.streaming = !!opts.streaming;
    this.remote = opts.state && Object.keys(opts.state).length ? opts.state : undefined;
    this.runtime = createRendererRuntime({
      library: opts.library,
      initialState: () => this.remote,
      toolProvider: () => opts.toolProvider ?? null,
      callbacks: () => ({
        onStateUpdate: (s: Record<string, unknown>) => {
          this.state = s;
          if (!this.applying) opts.onStateChange?.(s);
        },
        onAction: (e: ActionEventLike) => opts.onAction?.(e),
        onError: (errs: unknown[]) => {
          if (errs.length) opts.onError?.(errs);
        },
      }),
    });
    this.runtime.subscribe(() => {
      // Store or query change (e.g. a Query() resolved): commit and tell listeners.
      // Changes we make ourselves (setState / setValue / runAction) are reported by their callers.
      this.render();
      if (this.quiet === 0) for (const l of this.listeners) l();
    });
    this.render();
    this.runtime.mount();
    this.render();
  }

  /** Re-render: lang-core memoizes, so this is cheap when nothing changed. */
  private render() {
    const r = this.runtime.render(this.response || null, this.streaming);
    this.runtime.commit();
    return r;
  }

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  get text() {
    return this.response;
  }

  get isStreaming() {
    return this.streaming;
  }

  /** Streaming, or waiting on a Query(): the voice side should hold. */
  get isBusy() {
    return this.streaming || this.render().tree.isQueryLoading;
  }

  setResponse(text: string, streaming: boolean) {
    this.response = text;
    this.streaming = streaming;
    this.render();
  }

  /** State from elsewhere (the web). Does not echo back through onStateChange. */
  setState(state: OpenUIState) {
    this.remote = structuredClone(state);
    this.applying = true;
    this.quiet++;
    try {
      this.render();
      this.render();
    } finally {
      this.applying = false;
      this.quiet--;
    }
  }

  getState(): OpenUIState {
    const { view } = this.render();
    return { ...this.state, ...view.store.getSnapshot() };
  }

  tree() {
    return this.render().tree.root;
  }

  plan(): AudioPlan {
    const { view, tree } = this.render();
    const plan = compilePlan(
      tree.root,
      {
        readBinding: (name) => view.store.get(name),
        readField: (form, name) => view.getFieldValue(form, name),
        // lang-core flags every element of a pass as partial mid-stream, so
        // "is it safe to speak" is decided by settled() on statements instead.
        skipPartial: !this.streaming,
      },
      { streaming: this.streaming },
    );
    plan.key = this.id;
    // While a Query() is loading, the tree holds its defaults, not real data: hold speech.
    if (tree.isQueryLoading) plan.streaming = true;
    return plan;
  }

  getValue(target: FieldTarget): unknown {
    const { view } = this.render();
    return target.kind === "binding" ? view.store.get(target.name) : view.getFieldValue(target.formName, target.name);
  }

  setValue(target: FieldTarget, value: unknown) {
    const { view } = this.render();
    this.quiet++;
    try {
      if (target.kind === "binding") view.store.set(target.name, value);
      else view.setFieldValue(target.formName, target.componentType, target.name, value, true);
      this.render();
    } finally {
      this.quiet--;
    }
  }

  async runAction(control: ActionControl) {
    const { view } = this.render();
    this.quiet++;
    try {
      await view.triggerAction(control.label, control.formName, control.action as never);
      this.render();
    } finally {
      this.quiet--;
    }
  }

  /** True once a statement and everything it references has fully streamed in. */
  settled(nodeId: string): boolean {
    if (this.render().tree.isQueryLoading) return false;
    if (!this.streaming) return true;
    return isSettled(this.response, nodeId.split(/[.:#]/)[0]);
  }

  dispose() {
    this.runtime.unmount();
    this.listeners.clear();
  }
}

/* ---------------------------------------------------------------- streaming analysis */

const STATEMENT = /^\s*([A-Za-z_$][\w$]*)\s*=\s*(.*)$/;

/** Map of complete statements → identifiers they reference. The last line counts only once it ends. */
export function statementRefs(text: string): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const lines = text.split("\n");
  const complete = text.endsWith("\n") ? lines : lines.slice(0, -1);
  for (const line of complete) {
    const m = STATEMENT.exec(line);
    if (!m) continue;
    const expr = m[2].replace(/"(?:[^"\\]|\\.)*"/g, '""');
    const refs = new Set<string>();
    const re = /(?<![\w$.@])([a-z_][\w]*)\b(?!\s*:)/g;
    let r: RegExpExecArray | null;
    while ((r = re.exec(expr))) {
      if (!["true", "false", "null"].includes(r[1])) refs.add(r[1]);
    }
    out.set(m[1], refs);
  }
  return out;
}

export function isSettled(text: string, statement: string): boolean {
  const refs = statementRefs(text);
  const seen = new Set<string>();
  const walk = (name: string): boolean => {
    if (seen.has(name)) return true;
    seen.add(name);
    const deps = refs.get(name);
    if (!deps) return false;
    for (const d of deps) if (!walk(d)) return false;
    return true;
  };
  return walk(statement);
}

/** A VoiceSurface over whichever message is in focus (usually the latest answer). */
export function messageSurface(focused: () => OpenUIMessage, ask: (text: string) => Promise<void>): import("./types.js").VoiceSurface {
  return {
    plan: () => focused().plan(),
    runAction: (c) => focused().runAction(c),
    setValue: (t, v) => focused().setValue(t, v),
    getValue: (t) => focused().getValue(t),
    settled: (id) => focused().settled(id),
    ask,
  };
}
