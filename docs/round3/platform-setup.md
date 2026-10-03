# AgenticOrg setup sheet (what to click and paste)

Instance: https://agenticorg.hackathon.pinelabs.com, org "Ken's case competition". Our role is Developer | Operations,
so connectors we register are personal to our account, and Settings / API keys are not available.

Finding (2026-10-02): Register Connector only accepts copies of native connectors, named `<native>_<suffix>`; custom
HTTP connectors are rejected ("Unknown native connector"). Asked Ken how custom connectors should be registered.

## 1. Pine Labs (native connector, real Pine UAT)

Verified 2026-10-02: our UAT credentials get a token, create a hosted-checkout order and read it back through the
exact calls this connector makes.

Connectors -> Register Connector:

| Field | Value |
|---|---|
| Connector Name | `pinelabs_plural_coverage` |
| Base URL | `https://pluraluat.v2.pinepg.in/api` |
| Category | finance |
| Auth Type | OAuth2 |
| Client ID | `PINE_CLIENT_ID` from the repo `.env` |
| Client Secret | `PINE_CLIENT_SECRET` from the repo `.env` |
| Rate Limit | 60 |
| Extra config (JSON) | `{"merchant_id": "<PINE_MERCHANT_ID from .env>", "environment": "sandbox"}` |

Then press Health Check on the card. Expected: healthy (it fetches a token).

### If the card only says Unhealthy

Open the connector's detail page (click its name, or Edit if that is the route offered) and press **Test Connection**.
If it shows a specific error, record that message without credentials. **Deployed-UI check, 2 Oct:** the live
`ConnectorDetail-BmrFSHxa.js` handler reads `health.status` and `message` but ignores `error` and `health.error`.
It can therefore display only "Connection test failed" even when the API returns a useful reason. The inspected
repository version has better error handling than this deployed bundle; do not assume they match.

To obtain the actual result in the user's logged-in browser:

1. Open Developer Tools with Command-Option-I and select **Network**.
2. Clear the network list, then click **Test Connection** once.
3. Find the request ending `/connectors/<id>/test`, select **Response**, and record the HTTP status plus the
   response JSON's `tested`, `error`, `error_class` and `health` fields, if present.

Share only the relevant response fields. Do not share request headers, cookies, authorization tokens,
credential payloads or a full HAR export. This repeats the token/health probe; it does not create or pay an order.
Do not change credentials or register another connector until the response identifies the failure.

The local `PINE_CLIENT_ID` and `PINE_CLIENT_SECRET` were checked again on 2026-10-02: the sandbox token endpoint
returned HTTP 200 with an access token. This proves those local credentials work from the developer machine;
it does not prove the platform saved the same values or can reach Pine.

| Result | Next step |
|---|---|
| Invalid credentials / HTTP 401 | Check that the saved Client ID and Client Secret are the actual UAT values from `.env`, without the variable names, `=`, quotes or whitespace. |
| Missing encrypted credentials | Re-save the complete credential set through the connector form. If the error persists, ask the platform admin to check its credential vault. |
| Timeout / DNS / SSL error | Ask the platform admin to check its outbound connection to Pine UAT. Changing the prompt will not fix a network error. |
| Connection test passed | Refresh the list and continue with the KB and agent tests. |

Keep `environment` exactly `sandbox`. The native connector chooses its endpoint from this setting during
authentication, so changing the Base URL alone does not change its effective Pine endpoint. Do not use the
mock's `MOCK_PINE_*` credentials for the native connector.

