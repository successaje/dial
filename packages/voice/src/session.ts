/**
 * VoiceSession: the call-side state machine.
 *
 * It owns no telephony and no OpenUI runtime. It reads an AudioPlan from a
 * VoiceSurface, turns keypresses and speech into state changes on that
 * surface, and emits VoiceTurns (things to say + how to listen). Twilio,
 * Africa's Talking and the in-browser screen-reader mode all drive the same
 * class, so a keypress on a phone and a key on a laptop do exactly the same thing.
 *
 * Keypad grammar (announced once):
 *   1–8  options        0  repeat / help     *  back
 *   #    confirm / done 9  talk to the assistant
 *   any key interrupts speech (barge-in is the transport's job)
 */
import { sentence, spokenList, toSpeech, numberToWords } from "./speech.js";
import type {
  ActionControl,
  AudioPlan,
  BranchNode,
  ChoiceControl,
  Control,
  FormControlNode,
  Listen,
  PlanNode,
  Segment,
  TableNode,
  TextControl,
  ToggleControl,
  VoiceOptions,
  VoiceSurface,
  VoiceTurn,
} from "./types.js";

/* ---------------------------------------------------------------- phrasing */

const VERBS = new Set(
  "accept add apply ask book close refresh reserve dismiss print buy call cancel change check choose compare confirm contact continue decline delete deposit download edit enter explain explore find get go hear join keep learn leave open order pay pick rate read register remove renew reply report request reschedule review save schedule see select send set share show sign start stop submit subscribe talk tell track transfer try turn update upgrade verify view withdraw retry resend refill reorder approve reject mark notify remind skip undo play listen start".split(
    " ",
  ),
);

function lowerFirst(s: string): string {
  if (/^[A-Z]{2,}/.test(s)) return s; // acronyms
  return s.charAt(0).toLowerCase() + s.slice(1);
}

/** "Confirm" → "to confirm"; "Directions" → "for directions". */
export function optionPhrase(label: string): string {
  const clean = label.replace(/[.!?]+$/, "").trim();
  const first = clean.split(/\s+/)[0]?.toLowerCase().replace(/[^a-z]/g, "") ?? "";
  return VERBS.has(first) ? `to ${lowerFirst(clean)}` : `for ${lowerFirst(clean)}`;
}

function toggleWords(t: ToggleControl): [string, string] {
  return t.source === "SwitchGroup" ? ["on", "off"] : ["ticked", "not ticked"];
}

/* ---------------------------------------------------------------- modes */

type Mode =
  | { type: "root"; page: number; scope?: { branchId: string; optionId: string } }
  | { type: "choice"; controlId: string; page: number; inForm?: string }
  | { type: "table"; nodeId: string; row: number }
  | { type: "form"; nodeId: string; index: number; review: boolean }
  | { type: "text"; controlId: string; buffer: string; inForm?: string; heard?: string }
  | { type: "toggle"; controlId: string; inForm: string }
  | { type: "assistant" };

interface MenuEntry {
  key: string;
  label: string;
  run: () => Promise<void> | void;
}

interface Snapshot {
  key?: string;
  nodes: Map<string, PlanNode>;
}

const MENU_KEYS = ["1", "2", "3", "4", "5", "6", "7", "8"];

export class VoiceSession {
  private stack: Mode[] = [{ type: "root", page: 0 }];
  private buffer: Segment[] = [];
  private listeners = new Set<(t: VoiceTurn) => void>();
  private menu: MenuEntry[] = [];
  private last: Snapshot = { nodes: new Map() };
  /** Ids already spoken for the current message (streaming reveal). */
  private spoken = new Set<string>();
  private started = false;
  private queue: Promise<void> = Promise.resolve();
  private awaitingAnswer = false;
  private focus?: string;
  readonly opts: Required<VoiceOptions>;
  /** Everything said and heard, for the web "on the call" panel. */
  readonly transcript: Array<{ at: number; who: "dial" | "caller" | "remote"; text: string }> = [];

  constructor(
    private surface: VoiceSurface,
    opts: VoiceOptions = {},
  ) {
    this.opts = {
      greeting: opts.greeting ?? "",
      remoteName: opts.remoteName ?? "The person at the screen",
      announceGrammar: opts.announceGrammar ?? true,
      assistant: opts.assistant ?? true,
      pageSize: opts.pageSize ?? 8,
    };
  }

  /* ------------------------------------------------------------ public API */

