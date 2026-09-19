// One-time passkey registration for the Grantex principal, run in the browser DevTools console.
//
// 1. Open the consent URL printed by grantex-consent.mjs (it must be on grantex.dev, the passkey's relying-party domain).
// 2. Open DevTools > Console, paste this whole file, press Enter.
// 3. Enter your Grantex API key when prompted (it is only sent to grantex.dev, and only in this tab).
// 4. Approve the browser or OS passkey prompt (Touch ID, Windows Hello, or a phone).
// 5. Reload the consent page and click Approve. It now asks for the same passkey and then redirects with `code`.
(async () => {
  const principalId = "coverageos-spike-user";
  const key = prompt("Grantex API key (sent only to grantex.dev)");
  if (!key) return console.log("cancelled");
  const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  const u8 = (s) => { const n = String(s).replace(/-/g, "+").replace(/_/g, "/"); return Uint8Array.from(atob(n + "=".repeat((4 - (n.length % 4)) % 4)), (c) => c.charCodeAt(0)); };
  const headers = { "Content-Type": "application/json", Authorization: "Bearer " + key };

  const optRes = await fetch("/v1/webauthn/register/options", { method: "POST", headers, body: JSON.stringify({ principalId }) });
  if (!optRes.ok) return console.error("options failed", optRes.status, await optRes.text());
  const opts = await optRes.json();
  const pk = opts.publicKey;
  pk.challenge = u8(pk.challenge);
  pk.user.id = u8(pk.user.id);
  (pk.excludeCredentials || []).forEach((c) => { c.id = u8(c.id); });

  const cred = await navigator.credentials.create({ publicKey: pk });
  const response = {
    id: cred.id,
    rawId: b64u(cred.rawId),
    type: cred.type,
    response: {
      clientDataJSON: b64u(cred.response.clientDataJSON),
      attestationObject: b64u(cred.response.attestationObject),
      transports: cred.response.getTransports ? cred.response.getTransports() : [],
    },
    authenticatorAttachment: cred.authenticatorAttachment || undefined,
  };
  const verRes = await fetch("/v1/webauthn/register/verify", { method: "POST", headers, body: JSON.stringify({ challengeId: opts.challengeId, response }) });
  console.log("register/verify:", verRes.status, await verRes.text());
})();
