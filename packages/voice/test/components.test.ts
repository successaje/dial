import { describe, expect, it } from "vitest";
import { openuiLibrary } from "@openuidev/react-ui/genui-lib";
import { COVERAGE, HANDLERS, toneNotes, toneWav } from "../src/index.js";
import { call, message } from "./helpers.js";

const planOf = (p: string) => message(p).plan().nodes;

describe("component → voice mapping", () => {
  it("has a voice strategy for every component in openuiLibrary", () => {
    const names = Object.keys((openuiLibrary.toJSONSchema() as { $defs: Record<string, unknown> }).$defs).filter((n) => n !== "ActionExpression");
    const missing = names.filter((n) => !HANDLERS[n] && !["Series", "Col", "SelectItem", "CheckBoxItem", "RadioItem", "SwitchItem", "ChipItem", "OptionCard", "ScatterSeries", "Point", "SnippetCardItem", "OverviewCardItem", "ContextCardItem", "CompositeCardItem", "VisualCardItem"].includes(n));
    expect(missing).toEqual([]);
    expect(COVERAGE.length).toBeGreaterThan(30);
  });

  it("speaks a bar chart as one sentence plus a tone sweep", () => {
    const nodes = planOf(`root = Stack([c])\nc = BarChart(["Mon", "Tue", "Wed", "Thu"], [Series("Patients", [12, 30, 8, 41])])\n`);
    const chart = nodes[0];
    expect(chart.kind).toBe("chart");
    if (chart.kind !== "chart") return;
    expect(chart.summary).toBe("Patients: highest is Thursday at 41, lowest is Wednesday at 8, rising overall.");
    expect(chart.values).toEqual([12, 30, 8, 41]);
    const notes = toneNotes(chart.values);
    expect(notes[3].freq).toBeGreaterThan(notes[1].freq);
    expect(notes[2].freq).toBeLessThan(notes[0].freq);
    const wav = toneWav(chart.values);
    expect(String.fromCharCode(...wav.slice(0, 4))).toBe("RIFF");
  });

  it("gives pie charts the largest share", () => {
    const [n] = planOf(`root = Stack([p])\np = PieChart(["Malaria", "Typhoid", "Other"], [60, 25, 15])\n`);
    expect(n.kind === "chart" && n.summary).toContain("Malaria is the largest share, 60 percent of 100.");
  });

  it("navigates a table row by row with 6, 4 and 5", async () => {
    const c = call(`root = Stack([t])\nt = Table([Col("Drug", ["Amoxicillin", "Paracetamol", "Coartem"]), Col("Price", ["₦2,500", "₦300", "₦3,200"])])\n`);
    await c.session.start();
    expect(c.said()).toContain("A table of Drug and Price, three rows. First row: Drug: Amoxicillin, Price: two thousand five hundred naira.");
    await c.session.press("1");
    expect(c.lastSaid()).toContain("Row 1 of 3: Drug: Amoxicillin");
    await c.session.press("6");
    expect(c.lastSaid()).toBe("Row 2 of 3: Drug: Paracetamol, Price: three hundred naira.");
    await c.session.press("6");
    await c.session.press("6");
    expect(c.lastSaid()).toContain("That was the last row.");
    await c.session.press("4");
    expect(c.lastSaid()).toContain("Row 2 of 3");
    await c.session.press("5");
    expect(c.lastSaid()).toContain("Row 2 of 3");
    await c.session.press("*");
    expect(c.lastSaid()).toContain("Press 1 to go through the table.");
  });

  it("pages menus with more than 8 options", async () => {
    const items = Array.from({ length: 11 }, (_, i) => `SelectItem("v${i}", "Option ${i + 1}")`).join(", ");
    const c = call(`root = Stack([f])\nf = FormControl("Branch", Select("branch", [${items}]))\n`);
    await c.session.start();
    await c.session.press("1");
    expect(c.lastSaid()).toContain("Press 7 for Option 7. Press 8 for more.");
    await c.session.press("8");
    expect(c.lastSaid()).toContain("Press 1 for Option 8.");
    expect(c.lastSaid()).toContain("Press star for the previous ones.");
    await c.session.press("*");
    expect(c.lastSaid()).toContain("Press 1 for Option 1.");
  });

  it("runs a form as a wizard with digits, speech, read-back and submit", async () => {
    const program = `root = Stack([form])
form = Form("booking", btns, [nameF, phoneF, smsF])
nameF = FormControl("Your name", Input("name", "Name"))
phoneF = FormControl("Phone number", Input("phone", "080...", "text"))
smsF = FormControl("Updates", SwitchGroup("prefs", [SwitchItem("Text me updates", "", "sms")]))
btns = Buttons([Button("Book", @ToAssistant("Book it"), "primary"), Button("Cancel", @ToAssistant("Cancel"))])
`;
    const asked: string[] = [];
    const c = call(program);
    // Submitting reaches @ToAssistant → runtime fires onAction, not the model directly.
    await c.session.start();
    expect(c.said()).toContain("Press 1 to fill in booking.");
    await c.session.press("1");
    expect(c.lastSaid()).toContain("three questions");
    expect(c.lastSaid()).toContain("Your name. Say it after the tone.");
    await c.session.speech("Chioma Okafor");
    expect(c.lastSaid()).toContain("I heard: Chioma Okafor. Press 1 to keep it, or 2 to say it again.");
    await c.session.press("1");
    expect(c.lastSaid()).toContain("Phone number. Enter a number on the keypad, then press hash.");
    await c.session.digits("08031234567");
    expect(c.lastSaid()).toContain("Text me updates? Press 1 for yes, 2 for no.");
    await c.session.press("1");
    const review = c.lastSaid();
    expect(review).toContain("Here's what you entered. Your name: Chioma Okafor. Phone number: 0 8 0 3 1 2 3 4 5 6 7. Text me updates: yes.");
    expect(review).toContain("Press 1 to book. Press 2 to cancel.");
    const st = c.msg.getState() as Record<string, Record<string, { value: unknown }>>;
    expect(st.booking.name.value).toBe("Chioma Okafor");
    expect(st.booking.phone.value).toBe("08031234567");
    expect(st.booking.prefs.value).toEqual({ sms: true });
    void asked;
  });

  it("reads tabs as a menu and scopes the menu to the open tab", async () => {
    const c = call(`root = Stack([tabs])
tabs = Tabs([TabItem("a", "Opening hours", [TextContent("Monday to Saturday, 8 to 6.")]), TabItem("b", "Services", [TextContent("Malaria tests, scans, and antenatal care."), Button("Book a scan", @ToAssistant("book scan"))])])
`);
    await c.session.start();
    expect(c.said()).toContain("Press 1 for opening hours. Press 2 for services.");
    await c.session.press("2");
    expect(c.lastSaid()).toContain("Services. Malaria tests, scans, and antenatal care. Press 1 to book a scan.");
    await c.session.press("*");
    expect(c.lastSaid()).toContain("Press 1 for opening hours.");
  });

  it("falls back to readable text for anything without a strategy, never silence", () => {
    const nodes = planOf(`root = Stack([c])\nc = CodeBlock("python", "print(1)\\nprint(2)")\n`);
    expect(nodes[0].kind === "say" && nodes[0].text).toBe("A python snippet, two lines, is shown on screen.");
  });

  it("reads metric cards with their trend", () => {
    const nodes = planOf(`root = Stack([b])
b = OverviewCardBlock([i1, i2])
i1 = OverviewCardItem("a", Text("text", "Patients today"), MetricIndicatorInline("42", "vs yesterday", {direction: "up", value: 8}))
i2 = OverviewCardItem("b", Text("text", "Revenue"), MetricIndicatorInline("₦180,000", "this week", {direction: "down", value: 3}))
`);
    const said = nodes.map((n) => (n.kind === "say" ? n.text : "")).join(" ");
    expect(said).toContain("Patients today, 42, up 8 percent, versus yesterday.");
    expect(said).toContain("Revenue, one hundred eighty thousand naira, down 3 percent, this week.");
  });
});