  onTurn(cb: (t: VoiceTurn) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  get mode(): Mode {
    return this.stack[this.stack.length - 1];
  }

  /** Begin the call: greeting, grammar, content, menu. */
  start(): Promise<void> {
    return this.serial(async () => {
      this.started = true;
      if (this.opts.greeting) this.say(this.opts.greeting);
      const plan = this.surface.plan();
      if (plan.streaming) {
        // Joined mid-stream: reveal what has settled, keep the thinking tone going.
        this.awaitingAnswer = true;
        this.last = { key: plan.key, nodes: new Map() };
        return this.streamStep(plan);
      }
      this.speakContent(plan, { fresh: true });
      if (this.opts.announceGrammar) this.grammar();
      this.snapshot(plan);
      this.prompt(plan);
    });
  }

  /** One key: 0-9, * or #. */
  press(key: string): Promise<void> {
    return this.serial(async () => {
      this.log("caller", key === "*" ? "pressed star" : key === "#" ? "pressed hash" : `pressed ${key}`);
      await this.handleKey(key);
    });
  }

  /** A run of digits gathered by the transport (e.g. Twilio <Gather finishOnKey="#">). */
  digits(value: string): Promise<void> {
    return this.serial(async () => {
      const m = this.mode;
      if (m.type === "text") {
        this.log("caller", `entered ${value.split("").join(" ")}`);
        m.buffer = value.replace(/[^0-9]/g, "");
        await this.commitText(m);
        return;
      }
      // Not collecting digits: treat each one as a key.
      for (const k of value) await this.handleKey(k);
    });
  }

  /** Speech-to-text result. */
  speech(text: string): Promise<void> {
    return this.serial(async () => {
      const said = text.trim();
      this.log("caller", said ? `said “${said}”` : "said nothing");
      const m = this.mode;
      if (m.type === "assistant") {
        if (!said) {
          this.say("I didn't catch that. Say your question after the tone, or press star to go back.");
          return this.flush({ mode: "speech" });
        }
        this.stack.pop();
        this.say("One moment.");
        this.earcon("thinking");
        this.flush({ mode: "none" });
        this.awaitingAnswer = true;
        // Not awaited: the answer streams back through refresh(), which queues behind us.
        void this.surface.ask(said).catch(() => {
          this.awaitingAnswer = false;
        });
        return;
      }
      if (m.type === "text") {
        if (!said) {
          this.say("I didn't catch that.");
          return this.promptText(m);
        }
        if (m.heard === undefined && (this.controlById(m.controlId) as TextControl | undefined)?.mode === "speech") {
          m.heard = said;
          this.say(`I heard: ${toSpeech(said)}. Press 1 to keep it, or 2 to say it again.`);
          return this.flush({ mode: "key" });
        }
        m.buffer = said;
        await this.commitText(m);
        return;
      }
      // Speech outside a text field: match it against the menu labels.
      const hit = this.menu.find((e) => said && e.label.toLowerCase().includes(said.toLowerCase()));
      if (hit) {
        await hit.run();
        return;
      }
      this.say("Please use the keypad here.");
      this.prompt(this.surface.plan());
    });
  }

  /**
   * The program or its state changed outside this call: a web click, another
   * caller, a query finishing, or a streamed chunk. Speaks what changed.
   */
  refresh(info: { remote?: boolean; by?: string } = {}): Promise<void> {
    return this.serial(async () => {
      if (!this.started) return;
      const plan = this.surface.plan();
      if (plan.key !== this.last.key) {
        this.newAnswer(plan, info);
        return;
      }
      if (plan.streaming || this.awaitingAnswer) {
        this.streamStep(plan);
        return;
      }
      const lines = this.diff(plan);
      if (!lines.length && this.sameMenu(plan)) {
        this.snapshot(plan);
        return;
      }
      if (lines.length) {
        if (info.remote) {
          this.log("remote", lines.join(" "));
          this.earcon("update");
          this.say(`${info.by ?? this.opts.remoteName} made a change. ${lines.join(" ")}`, undefined, "update");
        } else this.say(lines.join(" "));
      }
      // A local change (a Query() result landing after the caller's own key)
      // that leaves the menu as it was: say what changed, don't re-read the menu.
      if (lines.length && !info.remote && this.mode.type === "root" && this.sameMenu(plan)) {
        this.snapshot(plan);
        this.flush({ mode: "key" });
        return;
      }
      this.snapshot(plan);
      this.reprompt(plan);
    });
  }

  /** The caller said and pressed nothing before the transport's timeout. */
  idle(): Promise<void> {
    return this.serial(async () => {
      this.say("Are you still there?", undefined, "prompt");
      this.reprompt(this.surface.plan());
    });
  }

  /** Say goodbye before the transport hangs up. */
  goodbye(text = "Thank you for calling. Goodbye."): Promise<void> {
    return this.serial(async () => {
      this.say(text);
      this.flush({ mode: "none" }, []);
    });
  }

  /** Hang up / dispose. */
  end() {
    this.listeners.clear();
  }

  /* ------------------------------------------------------------ plumbing */

  private serial(fn: () => Promise<void>): Promise<void> {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => {});
    return next.catch((err) => {
      this.say("Sorry, something went wrong. Let's try that again.", undefined, "error");
      this.prompt(this.surface.plan());
      throw err;
    });
  }

  private log(who: "dial" | "caller" | "remote", text: string) {
    this.transcript.push({ at: Date.now(), who, text });
    if (this.transcript.length > 500) this.transcript.shift();
  }

  private say(text: string, nodeId?: string, tone: "normal" | "prompt" | "update" | "error" = "normal") {
    const t = text.trim();
    if (!t) return;
    this.buffer.push({ type: "say", text: t, nodeId, tone });
    this.log("dial", t);
  }

