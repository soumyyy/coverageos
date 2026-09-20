import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";
import { buildServer } from "../src/server.js";
import type { SimConfig } from "../src/config.js";

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

export function fixture<T>(rel: string): T {
  return JSON.parse(readFileSync(resolve(REPO, rel), "utf8")) as T;
}

export const FIXED_NOW = new Date("2026-09-25T10:00:00.000Z");

export function testServer(over: Partial<SimConfig> = {}): FastifyInstance {
  return buildServer({ dataFile: null, demoMode: true, merchantMode: "mock", now: () => FIXED_NOW, ...over });
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Paths of leaves that differ between two JSON values, e.g. ["premium_paise", "room_rent.bands[0].kind"]. */
export function leafDiff(a: unknown, b: unknown, path = ""): string[] {
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
    return a.flatMap((x, i) => leafDiff(x, b[i], `${path}[${i}]`));
  }
  if (isRecord(a) && isRecord(b)) {
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
    return keys.flatMap((k) => leafDiff(a[k], b[k], path ? `${path}.${k}` : k));
  }
  return JSON.stringify(a) === JSON.stringify(b) ? [] : [path];
}
