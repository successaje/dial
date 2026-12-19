/**
 * The audio plan: what a rendered OpenUI program becomes when it has no screen.
 *
 * A plan is built from the *evaluated* element tree (the same tree a screen
 * renderer draws), so `$state`, queries and conditionals are already applied.
 * It never contains text the program did not contain.
 */

/** Where a control's value lives: a `$variable` binding or a form field. */
export type FieldTarget =
  | { kind: "binding"; name: string }
  | { kind: "field"; formName?: string; componentType: string; name: string };

export interface ActionStepLike {
  type: string;
  target?: string;
  [key: string]: unknown;
}

export interface ActionPlanLike {
  steps: ActionStepLike[];
}

interface Base {
  /** Stable across re-renders: the parser's componentId, plus an item suffix for group items. */
  id: string;
  /** The OpenUI component this came from, e.g. "TextContent". */
  source: string;
}

/** Spoken content. */
export interface SayNode extends Base {
  kind: "say";
  text: string;
  /** Headings are spoken a touch differently and are used to title menus. */
  role?: "heading" | "body" | "status";
}

export interface ChartNode extends Base {
  kind: "chart";
  title?: string;
  /** One sentence: highest, lowest, trend. */
  summary: string;
  /** Values for the tone sweep (first series), in label order. */
  values: number[];
  labels: string[];
}

export interface TableNode extends Base {
  kind: "table";
  title?: string;
  columns: string[];
  rows: string[][];
}

export interface ActionControl extends Base {
  kind: "action";
  label: string;
  /** The button's evaluated action plan; undefined = send label to the assistant. */
  action?: ActionPlanLike;
  formName?: string;
  variant?: string;
}

export interface ToggleControl extends Base {
  kind: "toggle";
  label: string;
  on: boolean;
  target: FieldTarget;
  /** For grouped toggles (CheckBoxGroup / SwitchGroup) the item key inside the group value. */
  itemKey?: string;
  /** Spoken only (no menu option) when a button already drives the same state. */
  readOnly?: boolean;
}

export interface ChoiceOption {
  value: string;
  label: string;
}

export interface ChoiceControl extends Base {
  kind: "choice";
  label: string;
  options: ChoiceOption[];
  selected: string[];
  multiple: boolean;
  target: FieldTarget;
  readOnly?: boolean;
}

export interface TextControl extends Base {
  kind: "text";
  label: string;
  /** digits = keypad entry ending in #; speech = speech-to-text then read back. */
  mode: "digits" | "speech";
  value: string;
  target: FieldTarget;
  min?: number;
  max?: number;
  /** Slider values are stored as `[n]`. */
  asArray?: boolean;
}

export interface FormControlNode extends Base {
  kind: "form";
  name: string;
  label: string;
  fields: Array<ToggleControl | ChoiceControl | TextControl>;
  buttons: ActionControl[];
}

export interface BranchNode extends Base {
  kind: "branch";
  label: string;
  /** Tabs / accordion sections: each opens its own sub-plan. */
  options: Array<{ id: string; label: string; plan: AudioPlan }>;
}

export type Control = ActionControl | ToggleControl | ChoiceControl | TextControl | FormControlNode;
export type PlanNode = SayNode | ChartNode | TableNode | Control | BranchNode;

export interface AudioPlan {
  nodes: PlanNode[];
  /** True while the program is still streaming. */
  streaming: boolean;
  /** Component types seen that have no voice strategy (spoken as a fallback). */
  unsupported: string[];
  /** Identifies the message this plan renders. A new key means a new answer. */
  key?: string;
}

/* ---------------------------------------------------------------- output */

export type Segment =
  | { type: "say"; text: string; nodeId?: string; tone?: "normal" | "prompt" | "update" | "error" }
  | { type: "tone"; values: number[]; durationMs: number; nodeId?: string }
  | { type: "earcon"; name: "thinking" | "ok" | "back" | "error" | "update" }
  | { type: "pause"; ms: number };

export type Listen =
  | { mode: "key" }
  | { mode: "digits"; finishOnKey: "#"; maxDigits?: number }
  | { mode: "speech"; prompt?: string }
  | { mode: "none" };

/** One chunk of call output: say these segments, then listen like this. */
export interface VoiceTurn {
  segments: Segment[];
  listen: Listen;
  /** Plan node id currently in focus, for the web "on the call" highlight. */
  focus?: string;
  /** Current mode, for UIs and logs. */
  mode: string;
  /** The current menu, key → label, so UIs can show it. */
  menu?: Array<{ key: string; label: string }>;
}

/** Everything a voice session needs from the outside world. */
export interface VoiceSurface {
  /** The current plan for the focused message. Recomputed on every call. */
  plan(): AudioPlan;
  /** Run a button's action (no model call unless it reaches @ToAssistant). */
  runAction(control: ActionControl): Promise<void>;
  /** Write a value to where the control keeps it. */
  setValue(target: FieldTarget, value: unknown): void;
  /** Read the raw value at a target. */
  getValue(target: FieldTarget): unknown;
  /** Voice version of @ToAssistant: a follow-up turn to the model. */
  ask(text: string): Promise<void>;
  /** While streaming: true once a node's text can no longer change (all its references are defined). */
  settled?(nodeId: string): boolean;
}

export interface VoiceOptions {
  /** Spoken once at the start, before the content. */
  greeting?: string;
  /** Who a change from the web counts as: "The clinic". */
  remoteName?: string;
  /** Speak the keypad grammar on the first turn. Default true. */
  announceGrammar?: boolean;
  /** Whether key 9 (talk to the assistant) is available. Default true. */
  assistant?: boolean;
  /** Max options per menu page before paging. Default 8. */
  pageSize?: number;
}
