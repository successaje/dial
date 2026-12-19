/**
 * Demo scenarios. Each opens with a hand-written OpenUI Lang program: the
 * business's own UI, the same way an app would send a stored message. The
 * model only writes follow-up answers (key 9 or @ToAssistant), grounded in
 * the scenario's facts and tools.
 */
import { readFileSync } from "node:fs";
import type { ScenarioView } from "./protocol.js";

export interface Scenario extends ScenarioView {
  program: string;
  /** Business facts the model may use. It must not invent anything else. */
  facts: string;
  tools: string[];
  greeting?: string;
}

const load = (name: string) => readFileSync(new URL(`../scenarios/${name}`, import.meta.url), "utf8");

export const SCENARIOS: Scenario[] = [
  {
    id: "clinic",
    title: "Ade's Clinic",
    subtitle: "Appointment line",
    role: "Front desk",
    remoteName: "The clinic",
    program: load("clinic.oui"),
    tools: ["web_search"],
    facts: `You answer the phone line of Ade's Clinic, 14 Adeola Odeku Street, Victoria Island, Lagos (opposite Union Bank).
Opening hours: Monday to Saturday, 8 AM to 6 PM. Closed Sundays.
Prices: general consultation ₦4,500; follow-up within 14 days ₦2,000; malaria test ₦2,500; full blood count ₦6,000; antenatal visit ₦7,500.
Doctors: Dr. Bello (general practice), Dr. Nwosu (paediatrics, Tuesdays and Thursdays).
Payment: cash, card or bank transfer. HMO: Hygeia and AXA Mansard accepted.
The caller is the patient Chioma Okafor, appointment with Dr. Bello.`,
  },
  {
    id: "pharmacy",
    title: "MedPlus Yaba",
    subtitle: "Pharmacy stock line",
    role: "Pharmacist",
    remoteName: "The pharmacist",
    program: load("pharmacy.oui"),
    tools: ["pharmacy_stock"],
    facts: `You answer the phone line of MedPlus Pharmacy, 22 Herbert Macaulay Way, Yaba, Lagos. Open daily 7 AM to 10 PM.
Stock and prices come ONLY from the pharmacy_stock tool. Reservations are held for 24 hours. Delivery within Yaba costs ₦1,000.`,
  },
  {
    id: "farm",
    title: "Kano Farmers' Co-op",
    subtitle: "Weather and planting line",
    role: "Extension officer",
    remoteName: "The co-op office",
    program: load("farm.oui"),
    tools: ["weather_forecast"],
    facts: `You answer the phone line of the Kano Farmers' Cooperative. Members grow millet, sorghum, maize and groundnut.
Weather comes ONLY from the weather_forecast tool. Never state a temperature or rain figure that is not in a tool result.
Advice rule of thumb: spraying is best on dry, low-wind days; planting after 20mm+ of cumulative rain.`,
  },
];

export const scenario = (id: string) => SCENARIOS.find((s) => s.id === id) ?? SCENARIOS[0];
export const scenarioView = ({ id, title, subtitle, role, remoteName }: Scenario): ScenarioView => ({ id, title, subtitle, role, remoteName });
