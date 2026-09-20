import type { Config } from "./config.js";
import { AppError } from "./errors.js";
import type { Fetch } from "./http.js";

export interface GrantexApi {
  authorize(i: { principalId: string; scopes: string[]; redirectUri: string; state: string; expiresIn: string }): Promise<{ authRequestId: string; consentUrl: string }>;
  exchange(i: { code: string; redirectUri: string }): Promise<{ grantToken: string; grantId: string }>;
  allocateBudget(i: { grantId: string; initialBudget: number }): Promise<void>;
}

export class HttpGrantex implements GrantexApi {
  constructor(private cfg: Config["grantex"], private fetch: Fetch) {}

  private async call(path: string, body: unknown): Promise<any> {
    const res = await this.fetch(this.cfg.baseUrl + path, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.cfg.apiKey}`, "Content-Type": "application/json", "User-Agent": "coverageos-payments" },
      body: JSON.stringify(body),
    });
    const json = (await res.json().catch(() => null)) as any;
    if (!res.ok) {
      throw new AppError(502, "GRANTEX_ERROR", "Grantex request failed", { upstream_status: res.status, upstream_code: json?.code ?? null });
    }
    return json;
  }

  async authorize(i: Parameters<GrantexApi["authorize"]>[0]) {
    const j = await this.call("/v1/authorize", { agentId: this.cfg.agentId, ...i });
    return { authRequestId: String(j.authRequestId), consentUrl: String(j.consentUrl) };
  }
  async exchange(i: Parameters<GrantexApi["exchange"]>[0]) {
    // The P3P SDK's exchangeGrantexCode cannot send redirectUri (REDIRECT_URI_MISMATCH), so use the raw API.
    const j = await this.call("/v1/token", { code: i.code, agentId: this.cfg.agentId, redirectUri: i.redirectUri });
    return { grantToken: String(j.grantToken), grantId: String(j.grantId) };
  }
  async allocateBudget(i: Parameters<GrantexApi["allocateBudget"]>[0]) {
    await this.call("/v1/budget/allocate", { grantId: i.grantId, initialBudget: i.initialBudget, currency: "INR" });
  }
}

export class MockGrantex implements GrantexApi {
  async authorize(i: Parameters<GrantexApi["authorize"]>[0]) {
    const id = `mock_${i.state.slice(0, 8)}`;
    return { authRequestId: id, consentUrl: `http://localhost:8100/mock-consent/${id}` };
  }
  async exchange(_i: Parameters<GrantexApi["exchange"]>[0]) { return { grantToken: "mock.grant.jwt", grantId: "grnt_mock" }; }
  async allocateBudget(_i: Parameters<GrantexApi["allocateBudget"]>[0]) { /* nothing to allocate offline */ }
}
