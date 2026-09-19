// S07.1 live sandbox runner. One subcommand per runbook step (see README.md §5).
// NOT YET RUN: written before keys existed. SDK calls match p3p-server-sdk/p3p-client-sdk 1.3.0 type
// definitions; raw endpoints match the cited Pine docs. Response shapes are UNVERIFIED until the first run.
//
//   node --env-file-if-exists=.env live-sandbox.mjs <step> [arg]
//   (or: npm run live -- <step> [arg])
//
// Writes secret-free evidence to ./evidence/ and working state (incl. the grant token) to ./.spike-state.json.
// Both are gitignored. Review evidence before copying anything into docs/.
import { randomUUID, createHmac, timingSafeEqual } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import http from "node:http";
import {
  Amount, P3PEnvironment, PaymentGateway, PaymentMethod, PineLabsOnlineP3P,
} from "p3p-server-sdk";
import { PineLabsOnlineClient, decodeReceipt } from "p3p-client-sdk";
import { committedTermsHash, startMerchant } from "./merchant.mjs";

const BASE = P3PEnvironment.SANDBOX; // https://pluraluat.v2.pinepg.in
const STATE_FILE = new URL("./.spike-state.json", import.meta.url);
const EVIDENCE_DIR = new URL("./evidence/", import.meta.url);

// ---------- env ----------
// Root .env uses PINE_*; the SDK docs use PINELABS_*. Accept both.
const ALIAS = { PINELABS_CLIENT_ID: "PINE_CLIENT_ID", PINELABS_CLIENT_SECRET: "PINE_CLIENT_SECRET", PINELABS_MERCHANT_ID: "PINE_MERCHANT_ID" };
const env = (k, d) => process.env[k]?.trim() || (ALIAS[k] && process.env[ALIAS[k]]?.trim()) || d;
function need(...keys) {
  const missing = keys.filter((k) => !env(k));
  if (missing.length) {
    console.error(`Missing env: ${missing.join(", ")}  (copy .env.example to .env and fill it)`);
    process.exit(2);
  }
}
const AMOUNT = Number(env("SPIKE_AMOUNT_PAISE", "2450000"));
const METHOD = PaymentMethod[env("SPIKE_PAYMENT_METHOD", "OTM")];
const MOBILE = () => env("SPIKE_MOBILE");
const GRANTEX_BASE = env("GRANTEX_BASE_URL", "https://api.grantex.dev");
const AGENT_ID = () => env("GRANTEX_AGENT_ID");
const AGENT_DID = () => env("GRANTEX_AGENT_DID") ?? `did:grantex:${AGENT_ID()}`;

// ---------- state / evidence ----------
const loadState = () => (existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, "utf8")) : {});
const saveState = (patch) => writeFileSync(STATE_FILE, JSON.stringify({ ...loadState(), ...patch }, null, 2));
const SECRET_KEY = /token|secret|authorization|api[-_]?key|password|customer[-_]?key|code_verifier/i;
const PII_KEY = /mobile|phone|vpa|email|first_name|last_name|address|card_number|pan/i;
function redact(v, key = "") {
  if (Array.isArray(v)) return v.map((x) => redact(x, key));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, redact(x, k)]));
  if (typeof v === "string" && SECRET_KEY.test(key) && !/_id$|^token_id$|challenge/i.test(key)) return "<redacted>";
  if (typeof v === "string" && PII_KEY.test(key)) return v.length > 4 ? `${"*".repeat(v.length - 4)}${v.slice(-4)}` : "****";
  return v;
}
function evidence(name, obj) {
  mkdirSync(EVIDENCE_DIR, { recursive: true });
  const file = new URL(`${name}.json`, EVIDENCE_DIR);
  writeFileSync(file, JSON.stringify({ recorded_at: new Date().toISOString(), ...redact(obj) }, null, 2));
  console.log(`evidence -> services/payments/spike/evidence/${name}.json`);
}
const show = (label, obj) => console.log(`${label}:`, JSON.stringify(redact(obj), null, 2));