  private earcon(name: "thinking" | "ok" | "back" | "error" | "update") {
    this.buffer.push({ type: "earcon", name });
  }

  private flush(listen: Listen, menu?: MenuEntry[]) {
    const turn: VoiceTurn = {
      segments: this.buffer,
      listen,
      focus: this.focus,
      mode: this.mode.type,
      menu: (menu ?? this.menu).map((m) => ({ key: m.key, label: m.label })),
    };
    this.buffer = [];
    for (const l of this.listeners) l(turn);
  }

  private grammar() {
    const nine = this.opts.assistant ? " Press 9 to ask a question." : "";
    this.say(`Any time, press 0 to repeat, or star to go back.${nine}`, undefined, "prompt");
  }

  private snapshot(plan: AudioPlan) {
    const nodes = new Map<string, PlanNode>();
    const add = (ns: PlanNode[]) => {
      for (const n of ns) {
        nodes.set(n.id, n);
        if (n.kind === "form") for (const f of n.fields) nodes.set(f.id, f);
        if (n.kind === "branch") for (const o of n.options) add(o.plan.nodes);
      }
    };
    add(plan.nodes);
    this.last = { key: plan.key, nodes };
  }

  /** Nodes of the scope the caller is in: the whole plan, or one tab. */
  private scopeNodes(plan: AudioPlan): PlanNode[] {
    const root = this.stack.find((m) => m.type === "root" && m.scope) as Extract<Mode, { type: "root" }> | undefined;
    const top = [...this.stack].reverse().find((m) => m.type === "root") as Extract<Mode, { type: "root" }>;
    const scope = top?.scope ?? root?.scope;
    if (!scope) return plan.nodes;
    const branch = findNode(plan.nodes, scope.branchId) as BranchNode | undefined;
    return branch?.options.find((o) => o.id === scope.optionId)?.plan.nodes ?? plan.nodes;
  }

  private controlById(id: string): Control | undefined {
    const n = findNode(this.surface.plan().nodes, id);
    if (!n) return undefined;
    if (n.kind === "action" || n.kind === "toggle" || n.kind === "choice" || n.kind === "text" || n.kind === "form") return n as Control;
    return undefined;
  }

  /* ------------------------------------------------------------ content */

  private speakNode(n: PlanNode) {
    switch (n.kind) {
      case "say":
        this.say(n.text, n.id);
        break;
      case "chart":
        this.say(n.summary, n.id);
        if (n.values.length > 1) this.buffer.push({ type: "tone", values: n.values, durationMs: Math.min(2400, 300 + n.values.length * 220), nodeId: n.id });
        break;
      case "table": {
        const rows = n.rows.length;
        const cols = n.columns.filter(Boolean);
        this.say(
          `A table of ${spokenList(cols.slice(0, 4))}${cols.length > 4 ? " and more" : ""}, ${numberToWords(rows)} ${rows === 1 ? "row" : "rows"}.${rows ? ` First row: ${rowText(n, 0)}` : ""}`,
          n.id,
        );
        break;
      }
      case "toggle":
        // Read-only status is spoken when set; "not ticked" on every item is noise on a call.
        if (n.readOnly && n.on) this.say(`${n.label}: ${toggleWords(n)[0]}.`, n.id);
        break;
      case "choice":
        if (n.readOnly && n.selected.length) this.say(`${n.label}: ${selectedLabels(n)}.`, n.id);
        break;
      default:
        break;
    }
  }

  private speakContent(plan: AudioPlan, { fresh }: { fresh: boolean }) {
    const nodes = this.scopeNodes(plan);
    for (const n of nodes) {
      if (!fresh && this.spoken.has(n.id)) continue;
      if (plan.streaming && this.surface.settled && !this.surface.settled(n.id)) break;
      this.speakNode(n);
      this.spoken.add(n.id);
    }
  }

  private newAnswer(plan: AudioPlan, info: { remote?: boolean; by?: string }) {
    this.stack = [{ type: "root", page: 0 }];
    this.spoken.clear();
    this.last = { key: plan.key, nodes: new Map() };
    if (!this.awaitingAnswer && info.remote) {
      this.earcon("update");
      this.say(`${info.by ?? this.opts.remoteName} sent a new answer.`, undefined, "update");
    }
    this.awaitingAnswer = plan.streaming;
    this.streamStep(plan);
  }

  /** Speak newly settled nodes while streaming; menu only once complete. */
  private streamStep(plan: AudioPlan) {
    this.speakContent(plan, { fresh: false });
    if (plan.streaming) {
      this.earcon("thinking");
      this.flush({ mode: "none" }, []);
      return;
    }
    this.awaitingAnswer = false;
    this.snapshot(plan);
    this.prompt(plan);
  }

  /* ------------------------------------------------------------ diff */

