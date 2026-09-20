# Delhivery rail: what the docs say (researched 2026-09-20)

Method: fetched via Firecrawl (portal is JS-rendered; pages read through a
summarising extractor, so exact wording is a paraphrase unless quoted).
Anything not found is marked UNVERIFIED. No endpoints invented.

Sources (S#):
- S1 https://one.delhivery.com/developer-portal/documents/b2c (B2C API index)
- S2 https://one.delhivery.com/developer-portal/documents/b2b (B2B API index)
- S3 https://one.delhivery.com/developer-portal/document/b2c/detail/faq (FAQ, richest page)
- S4 .../b2c/detail/order-creation  (shipment creation)
- S5 .../b2c/detail/order-tracking  (tracking)
- S6 .../b2c/detail/pickup-scheduling (pickup request)
- S7 .../b2c/detail/webhook_functionality (webhooks)
- S8 https://delhivery-express-api-doc.readme.io/reference/1-pincode-servicability-api (serviceability)
- S9 https://delhivery-express-api-doc.readme.io/reference/testinput-8 (NDR)
- S10 https://delhivery-express-api-doc.readme.io/reference/reverse-pickups
- S11 https://www.delhivery.com/maps/reference (Maps API reference)
- S12 https://www.delhivery.com/maps/developer (Maps developer page)
- S13 https://help.delhivery.com/docs/client-developer-portal-1 (portal help)

## 1. APIs that exist

B2C index (S1) lists: pincode serviceability, bulk waybill, shipment
create, shipment update, cancel, e-waybill update, tracking, shipping-cost
estimate, label, pickup request, warehouse create, warehouse update,
webhook setup, "fetch the documents associated with the B2C orders",
reverse pickup "with mandatory doorstep quality checks", NDR action.
B2B index (S2) adds token generate/logout, TAT check, freight charges,
LM appointment booking, pickup cancel, LR copy, "download the POD of an LR".
Detail pages for the last four B2C items and the B2B items were not read:
their fields are UNVERIFIED.

| Area | What docs say | Src |
|---|---|---|
| Serviceability | Staging `staging-express.delhivery.com/c/api/pin-codes/json/`, prod `track.delhivery.com/c/api/pin-codes/json/`. Per-pin flags: pre_paid, cod, pickup, repl, is_oda, max_weight, remarks ("Embargo" = temporarily NSZ). Doc calls the check mandatory before every shipment. Rate limit UNVERIFIED. | S8, S3 |
| Shipment creation | POST `/api/cmu/create.json` (staging host above / prod `track.delhivery.com`). Body must be `format=json&data=...`. payment_mode: Prepaid, COD, Pickup (reverse), REPL. Limit 20000 req/5 min/IP (prod). Chars `& # % ; \` not allowed in raw JSON. Order id max 50 chars. Fields incl. address, e-waybill number (`ewbn`, for value >= 50k) and HSN. | S4, S3 |
| Pickup request | POST `staging-express.delhivery.com/fm/request/new/`; fields pickup_time, pickup_date, pickup_location (a registered warehouse), expected_package_count. 4000 req/5 min/IP (prod). Date within 7 days, not past; one open request per warehouse at a time. Reverse pickups are auto-scheduled, no request needed. Pickup is "complete" when the Field Executive marks it on their device. | S6, S3 |
| Tracking | GET `/api/v1/packages/json/?waybill=..&ref_ids=..`; up to 50 waybills per call; 750 req/5 min/IP (403 when throttled). Returns "all the details of the scans". Pull. | S5, S3 |
| Webhooks | Shipment Status Push and POD Push; Scan Push and Document Push are separate endpoints. Enabled by emailing a filled "Webhook Requirement Document" (endpoint URL + authorization details) to lastmile-integration@delhivery.com; Delhivery tests then releases. Also mentions Sorter Image, QC Image, EPOD, LM_POD webhooks. Failed push retried once immediately, no manual re-push; fall back to Track API. Payload signing/HMAC: UNVERIFIED. | S7, S3 |
| NDR | POST `/api/p/update`, array of {waybill, action type, optional action_date}. FAQ: RE-ATTEMPT only when pending and current NSL in a fixed EOD list; max 1000 shipments per call; PICKUP_RESCHEDULE only for cancelled shipments or NSL EOD-777 (RVP QC fail) / EOD-21 (pickup cancelled, "must be non-OTP verified"). Do not use it to edit details. | S9, S3 |
| Proof of delivery | B2C: POD Push / EPOD / LM_POD webhook names exist; B2C "documents" API exists (S1). B2B: "download the POD of an LR" (S2). Payload contents (signature, photo, OTP flag) UNVERIFIED. Reverse flow: DTO status means "POD is received" from client. | S1, S2, S7, S10 |
| E-way / returns | E-waybill update API (S1); ewbn in create. Reverse pickup API with doorstep QC (S1); QC field optional and "only if you have alignment with the Business team". Returns (RTO) exist as a shipment state; ScanType UD = forward, RT = reverse. | S1, S3, S4 |
| Address / maps | Maps Gateway `https://gateway-maps-pub-int.delhivery.com`, Bearer JWT. POST /geocode, /rvg (reverse geocode), /validate, /verify, /standarize, /route, /matrix, /toll_charges_by_od, /toll_charges_by_route; GET /search (autosuggest); raster tiles. Playground exists. 429 documented but no numeric limits or quotas; sandbox, pricing, and how to obtain the JWT not stated (sign-in required). | S11, S12 |
| Auth (logistics) | Static `Authorization: Token <key>`, never expires; separate staging and prod tokens (swap host `staging-express` -> `track`). Staging token issued by the business account POC; prod token from Delhivery One panel after testing. Multiple accounts have distinct tokens. | S3, S13 |
| Staging | Yes: staging-express host, plus "Test our APIs" playground (Delhivery One > Settings > API Setup). Playground shipments may not be trackable with your own staging token. Staging shows 0 for shipping charges. | S3, S13 |
| Other | Wallet: manifest and pickup fail with insufficient balance (minimum recharge 500). Waybill fetch: 10000/req, 50000/5 min. | S3 |

## 2. Documented restrictions relevant to us

- Onboarding: token is per registered client account issued by a Delhivery
  business POC (S3). Manifestation errors mention "client is not active",
  end-dated accounts, and services (COD/Pickup/REPL/Prepaid) that must be
  "enabled for your account". KYC/business verification specifics:
  UNVERIFIED (not on pages read).
- Client model: the API assumes a shipper with a registered pickup
  warehouse; every pickup location is pre-registered against the client
  (S3, warehouse create/update APIs). For reverse pickup the consumer's
  address is the pickup point and the client address the drop (S4).
- Paper/document shipments: no restriction or product-type for documents
  found. product_type "heavy" and MPS are mentioned; the prohibited-items
  list is UNVERIFIED.
- Reverse pickup: exists with doorstep QC; QC content (what is verified,
  images) and OTP are not described on pages read (S10 says nothing on OTP).
- OTP: only trace is NDR text "non-OTP verified" (EOD-21) in S3. Whether
  delivery or pickup OTP is exposed/configurable via API is UNVERIFIED.
- Address verification: Maps /verify checks whether a confirmed delivery
  reached an address in the last 1-24 months, requires premise-level
  validation, returns is_verified, last_visited_date, LLM
  verification_reasoning (S11). It verifies a location, not a person.
- Serviceability: pin-level flags; embargoed pins; per-pin daily
  manifestation capacity limits; consignee blocks for "suspicious" or high
  return history (S3).
- Customer data handling: pages show ISO 27001 and SOC 2 badges and an
  information security policy (S1); nothing on consent, retention, or data
  processing terms for consignee PII. Maps terms are at
  /maps/terms-and-conditions (not read; UNVERIFIED).
- Scope: docs assume B2C e-commerce shippers ("e-commerce platforms,
  retailers") (https://one.delhivery.com/developer-portal/document/b2c/detail/over_view).
  Medical samples/cold chain: UNVERIFIED (not mentioned).

## 3. Plausible uses the docs support vs. gaps

Supported (mechanically, subject to account enablement and an approved
commercial relationship with Delhivery):
1. Physical policy document delivery (forward, Prepaid): create shipment,
   track by pull or webhook, POD Push. Pre-check pin with serviceability.
2. Home pickup of paper (reimbursement claim forms, signed proposal) from
   an elderly person: Reverse pickup / payment_mode "Pickup", auto
   scheduled, status Open > Scheduled > Dispatched > In Transit > DTO
   with POD at drop (S10, S4).
3. Address checks before dispatch: Maps /validate, /standarize, /verify,
   pincode serviceability.
4. Rescheduling failed attempts: NDR action API (limited actions, S3).
5. Event stream into the agent: status/scan/POD webhooks.

Not offered (or not documented):
- Consent-bound pickup: no field tying a pickup or its release to a
  household approval or a payment; the agent must gate creation itself.
- Chain-of-custody attestation for documents: only scans and statuses; no
  seal id, handover signatures, or custody statement documented.
- Machine-readable, verifiable POD: webhook names exist but payload schema
  is not confirmed; no cryptographic signing documented (UNVERIFIED).
- Recipient identity verification at doorstep (ID or OTP to a named
  person): no documented API; OTP only mentioned in NDR text.
- Pickup from an individual without their own warehouse registration
  model: docs are shipper-centric; consumer-initiated booking with the
  household as a shipper is UNVERIFIED (reverse flow requires the brand as
  client).
- Sample/lab logistics, medical-grade handling: UNVERIFIED.
- Explicit time-slot booking for a pickup at a consumer address: the
  pickup-request API takes a time for warehouses; reverse pickup slots are
  auto-scheduled. Consumer-selected slot API UNVERIFIED.

## 4. Candidate capability table

| Existing capability (documented) | Agent needs but not documented/available |
|---|---|
| Pincode serviceability with pre_paid/pickup/repl flags (S8) | Slot-level availability and SLA promise for a given household visit |
| Reverse pickup with auto scheduling and doorstep QC (S1, S3, S10) | Household-consented pickup token; agent cannot bind a pickup to an approval or payment state; QC on documents (completeness/signature check) not described |
| Shipment create/cancel/update, e-waybill (S1, S4) | Cancel-if-terms-change guarantee tied to an approval (must be built on our side: create only after approval) |
| Tracking pull (750/5 min) + Status/Scan/POD push (S5, S7) | Signed webhook payloads, replay/re-push, documented POD schema (signature/photo/OTP flag) |
| NDR re-attempt/reschedule actions (S9, S3) | Customer-facing reschedule with household consent; NDR reason feed structured for agent |
| Maps /validate, /verify, /standarize, /geocode (S11) | Verification that a named person lives at address; consent for using delivery history |
| Documents API for B2C orders; B2B POD download (S1, S2) | Custody log, tamper evidence, retention terms |
| Static per-account token; staging + playground (S3, S13) | Per-household or short-lived scoped credentials; self-serve onboarding (tokens come via POC) |
| ISO 27001 / SOC 2 badges (S1) | Documented DPDP-style consent, data retention and deletion terms for consignee PII |

## Open items to confirm (needs login or Delhivery contact)
Detail pages for NDR, documents, reverse-pickup QC and B2B POD; webhook
payload schema; serviceability rate limit; Maps JWT issuance, quotas,
pricing and terms; prohibited-items list; KYC requirements; whether a
non-e-commerce insurer-agent account can be enabled.