// ---------- SDK instances ----------
function serverConfig({ withGrantex = true } = {}) {
  const s = loadState();
  return {
    clientId: env("PINELABS_CLIENT_ID"),
    clientSecret: env("PINELABS_CLIENT_SECRET"),
    merchantId: env("PINELABS_MERCHANT_ID"),
    env: BASE,
    realm: BASE,
    paymentGateway: PaymentGateway.PineLabsOnline,
    availablePaymentMethods: [METHOD],
    ...(withGrantex && env("GRANTEX_API_KEY") ? {
      grantex: {
        enforceGrant: !!s.grantToken,
        agentId: AGENT_DID(),
        ...(env("GRANTEX_ISSUER") ? { issuer: env("GRANTEX_ISSUER") } : {}),
        requiredScopes: ["mpp:payment:initiate"],
        // budget enforcement only if a budget was allocated in `consent`
        debitBudgetBeforeChallenge: !!s.budgetAllocated,
        hosted: { apiKey: env("GRANTEX_API_KEY"), baseUrl: GRANTEX_BASE },
      },
    } : {}),
  };
}
const server = (opts) => PineLabsOnlineP3P.create(serverConfig(opts));

// Raw Pine call for endpoints the P3P SDK does not wrap (Orders / hosted checkout fallback).
let cachedToken;
async function pineToken() {
  if (cachedToken) return cachedToken;
  const r = await fetch(`${BASE}/api/auth/v1/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json", "Request-ID": randomUUID(), "Request-Timestamp": new Date().toISOString() },
    body: JSON.stringify({ client_id: env("PINELABS_CLIENT_ID"), client_secret: env("PINELABS_CLIENT_SECRET"), grant_type: "client_credentials" }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(`token HTTP ${r.status}`), { body });
  cachedToken = body.access_token ?? body.data?.access_token;
  return cachedToken;
}
async function pine(method, path, body) {
  const r = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${await pineToken()}`, "Content-Type": "application/json", Accept: "application/json",
      "Request-ID": randomUUID(), "Request-Timestamp": new Date().toISOString(),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => null) };
}

function quote() {
  const s = loadState();
  if (!s.quote) {
    need("SPIKE_TERMS_HASH");
    saveState({ quote: { quote_ref: `Q-SPIKE-${Date.now()}`, premium_paise: AMOUNT, terms_hash: env("SPIKE_TERMS_HASH") } });
  }
  return loadState().quote;
}

