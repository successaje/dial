import { useEffect, useRef, useState } from "react";
import { ChevronDown, Grid3x3 } from "lucide-react";

const GitHubMark = ({ className = "" }: { className?: string }) => (
  <svg viewBox="0 0 16 16" className={className} fill="currentColor" aria-hidden>
    <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
  </svg>
);
import { useDial } from "../lib/store";

export function Logo({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect width="32" height="32" rx="9" fill="currentColor" />
      <g fill="var(--color-paper)">
        {[10, 16, 22].flatMap((y) => [10, 16, 22].map((x) => (x === 22 && y === 16 ? null : <circle key={`${x}${y}`} cx={x} cy={y} r="2.2" />)))}
      </g>
      <circle cx="22" cy="16" r="2.6" fill="var(--color-live)" />
    </svg>
  );
}

function Status({ on, label, title }: { on: boolean; label: string; title: string }) {
  return (
    <span title={title} className="hidden items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-[11.5px] text-ink-2 md:inline-flex">
      <span className={`size-1.5 rounded-full ${on ? "bg-live-deep" : "bg-ink-4/60"}`} />
      {label}
    </span>
  );
}

export function TopBar({ view, setView }: { view: "live" | "coverage"; setView: (v: "live" | "coverage") => void }) {
  const session = useDial((s) => s.session);
  const scenarios = useDial((s) => s.scenarios);
  const status = useDial((s) => s.status);
  const send = useDial((s) => s.send);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, []);

  return (
    <header className="relative z-30 flex h-14 shrink-0 items-center gap-3 border-b border-line bg-paper/80 px-4 backdrop-blur sm:px-5">
      <a href="/" className="flex items-center gap-2.5" aria-label="Dial home">
        <Logo className="size-7 text-ink" />
        <span className="text-[15px] font-semibold tracking-[-0.02em]">Dial</span>
      </a>
      <span className="mx-1 hidden h-5 w-px bg-line sm:block" />
      <div ref={ref} className="relative">
        <button
          onClick={() => setOpen((o) => !o)}
          className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left transition hover:bg-ink/[0.04]"
          aria-haspopup="listbox"
          aria-expanded={open}
        >
          <span className="text-[13.5px] font-medium">{session?.scenario.title ?? "Loading"}</span>
          <span className="hidden text-[13px] text-ink-3 sm:inline">{session?.scenario.subtitle}</span>
          <ChevronDown className="size-3.5 text-ink-3" />
        </button>
        {open && (
          <ul role="listbox" className="absolute left-0 top-full z-30 mt-1.5 w-72 animate-rise overflow-hidden rounded-xl border border-line bg-surface p-1 shadow-[0_16px_40px_-12px_rgb(12_10_9/0.25)]">
            {scenarios.map((s) => (
              <li key={s.id}>
                <button
                  role="option"
                  aria-selected={s.id === session?.scenario.id}
                  onClick={() => {
                    send({ type: "scenario", id: s.id });
                    setOpen(false);
                  }}
                  className={`flex w-full flex-col rounded-lg px-3 py-2 text-left transition hover:bg-ink/[0.04] ${s.id === session?.scenario.id ? "bg-ink/[0.04]" : ""}`}
                >
                  <span className="text-[13.5px] font-medium">{s.title}</span>
                  <span className="text-[12px] text-ink-3">{s.subtitle} · you are the {s.role.toLowerCase()}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="ml-auto flex items-center gap-2">
        <Status on={status === "open"} label={status === "open" ? "Synced" : status === "connecting" ? "Connecting" : "Offline"} title="Live connection to the session server" />
        <Status on={!!session?.model.configured} label="Model" title={session?.model.name ?? "No model key: key 9 and @ToAssistant are off"} />
        <Status on={!!session?.monid.configured} label="Monid" title={session?.monid.configured ? "Paid live data through Monid" : "Monid not configured: free data sources"} />
        <nav className="ml-1 flex rounded-lg border border-line bg-surface p-0.5 text-[12.5px]">
          {(["live", "coverage"] as const).map((v) => (
            <button key={v} onClick={() => setView(v)} className={`rounded-md px-2.5 py-1 transition ${view === v ? "bg-ink text-paper" : "text-ink-2 hover:text-ink"}`}>
              {v === "live" ? "Live" : (
                <span className="flex items-center gap-1">
                  <Grid3x3 className="size-3.5" /> Coverage
                </span>
              )}
            </button>
          ))}
        </nav>
        <a href="https://github.com/successaje/dial" target="_blank" rel="noreferrer" className="grid size-8 place-items-center rounded-lg text-ink-3 transition hover:bg-ink/[0.04] hover:text-ink" aria-label="Source on GitHub">
          <GitHubMark className="size-4" />
        </a>
      </div>
    </header>
  );
}
