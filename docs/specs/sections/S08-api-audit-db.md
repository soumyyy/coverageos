# S08: Core API, jobs, audit log, persistence

- **Wave:** 1 (skeleton and audit), then integration in Wave 2.
- **Depends on:** S00. It wires in S01–S06 and S11 as they land. Until then each route returns fixture data from `fixtures/api/`, behind `CORE_FIXTURE_MODE=1`.
- **Owns:** `services/core/app/api/**`, `services/core/app/audit/**`, `services/core/app/db/**`, `services/core/app/jobs/**`, `services/core/tests/api/**`

## 1. Purpose

- A single HTTP surface for the web app.
- A reasoning database with no raw PII.
- A hash-chained audit trail.
- Background jobs, with progress sent over SSE so the demo scenes animate step by step.

## 2. Persistence (`db/`, SQLAlchemy 2, SQLite `data/core.db`, Alembic migrations)

JSON columns store the contract models (validated on read and write). Tables:

| Table | Key columns |
|---|---|
| `households` | `household_id` PK, `data` JSON (Household) |
| `documents` | `document_id` PK, household_id, filename_token, mime, doc_type, status, `masked` JSON (MaskedDocument), created_at |
| `policies` | (`policy_id`, `version`) PK, household_id, status, `data` JSON (PolicyRecord) |
| `evidence` | `evidence_id` PK, household_id nullable (corpus evidence is not stored here), `data` JSON |
| `recommendations` | `recommendation_id` PK, policy_id, `data` JSON |
| `gate_records` | `approval_id` PK, household_id, state, `data` JSON (GateRecord), `in_progress` bool |
| `verifications` | `verification_id` PK, household_id, `data` JSON |
| `jobs` | `job_id` PK, kind, status, result_ref, error JSON, created_at, updated_at |
| `audit_events` | `seq` PK autoincrement, `audit_id`, household_id, at, actor, type, summary, `data` JSON, prev_hash, hash |

- `filename_token`: original filenames can contain names, so store `upload_<n>.<ext>`.
- S08 implements the S03 `MemoryRepo` protocol over these tables.

## 3. Audit log (`audit/`)

- `append(household_id, actor, type, summary, data) -> AuditEvent`.
- `hash = sha256(prev_hash + canonical_json({seq, audit_id, household_id, at, actor, type, summary, data}))`. The genesis `prev_hash` is `"sha256:0"`.
- `type` must be in `AUDIT_EVENT_TYPES`.
- `summary` and `data` are checked by `privacy.guard.assert_masked` before insert. A violation raises, and the test must fail.
- There are no update or delete functions. A test asserts that the module exposes no mutators.
- `verify_chain(household_id) -> {ok, broken_at_seq}`.

## 4. Jobs

- Use an in-process `ThreadPoolExecutor` with 2 workers. No Celery or Redis.
- `jobs.run(kind, fn, *args) -> job_id`. Each step inside `fn` calls `audit.append`.
- SSE `GET /api/jobs/:id/events` streams audit events for that job's household with `seq >` the value at job start, until the job ends. Then it sends `event: done` with `{status, result_ref}`.

## 5. HTTP API (FastAPI, `/api`, OpenAPI published at `/openapi.json`)

| Method and path | Body / query | Returns | Calls |
|---|---|---|---|
| `POST /households` | `{city, persona_id?}` | Household | — |
| `GET /households/:id/memory` | — | `{household, policies:[PolicyRecord latest], ledgers, next_renewal, recommendations:[ids], approvals:[ids]}` | S03 repo |
| `PUT /households/:id/constraints` | `{constraints, preferences}` | Household | audit `memory.fields_confirmed` |
| `POST /documents` | multipart `file`, `household_id` | `{document_id, job_id}` | job: S01 store+mask → S03 extract → S02 match → S03 reconstruct |
| `GET /documents/:id/privacy-report` | — | RedactionReport | |
| `GET /documents/:id/masked` | — | MaskedDocument | for the evidence drawer |
| `GET /policies/:id` | `?version` | PolicyRecord + `needs_confirmation` | |
| `POST /policies/:id/confirmations` | `{fields: {path: value}}` | PolicyRecord | S03 apply_confirmations |
| `POST /policies/:id/analysis` | — | `{job_id}` → result `recommendation_id` | S04 + S05 (+ explanation) |
| `GET /recommendations/:id` | — | Recommendation | |
| `GET /evidence/:id` | — | Evidence + `{page_image_url?, rule?}` | user evidence from DB; corpus evidence from the registry |
| `GET /corpus/pages/:doc_id/:page.png` | — | image | S02 registry |
| `GET /corpus/products` | — | `[ProductVersion summary]` | |
| `POST /recommendations/:id/approvals` | `{candidate_id, approved_by_member_token, acknowledged_unknowns}` | GateRecord | S06 create_approval + start |
| `GET /approvals/:id` | — | GateRecord (+ consent_url, mandate qr) | |
| `POST /approvals/:id/consent-callback` | `{consent_id}` | GateRecord | S06 on_consent |
| `POST /approvals/:id/execute` | — | `{job_id}` → GateRecord | S06 execute |
| `POST /approvals/:id/reapprove` | `{approved_by_member_token, acknowledged_unknowns}` | GateRecord | S06 |
| `POST /approvals/:id/cancel` | `{reason}` | GateRecord | S06 |
| `POST /verifications` | `{household_id, recommendation_id, candidate_id, purpose, callee_member_token, language}` (R1) | VerificationTask; the call runs as a job with SSE progress | S11 |
| `GET /verifications/:id` | — | VerificationTask | S11 |
| `GET /households/:id/audit` | `?after_seq` | `[AuditEvent]` + `{chain_ok}` | |
| `GET /identity/:household_id/:token` | — | `{display_value}` | **Local-display only.** Enabled only when `ALLOW_REVEAL=1`. Never used by other services. |
| `POST /demo/reset` | `{scenario_set?}` | `{household_ids}` | Wipes `data/`, seeds household A from fixtures (R1: the only demo household), sets insurer-sim scenario. Only when `DEMO_MODE=1`. |
| `GET /health` | — | `{ok, llm, pine_mode, corpus_verified_count}` | |

- A background poller (every 2s) checks payments `/mandates/:id` for approvals in `mandate_pending` and calls `on_mandate_active`.
- CORS allows `http://localhost:3000` only.

## 6. Acceptance tests

1. **Contract conformance:** every route's response validates against the S00 schemas. A schemathesis run over the OpenAPI passes, excluding upload.
2. **Fixture mode:** with `CORE_FIXTURE_MODE=1`, every route returns the `fixtures/api` payloads. This lets S09 work before integration.
3. **Audit chain:** append 50 events, then `verify_chain` is ok. Tampering with one row's data breaks the chain at that seq.
4. **Audit PII guard:** a summary containing a vault raw value raises.
5. **SSE:** the upload job streams ≥ 5 events in order, then `done`.
6. **DB PII scan:** after processing household A, dump every text column of `core.db`. No fixture raw PII string is present. The same test is reused by S12.
7. **Concurrency:** two simultaneous `execute` calls → one gets 409.

## 7. Do not build

- Authentication or multi-user support.
- Postgres (SQLite only for V1).
- Rate limiting.
- GraphQL.
- Websockets (SSE is enough).