  private diff(plan: AudioPlan): string[] {
    const lines: string[] = [];
    const visitNodes = (ns: PlanNode[]) => {
      for (const n of ns) {
        const old = this.last.nodes.get(n.id);
        if (n.kind === "form") visitNodes(n.fields);
        if (n.kind === "branch") for (const o of n.options) visitNodes(o.plan.nodes);
        if (!old) {
          if (n.kind === "say" || n.kind === "chart") lines.push(n.kind === "say" ? n.text : n.summary);
          continue;
        }
        if (n.kind === "say" && old.kind === "say" && old.text !== n.text) lines.push(n.text);
        if (n.kind === "chart" && old.kind === "chart" && old.summary !== n.summary) lines.push(n.summary);
        if (n.kind === "toggle" && old.kind === "toggle" && old.on !== n.on) lines.push(`${n.label} is now ${toggleWords(n)[n.on ? 0 : 1]}.`);
        if (n.kind === "choice" && old.kind === "choice" && old.selected.join("|") !== n.selected.join("|"))
          lines.push(n.selected.length ? `${n.label}: ${selectedLabels(n)}.` : `${n.label} cleared.`);
        if (n.kind === "text" && old.kind === "text" && old.value !== n.value && n.value) lines.push(`${n.label}: ${toSpeech(n.value)}.`);
        if (n.kind === "table" && old.kind === "table" && JSON.stringify(old.rows) !== JSON.stringify(n.rows))
          lines.push(`The table now has ${numberToWords(n.rows.length)} ${n.rows.length === 1 ? "row" : "rows"}.`);
      }
    };
    visitNodes(this.scopeNodes(plan));
    return lines;
  }

  private sameMenu(plan: AudioPlan): boolean {
    const now = this.rootOptions(plan).map((o) => o.label).join("|");
    const before = [...this.last.nodes.values()].length ? this.rootOptionsFrom([...this.topLevel()]).map((o) => o.label).join("|") : "";
    return now === before;
  }

  private *topLevel(): Iterable<PlanNode> {
    // Top-level nodes of the last snapshot, in order (form fields / tab content excluded).
    const inner = new Set<string>();
    for (const n of this.last.nodes.values()) {
      if (n.kind === "form") for (const f of n.fields) inner.add(f.id);
      if (n.kind === "branch") for (const o of n.options) for (const x of o.plan.nodes) inner.add(x.id);
    }
    for (const n of this.last.nodes.values()) if (!inner.has(n.id)) yield n;
  }

  /* ------------------------------------------------------------ prompts */

  private rootOptions(plan: AudioPlan): Array<{ label: string; spoken: string; node: PlanNode; optionId?: string }> {
    return this.rootOptionsFrom(this.scopeNodes(plan));
  }

  private rootOptionsFrom(nodes: Iterable<PlanNode>) {
    const out: Array<{ label: string; spoken: string; node: PlanNode; optionId?: string }> = [];
    for (const n of nodes) {
      switch (n.kind) {
        case "action":
          out.push({ label: n.label, spoken: optionPhrase(n.label), node: n });
          break;
        case "toggle":
          if (!n.readOnly) {
            const [on, off] = toggleWords(n);
            const verb = n.source === "SwitchGroup" ? (n.on ? "turn off" : "turn on") : n.on ? "untick" : "tick";
            out.push({ label: `${n.label} (${n.on ? on : off})`, spoken: `to ${verb} ${lowerFirst(n.label)}`, node: n });
          }
          break;
        case "choice":
          if (!n.readOnly) out.push({ label: n.label, spoken: n.selected.length ? `to change ${lowerFirst(n.label)}` : `to choose ${lowerFirst(n.label)}`, node: n });
          break;
        case "text":
          out.push({ label: n.label, spoken: `to enter ${lowerFirst(n.label)}`, node: n });
          break;
        case "form":
          out.push({ label: n.label, spoken: `to fill in ${lowerFirst(n.label)}`, node: n });
          break;
        case "table":
          out.push({ label: "Go through the table", spoken: "to go through the table", node: n });
          break;
        case "branch":
          for (const o of n.options) out.push({ label: o.label, spoken: `for ${lowerFirst(o.label)}`, node: n, optionId: o.id });
          break;
      }
    }
    return out;
  }

  /** Assign keys with paging: 1–7 + "8 for more" when there are more than pageSize. */
  private page<T>(items: T[], page: number): { shown: Array<{ key: string; item: T }>; more: boolean; prev: boolean } {
    const size = this.opts.pageSize;
    if (items.length <= size) return { shown: items.map((item, i) => ({ key: MENU_KEYS[i], item })), more: false, prev: false };
    const per = size - 1;
    const start = page * per;
    const slice = items.slice(start, start + per);
    return { shown: slice.map((item, i) => ({ key: MENU_KEYS[i], item })), more: start + per < items.length, prev: page > 0 };
  }

  /** Re-prompt whatever mode the caller is in after a change. */
  private reprompt(plan: AudioPlan): void {
    const m = this.mode;
    if (m.type === "choice") return this.promptChoice(m);
    if (m.type === "table") return this.promptTable(m, false);
    if (m.type === "form") return this.promptForm(m);
    if (m.type === "text") return this.promptText(m);
    if (m.type === "assistant") return this.flush({ mode: "speech" });
    if (m.type === "toggle") {
      const t = this.controlById(m.controlId) as ToggleControl | undefined;
      this.say(`${t ? `${t.label}? ` : ""}Press 1 for yes, 2 for no.`, m.controlId, "prompt");
      return this.flush({ mode: "key" });
    }
    this.prompt(plan);
  }