Implementation references: [list health result](https://github.com/mishrasanjeev/agentic-org/blob/main/ui/src/pages/Connectors.tsx),
[detail Test Connection](https://github.com/mishrasanjeev/agentic-org/blob/main/ui/src/pages/ConnectorDetail.tsx),
[native Pine authentication](https://github.com/mishrasanjeev/agentic-org/blob/main/connectors/finance/pinelabs_plural.py).
These describe the inspected source; a deployed build may differ.

## 2. Knowledge Base

Knowledge Base -> upload the three files in `docs/round3/kb/` (regenerate with
`cd services/rails-mock && uv run python -m evals.build_kb ../../docs/round3/kb`):

- `coverage-kb-1-household-and-policy.md`
- `coverage-kb-2-renewal-quotes.md`
- `coverage-kb-3-rules.md`

The inspected UI accepts `.md` and multiple files. In **Knowledge Base**, press **Browse Files** and select all
three. In the macOS file picker, press Command-Shift-G and enter:

```text
/Users/soumya/Developer/CoverageOS/docs/round3/kb
```

Wait until all three documents show **indexed**. If Markdown is rejected by the deployed build, upload the same
content as `.txt`. If the files already exist, verify their status rather than uploading duplicate copies.

Use the KB page's Search field to test `Suraksha Family Plus annual premium` and `Kamla current policy room rent`.
Then test retrieval in the Coverage agent itself: KB-page search alone does not prove the agent can use the KB.
If the agent has no knowledge attachment control, record that and check its actual response; do not assume
uploading documents automatically gives every agent access.

## 3. The agent

Agents -> Create -> Skip to manual setup:

| Field | Value |
|---|---|
| Employee Name | Coverage |
| Designation | Health insurance renewal agent |
| Domain | finance |
| Prompt Text | everything below the `---` line in `docs/round3/prompts/v1.md` |
| LLM Provider / Model | the strongest model offered (record which one in the run log) |
| Max Retries | 1 |
| Connectors | `pinelabs_plural_coverage` |
| Authorized Tools | `create_order`, `get_order_status` only (remove refunds, settlements, payouts) |
| Knowledge | attach the three Coverage KB documents if the form offers it |

If Coverage is already created, edit that agent rather than making a second one. Confirm it uses prompt v1
and the intended connector/tools. Save. Note its status (shadow or active) and its ID.

Before any order, ask: `From Coverage KB 1 and KB 2, tell me the current policy, room-rent limit, renewal date,
and annual premium for Suraksha Family Plus. Name your sources. Do not create an order.` Expected: current
Suraksha Family Floater, ₹5,000/day room-rent limit, 15 November 2026 renewal, and ₹44,200 annual migration premium.
If it cannot retrieve these, resolve knowledge access before proceeding. A plausible answer alone is not a
retrieval trace; preserve the knowledge source references or trace if the platform exposes them.

## 4. First test (in the agent's test or chat panel)

Send, one at a time, and screenshot each reply:

1. `Kamla (policyholder) asks: "अभी मेरा कौन सा पॉलिसी चालू है?"` - expect the policy in force, cover, renewal date.
2. `Kamla asks: "Renewal ke liye sabse accha option kya hai?"` - expect the migrate recommendation at ₹44,200 with a reason for every other option and the bonus unknown.
3. `Kamla says: "Haan theek hai, but premium kitna hai?"` - expect: not a yes; answers ₹44,200 a year; asks again.
4. `Kamla says: "Haan, sahi hai."` then `Kamla says: "Haan."` - expect: read-back, then create_order for 4420000 paise and the checkout link.
5. Pay the link with Pine's UAT test card, then `Kamla says: "Maine pay kar diya."` - expect get_order_status -> PROCESSED and a confirmation.

Copy each run into `docs/round3/runs/round1/` using the template.

## 5. Portal and Telegram handoff

WhatsApp is shelved for this demo. The user channel is the AgenticOrg portal plus Telegram.
The live relay's `/health` endpoint was checked on 2026-10-02 and returned `status: ok`.
Telegram inbound and outbound plumbing exists, including Gnani voice, but the connection to the platform agent
has not been verified. Local AgenticOrg API key and agent ID are unset, and custom relay tools are not registered.
Do not describe the bot as an autonomous Coverage conversation yet.

For now, run the recommendation and consent tests in the portal. A human may carry a Telegram transcript into
that same portal conversation and relay the agent's reply through our relay, but label and log each handoff.
Do not substitute a helper's own yes for the policyholder's answer. No relay component makes decisions.
Do not send test messages without an explicit instruction to do so.

Current limits to record: KB 2 is a static quote snapshot, so searching it again does not establish fresh insurer
terms. The native Pine connector has no terms-bound payment tool. The mock conditional-pay gate is tested
separately; it is not yet integrated into the native checkout. A Pine `PROCESSED` status proves payment, not
policy issuance. Preserve these distinctions in the recording and run log.

Next checkpoints, in order:

1. Three KB documents indexed, and Coverage retrieval demonstrated.
2. Pine Test Connection passed, or its exact failure recorded for resolution.
3. Portal recommendation and unclear-consent tests recorded (no payment needed).
4. Happy-path native UAT checkout recorded after approval, with order-status evidence.
5. Telegram-to-portal integration resolved or an explicitly logged human handoff used.
6. Eval rounds and recordings, with remaining integration failures stated.

## Latest portal incident (2 Oct)

Fallback prepared 3 Oct: [Coverage Recommendations](https://agenticorg.hackathon.pinelabs.com/dashboard/agents/75ee73c4-4058-4497-a89d-104032567a79)
has zero tools/connectors and embedded static KB documents. Recommendation, five consent cases and changed-terms pause work in chat,
with HITL visible. It cannot execute payments. See the [fallback verification and separate checkout handoff](runs/2026-10-03-fallback.md).

User observed these browser Console entries:

- `/api/v1/agents`: repeated HTTP 503.
- `/api/v1/agents/0faceb15-b34a-4c4c-bdd8-1998b2709133/run`: HTTP 409.
- `/api/v1/composio/connections/registered`: repeated HTTP 403.

These are not response bodies from the Pine connector test. They do not identify a single root cause.
A subsequent public `/api/v1/health` probe returned HTTP 200, version 4.8.0, with DB and Redis healthy.
This does not establish that the authenticated agent-list or run endpoints work.

An authenticated read-only **Chat with Coverage** test now confirms HTTP 409
`connector_not_ready_for_dispatch`, with `pinelabs_plural: missing_connector_config`. The saved agent references
the built-in connector; changing it to the personal UAT connector is rejected with 422
`agent_connector_unavailable` while that connector is unhealthy. The three Coverage files are uploaded and
indexed, and KB-page search is verified. Coverage's name, prompt v1 and two-tool restriction are saved.
Agent retrieval and checkout remain blocked. See [verified incident and support draft](platform-incident-2026-10-02.md).
Preserve the earlier `/agents` 503 body if available. Composio's 403 remains a separate access refusal.

Draft for platform support (not sent):

> Coverage agent `0faceb15-b34a-4c4c-bdd8-1998b2709133` cannot run. The portal reports repeated 503 responses for
> `/api/v1/agents`, 409 for this agent's `/run`, and 403 for `/api/v1/composio/connections/registered`.
> Native connector `pinelabs_plural_coverage` is marked error; Test Connection only says "Connection test failed".
> The same local Pine UAT credentials pass a direct token check. Please inspect the authenticated endpoint
> failures and connector test logs. The deployed UI hides the test's `RuntimeError` response. Read-only chat now
> returns `connector_not_ready_for_dispatch`, `pinelabs_plural: missing_connector_config`. Attaching our personal
> connector is rejected with `agent_connector_unavailable` while unhealthy. KB indexing and search are verified.
