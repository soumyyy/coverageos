import { randomBytes } from "node:crypto";
import type { Config } from "./config.js";
import { AppError } from "./errors.js";
import type { GrantexApi } from "./grantex.js";
import { newId } from "./ids.js";
import type { ConsentRow, Store } from "./store.js";

export const CONSENT_SCOPES = ["mpp:payment:initiate", "mpp:payment:max_txn_paise:*"];
const MOCK_AUTO_GRANT_MS = 1_000;

export interface CreateConsentInput { approval_id: string; max_txn_paise: number; terms_hash: string; expires_at: string; return_url: string }

export class ConsentService {
  constructor(private d: { config: Config; store: Store; grantex: GrantexApi; now: () => number }) {}

  async create(i: CreateConsentInput): Promise<{ row: ConsentRow; consent_url: string }> {
    const exp = Date.parse(i.expires_at);
    if (Number.isNaN(exp) || exp <= this.d.now()) throw new AppError(422, "CONSENT_EXPIRES_IN_PAST", "expires_at must be in the future");
    const state = randomBytes(32).toString("base64url");
    const auth = await this.d.grantex.authorize({
      principalId: this.d.config.grantex.principalId, scopes: CONSENT_SCOPES,
      redirectUri: this.d.config.grantex.redirectUri, state, expiresIn: "24h",
    });
    const row: ConsentRow = {
      consent_id: newId("con", this.d.now()), approval_id: i.approval_id, terms_hash: i.terms_hash, max_txn_paise: i.max_txn_paise,
      expires_at: i.expires_at, return_url: i.return_url, status: "pending", terms_binding: "local",
      provider_ref: auth.authRequestId, state, grant_id: null, grant_token: null, created_at: this.d.now(),
    };
    this.d.store.insertConsent(row);
    return { row, consent_url: auth.consentUrl };
  }

  async get(id: string): Promise<ConsentRow> {
    const c = this.d.store.getConsent(id);
    if (!c) throw new AppError(404, "CONSENT_NOT_FOUND", "consent not found");
    if (c.status !== "pending") return c;
    if (Date.parse(c.expires_at) <= this.d.now()) return this.set(c, { status: "expired" });
    if (this.d.config.mode === "mock" && this.d.now() - c.created_at >= MOCK_AUTO_GRANT_MS) return this.grantWithCode(id, "mock-code");
    return c;
  }

  async grantWithCode(id: string, code: string): Promise<ConsentRow> {
    const c = this.d.store.getConsent(id);
    if (!c) throw new AppError(404, "CONSENT_NOT_FOUND", "consent not found");
    if (c.status === "granted") return c;
    if (c.status !== "pending") throw new AppError(409, "CONSENT_NOT_PENDING", `consent is ${c.status}`);
    const g = await this.d.grantex.exchange({ code, redirectUri: this.d.config.grantex.redirectUri });
    await this.d.grantex.allocateBudget({ grantId: g.grantId, initialBudget: c.max_txn_paise });
    return this.set(c, { status: "granted", grant_id: g.grantId, grant_token: g.grantToken });
  }

  async handleCallback(q: { state: string; code?: string; error?: string }, expectedConsentId?: string): Promise<ConsentRow> {
    const c = this.d.store.getConsentByState(q.state);
    if (!c) throw new AppError(404, "INVALID_STATE", "unknown consent state");
    if (expectedConsentId && c.consent_id !== expectedConsentId) throw new AppError(409, "CONSENT_STATE_MISMATCH", "state belongs to another consent");
    if (q.error || !q.code) return this.set(c, { status: "denied" });
    return this.grantWithCode(c.consent_id, q.code);
  }

  private set(c: ConsentRow, patch: Partial<ConsentRow>): ConsentRow {
    this.d.store.updateConsent(c.consent_id, patch);
    return { ...c, ...patch };
  }
}
