/**
 * The only place Dial calls a model. Keypresses and clicks never get here;
 * only key 9 (speech) and @ToAssistant do.
 *
 * The system prompt is OpenUI's own, generated from the component library,
 * plus Dial's voice rules and the scenario's facts.
 */
import OpenAI from "openai";
import { openuiLibrary, openuiPromptOptions } from "@openuidev/react-ui/genui-lib";
import { VOICE_PROMPT_RULES } from "@dial/voice";
import { env, hasModel } from "./env.js";
import type { Scenario } from "./scenarios.js";
import { toolSpecs } from "./tools.js";

let client: OpenAI | undefined;
const getClient = () => (client ??= new OpenAI({ apiKey: env.model.apiKey, baseURL: env.model.baseURL }));

const prompts = new Map<string, string>();

export function systemPrompt(s: Scenario): string {
  const hit = prompts.get(s.id);
  if (hit) return hit;
  const tools = toolSpecs(s.tools);
  const prompt = openuiLibrary.prompt({
    ...openuiPromptOptions,
    preamble: `${s.facts}\n\nAnswer as the ${s.title} line. The person may be on a feature phone, hearing this answer, or at a screen.`,
    additionalRules: [...(openuiPromptOptions.additionalRules ?? []), ...VOICE_PROMPT_RULES],
    tools,
    toolCalls: tools.length > 0,
    bindings: true,
  });
  prompts.set(s.id, prompt);
  return prompt;
}

export interface Turn {
  role: "user" | "assistant";
  content: string;
}

/** Strip a code fence if the model wrapped its program in one. */
export function cleanProgram(text: string): string {
  return text.replace(/^\s*```[a-z-]*\s*\n?/i, "").replace(/\n?```\s*$/i, "");
}

export async function* streamAnswer(s: Scenario, history: Turn[], signal?: AbortSignal): AsyncGenerator<string> {
  if (!hasModel()) throw new Error("No model configured. Set THESYS_API_KEY (or DIAL_MODEL_API_KEY / OPENAI_API_KEY) in .env.");
  const stream = await getClient().chat.completions.create(
    {
      model: env.model.model,
      stream: true,
      messages: [{ role: "system", content: systemPrompt(s) }, ...history],
    },
    { signal },
  );
  for await (const chunk of stream) {
    const delta = chunk.choices[0]?.delta?.content;
    if (delta) yield delta;
  }
}
