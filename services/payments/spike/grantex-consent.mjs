// Creates a Grantex consent request and prints the hosted approval URL.
//   node --env-file=../../../.env grantex-consent.mjs           -> prints the consent URL
// After you approve in the browser, Grantex redirects to REDIRECT_URI?code=...&state=...; copy `code` from the address bar, then:
//   node --env-file=../../../.env live-sandbox.mjs exchange <code>
//
// Why the extra setup (2026-09-20 findings): the Grantex account is `mode: live`, so approval always goes through the hosted
// consent page and needs a passkey for the principal (register once with grantex-passkey-console.js). The redirect URI must be
// HTTPS, registered on the agent, and `state` must be >= 32 characters.
import { randomUUID } from "node:crypto";

const key = process.env.GRANTEX_API_KEY;
const agentId = process.env.GRANTEX_AGENT_ID;
const base = process.env.GRANTEX_BASE_URL ?? "https://api.grantex.dev";
const redirectUri = process.env.GRANTEX_REDIRECT_URI ?? "https://example.com/grantex/callback";
const principalId = process.env.GRANTEX_PRINCIPAL_ID ?? "coverageos-spike-user";
if (!key || !agentId) throw new Error("Set GRANTEX_API_KEY and GRANTEX_AGENT_ID in .env");

const headers = { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "User-Agent": "coverageos-spike" };
const call = async (method, path, body) => {
  const r = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, json, text };
};

// Make sure the redirect URI is registered on the agent (idempotent).
const agent = await call("GET", `/v1/agents/${agentId}`);
const uris = agent.json?.redirectUris ?? [];
if (!uris.includes(redirectUri)) {
  const patched = await call("PATCH", `/v1/agents/${agentId}`, { redirectUris: [...uris, redirectUri] });
  console.log("registered redirect URI on agent:", patched.status);
}

const state = randomUUID() + randomUUID().slice(0, 8);
const auth = await call("POST", "/v1/authorize", {
  agentId,
  principalId,
  scopes: ["mpp:payment:initiate", "mpp:payment:max_txn_paise:*"],
  expiresIn: "24h",
  redirectUri,
  state,
});
if (auth.status !== 201) {
  console.error("authorize failed:", auth.status, auth.json?.message ?? auth.text);
  process.exit(1);
}
console.log("\nOpen this URL in your browser and approve (expires soon, so do it now):\n");
console.log("  " + auth.json.consentUrl);
console.log(`\nAfter approval the browser lands on ${redirectUri}?code=...&state=... (the page itself will 404; that is fine).`);
console.log("Copy the value of `code` from the address bar, then run:\n  node --env-file=../../../.env live-sandbox.mjs exchange <code>");
