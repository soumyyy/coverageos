import { randomUUID } from "node:crypto";
import { AppError } from "./errors.js";
import type { Fetch } from "./http.js";

export class PineHttp {
  private cached: { token: string; expiresAtMs: number } | null = null;
  constructor(private d: { baseUrl: string; clientId: string; clientSecret: string; fetch: Fetch; now: () => number }) {}

  async token(): Promise<string> {
    if (this.cached && this.cached.expiresAtMs - 60_000 > this.d.now()) return this.cached.token;
    const res = await this.d.fetch(`${this.d.baseUrl}/api/auth/v1/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", "Request-ID": randomUUID(), "Request-Timestamp": new Date(this.d.now()).toISOString() },
      body: JSON.stringify({ client_id: this.d.clientId, client_secret: this.d.clientSecret, grant_type: "client_credentials" }),
    });
    const body = (await res.json().catch(() => null)) as any;
    const token = body?.access_token ?? body?.data?.access_token;
    if (!res.ok || typeof token !== "string") throw new AppError(502, "PINE_AUTH_FAILED", "Pine token request failed", { upstream_status: res.status });
    const exp = Date.parse(body?.expires_at ?? body?.data?.expires_at ?? "");
    this.cached = { token, expiresAtMs: Number.isNaN(exp) ? this.d.now() + 30 * 60_000 : exp };
    return token;
  }

  async request(method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
    const res = await this.d.fetch(`${this.d.baseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${await this.token()}`, "Content-Type": "application/json", Accept: "application/json",
        "Request-ID": randomUUID(), "Request-Timestamp": new Date(this.d.now()).toISOString(),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.status === 401) this.cached = null;
    return { status: res.status, body: await res.json().catch(() => null) };
  }
}
