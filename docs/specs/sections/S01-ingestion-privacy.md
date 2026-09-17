# S01: Ingestion and privacy gate

- **Wave:** 1
- **Depends on:** S00
- **Owns:** `services/core/app/ingestion/**`, `services/core/app/privacy/**`, `services/core/tests/privacy/**`

## 1. Purpose

Turn an uploaded PDF or image into a `MaskedDocument` without any raw PII leaving the trusted boundary. Real values go into an encrypted identity vault. **Fail closed:** if the residual scan finds PII, nothing downstream runs.

## 2. Public interface (Python)

```python
# ingestion/store.py
def store_upload(household_id: str, filename: str, content: bytes, mime: str) -> str  # returns doc_id; raw bytes encrypted to data/vault/raw/<doc_id>.bin

# ingestion/text.py
def extract_pages(doc_id: str) -> list[RawPage]   # RawPage(page:int, text:str, ocr:bool); internal type, never leaves module boundary unmasked

# privacy/gate.py
def mask_document(doc_id: str, household_id: str) -> MaskedDocument          # raises PrivacyGateBlocked(report) on residual failure

# privacy/vault.py
class IdentityVault:
    def tokenise(household_id, category: PiiCategory, raw_value: str) -> str   # stable token per (household, category, normalised value)
    def reveal(household_id, token) -> str      # ONLY callable from api layer for display to the local user; never passed to LLM
    def list_tokens(household_id) -> list[tuple[str, PiiCategory]]

# privacy/guard.py  (used by the S05 LLM adapter before every call)
def assert_masked(household_id: str, text: str) -> None   # raises PiiLeak(categories) if any vault raw value (normalised, case-insensitive) or a layer-2 pattern hit appears in text
```

## 3. Behaviour

### 3.1 Text extraction

- **PDF:** use PyMuPDF page text in reading order. If a page has fewer than 40 non-space chars, OCR it: render at 300 dpi, run Tesseract `eng`, and set `ocr=True`.
- **Images** (PNG/JPG/HEIC → convert first): OCR at the image's native resolution, upscaling if width < 1500px.
- **Embedded images and signatures** are dropped, never forwarded. Count image objects and report them as `signature` or other → `redacted`.
- **Classify** `doc_type` with keyword rules:
  - "Policy Schedule" / "Schedule of Insurance" → policy_schedule
  - "Renewal Notice" / "Renewal Premium" → renewal_notice
  - more than 15 pages with "Definitions" and "Exclusions" → policy_document
  - otherwise unknown

### 3.2 PII detection

Run these layers in order and union the results as spans.

1. **Label-anchored key/value.** Build a regex table of Indian schedule labels, case-insensitive, allowing `:`, `-` or table-cell separation. The value runs to the end of the line or cell.
   - Names: Proposer, Policyholder, Insured Name, Name of Insured, Nominee, Intermediary/Agent Name, Relationship Manager
   - Identifiers: Policy No/Number, Previous Policy No, Customer ID, Client ID, Member ID, Intermediary Code, Mobile, Phone, Email, Address, Communication Address, DOB/Date of Birth, PAN, Aadhaar, Bank, A/c No, IFSC, GSTIN (the customer's; the insurer's GSTIN is kept)
2. **Pattern plus validator:**
   - phone: `(?:\+91[\s-]?)?[6-9]\d{9}`
   - email
   - PAN: `[A-Z]{5}\d{4}[A-Z]`
   - Aadhaar: 12 digits, optionally grouped 4-4-4, **Verhoeff-valid**; also masked forms like `XXXX XXXX 1234`
   - IFSC: `[A-Z]{4}0[A-Z0-9]{6}`
   - pincode: 6 digits starting 1–9, only within 60 chars of an address label
   - dates of birth
