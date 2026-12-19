/** Regenerate the README coverage matrix from packages/voice/src/coverage.ts. */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { COVERAGE } from "../packages/voice/src/coverage.js";

const LABEL = { full: "✅ voice", partial: "◐ partial", "screen-only": "▢ described" } as const;
const file = fileURLToPath(new URL("../README.md", import.meta.url));
const cell = (s: string) => s.replace(/\|/g, "\\|");

const rows = [
  "| Component | Group | On a call | Status |",
  "| --- | --- | --- | --- |",
  ...COVERAGE.map((r) => `| \`${cell(r.component).replace(/ \/ /g, "` / `")}\` | ${r.group} | ${cell(r.strategy)} | ${LABEL[r.status]} |`),
];
const counts = Object.entries(LABEL)
  .map(([k, label]) => `${COVERAGE.filter((r) => r.status === k).length} ${label.split(" ")[1]}`)
  .join(", ");
const block = `<!-- coverage:start -->\n${rows.join("\n")}\n\n${COVERAGE.length} rows: ${counts}.\n<!-- coverage:end -->`;

const readme = readFileSync(file, "utf8");
writeFileSync(file, readme.replace(/<!-- coverage:start -->[\s\S]*<!-- coverage:end -->/, block));
console.log(`README coverage: ${COVERAGE.length} rows (${counts})`);
