import { createRequire } from "node:module";
import type { SQLInputValue } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { Mode } from "@coverageos/contracts";
import type { PaymentReceipt } from "./types.js";

// Vite strips the `node:` prefix of prefix-only builtins (node:sqlite) and then fails to resolve "sqlite",
// so load the driver through createRequire; the type-only import above is erased at build time.
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
type DatabaseSync = InstanceType<typeof DatabaseSync>;

export type ConsentStatus = "pending" | "granted" | "denied" | "expired";
export type MandateStatus = "pending" | "active" | "failed" | "expired";
export type PaymentStatus = "succeeded" | "pending" | "failed";
export type IssueState = "none" | "issuing" | "done" | "rejected";

export interface ConsentRow {
  consent_id: string; approval_id: string; terms_hash: string; max_txn_paise: number; expires_at: string;
  return_url: string; status: ConsentStatus; terms_binding: "local"; provider_ref: string; state: string;
  grant_id: string | null; grant_token: string | null; created_at: number;
}
export interface MandateRow {
  mandate_id: string; approval_id: string; consent_id: string; amount_paise: number; rail: string;
  status: MandateStatus; provider_ref: string | null; created_at: number;
}
export interface PaymentRow {
  payment_id: string; approval_id: string; idempotency_key: string; fingerprint: string; quote_ref: string;
  pay_url: string; terms_hash: string; amount_paise: number; mode: Mode; status: PaymentStatus;
  p3p_receipt: string | null; pine_order_id: string | null; checkout_url: string | null; failure_code: string | null;
  issue_state: IssueState; issue_claimed_at: number | null; created_at: number; updated_at: number;
}

const DDL = `
CREATE TABLE IF NOT EXISTS consents (
  consent_id TEXT PRIMARY KEY, approval_id TEXT NOT NULL, terms_hash TEXT NOT NULL, max_txn_paise INTEGER NOT NULL,
  expires_at TEXT NOT NULL, return_url TEXT NOT NULL, status TEXT NOT NULL, terms_binding TEXT NOT NULL,
  provider_ref TEXT NOT NULL, state TEXT NOT NULL UNIQUE, grant_id TEXT, grant_token TEXT, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS mandates (
  mandate_id TEXT PRIMARY KEY, approval_id TEXT NOT NULL, consent_id TEXT NOT NULL REFERENCES consents(consent_id),
  amount_paise INTEGER NOT NULL, rail TEXT NOT NULL, status TEXT NOT NULL, provider_ref TEXT, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS payments (
  payment_id TEXT PRIMARY KEY, approval_id TEXT NOT NULL, idempotency_key TEXT NOT NULL UNIQUE, fingerprint TEXT NOT NULL,
  quote_ref TEXT NOT NULL, pay_url TEXT NOT NULL, terms_hash TEXT NOT NULL, amount_paise INTEGER NOT NULL, mode TEXT NOT NULL,
  status TEXT NOT NULL, p3p_receipt TEXT, pine_order_id TEXT, checkout_url TEXT, failure_code TEXT,
  issue_state TEXT NOT NULL DEFAULT 'none', issue_claimed_at INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
`;

