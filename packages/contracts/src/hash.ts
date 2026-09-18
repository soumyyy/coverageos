import { createHash } from "node:crypto";

function normalise(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(normalise);
  if (v !== null && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(v as object).sort()) {
      const x = (v as Record<string, unknown>)[key];
      if (x === null || x === undefined) continue;
      out[key] = normalise(x);
    }
    return out;
  }
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new Error("non-finite number in canonical JSON");
    if (!Number.isInteger(v) && (Math.abs(v) < 1e-4 || Math.abs(v) >= 1e16)) {
      throw new Error(`float ${v} not representable identically in Python and JS`);
    }
  }
  return v;
}

export function canonicalJson(v: unknown): string {
  return JSON.stringify(normalise(v));
}

export function termsHash(v: unknown): string {
  return "sha256:" + createHash("sha256").update(canonicalJson(v), "utf8").digest("hex");
}
