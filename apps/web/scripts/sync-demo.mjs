import { readFile, writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
const root = new URL("../../../", import.meta.url);
const names = [
  "coverage-kb-1-household-and-policy.md",
  "coverage-kb-2-renewal-quotes.md",
  "coverage-kb-3-rules.md",
];
const sources = await Promise.all(
  names.map(async (name) => ({
    name,
    content: await readFile(new URL(`docs/round3/kb/${name}`, root), "utf8"),
  })),
);
const handoff = JSON.parse(
  await readFile(
    new URL("docs/round3/runs/2026-10-03-checkout-handoff.json", root),
    "utf8",
  ),
);
const destination = new URL("../src/lib/demo-snapshot.json", import.meta.url);
await mkdir(fileURLToPath(new URL("../src/lib/", import.meta.url)), {
  recursive: true,
});
await writeFile(
  destination,
  JSON.stringify({ captured: "2026-10-03", sources, handoff }, null, 2) + "\n",
);
console.log("Synced the three synthetic KB sources and paused handoff.");
