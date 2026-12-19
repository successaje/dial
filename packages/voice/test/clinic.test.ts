import { describe, expect, it } from "vitest";
import { call, fixture, message } from "./helpers.js";

const clinic = fixture("clinic.oui");

describe("the clinic line (hero flow)", () => {
  it("opens with the appointment and a three-option menu", async () => {
    const c = call(clinic);
    await c.session.start();
    const s = c.said();
    expect(s).toContain("Ade's Clinic. Appointment for Chioma Okafor.");
    expect(s).toContain("Your appointment with Dr. Bello is tomorrow at 10 AM. The consultation fee is four thousand five hundred naira.");
    expect(s).toContain("Press 1 to confirm. Press 2 to change time. Press 3 for directions.");
    // The checklist is driven by the Confirm button, so it is read, not offered.
    expect(s).not.toContain("not ticked");
    expect(s).not.toContain("Press 4");
    expect(c.turns.at(-1)?.listen).toEqual({ mode: "key" });
  });

  it("key 1 ticks the Confirmed checkbox in $state (the web sees the same state)", async () => {
    const states: unknown[] = [];
    const c = call(clinic, { onStateChange: (s) => states.push(s) });
    await c.session.start();
    await c.session.press("1");
    expect(c.lastSaid()).toContain("Appointment confirmed is now ticked.");
    const last = states.at(-1) as Record<string, unknown>;
    expect(last.$status).toEqual({ confirmed: true, reminder: false });
    // and the state hydrates a second, independent renderer (the web) identically
    const web = message(clinic, { state: last as Record<string, unknown> });
    const plan = web.plan();
    const toggle = plan.nodes.find((n) => n.kind === "toggle" && n.id.endsWith(":confirmed"));
    expect(toggle && toggle.kind === "toggle" && toggle.on).toBe(true);
  });

  it("key 2 reveals the slot picker and goes straight into it", async () => {
    const states: Record<string, unknown>[] = [];
    const c = call(clinic, { onStateChange: (s) => states.push(s) });
    await c.session.start();
    await c.session.press("2");
    const s = c.lastSaid();
    expect(s).toContain("Pick a new time.");
    expect(s).toContain("Press 1 for Wednesday at 9 AM. Press 2 for Thursday at 11:30 AM. Press 3 for Friday at 2 PM.");
    await c.session.press("2");
    expect(states.at(-1)?.$slot).toBe("Thursday at 11:30 AM");
    expect(c.lastSaid()).toContain("Your appointment with Dr. Bello is Thursday at 11:30 AM.");
  });

  it("a web click is announced on the call without calling the model", async () => {
    let asked = 0;
    const c = call(clinic, { ask: async () => void asked++ });
    await c.session.start();
    // The nurse ticks "SMS reminder" on the web: the server applies that state.
    c.msg.setState({ ...c.msg.getState(), $status: { confirmed: false, reminder: true } });
    await c.session.refresh({ remote: true });
    expect(c.lastSaid()).toContain("The clinic made a change. SMS reminder is now ticked.");
    expect(asked).toBe(0);
  });

  it("remote changes that change nothing audible stay silent", async () => {
    const c = call(clinic);
    await c.session.start();
    const n = c.turns.length;
    c.msg.setState(c.msg.getState());
    await c.session.refresh({ remote: true });
    expect(c.turns.length).toBe(n);
  });

  it("key 3 reveals directions; 0 repeats; star at the top says so", async () => {
    const c = call(clinic);
    await c.session.start();
    await c.session.press("3");
    expect(c.lastSaid()).toContain("Note: Directions. 14 Adeola Odeku Street");
    await c.session.press("0");
    expect(c.lastSaid()).toContain("Press 1 to confirm.");
    await c.session.press("*");
    expect(c.lastSaid()).toContain("You're at the start.");
  });

  it("unknown keys get a helpful error, not silence", async () => {
    const c = call(clinic);
    await c.session.start();
    await c.session.press("7");
    expect(c.lastSaid()).toContain("Sorry, 7 does nothing here.");
  });

  it("key 9 asks the assistant with speech", async () => {
    const questions: string[] = [];
    const c = call(clinic, { ask: async (q) => void questions.push(q) });
    await c.session.start();
    await c.session.press("9");
    expect(c.turns.at(-1)?.listen.mode).toBe("speech");
    await c.session.speech("How much is the consultation?");
    expect(questions).toEqual(["How much is the consultation?"]);
    expect(c.lastSaid()).toContain("One moment.");
  });
});
