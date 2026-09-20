import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SECRET_KEY = /token|secret|authorization|api[-_]?key|password|code_verifier/i;
const PII_KEY = /mobile|phone|vpa|email|first_name|last_name|address|card_number|pan/i;

export function redact(v: unknown, key = ""): unknown {
  if (Array.isArray(v)) return v.map((x) => redact(x, key));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, redact(x, k)]));
  if (typeof v === "string") {
    if (/url$/i.test(key)) return v.split("?")[0]; // checkout URLs carry a bearer-like token= query
    if (SECRET_KEY.test(key) && !/_id$|^token_id$|challenge/i.test(key)) return "<redacted>";
    if (PII_KEY.test(key)) return v.length > 4 ? `${"*".repeat(v.length - 4)}${v.slice(-4)}` : "****";
  }
  return v;
}

const DIR = fileURLToPath(new URL("../evidence/", import.meta.url));

export function saveEvidence(name: string, obj: unknown): string {
  mkdirSync(DIR, { recursive: true });
  const file = `${DIR}${name}.json`;
  writeFileSync(file, JSON.stringify({ recorded_at: new Date().toISOString(), ...(redact(obj) as object) }, null, 2));
  return file;
}
