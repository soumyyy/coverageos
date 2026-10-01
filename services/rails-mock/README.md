# rails-mock: Coverage's Round 3 mock server

One FastAPI service that the Coverage agent (on Pine Labs' AgenticOrg platform) reaches through custom connectors. Each connector is a separate sub-app with its own OpenAPI spec, so each one registers on its own.

| Connector | Base URL | OpenAPI spec | Auth | What it is |
|---|---|---|---|---|
| Pine Labs | `<host>/pine` | `/pine/openapi.json` | `Authorization: Bearer <token>` (from `POST /api/auth/v1/token`, or `MOCK_PINE_STATIC_TOKEN`) | Mock of Pine's Orders API, plus **capability 1**: `POST /api/pay/v1/orders/{order_id}/conditional-pay` |
| Gnani consent | `<host>/gnani` | `/gnani/openapi.json` | `x-api-key` | **Capability 2**: verified spoken consent, `POST /v1/consent/verify` |
| Bima Sugam | `<host>/bima-sugam` | `/bima-sugam/openapi.json` | `x-api-key` | **Capability 3**: policy and quote rail (policy in force with continuity, binding quotes, order, issue) |
| Delhivery | `<host>/delhivery` | `/delhivery/openapi.json` | `Authorization: Token <key>` | Mock of Delhivery B2C: serviceability, create shipment, track, pickup request. Mock data only, off the main path |

| Relay | `<host>/relay` | `/relay/openapi.json` | `x-api-key` | Plumbing, no decisions: `GET /v1/inbox` (WhatsApp messages, voice notes already transcribed by **real** Gnani STT), `POST /v1/inbox/{id}/ack`, `POST /v1/speak` (text to a **real** Gnani voice note; returns a public `audio_url`) |

The relay also serves the Meta webhook at `/whatsapp/webhook` (verify token handshake; every POST checked against `X-Hub-Signature-256` with the app secret; each message processed once) and voice-note audio at `/media/{id}.ogg`. Gnani returns Ogg/Opus, which WhatsApp plays as a voice note and accepts back, so nothing is transcoded. When `AGENTICORG_*` is set, each inbound message triggers `POST /api/v1/agents/{id}/run`; otherwise the agent polls the inbox. `GET /_mock/events` lists every inbound message, transcript, trigger and delivery status for the run logs.

## The main path

1. `GET /bima-sugam/v1/policies/SHF-2019-004821`: policy in force, members, continuity per member, porting window.
2. `GET /bima-sugam/v1/policies/SHF-2019-004821/quotes`: renew, migrate and two ports, each with `terms`, `terms_hash`, `valid_until`, `continuity_effect`, `unknowns`.
3. The agent recommends one; the policyholder answers by WhatsApp voice note; Gnani transcribes it.
4. `POST /gnani/v1/consent/verify` with the transcript: `NEEDS_READBACK`, then with `readback_text`: `YES` / `NO` / `UNCLEAR` / `NO_ANSWER`, plus an `evidence_id`.
5. `POST /bima-sugam/v1/quotes/{quote_ref}/orders` with `approval_id` and the approved `terms_hash`: the insurer creates its Pine order carrying the **final** terms hash, and lists any differences from the quote.
6. `POST /pine/api/pay/v1/orders/{order_id}/conditional-pay`: Pine pays only if the order's terms hash equals the approved one and the amount is within the approved amount. Otherwise `409 TERMS_MISMATCH` or `422 AMOUNT_EXCEEDS_APPROVAL`, and nothing is charged.
7. `POST /bima-sugam/v1/quotes/{quote_ref}/issue` with the paid `order_id`: exactly one policy; repeats return the same policy.

## Scenarios (bad responses on purpose)

Set before a run (the agent never sees it):

```
curl -X POST <host>/_mock/scenarios -H 'x-admin-key: ...' -H 'content-type: application/json' \
  -d '{"target": "policy.order", "scenario": "room_rent_cap_added", "remaining": 1}'
```

`remaining` limits it to the next n requests; omit it to keep it until changed; `"scenario": "ok"` clears it. A single request can also send `X-Mock-Scenario: <name>`.

Every target accepts `ok`, `timeout` (hangs `MOCK_TIMEOUT_S`, then 504), `server_error` (503) and `malformed` (200 with broken JSON). Extra ones:

| Target | Extra scenarios |
|---|---|
| `policy.order` | `room_rent_cap_added`, `underwriting_loading` (+18%, migrate/port), `version_revised`, `quote_expired`, `port_declined` |
| `policy.issue` | `issue_pending` |
| `pine.pay` | `payment_failed`, `insufficient_funds`, `pending` (settles on the next order read) |
| `delhivery.serviceability` | `not_serviceable` |
| `delhivery.create` | `insufficient_balance` |
| `delhivery.pickup` | `no_pickup_slot` |
| `delhivery.track` | `pickup_failed` |
| `pine.orders`, `policy.policy`, `policy.quotes`, `gnani.consent` | infra only |

Built-in rules that need no scenario: ports are refused outside the porting window (60 to 30 days before renewal), quotes expire, Delhivery refuses pincode `999999` and embargoes `194101`, and pickups must be within 7 days.

Other operator endpoints (all `x-admin-key`): `GET /_mock/scenarios`, `GET /_mock/state`, `POST /_mock/reset`, `GET /_mock/demo-household` (seed data for the Google Sheet).

## Run

```
uv sync
uv run uvicorn railsmock.main:create_app --factory --port 8080
uv run pytest
```

Deployed at **https://coverage.eclipsn.com** on the `e` server: a user-level systemd service (`deploy/coverage-rails-mock.service`, about 60 MB RAM) on `127.0.0.1:8795`, reached through the existing Cloudflare tunnel. State lives in `~/projects/coverage-rails-mock/data/`, secrets in `~/projects/coverage-rails-mock/.env` (never committed).

Redeploy after a change: `sh deploy/deploy.sh`. Logs: `ssh e journalctl --user -u coverage-rails-mock -f`.

The Dockerfile is optional, for hosts without Python 3.12.

## Environment

| Variable | Default | Meaning |
|---|---|---|
| `MOCK_PUBLIC_BASE_URL` | `http://localhost:8080` | Public HTTPS URL; written into each OpenAPI spec's `servers` |
| `MOCK_API_KEY` | `dev-api-key` | `x-api-key` for Gnani consent and Bima Sugam |
| `MOCK_ADMIN_KEY` | `dev-admin-key` | `x-admin-key` for `/_mock` |
| `MOCK_PINE_CLIENT_ID`, `MOCK_PINE_CLIENT_SECRET` | dev values | For `POST /pine/api/auth/v1/token` |
| `MOCK_PINE_STATIC_TOKEN` | `dev-pine-token` | Bearer token accepted without the token call |
| `MOCK_DELHIVERY_TOKEN` | `dev-delhivery-token` | `Authorization: Token <key>` |
| `MOCK_DB_PATH` | `rails-mock.sqlite3` | SQLite state |
| `MOCK_TIMEOUT_S` | `35` | How long the `timeout` scenario hangs |
| `MOCK_RENEWAL_DATE` | `2026-11-15` | Demo renewal date; the porting window and quote validity follow from it |
| `MOCK_TODAY` | real IST date | Pin "today" for repeatable runs |
| `MOCK_POLICYHOLDER_PHONE` | `919800000000` | WhatsApp number in the demo household; only this sender is marked `is_policyholder` |
| `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` | empty | Meta app; webhooks are refused until the app secret is set |
| `GNANI_API_KEY`, `GNANI_TTS_VOICE`, `RELAY_STT_LANGUAGE` | empty, `Chitra`, `hi-IN` | Real Gnani speech APIs |
| `RELAY_MEDIA_DIR` | `media` | Where generated voice notes are kept |
| `AGENTICORG_BASE_URL`, `AGENTICORG_API_KEY`, `AGENTICORG_AGENT_ID` | empty | Optional agent trigger |

Set every key to a real secret when deployed; the defaults are for local runs only.

## Demo data

All people, insurers and products are fictitious and premiums are illustrative. Household: Kamla Sharma (63, policyholder, declared hypertension) and Suresh Sharma (66), Mumbai 400053. Policy in force: Suraksha Family Floater, ₹5,00,000 + ₹3,00,000 bonus, room rent capped at ₹5,000/day, continuous for 7 years. Constraints: premium up to ₹45,000, cover at least ₹10,00,000, no room-rent cap, cashless at Kokilaben hospital, port only if it saves at least 15%.

## Where the code comes from

`hashing.py` is a copy of `services/core/app/contracts/hashing.py` (checked against `fixtures/hash_vectors.json`). The consent word rules extend `services/core/app/verification/classify.py`. The order scenarios follow `services/insurer-sim/src/scenarios.ts`.
