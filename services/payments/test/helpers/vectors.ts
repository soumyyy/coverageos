import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export type VectorExpect =
  | { valid: true; payload: { approval_id: string; terms_hash: string; quote_ref: string; amount_paise: number; exp: number } }
  | { valid: false; reason: "expired" | "bad_signature" | "malformed" };
export interface GateVector { name: string; token: string; verify_secret: string; now_s: number; expect: VectorExpect }

const here = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));
export const LOCAL_COPY = here("../fixtures/gate_token_vectors.json");
export const ROOT_FILE = here("../../../../fixtures/gate_token_vectors.json");
export const loadVectors = (path: string = LOCAL_COPY): GateVector[] => JSON.parse(readFileSync(path, "utf8"));
