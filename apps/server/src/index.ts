/**
 * Dial session server: HTTP for phone webhooks, tools and audio; WebSocket
 * for screens. One process holds every session's program and $state.
 */
import { createServer } from "node:http";
import express from "express";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { WebSocketServer, type WebSocket } from "ws";
import { earconWav, toneWav, COVERAGE, EARCONS } from "@dial/voice";
import { env, hasModel, hasTwilio } from "./env.js";
import { getSession, sessions, type Client } from "./session.js";
import { telephonyRouter } from "./telephony.js";
import type { ClientEvent, ServerEvent } from "./protocol.js";
import { SCENARIOS, scenarioView } from "./scenarios.js";
import { monidConfigured } from "./monid.js";

const app = express();
app.set("trust proxy", true);
app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", env.webOrigin);
  res.setHeader("Access-Control-Allow-Headers", "content-type");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

app.get("/health", (_req, res) => res.json({ ok: true, model: hasModel(), twilio: hasTwilio(), monid: monidConfigured(), sessions: sessions.size }));
app.get("/api/coverage", (_req, res) => res.json(COVERAGE));

/* ---------------------------------------------------------------- audio */

const wavCache = new Map<string, Uint8Array>();
app.get("/audio/tone.wav", (req, res) => {
  const values = String(req.query.v ?? "")
    .split(",")
    .map(Number)
    .filter(Number.isFinite)
    .slice(0, 64);
  const ms = Math.min(4000, Number(req.query.ms ?? 1600));
  const key = `${values.join(",")}:${ms}`;
  const wav = wavCache.get(key) ?? toneWav(values, ms);
  wavCache.set(key, wav);
  res.type("audio/wav").setHeader("Cache-Control", "public, max-age=86400");
  res.send(Buffer.from(wav));
});
app.get("/audio/earcon/:name.wav", (req, res) => {
  const name = req.params.name as keyof typeof EARCONS;
  if (!EARCONS[name]) return res.sendStatus(404);
  res.type("audio/wav").setHeader("Cache-Control", "public, max-age=86400");
  res.send(Buffer.from(earconWav(name)));
});

/* ---------------------------------------------------------------- tools (for the web renderer's Query()) */

app.post("/api/sessions/:id/tools/:name", express.json(), async (req, res) => {
  const session = sessions.get(req.params.id);
  if (!session) return res.status(404).json({ error: "No such session" });
  try {
    const data = await session.runTool(req.params.name, req.body?.args ?? {}, req.body?.messageId);
    res.json({ data });
  } catch (e) {
    res.status(502).json({ error: (e as Error).message });
  }
});

app.use(telephonyRouter());

/* One deploy: serve the built web app when it exists (pnpm build). */
const webDist = fileURLToPath(new URL("../../web/dist/", import.meta.url));
if (existsSync(webDist)) {
  app.use(express.static(webDist, { index: "index.html", maxAge: "1h" }));
  app.get(/^\/(?!api|audio|twilio|africastalking|ws|health).*/, (_req, res) => res.sendFile("index.html", { root: webDist }));
} else {
  app.get("/", (_req, res) =>
    res.type("text").send("Dial server is running. Open the web app (pnpm dev, http://localhost:5173) or run pnpm build to serve it from here."),
  );
}

/* ---------------------------------------------------------------- WebSocket */

const server = createServer(app);
const wss = new WebSocketServer({ server, path: "/ws" });

wss.on("connection", (ws: WebSocket) => {
  let session: ReturnType<typeof getSession> | undefined;
  let client: Client | undefined;
  const send = (ev: ServerEvent) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(ev));

  ws.on("message", async (raw) => {
    let ev: ClientEvent;
    try {
      ev = JSON.parse(String(raw));
    } catch {
      return;
    }
    if (ev.type === "hello") {
      session = getSession(ev.sessionId);
      client = { id: ev.clientId, send };
      session.clients.add(client);
      session.lastActive = Date.now();
      send({ type: "session", session: session.view(), scenarios: SCENARIOS.map(scenarioView) });
      return;
    }
    if (!session || !client) return;
    const s = session;
    const c = client;
    try {
      switch (ev.type) {
        case "state":
          s.onWebState(c, ev.messageId, ev.state);
          break;
        case "action": {
          const msg = s.messages.find((m) => m.view.id === ev.messageId);
          if (msg) await s.onAction(msg, ev.action);
          break;
        }
        case "ask":
          if (ev.text.trim()) await s.ask(ev.text.trim(), "web");
          break;
        case "scenario":
          s.switchScenario(ev.id);
          break;
        case "sim:start": {
          if (c.simCallId) s.endCall(c.simCallId);
          const call = s.openCall("browser", "Browser", "inbound", c);
          c.simCallId = call.view.id;
          await call.voice.start();
          break;
        }
        case "sim:key":
        case "sim:digits":
        case "sim:speech":
        case "sim:idle": {
          const call = c.simCallId ? s.calls.get(c.simCallId) : undefined;
          if (!call) break;
          if (ev.type === "sim:key") await s.input(call, { key: ev.key });
          if (ev.type === "sim:digits") await s.input(call, { digits: ev.digits });
          if (ev.type === "sim:speech") await s.input(call, { speech: ev.text });
          if (ev.type === "sim:idle") await s.input(call, { idle: true });
          break;
        }
        case "sim:end":
          if (c.simCallId) s.endCall(c.simCallId);
          c.simCallId = undefined;
          break;
      }
    } catch (e) {
      console.error("[ws]", e);
      send({ type: "error", message: (e as Error).message });
    }
  });

  ws.on("close", () => {
    if (session && client) {
      if (client.simCallId) session.endCall(client.simCallId);
      session.clients.delete(client);
    }
  });
});

server.listen(env.port, () => {
  const flag = (b: boolean) => (b ? "on " : "off");
  console.log(`
  Dial session server  http://localhost:${env.port}
    model   ${flag(hasModel())}  ${hasModel() ? env.model.model : "set THESYS_API_KEY to enable key 9 / @ToAssistant"}
    phone   ${flag(hasTwilio())}  ${hasTwilio() ? `${env.twilio.from ?? "(no TWILIO_FROM)"} → ${env.publicUrl || "(set PUBLIC_URL)"}/twilio/voice` : "browser calls only"}
    monid   ${flag(monidConfigured())}  ${monidConfigured() ? "paid live data on" : "free fallbacks"}
`);
});
