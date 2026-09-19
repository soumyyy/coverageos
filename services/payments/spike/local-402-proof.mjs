// S07.1 local proof: one full P3P 402 -> credential -> 200 cycle with NO Pine credentials.
//
// What is REAL here (unmodified npm code, p3p-client-sdk@1.3.0 / p3p-server-sdk@1.3.0):
//   - server: decidePayment() challenge generation (HMAC), credential verification, Grantex scope
//     checks, capture-request construction, Payment-Receipt construction
//   - client: PineLabsOnlineClient 402 interception, challenge decode/validate, credential build, retry
//   - a real HTTP merchant route on 127.0.0.1 shaped like insurer-sim (S10 §5), in ./merchant.mjs
//
// What is STUBBED (the only thing that needs Pine credentials):
//   - Pine's HTTP endpoints POST /api/auth/v1/token, POST /mpp/v1/token, POST /mpp/v1/debit.
//     Both SDKs accept an injected `fetch` (PineLabsOnlineServerConfig.fetch / PineLabsOnlineClientConfig.fetch);
//     we route https://pluraluat.v2.pinepg.in/* to an in-process fake. The fake's response SHAPES are
//     inferred from the SDK parsers (dist/utils/parsers.js), NOT from Pine docs -> UNVERIFIED until the live run.
//   - The Grantex grant is a fake verifier (ServerGrantexConfig.verifier, an official test hook).
//
// Run: npm install && npm run proof      (exit code 0 = all checks passed)

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { P3PEnvironment, PaymentGateway, PaymentMethod } from "p3p-server-sdk";
import { PineLabsOnlineClient, decodeReceipt } from "p3p-client-sdk";
import { committedTermsHash, startMerchant } from "./merchant.mjs";

const PINE_UAT = P3PEnvironment.SANDBOX; // "https://pluraluat.v2.pinepg.in"
const PLACEHOLDER_ID = "placeholder-client-id";
const PLACEHOLDER_SECRET = "placeholder-client-secret-not-real";
const MOBILE = "9999999999"; // placeholder, never sent anywhere real

