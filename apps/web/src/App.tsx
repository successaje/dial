import { useEffect, useState } from "react";
import { ThemeProvider, createTheme } from "@openuidev/react-ui";
import { X } from "lucide-react";
import { TopBar } from "./components/TopBar";
import { AskBar, Thread } from "./components/Thread";
import { CallPanel } from "./components/CallPanel";
import { Coverage } from "./components/Coverage";
import { connect, useDial } from "./lib/store";

const GEIST = '"Geist Variable", ui-sans-serif, system-ui, sans-serif';
const dialTheme = createTheme({
  interactiveAccentDefault: "#0c0a09",
  interactiveAccentHover: "#292524",
  interactiveAccentPressed: "#0c0a09",
  interactiveAccentDisabled: "rgb(12 10 9 / 0.35)",
  textBrand: "#0c0a09",
  borderAccent: "rgb(12 10 9 / 0.08)",
  borderAccentEmphasis: "rgb(12 10 9 / 0.3)",
  fontBody: GEIST,
  fontHeading: GEIST,
  fontLabel: GEIST,
  fontNumbers: GEIST,
  fontCode: '"Geist Mono Variable", ui-monospace, monospace',
});

function Intro() {
  const [shown, setShown] = useState(() => localStorage.getItem("dial:intro") !== "seen");
  if (!shown) return null;
  return (
    <div className="mx-auto mt-6 w-full max-w-[760px] px-5 sm:px-8">
      <div className="relative flex animate-rise items-start gap-4 rounded-2xl border border-line bg-surface/70 p-4 pr-10 text-[13.5px] leading-relaxed text-ink-2">
        <div>
          <p className="font-medium text-ink">One OpenUI answer you can see, hear and press.</p>
          <p className="mt-0.5">
            This card is a normal OpenUI render. The same program is also a live phone call: press <kbd className="rounded border border-line bg-paper px-1 font-mono text-[12px]">1</kbd> on the phone and the checkbox here flips. Click here and the caller hears it.
          </p>
        </div>
        <button
          onClick={() => {
            localStorage.setItem("dial:intro", "seen");
            setShown(false);
          }}
          className="absolute right-3 top-3 grid size-7 place-items-center rounded-lg text-ink-4 transition hover:bg-ink/[0.05] hover:text-ink"
          aria-label="Dismiss"
        >
          <X className="size-4" />
        </button>
      </div>
    </div>
  );
}

export default function App() {
  const [view, setView] = useState<"live" | "coverage">(() => (location.hash === "#coverage" ? "coverage" : "live"));
  const error = useDial((s) => s.error);
  useEffect(() => connect(), []);
  useEffect(() => {
    history.replaceState(null, "", view === "coverage" ? "#coverage" : location.pathname + location.search);
  }, [view]);

  return (
    <ThemeProvider mode="light" lightTheme={dialTheme}>
      <div className="flex h-full flex-col">
        <TopBar view={view} setView={setView} />
        {view === "coverage" ? (
          <main className="min-h-0 flex-1">
            <Coverage />
          </main>
        ) : (
          <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_400px] xl:grid-cols-[minmax(0,1fr)_440px]">
            <main className="grain relative min-h-0 overflow-hidden" aria-label="The screen">
              <div className="scroll-thin h-full overflow-y-auto">
                <Intro />
                <Thread />
              </div>
              <AskBar />
            </main>
            <div className="min-h-[560px] lg:min-h-0">
              <CallPanel />
            </div>
          </div>
        )}
        {error && (
          <div role="alert" className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 animate-rise rounded-xl bg-night px-4 py-2.5 text-[13px] text-night-ink shadow-xl">
            {error}
          </div>
        )}
      </div>
    </ThemeProvider>
  );
}