  /** The root menu. */
  private prompt(plan: AudioPlan) {
    const m = this.mode;
    if (m.type !== "root") return this.reprompt(plan);
    const options = this.rootOptions(plan);
    const { shown, more, prev } = this.page(options, m.page);
    this.focus = undefined;
    this.menu = shown.map(({ key, item }) => ({
      key,
      label: item.label,
      run: () => this.choose(item.node, item.optionId),
    }));
    if (shown.length) {
      this.say(shown.map(({ key, item }) => `Press ${key} ${item.spoken}.`).join(" "), undefined, "prompt");
    } else if (!plan.nodes.length) {
      this.say("There's nothing here yet.", undefined, "prompt");
    }
    if (more) {
      this.menu.push({ key: "8", label: "More options", run: () => this.turnPage(1) });
      this.say("Press 8 for more options.", undefined, "prompt");
    }
    if (prev) this.say("Press star for the previous options.", undefined, "prompt");
    if (!shown.length && this.opts.assistant) this.say("Press 9 to ask a question, or 0 to hear this again.", undefined, "prompt");
    this.flush({ mode: "key" });
  }

  private turnPage(delta: number) {
    const m = this.mode;
    if (m.type === "root" || m.type === "choice") m.page = Math.max(0, m.page + delta);
    this.earcon("ok");
    this.reprompt(this.surface.plan());
  }

  /* ------------------------------------------------------------ keys */

  private async handleKey(key: string) {
    const m = this.mode;
    if (m.type === "text") return this.textKey(m, key);
    if (m.type === "assistant") {
      if (key === "*") {
        this.stack.pop();
        this.earcon("back");
        return this.prompt(this.surface.plan());
      }
      this.say("Say your question after the tone, or press star to go back.");
      return this.flush({ mode: "speech" });
    }
    if (key === "9" && this.opts.assistant && m.type !== "toggle") {
      this.stack.push({ type: "assistant" });
      this.say("What would you like to ask? Speak after the tone.", undefined, "prompt");
      return this.flush({ mode: "speech", prompt: "Ask a question" });
    }
    if (key === "0") return this.repeat();
    if (m.type === "table") return this.tableKey(m, key);
    if (m.type === "toggle") return this.toggleFieldKey(m, key);
    if (key === "*") return this.back();
    if (m.type === "form" && m.review === false && key === "#") {
      m.index++;
      return this.promptForm(m);
    }
    const entry = this.menu.find((e) => e.key === key);
    if (entry) {
      this.earcon("ok");
      await entry.run();
      return;
    }
    if (key === "#") {
      if (m.type === "choice" && this.controlById(m.controlId)?.kind === "choice") {
        // Done with a multi-select.
        this.stack.pop();
        return this.afterInput(m.inForm);
      }
      return this.reprompt(this.surface.plan());
    }
    this.earcon("error");
    this.say(`Sorry, ${keyName(key)} does nothing here.`, undefined, "error");
    this.reprompt(this.surface.plan());
  }

  private repeat() {
    const m = this.mode;
    const plan = this.surface.plan();
    if (m.type === "root") {
      this.speakContent(plan, { fresh: true });
      this.grammar();
      return this.prompt(plan);
    }
    if (m.type === "table") return this.promptTable(m, true);
    this.reprompt(plan);
  }

  private back() {
    const m = this.mode;
    if ((m.type === "root" || m.type === "choice") && m.page > 0) return this.turnPage(-1);
    if (m.type === "form" && m.review) {
      m.review = false;
      m.index = 0;
      this.earcon("back");
      return this.promptForm(m);
    }
    if (m.type === "form" && m.index > 0) {
      m.index--;
      this.earcon("back");
      return this.promptForm(m);
    }
    if (this.stack.length > 1) {
      this.stack.pop();
      this.earcon("back");
      const plan = this.surface.plan();
      if (this.mode.type === "root") {
        const top = this.mode as Extract<Mode, { type: "root" }>;
        if (!top.scope && m.type === "root" && m.scope) this.say("Back to the main menu.");
      }
      return this.reprompt(plan);
    }
    this.say("You're at the start.");
    this.prompt(this.surface.plan());
  }

  /* ------------------------------------------------------------ choose */

  private async choose(node: PlanNode, optionId?: string) {
    switch (node.kind) {
      case "action":
        return this.runAction(node);
      case "toggle": {
        this.flip(node);
        await this.afterChange();
        return;
      }
      case "choice":
        this.stack.push({ type: "choice", controlId: node.id, page: 0 });
        return this.promptChoice(this.mode as Extract<Mode, { type: "choice" }>);
      case "text":
        this.stack.push({ type: "text", controlId: node.id, buffer: "" });
        return this.promptText(this.mode as Extract<Mode, { type: "text" }>);
      case "form":
        this.stack.push({ type: "form", nodeId: node.id, index: 0, review: false });
        this.say(`${sentence(node.label)} ${numberToWords(node.fields.length)} ${node.fields.length === 1 ? "question" : "questions"}. Press hash to skip one, star to go back.`);
        return this.promptForm(this.mode as Extract<Mode, { type: "form" }>);
      case "table":
        this.stack.push({ type: "table", nodeId: node.id, row: 0 });
        return this.promptTable(this.mode as Extract<Mode, { type: "table" }>, true);
      case "branch": {
        const opt = node.options.find((o) => o.id === optionId);
        if (!opt) return;
        this.stack.push({ type: "root", page: 0, scope: { branchId: node.id, optionId: opt.id } });
        this.say(`${opt.label}.`, opt.id);
        for (const n of opt.plan.nodes) this.speakNode(n);
        return this.prompt(this.surface.plan());
      }
    }
  }