// ---------------------------------------------------------------------------------------------
// Tiny test harness
// ---------------------------------------------------------------------------------------------
const results = [];
function check(name, cond, detail = "") {
  results.push({ name, ok: !!cond });
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? `  -- ${detail}` : ""}`);
}
const b64urlJson = (s) => JSON.parse(Buffer.from(s, "base64url").toString("utf8"));

// ---------------------------------------------------------------------------------------------
// Fake Pine (only reached through injected fetch). Records every call.
// ---------------------------------------------------------------------------------------------
const pineCalls = [];
let debitSeq = 0;
async function fakePine(url, init) {
  const path = new URL(url).pathname;
  const body = init?.body ? JSON.parse(init.body) : undefined;
  const headers = Object.fromEntries(new Headers(init?.headers ?? {}).entries());
  pineCalls.push({ path, body, headers });
  const json = (status, obj) =>
    new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json" } });

  if (path === "/api/auth/v1/token") {
    // Documented shape: {access_token, expires_at}
    // https://www.pinelabs.com/docs/online-payments/api/authentication/generate-token
    return json(200, { access_token: "fake-access-token", expires_at: new Date(Date.now() + 3600e3).toISOString() });
  }
  if (path === "/mpp/v1/token") {
    // UNVERIFIED shape: client parseToken() reads payment_token|scoped_token|token and payment_method_reference_id.
    return json(200, {
      payment_token: `ptok_${body.challenge_id.slice(3, 15)}`,
      payment_method: body.payment_method,
      payment_method_reference_id: "otm_fake_mandate_1",
      challenge_id: body.challenge_id,
      payment_amount: body.payment_amount,
    });
  }
  if (path === "/mpp/v1/debit") {
    // UNVERIFIED shape: receipt-builder reads capture_id|merchant_payment_debit_reference, order_id,
    // merchant_order_reference, amount{value,currency}, settled_at, status.
    debitSeq += 1;
    return json(200, {
      status: "SUCCESS",
      capture_id: `cap_fake_${debitSeq}`,
      order_id: `v1-fake-order-${debitSeq}`,
      merchant_order_reference: body.merchant_order_reference,
      amount: body.payment_amount,
      settled_at: new Date().toISOString(),
      payment_method: body.payment_method,
    });
  }
  return json(404, { code: "NOT_FOUND", message: `fake Pine has no ${path}` });
}
// Routes Pine URLs to the fake, everything else (our local merchant) to the real network stack.
const routedFetch = (input, init) => {
  const url = typeof input === "string" ? input : input.url ?? String(input);
  return url.startsWith(PINE_UAT) ? fakePine(url, init) : fetch(input, init);
};

// ---------------------------------------------------------------------------------------------
// Minimal insurer-sim P3P merchant route (S10 §5): POST /v1/quotes/:quote_ref/pay
// ---------------------------------------------------------------------------------------------
const sha256 = (s) => "sha256:" + createHash("sha256").update(s).digest("hex");
const QUOTE = {
  quote_ref: "Q-DEMO-1",
  premium_paise: 2_450_000, // Rs 24,500: inside the documented UAT UPI "success" band (Rs 100-50,000)
  terms_hash: sha256("final-terms-fixture-v1"),
};
const OTHER_HASH = sha256("final-terms-fixture-MUTATED");

// The grant our fake Grantex verifier returns; tests mutate it.
let fakeGrant = null;

function serverConfig({ requireTermsScope = false } = {}) {
  return {
    clientId: PLACEHOLDER_ID,
    clientSecret: PLACEHOLDER_SECRET,
    env: PINE_UAT,
    realm: PINE_UAT,
    paymentGateway: PaymentGateway.PineLabsOnline,
    availablePaymentMethods: [PaymentMethod.OTM],
    maxRetries: 0,
    fetch: routedFetch,
    grantex: {
      enforceGrant: true,
      agentId: "did:grantex:ag_fake",
      requiredScopes: [
        "mpp:payment:initiate",
        // Candidate terms binding via Grantex scope (UNVERIFIED that hosted Grantex accepts custom scopes):
        ...(requireTermsScope ? [`coverageos:terms_hash:${QUOTE.terms_hash.slice(7)}`] : []),
      ],
      verifier: {
        async verify() {
          return fakeGrant ? { valid: true, grant: fakeGrant } : { valid: false, error: "no grant" };
        },
      },
    },
  };
}

let requireTermsScope = false;
const merchant = await startMerchant({ quote: QUOTE, getConfig: () => serverConfig({ requireTermsScope }) });
const PAY_URL = merchant.url;

// ---------------------------------------------------------------------------------------------
// Client (the CoverageOS payments agent)
// ---------------------------------------------------------------------------------------------
let seenChallenge = null;
let approvedTermsHash = QUOTE.terms_hash;
const client = PineLabsOnlineClient.create({
  clientId: PLACEHOLDER_ID,
  clientSecret: PLACEHOLDER_SECRET,
  env: PINE_UAT,
  maxRetries: 0,
  fetch: routedFetch,
  // Agent-side guard: refuse to create a Pine token unless the merchant's signed challenge commits to the
  // terms hash the user approved. Throwing here aborts before POST /mpp/v1/token.
  onChallenge: (ch) => {
    seenChallenge = ch;
    const committed = committedTermsHash(ch);
    if (committed !== approvedTermsHash) throw new Error(`CHALLENGE_TERMS_MISMATCH committed=${committed}`);
  },
});
const ctx = { mobileNumber: MOBILE, paymentMethod: PaymentMethod.OTM, grantexToken: "fake.grant.jwt" };
const grantWith = (scopes) => ({
  tokenId: "tok1", grantId: "grnt_fake", principalId: "user_fake", agentDid: "did:grantex:ag_fake",
  developerId: "dev_fake", scopes, issuedAt: 0, expiresAt: 0,
});
const post = (headers = {}) =>
  client.post(PAY_URL, { headers: { "X-CoverageOS-Terms-Hash": QUOTE.terms_hash, ...headers } }, ctx);
const pineCallsSince = (n) => pineCalls.slice(n).map((c) => c.path);

console.log(`merchant: ${PAY_URL}\nquote: ${JSON.stringify(QUOTE)}\n`);

// 1. Raw unpaid request -> 402 with WWW-Authenticate: Payment <b64url challenge>
fakeGrant = grantWith(["mpp:payment:initiate", `mpp:payment:max_txn_paise:${QUOTE.premium_paise}`]);
{
  const r = await fetch(PAY_URL, {
    method: "POST",
    headers: { "X-CoverageOS-Terms-Hash": QUOTE.terms_hash, "X-Grantex-Token": "fake.grant.jwt" },
  });
  const www = r.headers.get("www-authenticate") ?? "";
  const ch = www.startsWith("Payment ") ? b64urlJson(www.slice(8)) : null;
  check("unpaid request returns 402 + WWW-Authenticate: Payment", r.status === 402 && !!ch);
  console.log("      challenge =", JSON.stringify(ch));
  console.log("      problem   =", JSON.stringify(await r.json()));
}

// 2. Full SDK cycle: 402 -> /mpp/v1/token -> retry with P3P-Credential -> /mpp/v1/debit -> 200 + Payment-Receipt
{
  const before = pineCalls.length;
  const r = await post();
  const receiptHeader = r.headers.get("payment-receipt");
  const receipt = receiptHeader ? decodeReceipt(receiptHeader) : null;
  const calls = pineCalls.slice(before);
  const tokenCall = calls.find((c) => c.path === "/mpp/v1/token");
  const debitCall = calls.find((c) => c.path === "/mpp/v1/debit");
  check("SDK cycle ends in 200 with Payment-Receipt", r.status === 200 && !!receipt, `status=${r.status}`);
  check(
    "Pine call sequence is auth -> token -> auth -> debit",
    JSON.stringify(calls.map((c) => c.path)) ===
      JSON.stringify(["/api/auth/v1/token", "/mpp/v1/token", "/api/auth/v1/token", "/mpp/v1/debit"]),
    calls.map((c) => c.path).join(", "),
  );
  check("token and debit carry the same challenge_id", tokenCall?.body.challenge_id === debitCall?.body.challenge_id && tokenCall?.body.challenge_id === seenChallenge?.id);
  check("debit amount = quote premium (paise)", debitCall?.body.payment_amount.value === QUOTE.premium_paise);
  check("debit Idempotency-Key = quote_ref", debitCall?.headers["idempotency-key"] === QUOTE.quote_ref);
  check("receipt.challengeId = challenge.id", receipt?.challengeId === seenChallenge?.id);
  check("receipt settlement = 24500.00 INR", receipt?.settlement.amount === "24500.00" && receipt?.settlement.currency === "INR");
  console.log("      /mpp/v1/token body =", JSON.stringify(tokenCall?.body));
  console.log("      /mpp/v1/debit body =", JSON.stringify(debitCall?.body));
  console.log("      /mpp/v1/debit hdrs =", JSON.stringify({ ...debitCall?.headers, authorization: "Bearer <redacted>" }));
  console.log("      Payment-Receipt    =", receiptHeader);
  console.log("      decoded receipt    =", JSON.stringify(receipt));
  const rawReceipt = b64urlJson(receiptHeader.slice(8));
  check("Payment-Receipt carries NO signature field (plain base64url JSON)", !Object.keys(rawReceipt).some((k) => /sig/i.test(k)), Object.keys(rawReceipt).join(","));

  // Terms binding audit: recompute challenge.id offline. The key is "p3p-challenge-v1:" + clientSecret
  // (p3p-server-sdk dist/utils/hmac.js), so only the merchant (insurer) can do this recomputation.
  const reqB64 = Buffer.from(JSON.stringify(seenChallenge.request)).toString("base64url");
  const recomputed = "ch_" + createHmac("sha256", "p3p-challenge-v1:" + PLACEHOLDER_SECRET)
    .update(`${seenChallenge.realm}|${seenChallenge.intent}|${reqB64}|${seenChallenge.expires}`).digest("hex");
  check("challenge.id = HMAC(realm|intent|b64(request incl. terms_hash)|expires) -- recomputed offline", recomputed === seenChallenge.id);
}

// 3. Merchant-side terms check: wrong X-CoverageOS-Terms-Hash -> 409 and zero Pine calls
{
  const before = pineCalls.length;
  const r = await post({ "X-CoverageOS-Terms-Hash": OTHER_HASH });
  check("terms mismatch at merchant -> 409 TERMS_HASH_MISMATCH, no Pine call", r.status === 409 && pineCallsSince(before).length === 0);
}

// 4. Agent-side terms check: merchant challenge commits to approved hash? If not, no token is minted.
{
  approvedTermsHash = OTHER_HASH; // pretend the user approved different terms than the insurer is charging for
  const before = pineCalls.length;
  let err = null;
  try { await post(); } catch (e) { err = e; }
  approvedTermsHash = QUOTE.terms_hash;
  check("agent refuses challenge whose resource commits to other terms; no /mpp/v1/token", /CHALLENGE_TERMS_MISMATCH/.test(err?.message ?? "") && !pineCallsSince(before).includes("/mpp/v1/token"), err?.message);
}

// 5. Tampered credential: alter the amount inside the echoed challenge -> HMAC fails -> fresh 402, no debit
{
  const r1 = await fetch(PAY_URL, { method: "POST", headers: { "X-CoverageOS-Terms-Hash": QUOTE.terms_hash, "X-Grantex-Token": "x" } });
  const ch = b64urlJson(r1.headers.get("www-authenticate").slice(8));
  ch.request.amount = "1.00";
  const forged = "Payment " + Buffer.from(JSON.stringify({ challenge: ch, source: MOBILE, payload: { type: "token", token: "ptok_forged", mobile_number: MOBILE, payment_method: "OTM" } })).toString("base64url");
  const before = pineCalls.length;
  const r2 = await fetch(PAY_URL, { method: "POST", headers: { "X-CoverageOS-Terms-Hash": QUOTE.terms_hash, "X-Grantex-Token": "x", "P3P-Credential": forged } });
  const pd = await r2.json();
  check("tampered challenge in credential -> 402, no debit", r2.status === 402 && !pineCallsSince(before).includes("/mpp/v1/debit"), pd.detail);
}

// 6. Grantex per-transaction cap: grant scope max_txn_paise below premium -> 403 before any challenge
{
  fakeGrant = grantWith(["mpp:payment:initiate", `mpp:payment:max_txn_paise:${QUOTE.premium_paise - 1}`]);
  const before = pineCalls.length;
  const r = await post();
  const pd = await r.json();
  check("grant max_txn_paise < premium -> 403 transaction-limit-exceeded, no Pine call", r.status === 403 && /transaction-limit-exceeded/.test(pd.type) && pineCallsSince(before).length === 0, pd.type);
}

// 7. Candidate grant-level terms binding: server requires scope coverageos:terms_hash:<hex>
{
  requireTermsScope = true;
  fakeGrant = grantWith(["mpp:payment:initiate", `mpp:payment:max_txn_paise:${QUOTE.premium_paise}`, `coverageos:terms_hash:${OTHER_HASH.slice(7)}`]);
  const r1 = await post();
  const pd1 = await r1.json();
  check("grant scoped to OTHER terms hash -> 403 grant-invalid", r1.status === 403 && /grant-invalid/.test(pd1.type), pd1.type);
  fakeGrant = grantWith(["mpp:payment:initiate", `mpp:payment:max_txn_paise:${QUOTE.premium_paise}`, `coverageos:terms_hash:${QUOTE.terms_hash.slice(7)}`]);
  const r2 = await post();
  check("grant scoped to SAME terms hash -> 200", r2.status === 200);
  requireTermsScope = false;
}

// 8. Pine webhook signature scheme, checked against Pine's own published example vector
//    https://www.pinelabs.com/docs/online-payments/developer-tools/webhooks/signature-verification
{
  const secretB64 = "YWJjMTIzNA=="; // base64("abc1234"), from the docs example
  const id = "msg_2nEfCaUDn9fynC9Kz2upo1QSydl";
  const ts = "1728543028";
  const body = '{"payload":"payload"}';
  const header = "v1,Ns46HrH+Nfu9dZtBUVvSLyrOD5JH0SAGlNo3M5yobfQ=";
  const expected = createHmac("sha256", Buffer.from(secretB64, "base64")).update(`${id}.${ts}.${body}`).digest("base64");
  const presented = header.split(" ").map((s) => s.split(",")).find(([v]) => v === "v1")?.[1] ?? "";
  const ok = presented.length === expected.length && timingSafeEqual(Buffer.from(presented), Buffer.from(expected));
  check("Pine webhook HMAC (id.timestamp.body, base64 secret) reproduces docs vector", ok, `computed=${expected}`);
}

await merchant.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
