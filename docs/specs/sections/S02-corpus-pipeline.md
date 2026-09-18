# S02: Corpus pipeline and verification CLI

- **Wave:** 1
- **Depends on:** S00. Needs the LLM adapter interface from S05 §2.1. Until S05 lands, S02 implements a minimal `llm/adapter.py` stub against that interface; S05 owns the file after that, so coordinate.
- **Owns:** `services/core/app/corpus/**`, `corpus/**`, `services/core/tests/corpus/**`

## 1. Purpose

Build a small, versioned, **human-verified** library of real products: documents, extracted terms with page-level evidence, quote snapshots and network captures. Provide a read-only registry for the rest of core.

**R1 (2026-09-19): 4 core products first** (master spec §7): `star-fho`, `star-superstar`, `hdfc-myoptima-secure`, `care-supreme`. They must be fetched, extracted, Tier-A verified and quoted before M2. The other products stay in the manifest as `tier: expansion` or `tier: reserve` and are processed only after M3. Depth on 4 products beats breadth on 10.

## 2. Layout

```
corpus/
  manifest.yaml                      # 4 core + 6 expansion + 2 reserves, each with tier: core|expansion|reserve
  insurers.yaml                      # insurer_id, legal name, aliases (for allowlist + fuzzy match), uin_prefix e.g. SHA
  products/<product_id>/
    docs/{wording,cis,prospectus,brochure}.pdf   # committed (public docs; keep total repo < 150MB — skip prospectus if > 20MB)
    documents.json                   # list[CorpusDocument]
    pages/<kind>/<n>.txt             # extracted page text (for excerpt verification + evidence drawer)
    pages/<kind>/<n>.png             # 110 dpi page render, generated lazily for UI
    terms.extracted.json             # PolicyTerms from LLM, evidence attached, verified_by_human=false
    terms.verified.json              # after human review
    evidence.json                    # list[Evidence] referenced by terms
  quotes/<persona_id>/<product_id>__<si>.json + .png
  networks/<insurer_id>__mumbai.json # list[NetworkHospital]
```

## 3. CLI (`python -m app.corpus <cmd>`, built with Typer and Rich)

| Command | Behaviour |
|---|---|
| `fetch [--product ID] [--tier core\|expansion\|all]` | Every pipeline command defaults to `--tier core`. Downloads the URLs from the manifest with a browser User-Agent. Sources that block downloads (ICICI) print "manual download required: place file at …". Computes sha256 and pages, extracts `uin_in_pdf` with the regex `\b[A-Z]{3}HLIP\d{5}V\d{6}\b` (mode across pages), writes `documents.json` and page text. **Warns if `uin_in_pdf` ≠ the manifest UIN** and does not overwrite the manifest. |
| `extract [--product ID]` | Runs structured extraction (§4) and writes `terms.extracted.json` and `evidence.json`. |
| `verify --product ID` | Interactive review of Tier A fields first, then Tier B. For each field it shows: value, evidence excerpt, page number, `excerpt_verified`, and a command to open the page PNG. Keys: `a` accept, `e` edit (JSON editor with schema validation), `u` mark unknown, `s` skip. On completion it writes `terms.verified.json`, sets `tier_a_verified` when every Tier A field is accepted or edited, and records `verified_by` (from `git config user.name`) and `verified_at`. |
| `quote add` | Prompts for the QuoteSnapshot fields, copies the screenshot into `quotes/`, and validates against the schema. |
| `network add` | Prompts for NetworkHospital fields. |
| `status` | Table of products with docs ✓, UIN match ✓, extracted ✓, Tier A verified n/14, quotes per persona, networks. |
| `lint` | Schema-validates all JSON. Checks that each evidence page exists, that excerpts in verified terms are found in the page text, that no Tier A field is backed only by `agent_inference`, and that no UIN mismatch remains. |

## 4. Extraction method

1. **Chunking.**
   - Process the CIS first. It is standardised and each row carries a "Policy Clause Number".
   - Then the wording: pages are split into windows of about 12 pages with a 1-page overlap, each page prefixed `<<<PAGE n>>>`.
2. **Prompting.** One call per Tier A field group, not one giant call. The groups:
   - room_rent
   - copays
   - waiting periods (initial, PED, specific)
   - restoration and bonus
   - sublimits and deductibles
   - pre/post hospitalisation, consumables and policy types
   - zones
   - Tier B
