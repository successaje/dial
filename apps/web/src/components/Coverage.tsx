import { COVERAGE, type CoverageStatus } from "@dial/voice";

const STATUS: Record<CoverageStatus, { label: string; cls: string }> = {
  full: { label: "Voice", cls: "bg-emerald-50 text-emerald-800 ring-emerald-200" },
  partial: { label: "Partial", cls: "bg-amber-50 text-amber-800 ring-amber-200" },
  "screen-only": { label: "Described", cls: "bg-stone-100 text-stone-700 ring-stone-200" },
};

const GRAMMAR: Array<[string, string]> = [
  ["1 – 8", "Choose an option"],
  ["0", "Repeat, or help"],
  ["*", "Back"],
  ["#", "Confirm or done"],
  ["9", "Ask the assistant (speech)"],
  ["Any key", "Interrupts speech"],
];

const STREAMING = [
  "A statement is spoken only once it and everything it references have fully streamed in. Half a number or string is never spoken.",
  "Menus are announced once, after the whole program has arrived. Until then the caller hears a soft thinking tone.",
  "While a Query() loads, its default values are not read out. Speech waits for the real data.",
  "Clicks and keypresses never call the model: @Set, @Reset and @Run re-render the same program with new state.",
];

export function Coverage() {
  const groups = [...new Set(COVERAGE.map((r) => r.group))];
  return (
    <div className="scroll-thin h-full overflow-y-auto">
      <div className="mx-auto max-w-[980px] px-6 pb-24 pt-10">
        <p className="text-[12px] font-medium uppercase tracking-[0.12em] text-ink-3">@dial/voice</p>
        <h1 className="mt-2 text-[34px] font-semibold leading-tight tracking-[-0.03em]">Every OpenUI component, heard.</h1>
        <p className="mt-3 max-w-[640px] text-[15.5px] leading-relaxed text-ink-2">
          Dial walks the evaluated OpenUI tree, the same one a screen renderer draws, into an audio plan. Here is how each component in the standard library sounds on a call. Unknown components are never silent.
        </p>

        <div className="mt-10 grid gap-4 md:grid-cols-2">
          <section className="rounded-2xl border border-line bg-surface p-5">
            <h2 className="text-[14px] font-semibold">Keypad grammar</h2>
            <p className="mt-1 text-[13px] text-ink-3">Announced once at the start of every call. The same everywhere.</p>
            <dl className="mt-4 divide-y divide-line">
              {GRAMMAR.map(([k, v]) => (
                <div key={k} className="flex items-center justify-between py-2.5">
                  <dt>
                    <kbd className="rounded-md border border-line bg-paper px-2 py-0.5 font-mono text-[12.5px]">{k}</kbd>
                  </dt>
                  <dd className="text-[13.5px] text-ink-2">{v}</dd>
                </div>
              ))}
            </dl>
          </section>
          <section className="rounded-2xl border border-line bg-surface p-5">
            <h2 className="text-[14px] font-semibold">Streaming rules</h2>
            <p className="mt-1 text-[13px] text-ink-3">The call starts talking before the model finishes.</p>
            <ul className="mt-4 space-y-3">
              {STREAMING.map((s) => (
                <li key={s} className="flex gap-2.5 text-[13.5px] leading-relaxed text-ink-2">
                  <span className="mt-2 size-1.5 shrink-0 rounded-full bg-live-deep" />
                  {s}
                </li>
              ))}
            </ul>
          </section>
        </div>

        {groups.map((g) => (
          <section key={g} className="mt-10">
            <h2 className="mb-3 text-[13px] font-semibold uppercase tracking-[0.08em] text-ink-3">{g}</h2>
            <div className="overflow-hidden rounded-2xl border border-line bg-surface">
              <table className="w-full text-left text-[13.5px]">
                <thead className="sr-only">
                  <tr>
                    <th>Component</th>
                    <th>Voice strategy</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {COVERAGE.filter((r) => r.group === g).map((r) => (
                    <tr key={r.component} className="align-top">
                      <td className="w-[32%] px-5 py-3.5 font-mono text-[12.5px] text-ink">{r.component}</td>
                      <td className="px-2 py-3.5 leading-relaxed text-ink-2">{r.strategy}</td>
                      <td className="w-28 px-5 py-3.5 text-right">
                        <span className={`inline-flex rounded-full px-2 py-0.5 text-[11.5px] font-medium ring-1 ${STATUS[r.status].cls}`}>{STATUS[r.status].label}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