export class Store {
  private db: DatabaseSync;
  private cols = new Map<string, Set<string>>();

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA journal_mode = WAL");
    this.db.exec(DDL);
    const has = (this.db.prepare("PRAGMA table_info(payments)").all() as unknown as { name: string }[]).some((r) => r.name === "issue_claimed_at");
    if (!has) this.db.exec("ALTER TABLE payments ADD COLUMN issue_claimed_at INTEGER"); // DBs created before the issuing lease
    for (const t of ["consents", "mandates", "payments"]) {
      const rows = this.db.prepare(`PRAGMA table_info(${t})`).all() as unknown as { name: string }[];
      this.cols.set(t, new Set(rows.map((r) => r.name)));
    }
  }

  allColumnNames(): string[] { return [...this.cols.values()].flatMap((s) => [...s]); }

  private insert(table: string, row: object): void {
    const keys = Object.keys(row);
    this.assertCols(table, keys);
    this.db.prepare(`INSERT INTO ${table} (${keys.join(",")}) VALUES (${keys.map((k) => "@" + k).join(",")})`).run(row as Record<string, SQLInputValue>);
  }
  private patch(table: string, pk: string, id: string, patch: object): void {
    const keys = Object.keys(patch);
    if (!keys.length) return;
    this.assertCols(table, keys);
    this.db.prepare(`UPDATE ${table} SET ${keys.map((k) => `${k}=@${k}`).join(",")} WHERE ${pk}=@__id`).run({ ...(patch as Record<string, SQLInputValue>), __id: id });
  }
  private assertCols(table: string, keys: string[]): void {
    const known = this.cols.get(table)!;
    for (const k of keys) if (!known.has(k)) throw new Error(`unknown column ${table}.${k}`);
  }

  insertConsent(r: ConsentRow): void { this.insert("consents", r); }
  getConsent(id: string): ConsentRow | undefined { return this.db.prepare("SELECT * FROM consents WHERE consent_id=?").get(id) as unknown as ConsentRow | undefined; }
  getConsentByState(state: string): ConsentRow | undefined { return this.db.prepare("SELECT * FROM consents WHERE state=?").get(state) as unknown as ConsentRow | undefined; }
  updateConsent(id: string, p: Partial<ConsentRow>): void { this.patch("consents", "consent_id", id, p); }

  insertMandate(r: MandateRow): void { this.insert("mandates", r); }
  getMandate(id: string): MandateRow | undefined { return this.db.prepare("SELECT * FROM mandates WHERE mandate_id=?").get(id) as unknown as MandateRow | undefined; }
  updateMandate(id: string, p: Partial<MandateRow>): void { this.patch("mandates", "mandate_id", id, p); }
  activeMandateForApproval(approvalId: string): MandateRow | undefined {
    return this.db.prepare("SELECT * FROM mandates WHERE approval_id=? AND status='active' ORDER BY created_at DESC LIMIT 1").get(approvalId) as unknown as MandateRow | undefined;
  }

  insertPayment(r: PaymentRow): void { this.insert("payments", r); }
  getPayment(id: string): PaymentRow | undefined { return this.db.prepare("SELECT * FROM payments WHERE payment_id=?").get(id) as unknown as PaymentRow | undefined; }
  getPaymentByKey(key: string): PaymentRow | undefined { return this.db.prepare("SELECT * FROM payments WHERE idempotency_key=?").get(key) as unknown as PaymentRow | undefined; }
  /** Webhook lookup: Pine order id, or a merchant reference (payment_id in checkout, quote_ref in P3P). */
  findPayment(q: { order_id?: string; ref?: string }): PaymentRow | undefined {
    return this.db.prepare(
      "SELECT * FROM payments WHERE (@o IS NOT NULL AND pine_order_id=@o) OR (@r IS NOT NULL AND (payment_id=@r OR quote_ref=@r)) ORDER BY created_at DESC LIMIT 1",
    ).get({ o: q.order_id ?? null, r: q.ref ?? null }) as unknown as PaymentRow | undefined;
  }
  updatePayment(id: string, p: Partial<PaymentRow>): void { this.patch("payments", "payment_id", id, p); }
  /**
   * Atomically takes the issue slot: none -> issuing, or over an `issuing` claim older than leaseMs
   * (its holder crashed). True for exactly one caller per lease window.
   */
  claimIssue(id: string, nowMs: number, leaseMs: number): boolean {
    return this.db.prepare(
      "UPDATE payments SET issue_state='issuing', issue_claimed_at=@n WHERE payment_id=@id AND (issue_state='none' OR (issue_state='issuing' AND (issue_claimed_at IS NULL OR issue_claimed_at<=@n-@l)))",
    ).run({ n: nowMs, id, l: leaseMs }).changes === 1;
  }

  toReceipt(p: PaymentRow): PaymentReceipt {
    return {
      payment_id: p.payment_id, amount_paise: p.amount_paise, created_at: new Date(p.created_at).toISOString(),
      mode: p.mode, status: p.status, p3p_receipt: p.p3p_receipt, pine_order_id: p.pine_order_id,
      checkout_url: p.checkout_url, failure_code: p.failure_code,
    };
  }
}
