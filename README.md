# Dial

**One OpenUI answer you can see, hear and press.** The same OpenUI Lang program renders on a web screen and over a real phone call, with one live `$state` between them. Press 1 on a flip phone and the checkbox ticks on the screen. Tick it on the screen and the caller hears "The clinic made a change."

[![Watch the Dial demo (83 s)](docs/demo/thumbnail.jpg)](https://youtu.be/yhhWmVX3iAE)

**▶ [Try it live at dial-demo.fly.dev](https://dial-demo.fly.dev)** · **[Watch the 83-second demo](https://youtu.be/yhhWmVX3iAE)**

On the live demo, press **Real call through Twilio** (allow the microphone) for a real phone call from your browser, or **Hear this answer** for the in-browser version. Press 1 on the keypad and watch the checkbox tick. The video is made with Remotion from real Dial footage; its source is in [`apps/video`](apps/video).

> Built on [OpenUI](https://github.com/thesysdev/openui) (`@openuidev/lang-core`, `@openuidev/react-lang`, `@openuidev/react-ui`) for the Burn The Chat buildathon, Wildcard track. Live data comes from [Monid](https://monid.ai).

## Why it matters

- **Feature phones.** Around 2 billion people still don't have a smartphone. In Nigeria a phone call reaches everyone; an app reaches some.
- **Phone menus.** IVRs are fixed trees that everyone hates. With Dial the menu *is* the answer: generated for this caller, and in sync with the person at the screen.
- **Accessibility.** The audio render is a real accessibility renderer. A blind user gets structure, menus and charts as sound, not a screen reader reading a messy page.
- **One program, two channels.** A clinic, pharmacy, bank, NGO or farm co-op writes one OpenUI program and gets both the web app and the phone line.

## How it works

```
             model (OpenUI Lang, streamed)   Query() tools ── Monid / local data
                          │                        │
                          ▼                        ▼
                 ┌──────────────── session server ────────────────┐
                 │  one OpenUI runtime per answer, one shared $state │
                 └───────┬──────────────────────────────┬──────────┘
      keypress / speech  │ state diff        state diff │  clicks
                         ▼                              ▼
   Twilio / Africa's Talking ◄── @dial/voice      Web (OpenUI React renderer)
   (TwiML <Gather>, mid-call     audio plan,      + "On the call" panel,
    pushes via call update)      keypad menus     browser softphone
```

- [`packages/voice`](packages/voice) (`@dial/voice`) is the renderer. It parses with `@openuidev/lang-core`, compiles each element tree into an **audio plan** (things to say, menus, inputs, charts), and runs a `VoiceSession` that turns keypresses and speech into OpenUI actions (`@Set`, `@Reset`, `@Run`, `@ToAssistant`) against the same runtime the screen uses. No React and no telephony in it.
- [`packages/adapter-twilio`](packages/adapter-twilio) and [`packages/adapter-africastalking`](packages/adapter-africastalking) turn voice turns into TwiML / AT XML. Both sit behind one `TelephonyAdapter` interface.
- [`apps/server`](apps/server) holds sessions: messages, shared state, connected screens and calls. It streams answers from the model and runs `Query()` tools.
- [`apps/web`](apps/web) renders the same message with OpenUI's React renderer, beside a dark "On the call" panel. The panel has a live transcript, the current menu and a keypad that works as a browser softphone.

## Run it

Requires Node 20+ and pnpm.

```bash
pnpm install
```

```bash
pnpm dev
```

Open http://localhost:5173. That's the whole no-phone path: press **Hear this answer** in the dark "On the call" panel. Your laptop keyboard is the keypad (`1`–`9`, `0`, `*` = Backspace/Esc, `#` = Enter), the browser speaks, and the screen and the call stay in sync. No keys needed. With no model key Dial answers from the built-in scenario programs, and weather comes from Open-Meteo.

Single deploy, with the server also serving the built web app on one port:

```bash
pnpm build && pnpm start
```

The live demo runs on [Fly.io](https://fly.io) from the [`Dockerfile`](Dockerfile) and [`fly.toml`](fly.toml): one always-on machine, with keys loaded from `.env` as Fly secrets.

```bash
grep -vE '^(PORT|PUBLIC_URL|WEB_ORIGIN|TWILIO_VALIDATE)=' .env | fly secrets import --stage
```

```bash
fly deploy
```

Then set your Twilio number's and TwiML App's Voice URL to `https://<app>.fly.dev/twilio/voice`.

### Environment

Copy [`.env.example`](.env.example) to `.env`. Every variable is optional. **Never commit `.env`.**

| Variable | What it does |
| --- | --- |
| `THESYS_API_KEY` / `NEBIUS_API_KEY` / `OPENAI_API_KEY` | Model for free-form questions (key `9` on a call, or the ask bar). Or set `DIAL_MODEL_BASE_URL`, `DIAL_MODEL_API_KEY` and `DIAL_MODEL` for any OpenAI-compatible endpoint. |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` | Real phone calls. |
| `TWILIO_FROM` | Your Twilio number, for outbound "call me" calls. |
| `TWILIO_API_KEY`, `TWILIO_API_SECRET`, `TWILIO_TWIML_APP_SID` | The browser softphone: real Twilio calls from the web page. |
| `PUBLIC_URL` | Public https URL of the server (for example `cloudflared tunnel --url http://localhost:8787`). Twilio posts webhooks here. |
| `AT_NUMBER`, `AT_VOICE` | Africa's Talking voice, as a second adapter. |
| `MONID_API_KEY`, `MONID_MAX_COST` | Live data for `Query()` tools through Monid, capped per run (default $0.02). |

### A real phone call (Twilio)

1. Run `pnpm dev` and a tunnel to port 8787, then set `PUBLIC_URL` to the tunnel's address.
2. In the Twilio console, set your number's **A call comes in** webhook to `POST {PUBLIC_URL}/twilio/voice` and the status callback to `{PUBLIC_URL}/twilio/status`.
3. Call the number. The call joins the screen you have open, and the panel shows it live. To have Dial call you instead, type your number under **Call my phone** in the panel (needs `TWILIO_FROM`).

### A real Twilio call from the browser (softphone)

With an API key and a TwiML App, the panel shows **Real call through Twilio**. It uses Twilio's Voice SDK to connect your laptop's mic and speaker to the same `/twilio/voice` webhook a phone call uses. The keypad sends real DTMF tones, and key 9 uses Twilio's speech recognition. This works on a Twilio trial account even where caller verification is blocked (for example, Nigerian numbers), so it's the easiest way to try a real call.

1. In the Twilio console, create an API key (Account → API keys & tokens) and a TwiML App (Voice → TwiML Apps) whose Voice URL is `POST {PUBLIC_URL}/twilio/voice`.
2. Set `TWILIO_API_KEY`, `TWILIO_API_SECRET` and `TWILIO_TWIML_APP_SID`, restart, and press **Real call through Twilio**. Allow the microphone when the browser asks.

Africa's Talking: point the voice callback at `{PUBLIC_URL}/africastalking/voice`. AT has no speech-to-text and no mid-call push, so speech questions are recorded and screen changes are heard on the caller's next keypress.

## Keypad grammar

The same everywhere, and announced once at the start of each call.

| Key | Does |
| --- | --- |
| `1`–`7` | Choose an option. With more than eight, `8` is "more". |
| `0` | Repeat, or help |
| `*` | Back |
| `#` | Confirm or done (ends a number entry) |
| `9` | Ask the assistant: speak a question, and the answer replaces the screen and the call together |
| any key | Interrupts speech (barge-in) |

## Streaming rules

- A statement is spoken only once it and everything it references have fully streamed in. Half a number or half a string is never spoken. (lang-core marks every element `partial` during a stream, so Dial checks whether each statement has settled instead.)
- Menus are announced once, after the whole program has arrived. Until then the caller hears a soft thinking tone.
- While a `Query()` loads, its default values are not read out. Speech waits for the real data.
- Clicks and keypresses never call the model: `@Set`, `@Reset` and `@Run` re-render the same program with new state.
- Numbers are never invented by the voice layer. It speaks what the program and its tool results contain, and the model is told that prices and live data must come from `Query()` tools.

## Component coverage

Every component in OpenUI's standard library (`openuiLibrary`), as heard on a call. A test fails if any library component has no voice handler, and `pnpm readme` regenerates this table from [`packages/voice/src/coverage.ts`](packages/voice/src/coverage.ts).

<!-- coverage:start -->
| Component | Group | On a call | Status |
| --- | --- | --- | --- |
| `Stack` | Layout | Children in order. No words of its own. | ✅ voice |
| `Card` | Layout | A section: its header is read as a heading, then its contents. | ✅ voice |
| `Tabs` / `TabItem` | Layout | A menu of tabs: “Press 1 for React.” Opens that tab's content with its own menu; star goes back. | ✅ voice |
| `Accordion` / `AccordionItem` | Layout | Same as tabs: one option per section. | ✅ voice |
| `Carousel` | Layout | Slides read one after another. | ✅ voice |
| `Modal` | Layout | Read only while its open binding is true, title first. | ✅ voice |
| `Separator` | Layout | Silent. | ✅ voice |
| `Steps` / `StepsItem` | Layout | “Three steps. Step 1: title. Details.” | ✅ voice |
| `CardHeader` / `InlineHeader` | Content | Title and subtitle, as a heading. | ✅ voice |
| `TextContent` | Content | Spoken. Markdown stripped; money read in words (₦4,500 → four thousand five hundred naira). | ✅ voice |
| `MarkDownRenderer` | Content | Spoken, markdown stripped; code fences become “code shown on screen”. | ✅ voice |
| `Callout` / `TextCallout` | Content | “Warning: title. Description.” Hidden when its visible binding is false. | ✅ voice |
| `Image` / `ImageBlock` | Content | Its alt text: “Image: …”. | ✅ voice |
| `ImageGallery` | Content | Count plus alt texts. | ✅ voice |
| `CodeBlock` | Content | “A python snippet, 12 lines, is shown on screen.” Code is never read aloud. | ▢ described |
| `Label` | Content | Spoken. | ✅ voice |
| `Table` / `Col` | Data | Summary (“A table of Day and Free, 3 rows. First row: …”) plus an option to go row by row: 6 next, 4 previous, 5 repeat. Row buttons become options. | ✅ voice |
| `EditableTable` | Data | Read like a table. Editing cells stays on screen. | ◐ partial |
| `BarChart` / `LineChart` / `AreaChart` / `HorizontalBarChart` / `RadarChart` | Charts | One sentence (highest, lowest, trend), then a tone sweep where pitch follows the first series. | ✅ voice |
| `PieChart` / `RadialChart` / `SingleStackedBarChart` | Charts | Largest share as a percentage, highest and lowest, plus a tone sweep. | ✅ voice |
| `ScatterChart` / `ScatterSeries` / `Point` | Charts | Point count and direction of the relationship (computed correlation), plus a tone sweep along x. | ✅ voice |
| `Series` / `Slice` | Charts | Read through their chart. | ✅ voice |
| `TagBlock` / `Tag` | Data | “Tags: a, b and c.” | ✅ voice |
| `EntityList` | Data | “Left: right” per row, header and footer included. | ✅ voice |
| `ListBlock` / `ListItem` | Data | Items read in order; items with an action become options. | ✅ voice |
| `Snippet` / `Overview` / `Context` / `Composite` / `Visual card blocks` | Data | Each item read as one sentence (title, metric, trend, price). Footer buttons and shared actions become options. | ✅ voice |
| `Text` / `BoldText` / `IconText` / `ImageText` / `ImageTextLarge` | Data | Their words, inside the card that holds them. | ✅ voice |
| `MetricIndicatorInline` / `MetricIndicatorWithStrikethrough` | Data | “₦48,200, up 8 percent, was ₦52,000.” | ✅ voice |
| `Icon` | Data | Silent (decorative). | ✅ voice |
| `Form` / `FormControl` | Forms | A field-by-field wizard, then a read-back of every answer, then the form's buttons as options. Star goes to the previous field, hash skips. | ✅ voice |
| `Input` / `TextArea` | Forms | Numbers, phones and codes: keypad digits ending in #. Free text: speech-to-text, read back, “1 to keep, 2 to say it again.” | ✅ voice |
| `Select` / `SelectItem` | Forms | A numbered menu. More than 8 options: 1–7 plus “8 for more”, star for the previous page. | ✅ voice |
| `RadioGroup` / `RadioItem` | Forms | A numbered menu, current choice marked. | ✅ voice |
| `CheckBoxGroup` / `CheckBoxItem` | Forms | “Press 4 to tick SMS reminder.” After a press: “SMS reminder is now ticked.” | ✅ voice |
| `SwitchGroup` / `SwitchItem` | Forms | “Press 4 to turn on reminders.” After a press: “Reminders is now on.” | ✅ voice |
| `Chips` / `ChipItem, OptionCards` / `OptionCard` | Forms | Single: a numbered menu. Multiple: toggle each, # when done. | ✅ voice |
| `Slider` | Forms | Keypad number with its min and max checked. | ✅ voice |
| `DatePicker` | Forms | Spoken date via speech-to-text, read back for confirmation. | ◐ partial |
| `Button` / `Buttons` / `IconButton` | Actions | “Press 1 to confirm. Press 3 for directions.” @Set/@Reset/@Run run locally with no model call; @ToAssistant asks the model; @OpenUrl says the link is on screen. | ✅ voice |
| `Anything else` | Fallback | Its readable text, or “There is a … on screen.” Never silence. | ◐ partial |

40 rows: 36 voice, 3 partial, 1 described.
<!-- coverage:end -->

## Shared state, both ways

These paths have been tested on a live Twilio call (browser softphone): a keypress ticked the checkbox on the screen, and a click on the screen was spoken on the call.

- **Phone → screen:** a keypress runs the button's OpenUI action in the call's runtime. The new `$state` is broadcast, and every open screen re-renders and flashes the changed card with "Caller pressed 1".
- **Screen → phone:** a click on the screen sends the new state to the server. Each live call hears a short spoken diff ("The clinic made a change. SMS reminder is now ticked."), pushed mid-call through Twilio's call-update API.
- **Ask from either side:** key `9` (speech) or the web ask bar streams a new answer to both at once.

## Monid

`Query()` tools in [`apps/server/src/tools.ts`](apps/server/src/tools.ts) find a Monid endpoint for each need with `/v1/discover` and `/v1/inspect`, then call it with `/v1/run`, polling async runs and capping each with `maxCost`. Each card on the screen shows what its data cost ("This answer cost $0.004"). Results are cached for 60 seconds per session, so a keypress never pays twice. Without a key, `weather_forecast` falls back to Open-Meteo, so the demo still runs.

## How Dial differs

- **Simu Desk** is an AI receptionist whose desk screen builds itself around the call. There, the caller talks and the screen is separate; in Dial the call *is* the OpenUI render, navigated with the keypad, and state is shared both ways.
- **Revive** answers keypad phones over SMS menus. Dial is voice, with live state shared with a screen.
- **Line** and **Menu Breaker** are agents that use other companies' phone menus. Dial is the renderer those menus could be built from.

None of these is a reusable OpenUI renderer for telephony with shared state across a call and a screen. That's what `@dial/voice` is.

## Scenarios in the demo

- **Clinic (hero):** confirm, reschedule or get directions to an appointment. Press 1 and the checkbox ticks on the nurse's screen.
- **Pharmacy:** stock lookup through a `Query()` tool, a low-stock warning, and reserving a drug.
- **Farm co-op:** a live seven-day forecast for a city you key in, read as a chart summary and a table you can step through.

## Roadmap

USSD and SMS adapters on the same audio plan, more languages (Yoruba, Hausa, Pidgin voices), publishing `@dial/voice` as an npm drop-in for any OpenUI app, and per-menu analytics (where callers press `*`).

## Develop

```bash
pnpm test
```

```bash
pnpm typecheck
```

MIT licensed.
