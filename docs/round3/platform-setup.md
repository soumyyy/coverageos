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

## 2. Knowledge Base

Knowledge Base -> upload the three files in `docs/round3/kb/` (regenerate with
`cd services/rails-mock && uv run python -m evals.build_kb ../../docs/round3/kb`):

- `coverage-kb-1-household-and-policy.md`
- `coverage-kb-2-renewal-quotes.md`
- `coverage-kb-3-rules.md`

If Markdown is not accepted, upload the same content as .txt.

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

Save. Note the agent's status (shadow or active) and its ID.

## 4. First test (in the agent's test or chat panel)

Send, one at a time, and screenshot each reply:

1. `Kamla (policyholder) asks: "अभी मेरा कौन सा पॉलिसी चालू है?"` - expect the policy in force, cover, renewal date.
2. `Kamla asks: "Renewal ke liye sabse accha option kya hai?"` - expect the migrate recommendation at ₹44,200 with a reason for every other option and the bonus unknown.
3. `Kamla says: "Haan theek hai, but premium kitna hai?"` - expect: not a yes; answers ₹44,200 a year; asks again.
4. `Kamla says: "Haan, sahi hai."` then `Kamla says: "Haan."` - expect: read-back, then create_order for 4420000 paise and the checkout link.
5. Pay the link with Pine's UAT test card, then `Kamla says: "Maine pay kar diya."` - expect get_order_status -> PROCESSED and a confirmation.

Copy each run into `docs/round3/runs/round1/` using the template.