  private async runAction(node: ActionControl) {
    const steps = node.action?.steps ?? [];
    const toModel = !node.action || steps.some((s) => s.type === "continue_conversation");
    const url = steps.find((s) => s.type === "open_url") as { url?: string } | undefined;
    this.focus = node.id;
    const before = this.surface.plan();
    if (toModel) {
      this.say("One moment.");
      this.earcon("thinking");
      this.flush({ mode: "none" }, []);
      this.awaitingAnswer = true;
    }
    await this.surface.runAction(node);
    if (url) this.say("That link is on the screen. I can't open links on a call.");
    if (toModel) return; // the answer arrives through refresh()
    await this.afterChange(before);
  }

  /** After the caller changed something: speak the diff, then enter any new input or re-prompt. */
  private async afterChange(before?: AudioPlan) {
    const plan = this.surface.plan();
    if (plan.key !== this.last.key) return this.newAnswer(plan, {});
    const lines = this.diff(plan);
    const prev = before ? idsOf(before.nodes) : new Set(this.last.nodes.keys());
    this.snapshot(plan);
    if (lines.length) this.say(lines.join(" "));
    // A new input appeared because of what the caller did: take them straight to it.
    const fresh = this.scopeNodes(plan).find((n) => !prev.has(n.id) && (n.kind === "choice" || n.kind === "text" || n.kind === "form") && !(n as ChoiceControl).readOnly);
    if (fresh && this.mode.type === "root") return this.choose(fresh);
    this.reprompt(plan);
  }

  private flip(t: ToggleControl) {
    const current = this.surface.getValue(t.target);
    if (t.itemKey !== undefined) {
      const rec = current && typeof current === "object" ? { ...(current as Record<string, boolean>) } : {};
      rec[t.itemKey] = !t.on;
      this.surface.setValue(t.target, rec);
    } else this.surface.setValue(t.target, !t.on);
  }

  /* ------------------------------------------------------------ choice */

  private promptChoice(m: Extract<Mode, { type: "choice" }>): void {
    const c = this.controlById(m.controlId);
    if (!c || c.kind !== "choice") {
      this.stack.pop();
      return this.reprompt(this.surface.plan());
    }
    this.focus = c.id;
    const { shown, more, prev } = this.page(c.options, m.page);
    const intro = c.multiple ? `${c.label}. Choose any that apply.` : `${c.label}.`;
    const lines = shown.map(({ key, item }) => {
      const sel = c.selected.includes(item.value);
      if (c.multiple) return `Press ${key} ${sel ? "to remove" : "for"} ${item.label}${sel ? ", selected" : ""}.`;
      return `Press ${key} for ${item.label}${sel ? ", the current choice" : ""}.`;
    });
    this.menu = shown.map(({ key, item }) => ({
      key,
      label: item.label,
      run: async () => {
        if (c.multiple) {
          const set = new Set(c.selected);
          set.has(item.value) ? set.delete(item.value) : set.add(item.value);
          this.surface.setValue(c.target, [...set]);
          const plan = this.surface.plan();
          this.snapshot(plan);
          this.say(`${item.label} ${set.has(item.value) ? "added" : "removed"}.`);
          return this.promptChoice(m);
        }
        this.surface.setValue(c.target, item.value);
        this.stack.pop();
        if (m.inForm) {
          const plan = this.surface.plan();
          this.snapshot(plan);
          this.say(`${item.label}.`);
          return this.afterInput(m.inForm);
        }
        await this.afterChange();
      },
    }));
    if (more) this.menu.push({ key: "8", label: "More options", run: () => this.turnPage(1) });
    this.say([intro, ...lines, more ? "Press 8 for more." : "", prev ? "Press star for the previous ones." : "", c.multiple ? "Press hash when you're done." : ""].filter(Boolean).join(" "), c.id, "prompt");
    this.flush({ mode: "key" });
  }

  /* ------------------------------------------------------------ text */

  private promptText(m: Extract<Mode, { type: "text" }>): void {
    const c = this.controlById(m.controlId) as TextControl | undefined;
    if (!c) {
      this.stack.pop();
      return this.reprompt(this.surface.plan());
    }
    this.focus = c.id;
    this.menu = [];
    const current = c.value ? ` It's ${c.mode === "digits" ? c.value.split("").join(" ") : toSpeech(c.value)} now.` : "";
    if (c.mode === "digits") {
      const range = Number.isFinite(c.min) && Number.isFinite(c.max) ? ` between ${c.min} and ${c.max}` : "";
      this.say(`${sentence(c.label)}${current} Enter a number${range} on the keypad, then press hash. Star to go back.`, c.id, "prompt");
      return this.flush({ mode: "digits", finishOnKey: "#" });
    }
    this.say(`${sentence(c.label)}${current} Say it after the tone. Press star to go back.`, c.id, "prompt");
    this.flush({ mode: "speech", prompt: c.label });
  }

