import { createHmac } from "node:crypto";
import { canonicalJson } from "@coverageos/contracts";
import type { GatePayload } from "../../src/gate.js";
import { GATE_SECRET } from "./env.js";

export function mintGateToken(p: GatePayload, secret: string = GATE_SECRET): string {
  const body = Buffer.from(canonicalJson(p), "utf8").toString("base64url");
  const sig = createHmac("sha256", secret).update(body).digest("base64url");
  return `${body}.${sig}`;
}
