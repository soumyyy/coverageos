import { randomBytes } from "node:crypto";

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export function ulid(nowMs: number = Date.now()): string {
  let t = nowMs;
  let ts = "";
  for (let i = 0; i < 10; i++) { ts = ALPHABET[t % 32]! + ts; t = Math.floor(t / 32); }
  const rnd = randomBytes(16);
  let r = "";
  for (let i = 0; i < 16; i++) r += ALPHABET[rnd[i]! % 32]!;
  return ts + r;
}

export const newId = (prefix: "con" | "mnd" | "pay", nowMs?: number): string => `${prefix}_${ulid(nowMs)}`;