3. **Name propagation.** Every name found by layer 1 is normalised (case, honorifics Mr/Mrs/Smt/Shri/Dr removed). All its occurrences are masked, including partial first or last name tokens of 3+ chars that appear as standalone words.
4. **NER.** Presidio AnalyzerEngine with spaCy `en_core_web_lg`, entity `PERSON`, score ≥ 0.7. **Excluded:** insurer names, product names, hospital names and TPA names from an allowlist built from `corpus/` insurer names plus a static list. Examples of false positives the allowlist prevents: "Star Health", "Care Health", "Family Health Optima".

### 3.3 Transformation

| Category | Action | Output |
|---|---|---|
| person_name (insured member) | tokenised | `MEMBER_nn` (vault) |
| person_name (nominee, agent, other) | tokenised | `PERSON_nn` |
| policy_number / customer id / member id | tokenised | `POLICY_nn` (the policy number) or `[REDACTED:OTHER_IDENTIFIER]` |
| phone / email | tokenised | `PHONE_nn` / `EMAIL_nn` |
| address | generalised | the city name (from a pincode prefix → city table; Mumbai 400001–400104), plus `ADDRESS_01` in the vault |
| dob | generalised | `AGE <n>` computed at `period_start` if available, otherwise at the document date |
| pan, aadhaar, bank_account, ifsc, signature | redacted | `[REDACTED:<CATEGORY>]`, **no vault storage** (not needed) |

Member tokens are assigned in the member table's order of appearance. The mapping from name to relationship is kept in the vault only.

### 3.4 Residual scan (fail closed)

- Re-run layers 2 and 4 plus a literal search for **every raw value stored in the vault for this household** against the masked text.
- Any hit sets `residual_scan_passed=false`, raises `PrivacyGateBlocked`, and emits an audit event `privacy.residual_scan_failed` with categories only.
- The UI then shows "We couldn't safely de-identify this document".

### 3.5 Vault

- Separate SQLite file: `data/vault.db`.
- Table `identity_tokens(household_id, token, category, value_ciphertext, value_hmac, created_at)`.
- Encryption: Fernet with `VAULT_KEY`. `value_hmac` (HMAC-SHA256 over the normalised value) gives stable token lookup without decryption.
- Raw uploads are Fernet-encrypted files.
- No other module imports `privacy.vault` except `api` (reveal-for-display) and `privacy.gate`. **Test:** an import-linter contract, or a simple AST test.

### 3.6 Report for Scene 2

`RedactionReport.detected` gives counts per category. `retained` lists what stayed, derived from what the masked text contains: age, relationship, city, sum insured, premium, policy dates, declared condition category, claims metadata.

## 4. Acceptance tests

1. **Household A text PDF:** all fixture PII values are absent from the masked output (exact and case-insensitive search). The report counts match the expected `fixtures/documents/household_a_schedule.expected_report.json`.
2. **Household A scanned PNG** (OCR path): same as test 1, allowing only `low_confidence_spans` ≤ 3 and **zero** residual hits.
3. **Aadhaar Verhoeff:** a valid 12-digit number is redacted; a random invalid 12-digit number that is not near an Aadhaar label (e.g. an amount) is kept.
4. **Allowlist:** "Star Health and Allied Insurance", "Family Health Optima" and "Kokilaben Dhirubhai Ambani Hospital" (in a network note) are not masked.
5. **Stable tokens:** the same person across two uploads in the same household gets the same `MEMBER_nn`.
6. **Fail closed:** a fixture where a name appears in an unusual form that layer 1 misses but the vault literal scan catches (seeded via an earlier doc) → `PrivacyGateBlocked`.
7. `vault.reveal` is not importable from the `extraction`, `decision`, `llm` or `continuity` packages (the AST test).
8. Performance: a 2-page text PDF is masked in under 2s locally; a 1-page OCR image in under 8s.

## 5. Do not build

- Cloud OCR or cloud PII services.
- Masking of corpus wordings (they have no PII).
- Face or photo detection beyond dropping images.
- Multi-language OCR. Hindi OCR is post-finale.

## 6. Open flags

- If Tesseract quality on phone photos is too poor, fall back to asking the user to upload a PDF. Do **not** send images to a cloud LLM for OCR.
