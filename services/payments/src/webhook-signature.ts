import { createHmac, timingSafeEqual } from "node:crypto";

export function verifyPineWebhook(a: {
  secretB64: string; id: string; timestamp: string; signatureHeader: string; rawBody: string; nowSec: number; toleranceSec?: number;
}): boolean {
  const ts = Number(a.timestamp);
  if (!Number.isInteger(ts) || Math.abs(a.nowSec - ts) > (a.toleranceSec ?? 300)) return false;
  const expected = createHmac("sha256", Buffer.from(a.secretB64, "base64")).update(`${a.id}.${a.timestamp}.${a.rawBody}`).digest();
  return a.signatureHeader.split(" ").some((part) => {
    const [version, sig] = part.split(",");
    if (version !== "v1" || !sig) return false;
    const got = Buffer.from(sig, "base64");
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}