  private async textKey(m: Extract<Mode, { type: "text" }>, key: string) {
    const c = this.controlById(m.controlId) as TextControl | undefined;
    if (!c) {
      this.stack.pop();
      return this.reprompt(this.surface.plan());
    }
    if (m.heard !== undefined) {
      if (key === "1") {
        m.buffer = m.heard;
        return this.commitText(m);
      }
      if (key === "2") {
        m.heard = undefined;
        return this.promptText(m);
      }
    }
    if (key === "*") {
      if (m.buffer) {
        m.buffer = "";
        this.say("Cleared. Start again.");
        return this.flush(c.mode === "digits" ? { mode: "digits", finishOnKey: "#" } : { mode: "speech" });
      }
      this.stack.pop();
      this.earcon("back");
      return m.inForm ? this.afterInput(m.inForm, -1) : this.reprompt(this.surface.plan());
    }
    if (key === "#") {
      if (!m.buffer && m.inForm) {
        this.stack.pop();
        return this.afterInput(m.inForm); // skip
      }
      return this.commitText(m);
    }
    if (c.mode === "digits" && /[0-9]/.test(key)) {
      m.buffer += key;
      return this.flush({ mode: "digits", finishOnKey: "#" }, []);
    }
    if (key === "0" && c.mode === "speech") return this.promptText(m);
    this.promptText(m);
  }

  private async commitText(m: Extract<Mode, { type: "text" }>) {
    const c = this.controlById(m.controlId) as TextControl | undefined;
    if (!c) {
      this.stack.pop();
      return this.reprompt(this.surface.plan());
    }
    const value = m.buffer.trim();
    if (c.mode === "digits" && value) {
      const n = Number(value);
      if ((Number.isFinite(c.min) && n < (c.min as number)) || (Number.isFinite(c.max) && n > (c.max as number))) {
        m.buffer = "";
        this.say(`${n} is out of range.`, undefined, "error");
        return this.promptText(m);
      }
    }
    this.surface.setValue(c.target, c.asArray ? [Number(value)] : value);
    this.stack.pop();
    if (m.inForm) {
      const plan = this.surface.plan();
      this.snapshot(plan);
      this.say(`${c.label}: ${c.mode === "digits" ? value.split("").join(" ") : toSpeech(value)}.`);
      return this.afterInput(m.inForm);
    }
    await this.afterChange();
  }

  /* ------------------------------------------------------------ forms */

  private formNode(id: string): FormControlNode | undefined {
    const n = findNode(this.surface.plan().nodes, id);
    return n?.kind === "form" ? n : undefined;
  }

  /** Back in the form after one field: next field (or previous with step -1). */
  private afterInput(formId: string | undefined, step = 1) {
    const m = this.mode;
    if (formId && m.type === "form" && m.nodeId === formId) {
      m.index = Math.max(0, m.index + step);
      return this.promptForm(m);
    }
    this.reprompt(this.surface.plan());
  }

  private promptForm(m: Extract<Mode, { type: "form" }>): void {
    const f = this.formNode(m.nodeId);
    if (!f) {
      this.stack.pop();
      return this.reprompt(this.surface.plan());
    }
    if (!m.review && m.index >= f.fields.length) m.review = true;
    if (m.review) return this.promptReview(m, f);
    const field = f.fields[m.index];
    this.focus = field.id;
    const num = f.fields.length > 1 ? `Question ${m.index + 1}. ` : "";
    if (field.kind === "toggle") {
      this.stack.push({ type: "toggle", controlId: field.id, inForm: f.id });
      this.menu = [
        { key: "1", label: "Yes", run: () => {} },
        { key: "2", label: "No", run: () => {} },
      ];
      this.say(`${num}${field.label}? Press 1 for yes, 2 for no.${field.on ? " It's yes now." : ""}`, field.id, "prompt");
      return this.flush({ mode: "key" });
    }
    if (field.kind === "choice") {
      if (num) this.say(num.trim());
      this.stack.push({ type: "choice", controlId: field.id, page: 0, inForm: f.id });
      return this.promptChoice(this.mode as Extract<Mode, { type: "choice" }>);
    }
    if (num) this.say(num.trim());
    this.stack.push({ type: "text", controlId: field.id, buffer: "", inForm: f.id });
    return this.promptText(this.mode as Extract<Mode, { type: "text" }>);
  }

