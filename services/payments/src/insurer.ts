import type { Fetch } from "./http.js";

export type IssueResult = { ok: true } | { ok: false; code: string; retryable: boolean };

export class InsurerClient {
  constructor(private d: { baseUrl: string; fetch: Fetch }) {}

  async issue(i: { quote_ref: string; terms_hash: string; payment_ref: string }): Promise<IssueResult> {
    try {
      const res = await this.d.fetch(`${this.d.baseUrl}/v1/quotes/${encodeURIComponent(i.quote_ref)}/issue`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ terms_hash: i.terms_hash, payment_ref: i.payment_ref }),
      });
      const body = (await res.json().catch(() => null)) as any;
      if (res.status === 200) return { ok: true };
      const code = body?.error?.code ?? body?.code;
      if (res.status === 409 && (code === "TERMS_HASH_MISMATCH" || code === "ALREADY_ISSUED")) return { ok: false, code, retryable: false };
      return { ok: false, code: `HTTP_${res.status}`, retryable: res.status >= 500 || res.status === 429 };
    } catch {
      return { ok: false, code: "UNREACHABLE", retryable: true };
    }
  }
}