// ---------- steps ----------
const steps = {
  // Step 1: client_credentials token
  async token() {
    need("PINELABS_CLIENT_ID", "PINELABS_CLIENT_SECRET");
    const started = Date.now();
    const r = await fetch(`${BASE}/api/auth/v1/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", "Request-ID": randomUUID(), "Request-Timestamp": new Date().toISOString() },
      body: JSON.stringify({ client_id: env("PINELABS_CLIENT_ID"), client_secret: env("PINELABS_CLIENT_SECRET"), grant_type: "client_credentials" }),
    });
    const body = await r.json().catch(() => null);
    console.log(`HTTP ${r.status} in ${Date.now() - started} ms`);
    show("body", body);
    evidence("01-token", { http_status: r.status, response_keys: body ? Object.keys(body.data ?? body) : [], body });
  },

  // Step 2: Grantex consent (hosted page) -> code -> grant token
  async consent() {
    need("GRANTEX_API_KEY", "GRANTEX_AGENT_ID", "PINELABS_CLIENT_ID", "PINELABS_CLIENT_SECRET");
    const q = quote();
    const port = Number(env("SPIKE_CALLBACK_PORT", "8787"));
    const state = randomUUID();
    // Hosted Grantex rejects http:// redirect URIs ("HTTP URLs are disabled; use HTTPS"), so the callback needs an
    // HTTPS URL (tunnel) via SPIKE_REDIRECT_URI. Without it, no redirectUri is sent and the consent page shows the code.
    const redirectUri = env("SPIKE_REDIRECT_URI") ? `${env("SPIKE_REDIRECT_URI")}?state=${state}` : undefined;
    // Live finding (2026-09-20): Grantex rejects a specific `max_txn_paise:<n>` scope with INVALID_SCOPE unless the agent
    // was registered with that exact scope; the registered wildcard `max_txn_paise:*` is accepted. So the per-payment cap
    // is enforced by budget allocation (SPIKE_ALLOCATE_BUDGET=1), and SPIKE_SPECIFIC_CAP_SCOPE=1 retries the specific form.
    const capScope = env("SPIKE_SPECIFIC_CAP_SCOPE") === "1" ? String(q.premium_paise) : "*";
    const scopes = ["mpp:payment:initiate", `mpp:payment:max_txn_paise:${capScope}`];
    // Q2 probe: does hosted Grantex accept a custom scope carrying the terms hash?
    if (env("SPIKE_TRY_TERMS_SCOPE") === "1") scopes.push(`coverageos:terms_hash:${q.terms_hash.replace(/^sha256:/, "")}`);
    const p3p = server({ withGrantex: true });
    let auth;
    try {
      auth = await p3p.createGrantexAuthorization({ userId: "coverageos-spike-user", agentId: AGENT_ID(), scopes, ...(redirectUri ? { redirectUri } : {}), expiresIn: "24h" });
    } catch (e) {
      show("createGrantexAuthorization failed", { message: e.message, status: e.status, code: e.code, details: e.details?.message });
      evidence("02-consent-error", { scopes, message: e.message, status: e.status, code: e.code });
      process.exit(1);
    }
    show("authorization", { ...auth, raw: auth.raw });
    evidence("02-consent-authorize", { scopes, redirectUri, authorization: auth });
    let code = auth.raw?.code; // sandbox / policy auto-approve returns code immediately (grantex.dev)
    if (!code) {
      console.log(`\nOpen in a browser and approve:\n  ${auth.consentUrl}\nWaiting for redirect on ${redirectUri} (5 min)...`);
      code = await new Promise((resolve, reject) => {
        const srv = http.createServer((req, res) => {
          const u = new URL(req.url, `http://localhost:${port}`);
          if (u.pathname !== "/grantex/callback") return res.writeHead(404).end();
          res.end("CoverageOS spike: consent received, you can close this tab.");
          srv.close();
          evidence("02-consent-callback", { query_keys: [...u.searchParams.keys()], state_matches: u.searchParams.get("state") === state });
          u.searchParams.get("code") ? resolve(u.searchParams.get("code")) : reject(new Error(`no code in callback: ${u.search}`));
        }).listen(port);
        setTimeout(() => { srv.close(); reject(new Error("timed out waiting for consent callback")); }, 300_000);
      });
    } else {
      console.log("Grantex returned a code immediately (sandbox auto-approve). Hosted page NOT exercised.");
    }
    await steps.exchange(code);
  },

  async exchange(code) {
    need("GRANTEX_API_KEY", "GRANTEX_AGENT_ID");
    if (!code) throw new Error("usage: exchange <code>");
    const p3p = server({ withGrantex: true });
    // Live finding: the P3P SDK's exchangeGrantexCode cannot send redirectUri, so a code issued for a redirect flow fails with
    // REDIRECT_URI_MISMATCH. Exchange through the raw Grantex API when a redirect URI was used.
    const redirectUri = env("GRANTEX_REDIRECT_URI", "https://example.com/grantex/callback");
    const rawRes = await fetch(`${GRANTEX_BASE}/v1/token`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env("GRANTEX_API_KEY")}`, "Content-Type": "application/json", "User-Agent": "coverageos-spike" },
      body: JSON.stringify({ code, agentId: AGENT_ID(), redirectUri }),
    });
    const raw = await rawRes.json();
    if (!rawRes.ok) throw new Error(`exchange failed ${rawRes.status}: ${raw.message ?? JSON.stringify(raw)}`);
    const g = { ...raw, raw };
    const claims = JSON.parse(Buffer.from(g.grantToken.split(".")[1] ?? "", "base64url").toString() || "{}");
    saveState({ grantToken: g.grantToken, grantId: g.grantId });
    show("grant", { grantId: g.grantId, scopes: g.scopes, expiresAt: g.expiresAt, jwt_claims: claims });
    evidence("02-consent-grant", { grantId: g.grantId, scopes: g.scopes, expiresAt: g.expiresAt, jwt_claims: claims, raw_keys: Object.keys(g.raw) });
    if (env("SPIKE_ALLOCATE_BUDGET") === "1") {
      const b = await p3p.allocateGrantexBudget({ grantId: g.grantId, initialBudget: quote().premium_paise, currency: "INR" });
      saveState({ budgetAllocated: true });
      show("budget", b);
    }
  },

  // Step 3: mandate (OTM by default; CARD = P3P card pre-auth fallback)
  async mandate() {
    need("PINELABS_CLIENT_ID", "PINELABS_CLIENT_SECRET", "SPIKE_MOBILE");
    const q = quote();
    const p3p = server({ withGrantex: false });
    const opts = {
      paymentMethod: METHOD,
      mobileNumber: MOBILE(),
      amount: new Amount(q.premium_paise, "INR"),
      validityInDays: Number(env("SPIKE_VALIDITY_DAYS", "7")),
      description: `CoverageOS spike ${q.quote_ref}`,
      idempotencyKey: `mandate-${q.quote_ref}`,
      merchantMetadata: { quote_ref: q.quote_ref, terms_hash: q.terms_hash }, // does Pine persist/echo this? (Q2b)
      ...(env("SPIKE_CALLBACK_URL") ? { callbackUrl: env("SPIKE_CALLBACK_URL") } : {}),
    };
    try {
      const m = METHOD === PaymentMethod.CARD ? await p3p.createPreAuthorization(opts) : await p3p.createMandate(opts);
      const id = m.mandate_id ?? m.payment_method_reference_id;
      saveState({ mandateId: id });
      show("mandate", { ...m, raw: m.raw });
      console.log(`\nmandate id: ${id}`);
      const link = m.challenge?.deep_link || m.redirect_url || m.challenge_url;
      if (link) console.log(`approve via: ${link}\n(UPI: render as QR, e.g. \`npx qrcode '<link>'\`; CARD: open in browser, use a test card)`);
      evidence(`03-mandate-create-${METHOD}`, { request: { ...opts, amount: opts.amount }, response: m });
    } catch (e) {
      show("create mandate failed", { message: e.message, code: e.code, status: e.status ?? e.httpStatus, details: e.details });
      evidence(`03-mandate-create-${METHOD}-error`, { message: e.message, code: e.code, details: e.details });
      process.exit(1);
    }
  },

  async "mandate-status"(wait) {
    need("PINELABS_CLIENT_ID", "PINELABS_CLIENT_SECRET");
    const id = loadState().mandateId;
    const p3p = server({ withGrantex: false });
    const deadline = Date.now() + (wait === "--wait" ? 300_000 : 0);
    let m;
    do {
      m = await p3p.getMandate(id);
      console.log(`${new Date().toISOString()} ${id} payment_status=${m.payment_status} order_status=${m.order_status}`);
      if (/ACTIVE|APPROVED|SUCCESS|FAILED|EXPIRED|REJECTED/i.test(m.payment_status)) break;
      if (Date.now() < deadline) await new Promise((r) => setTimeout(r, 3000));
    } while (Date.now() < deadline);
    show("mandate", { ...m, raw: m.raw });
    evidence("03-mandate-status", { mandate: m });
  },

  // Step 4 + 5: local insurer-sim merchant + real 402 -> credential -> 200 against UAT
  async pay() {
    need("PINELABS_CLIENT_ID", "PINELABS_CLIENT_SECRET", "SPIKE_MOBILE");
    const s = loadState();
    const q = quote();
    let decisionSeen;
    const merchant = await startMerchant({ quote: q, getConfig: () => serverConfig({ withGrantex: !!s.grantToken }), onDecision: (d) => (decisionSeen = d) });
    let challengeSeen;
    const client = PineLabsOnlineClient.create({
      clientId: env("PINELABS_CLIENT_ID"),
      clientSecret: env("PINELABS_CLIENT_SECRET"),
      env: BASE,
      onChallenge: (ch) => {
        challengeSeen = ch;
        if (committedTermsHash(ch) !== q.terms_hash) throw new Error("CHALLENGE_TERMS_MISMATCH");
      },
    });
    const started = Date.now();
    try {
      const r = await client.post(merchant.url, { headers: { "X-CoverageOS-Terms-Hash": q.terms_hash } }, {
        mobileNumber: MOBILE(),
        paymentMethod: METHOD,
        ...(s.mandateId ? { paymentMethodReferenceId: s.mandateId } : {}),
        ...(s.grantToken ? { grantexToken: s.grantToken } : {}),
      });
      const receiptHeader = r.headers.get("payment-receipt");
      const body = await r.json().catch(() => null);
      console.log(`HTTP ${r.status} in ${Date.now() - started} ms`);
      show("challenge", challengeSeen);
      show("response body", body);
      if (receiptHeader) show("receipt (decoded)", decodeReceipt(receiptHeader));
      if (decisionSeen?.captureResult) show("captureResult (raw Pine debit payload)", decisionSeen.captureResult);
      evidence("04-pay", {
        http_status: r.status, elapsed_ms: Date.now() - started, challenge: challengeSeen,
        decision_action: decisionSeen?.action, problem: decisionSeen?.problemDetails,
        capture_result: decisionSeen?.captureResult, receipt_header: receiptHeader,
        receipt_decoded: receiptHeader ? decodeReceipt(receiptHeader) : null, body,
      });
      if (r.status === 202) console.log(`pending: run \`debit-status ${q.quote_ref}\``);
    } catch (e) {
      show("pay failed", { message: e.message, code: e.code, status: e.status, details: e.details, challenge: challengeSeen });
      evidence("04-pay-error", { message: e.message, code: e.code, details: e.details, challenge: challengeSeen, decision: decisionSeen });
      process.exitCode = 1;
    } finally {
      await merchant.close();
    }
  },

  async "debit-status"(key) {
    need("PINELABS_CLIENT_ID", "PINELABS_CLIENT_SECRET");
    const k = key ?? loadState().quote?.quote_ref;
    const d = await server({ withGrantex: false }).getDebitStatus(k);
    show("debit", d);
    evidence("05-debit-status", { idempotency_key: k, debit: d });
  },

  async "mandate-revoke"() {
    need("PINELABS_CLIENT_ID", "PINELABS_CLIENT_SECRET");
    const r = await server({ withGrantex: false }).revokeMandate({ paymentMethod: METHOD, paymentMethodReferenceId: loadState().mandateId });
    show("revoke", r);
    evidence("03-mandate-revoke", { revoke: r });
  },

  // Step 6: webhook capture + signature check (needs a public tunnel to this port; see README)
  async "webhook-listen"() {
    const port = Number(env("SPIKE_WEBHOOK_PORT", "8788"));
    let n = 0;
    http.createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        n += 1;
        const id = req.headers["webhook-id"], ts = req.headers["webhook-timestamp"], sig = req.headers["webhook-signature"] ?? "";
        let verified = "no PINE_WEBHOOK_SECRET set";
        if (env("PINE_WEBHOOK_SECRET")) {
          const expected = createHmac("sha256", Buffer.from(env("PINE_WEBHOOK_SECRET"), "base64")).update(`${id}.${ts}.${raw}`).digest("base64");
          verified = String(sig).split(" ").some((p) => {
            const v = p.split(",")[1] ?? "";
            return v.length === expected.length && timingSafeEqual(Buffer.from(v), Buffer.from(expected));
          });
        }
        let body; try { body = JSON.parse(raw); } catch { body = raw; }
        console.log(`#${n} ${req.method} ${req.url} event=${body?.event_type} signature_verified=${verified}`);
        evidence(`06-webhook-${n}`, { path: req.url, headers: { "webhook-id": id, "webhook-timestamp": ts, "has-webhook-signature": !!sig }, signature_verified: verified, body });
        res.writeHead(200).end("ok");
      });
    }).listen(port, () => console.log(`listening on :${port} (expose with a tunnel, register URL in dashboard)`));
  },

  // Fallback B: Orders API hosted checkout, card pre-auth -> capture | cancel (non-P3P)
  async "checkout-create"() {
    need("PINELABS_CLIENT_ID", "PINELABS_CLIENT_SECRET");
    const q = quote();
    const req = {
      merchant_order_reference: `${q.quote_ref}-co`,
      order_amount: { value: q.premium_paise, currency: "INR" },
      integration_mode: "REDIRECT",
      pre_auth: env("SPIKE_PRE_AUTH", "1") === "1",
      allowed_payment_methods: env("SPIKE_ALLOWED_METHODS", "CARD").split(","),
      callback_url: env("SPIKE_CALLBACK_URL", "https://example.com/coverageos/checkout-return"),
      merchant_metadata: { quote_ref: q.quote_ref, terms_hash: q.terms_hash },
      ...(MOBILE() ? { purchase_details: { customer: { mobile_number: MOBILE(), country_code: "91" } } } : {}),
    };
    const r = await pine("POST", "/api/checkout/v1/orders", req);
    const orderId = r.body?.order_id ?? r.body?.data?.order_id;
    if (orderId) saveState({ orderId });
    show(`HTTP ${r.status}`, r.body);
    console.log(`\nredirect_url: ${r.body?.redirect_url ?? r.body?.data?.redirect_url ?? "(none)"}`);
    evidence("07-checkout-create", { request: req, http_status: r.status, response: r.body });
  },
  async "order-status"(id) {
    const r = await pine("GET", `/api/pay/v1/orders/${id ?? loadState().orderId}`);
    show(`HTTP ${r.status}`, r.body);
    evidence("07-order-status", { http_status: r.status, response: r.body });
  },
  async "order-capture"(id) {
    const q = quote();
    const r = await pine("PUT", `/api/pay/v1/orders/${id ?? loadState().orderId}/capture`, {
      merchant_capture_reference: `${q.quote_ref}-cap`, capture_amount: { value: q.premium_paise, currency: "INR" },
    });
    show(`HTTP ${r.status}`, r.body);
    evidence("07-order-capture", { http_status: r.status, response: r.body });
  },
  async "order-cancel"(id) {
    const r = await pine("PUT", `/api/pay/v1/orders/${id ?? loadState().orderId}/cancel`);
    show(`HTTP ${r.status}`, r.body);
    evidence("07-order-cancel", { http_status: r.status, response: r.body });
  },

  async reset() {
    writeFileSync(STATE_FILE, "{}");
    console.log("state cleared (new quote_ref on next step)");
  },
};

const [step, arg] = process.argv.slice(2);
if (!steps[step]) {
  console.log(`steps: ${Object.keys(steps).join(" | ")}`);
  process.exit(step ? 2 : 0);
}
try {
  await steps[step](arg);
} catch (e) {
  show("error", { message: e.message, code: e.code, status: e.status ?? e.httpStatus, body: e.body, details: e.details });
  process.exitCode = 1;
}