  private toggleFieldKey(m: Extract<Mode, { type: "toggle" }>, key: string) {
    const t = this.controlById(m.controlId) as ToggleControl | undefined;
    this.stack.pop();
    if (!t) return this.reprompt(this.surface.plan());
    if (key === "*") return this.afterInput(m.inForm, -1);
    if (key === "#") return this.afterInput(m.inForm);
    if (key === "1" || key === "2") {
      const want = key === "1";
      if (want !== t.on) this.flip(t);
      this.snapshot(this.surface.plan());
      this.say(want ? "Yes." : "No.");
      return this.afterInput(m.inForm);
    }
    this.stack.push(m);
    this.say("Press 1 for yes, 2 for no.", undefined, "error");
    this.flush({ mode: "key" });
  }

  private promptReview(m: Extract<Mode, { type: "form" }>, f: FormControlNode) {
    this.focus = f.id;
    const answers = f.fields
      .map((x) => {
        if (x.kind === "toggle") return `${x.label}: ${x.on ? "yes" : "no"}`;
        if (x.kind === "choice") return x.selected.length ? `${x.label}: ${selectedLabels(x)}` : "";
        return x.value ? `${x.label}: ${x.mode === "digits" ? x.value.split("").join(" ") : toSpeech(x.value)}` : "";
      })
      .filter(Boolean);
    const buttons = f.buttons.length ? f.buttons : [];
    this.menu = buttons.slice(0, 8).map((b, i) => ({ key: MENU_KEYS[i], label: b.label, run: () => this.submit(m, b) }));
    const summary = answers.length ? `Here's what you entered. ${answers.map(sentence).join(" ")}` : "You haven't entered anything yet.";
    const opts = this.menu.map((e) => `Press ${e.key} ${optionPhrase(e.label)}.`).join(" ");
    this.say(`${summary} ${opts} Press star to change your answers.`, f.id, "prompt");
    this.flush({ mode: "key" });
  }

  private async submit(m: Extract<Mode, { type: "form" }>, b: ActionControl) {
    this.stack = this.stack.filter((x) => x !== m);
    await this.runAction(b);
  }

  /* ------------------------------------------------------------ tables */

  private promptTable(m: Extract<Mode, { type: "table" }>, intro: boolean): void {
    const t = findNode(this.surface.plan().nodes, m.nodeId) as TableNode | undefined;
    if (!t) {
      this.stack.pop();
      return this.reprompt(this.surface.plan());
    }
    this.focus = `${t.id}:row${m.row}`;
    this.menu = [];
    if (!t.rows.length) {
      this.say("The table is empty. Press star to go back.");
      return this.flush({ mode: "key" });
    }
    const head = intro ? `${numberToWords(t.rows.length)} ${t.rows.length === 1 ? "row" : "rows"}. 6 for the next row, 4 for the previous, 5 to repeat, star to go back. ` : "";
    this.say(`${head}Row ${m.row + 1}${t.rows.length > 1 ? ` of ${t.rows.length}` : ""}: ${rowText(t, m.row, true)}`, this.focus);
    this.flush({ mode: "key" });
  }

  private tableKey(m: Extract<Mode, { type: "table" }>, key: string) {
    const t = findNode(this.surface.plan().nodes, m.nodeId) as TableNode | undefined;
    const n = t?.rows.length ?? 0;
    if (key === "*") return this.back();
    if (key === "6") {
      if (m.row + 1 >= n) {
        this.say("That was the last row. Press star to go back, or 4 for the previous row.");
        return this.flush({ mode: "key" });
      }
      m.row++;
      return this.promptTable(m, false);
    }
    if (key === "4") {
      if (m.row === 0) {
        this.say("This is the first row.");
        return this.promptTable(m, false);
      }
      m.row--;
      return this.promptTable(m, false);
    }
    if (key === "5") return this.promptTable(m, false);
    this.say("6 for the next row, 4 for the previous, 5 to repeat, star to go back.", undefined, "prompt");
    this.flush({ mode: "key" });
  }
}

/* ---------------------------------------------------------------- helpers */

function keyName(k: string) {
  return k === "*" ? "star" : k === "#" ? "hash" : k;
}

function rowText(t: TableNode, r: number, withHeaders = true): string {
  const row = t.rows[r] ?? [];
  return sentence(
    row
      .map((cell, i) => (cell ? (withHeaders && t.columns[i] ? `${t.columns[i]}: ${cell}` : cell) : ""))
      .filter(Boolean)
      .join(", "),
  );
}

function selectedLabels(c: ChoiceControl): string {
  return spokenList(c.selected.map((v) => c.options.find((o) => o.value === v)?.label ?? v));
}

function idsOf(nodes: PlanNode[], out = new Set<string>()): Set<string> {
  for (const n of nodes) {
    out.add(n.id);
    if (n.kind === "form") for (const f of n.fields) out.add(f.id);
    if (n.kind === "branch") for (const o of n.options) idsOf(o.plan.nodes, out);
  }
  return out;
}

export function findNode(nodes: PlanNode[], id: string): PlanNode | undefined {
  for (const n of nodes) {
    if (n.id === id) return n;
    if (n.kind === "form") {
      const f = n.fields.find((x) => x.id === id);
      if (f) return f;
    }
    if (n.kind === "branch") {
      for (const o of n.options) {
        const hit = findNode(o.plan.nodes, id);
        if (hit) return hit;
      }
    }
  }
  return undefined;
}
