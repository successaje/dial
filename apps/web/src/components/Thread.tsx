import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Renderer } from "@openuidev/react-lang";
import { openuiLibrary } from "@openuidev/react-ui/genui-lib";
import { ArrowUp, Coins, Phone, Sparkles, Monitor } from "lucide-react";
import type { MessageView, ToolCost } from "@dial/server/protocol";
import { apiBase, stable, useDial } from "../lib/store";

function toolProvider(sessionId: string, messageId: string) {
  const call = (name: string) => async (args: Record<string, unknown>) => {
    const res = await fetch(`${apiBase()}/api/sessions/${sessionId}/tools/${name}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ args, messageId }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error ?? "Tool failed");
    return json.data;
  };
  return { pharmacy_stock: call("pharmacy_stock"), weather_forecast: call("weather_forecast"), web_search: call("web_search") };
}

const fmtUsd = (n: number) => (n === 0 ? "$0" : n < 0.01 ? `$${n.toFixed(4).replace(/0+$/, "")}` : `$${n.toFixed(3)}`);

function CostBadge({ costs }: { costs: ToolCost[] }) {
  if (!costs.length) return null;
  const paid = costs.filter((c) => c.source === "monid");
  const usd = paid.reduce((a, c) => a + c.usd, 0);
  const sources = [...new Set(costs.map((c) => (c.source === "monid" ? `Monid · ${c.provider ?? ""}` : c.source)))];
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-[11.5px] text-ink-2"
      title={costs.map((c) => `${c.tool} via ${c.source}${c.endpoint ? ` ${c.endpoint}` : ""}: ${fmtUsd(c.usd)} in ${c.ms}ms`).join("\n")}
    >
      <Coins className="size-3.5 text-ink-3" strokeWidth={1.8} />
      {paid.length ? (
        <>
          This answer cost <span className="font-medium tabular-nums text-ink">{fmtUsd(usd)}</span>
        </>
      ) : (
        <>Live data</>
      )}
      <span className="text-ink-4">·</span>
      <span className="text-ink-3">{sources.join(", ")}</span>
    </span>
  );
}

const AssistantMessage = memo(function AssistantMessage({ m, sessionId, index }: { m: MessageView; sessionId: string; index: number }) {
  const send = useDial((s) => s.send);
  const setLocalState = useDial((s) => s.setLocalState);
  const rev = useDial((s) => s.remoteRev[m.id] ?? 0);
  const flash = useDial((s) => s.flashes.findLast((f) => f.messageId === m.id));
  const allCosts = useDial((s) => s.costs);
  const costs = useMemo(() => allCosts.filter((c) => c.messageId === m.id), [allCosts, m.id]);
  const focus = useDial((s) => Object.values(s.calls).find((c) => !c.endedAt)?.focus);
  const sent = useRef(stable(m.state));
  const latest = useRef(m);
  latest.current = m;
  const tools = useMemo(() => toolProvider(sessionId, m.id), [sessionId, m.id]);
  // Re-hydrate only when state comes from elsewhere (a keypress), never from our own clicks.
  const initial = useMemo(() => {
    sent.current = stable(latest.current.state);
    return latest.current.state;
  }, [rev]);

  return (
    <article className="relative animate-rise rounded-2xl border border-line bg-surface shadow-[0_1px_2px_rgb(12_10_9/0.04)]" style={{ animationDelay: `${Math.min(index, 4) * 30}ms` }}>
      {flash && <div key={`ring-${flash.id}`} className="pointer-events-none absolute inset-0 animate-flash rounded-2xl" aria-hidden />}
      {flash && (
        <div key={flash.id} className="pointer-events-none absolute -top-3 right-4 z-10 flex animate-rise items-center gap-1.5 rounded-full bg-night px-2.5 py-1 text-[11.5px] font-medium text-night-ink shadow-lg">
          <span className="relative flex size-1.5">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-live opacity-75" />
            <span className="relative inline-flex size-1.5 rounded-full bg-live" />
          </span>
          {flash.key ? (
            <>
              Caller pressed <kbd className="rounded bg-night-3 px-1.5 font-mono text-[11px] text-live">{flash.key}</kbd>
            </>
          ) : (
            flash.text
          )}
        </div>
      )}
      <div className="oui-frame p-5 sm:p-6" data-focus={focus ?? ""}>
        <Renderer
          key={`${m.id}:${rev}`}
          response={m.text || null}
          library={openuiLibrary}
          isStreaming={m.streaming}
          initialState={initial}
          toolProvider={tools}
          onStateUpdate={(state) => {
            const s = stable(state);
            if (s === sent.current) return;
            sent.current = s;
            setLocalState(m.id, state);
            send({ type: "state", messageId: m.id, state, baseVersion: latest.current.version });
          }}
          onAction={(e) => {
            if (e.type === "open_url" && typeof e.params?.url === "string") window.open(e.params.url, "_blank", "noopener");
            else if (e.type === "continue_conversation") send({ type: "action", messageId: m.id, action: e as never });
          }}
        />
        {m.streaming && !m.text && <Thinking />}
      </div>
      {(costs.length > 0 || m.error) && (
        <footer className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-3 sm:px-6">
          <CostBadge costs={costs} />
          {m.error && <span className="text-[12px] text-red-700">{m.error}</span>}
        </footer>
      )}
    </article>
  );
});

function Thinking() {
  return (
    <div className="flex items-center gap-2 py-2 text-[13px] text-ink-3">
      <span className="flex gap-1">
        {[0, 1, 2].map((i) => (
          <span key={i} className="size-1.5 animate-pulse rounded-full bg-ink-4" style={{ animationDelay: `${i * 160}ms` }} />
        ))}
      </span>
      Writing the answer…
    </div>
  );
}

function UserMessage({ m }: { m: MessageView }) {
  const fromCall = m.by === "caller";
  return (
    <div className="flex animate-rise justify-end">
      <div className="max-w-[80%]">
        <div className={`mb-1 flex items-center justify-end gap-1.5 text-[11.5px] ${fromCall ? "text-live-deep" : "text-ink-3"}`}>
          {fromCall ? <Phone className="size-3" strokeWidth={2} /> : <Monitor className="size-3" strokeWidth={2} />}
          {fromCall ? "Caller asked" : "Asked from the screen"}
        </div>
        <div className={`rounded-2xl rounded-tr-md px-4 py-2.5 text-[14.5px] leading-relaxed ${fromCall ? "bg-night text-night-ink" : "bg-ink/[0.05] text-ink"}`}>{m.text}</div>
      </div>
    </div>
  );
}

export function Thread() {
  const session = useDial((s) => s.session);
  const messages = useDial((s) => s.messages);
  const end = useRef<HTMLDivElement>(null);
  const count = messages.length;
  useEffect(() => {
    if (count > 1) end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [count]);
  if (!session) return <Skeleton />;
  return (
    <div className="mx-auto flex w-full max-w-[760px] flex-col gap-5 px-5 pb-40 pt-6 sm:px-8">
      {messages.map((m, i) => (m.role === "user" ? <UserMessage key={m.id} m={m} /> : <AssistantMessage key={m.id} m={m} sessionId={session.id} index={i} />))}
      <div ref={end} />
    </div>
  );
}

function Skeleton() {
  return (
    <div className="mx-auto w-full max-w-[760px] px-8 pt-6">
      <div className="h-80 animate-pulse rounded-2xl border border-line bg-surface" />
    </div>
  );
}

export function AskBar() {
  const send = useDial((s) => s.send);
  const session = useDial((s) => s.session);
  const busy = useDial((s) => s.messages.at(-1)?.streaming);
  const [text, setText] = useState("");
  const submit = () => {
    if (!text.trim() || busy) return;
    send({ type: "ask", text: text.trim() });
    setText("");
  };
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-paper via-paper/95 to-transparent pb-5 pt-12">
      <div className="pointer-events-auto mx-auto w-full max-w-[760px] px-5 sm:px-8">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          className="group flex items-center gap-2 rounded-2xl border border-line-strong bg-surface p-1.5 pl-4 shadow-[0_8px_30px_-12px_rgb(12_10_9/0.18)] transition focus-within:border-ink-3"
        >
          <Sparkles className="size-4 shrink-0 text-ink-4" strokeWidth={1.8} />
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            data-keypad-ignore
            placeholder={session?.model.configured ? `Ask as ${session.scenario.role.toLowerCase()}… the answer goes to the screen and the call` : "Ask a follow-up (needs a model key on the server)"}
            className="min-w-0 flex-1 bg-transparent py-2 text-[14.5px] outline-none placeholder:text-ink-4"
          />
          <button
            type="submit"
            disabled={!text.trim() || busy}
            aria-label="Send"
            className="grid size-9 place-items-center rounded-xl bg-ink text-paper transition enabled:hover:bg-ink-2 disabled:opacity-25"
          >
            <ArrowUp className="size-4" strokeWidth={2.2} />
          </button>
        </form>
      </div>
    </div>
  );
}