3. **Output.** The adapter's JSON-schema mode returns `{value, status, citations:[{page, clause, excerpt}]}`. Excerpts must be verbatim, 1–3 sentences.
4. **Excerpt verification** (deterministic, `corpus/excerpts.py`):
   - Normalise whitespace, hyphenation (`-\n`), smart quotes and case.
   - `rapidfuzz.fuzz.partial_ratio(excerpt, page_text) >= 92`, searched on the cited page and then ±1 page. If found on the adjacent page, correct the page number.
   - Otherwise `excerpt_verified=false` and confidence is capped at 0.4.
5. **Merging.**
   - The CIS value wins for the value. Wording evidence is attached as additional support.
   - If CIS and wording disagree, set `status=unknown` with both citations and a `conflict` note for the human reviewer.
6. **Temperature and caching.** Temperature 0. Cache responses by `(product_id, group, sha256(doc), prompt_version)` in `data/llm_cache/` so re-runs are free.

## 5. Registry (runtime, read-only)

```python
class CorpusRegistry:
    def load(root="corpus", require_verified=True) -> "CorpusRegistry"
    @classmethod
    def from_product_versions(cls, products: list[ProductVersion], quotes: list[QuoteSnapshot] = [], networks: list[NetworkHospital] = [], evidence: list[Evidence] = []) -> "CorpusRegistry"   # used by unit tests with fixtures/corpus_min (flat ProductVersion JSON files + quotes/)
    def get(product_id) -> ProductVersion
    def by_uin(uin) -> ProductVersion | None
    def match(uin: str | None, insurer_name: str | None, product_name: str | None) -> tuple[ProductVersion | None, MatchStatus]
        # exact UIN → exact; else insurer alias + product name fuzzy ≥ 85 within same product_family → family_version_mismatch; else unmatched
    def candidates(policy_type: PolicyType, member_count: int) -> list[ProductVersion]
    def quote(product_id, persona_id, sum_insured_paise) -> QuoteSnapshot | None
    def network_status(insurer_id, hospital_name, pincode) -> NetworkHospital | None
    def evidence(ev_id) -> Evidence
    def page_image(doc_id, page) -> Path
```

- With `require_verified=True`, products whose Tier A is not verified are still loaded but flagged. The decision engine treats their Tier A facts as `unknown` via `FIELD_UNVERIFIED:<field>`.
- `match()` is the only product-identity function. **Never compare against a mismatched version silently.** `family_version_mismatch` must propagate to the UI as a warning.

## 6. Acceptance tests

1. `fetch --tier core` gives `uin_in_pdf == manifest.uin` for all 4 core products. This is a network test, marked `@pytest.mark.network`.
2. Excerpt verifier:
   - A known verbatim sentence from `fixtures/corpus_min` page text → verified.
   - A paraphrase → not verified.
   - A citation off by one page → verified with the page corrected.
3. `match()`:
   - exact UIN → exact
   - `SHAHLIP26046V082425` (older version) with insurer "Star Health" and product "Family Health Optima" → `family_version_mismatch`
   - an unknown insurer → unmatched
4. `lint` passes on `fixtures/corpus_min` and fails on a seeded bad fixture: a Tier A field backed only by `agent_inference`.
5. **Golden spot-checks** (after the human verifies): Star FHO room rent at SI 5L = `per_day_amount` ₹5,000 with proportionate deduction; co-pay includes `entry_age_gte 61, 20%, mandatory`. Super Star room rent = `any_room`, with the optional Room Rent Modification cover recorded as evidence (PW p.31). my:Optima Secure and Care Supreme have no room-rent cap.
6. `status` renders without error for partially complete products.

## 7. Human dependencies

- The second-read item for the core set: Star FHO room-rent SI bands.
- Running `verify` for the 4 core products (Tier A is 14 fields × 4 products; budget about 2 hours).
- Quote capture (persona A × 4 products × 5L and 10L) and network capture (Star, HDFC ERGO, Care).
- Expansion products (ICICI browser download, the other second-read items) only after M3.

## 8. Do not build

- Live scraping of quote journeys.
- Automatic status checks against IRDAI.
- Top-up or critical illness products.
- Rider pricing.
