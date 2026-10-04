# Official life and health product references — 4 October 2026

This starter collection covers five term-life and five retail-health products from ten insurers. Selection reflects mainstream providers and useful differences in terms, not measured sales popularity, a best-buy ranking, or a complete insurer directory. Savings/ULIP/annuity products are outside this comparison. No identity details, medical history or lead form were submitted; no personalised quote, underwriting decision, hospital acceptance or new-business availability was obtained.

## Collection and evidence

The public product pages and download indexes were read, then a fixed list of official PDFs was fetched with a 12 MB/document bound and one-second pause between requests. Fourteen PDFs were captured, covering eight shortlist products plus the archived Axis version and supporting CIS documents. Rejected downloads were recorded without bypassing access controls. Captures remain in ignored `data/public-options/`; the dashboard links to the original insurer sources instead of republishing the PDFs.

- Reproducible inputs: [policy-option-sources.json](policy-option-sources.json).
- Capture metadata (time, URL, SHA-256, page count, UIN candidates, failures): [source manifest](2026-10-04-options-source-manifest.json).
- Curated facts with source indexes and **one-based PDF page numbers**: [dashboard catalogue](../../apps/web/src/lib/policy-options-catalogue.json).
- Run from the worktree: `/Users/soumya/Developer/CoverageOS/services/core/.venv/bin/python scripts/capture-policy-options.py` (or the project's core virtualenv with PyMuPDF installed).

UIN candidates were checked against the product inside each captured PDF, not inferred from filenames. Facts are narrowly paraphrased and qualified by plan/variant. The script does not refresh the curated catalogue automatically: a changed hash or UIN requires a fresh manual fact review. A captured wording is evidence of public terms, not proof of an available or binding personalised offer.

## Life shortlist

| Insurer / product | UIN reference | Evidence and remaining check |
|---|---|---|
| [Axis Max Life Smart Term Plan Plus](https://www.axismaxlife.com/term-insurance-plans/smart-term-plan-plus) | 104N132V01 | Current linked wording and CIS captured; compare the selected variant and fresh illustration. |
| [SBI Life Smart Shield Plus](https://www.sbilife.co.in/en/term-insurance/smart-shield-plus) | 111N150V01 | Wording and CIS captured; level/increasing/future-proofing options need like-for-like quotes. |
| [LIC New Tech-Term](https://originlic.licindia.in/lic-s-new-tech-term-954-512n351v01) | 512N351V02 | Wording captured; level/increasing options and payment terms need selection. The page URL still contains V01; the document contains V02. |
| [HDFC Life Click 2 Protect Supreme Plus](https://www.hdfclife.com/term-insurance-plans/click-2-protect-supreme-plus) | 101N189V03 | Matching V03 brochure and policy bond captured. The [official document index](https://www.hdfclife.com/policy-documents) links a 66-page [V03 policy bond](https://www.hdfclife.com/content/dam/hdfclifeinsurancecompany/customer-services/policy-documents-pdf/protection-live/HDFC-Life-Click-2-Protect-Supreme-Plus-Appendix-9-Policy-Bond.pdf); its internal UIN matches. Selected benefit option still needs a dated quote. |
| [ICICI Pru iProtect Smart Plus](https://www.iciciprulife.com/term-insurance-plans/iprotect-smart-plus-term-plan.html) | 105N205V07 — index reference | Official [download centre](https://www.iciciprulife.com/services/download-centre.html) lists V07 from 11 September 2026 but links a V06 filename. Direct download rejected; matching captured contract UIN not verified. No detailed benefits inferred for V07. |

### Uploaded Axis illustration is historical evidence

The user-provided illustration carries **104N127V05**. That exact UIN is listed under the insurer's [withdrawn plans](https://www.axismaxlife.com/customer-servicing/withdrawn-plans), where its [archived wording](https://www.axismaxlife.com/static-page/assets/homepage/104N127V05_Smart%20Term%20Plan%20Plus_Policy%20Document_Withdrawn.pdf) was captured and checked. The current product page links a contract containing **104N132V01**. The onboarding UI flags the old UIN and requests a fresh offer for any new purchase. This says nothing about validity/status of an existing issued policy and establishes no withdrawal date. No private illustration or identity profile is published in the catalogue.

## Health shortlist

| Insurer / product | UIN in source | Evidence and useful comparison |
|---|---|---|
| [HDFC ERGO my:Optima Secure](https://www.hdfcergo.com/health-insurance/optima-secure) | HDFHLIP26058V082526 | Wording captured; reference room at actuals unless schedule overrides, selectable deductible and restoration limits. The [wording index](https://www.hdfcergo.com/download/policy-wordings/health) gives policies starting 2 April 2026 for this version. |
| [Care Supreme](https://www.careinsurance.com/product/care-supreme) | CHIHLIP27061V032627 | Wording and CIS captured; room modification and Smart Select can change headline benefits. [Download index](https://www.careinsurance.com/other-downloads.html) labels it effective 29 April 2026. |
| [Niva Bupa ReAssure 3.0](https://www.nivabupa.com/family-health-insurance-plans/reassurev3-insurance.html) | NBHHLIP26047V012526 | Wording captured; room-category copay varies by variant (Annexure V, PDF p.62, also visually inspected), first-paid-claim restoration trigger and single-claim cap. |
| [Star Health Super Star](https://www.starhealth.in/health-insurance/super-star/) | SHAHLIP27049V022627 | Page-linked wording and CIS captured; base any-room cover, optional network copay and subsequent-hospitalisation restoration. |
| [ICICI Lombard Elevate](https://www.icicilombard.com/health-insurance/elevate-health-policy) | ICIHLIP27057V062627 — indexed PDF | Official [wording](https://www.icicilombard.com/docs/default-source/default-document-library/elevate.pdf) read via the public web index; direct capture rejected. Room/cost-sharing/wait/reset references retain indexed PDF page numbers and an incomplete-verification label. Reconfirm matching wording before use. |

The broad labels “no room limit”, “zero copay” and “unlimited restoration” cannot be applied across all variants/options. Base waiting periods do not establish a user's credited continuity. Current hospital/network evidence and underwriting exclusions are still required.

## User flow and limits

The hosted library is `/dashboard/options`, also available through **Explore insurer options** in the dashboard and policyholder menu. Users can filter by evidence level, shortlist up to three references within each category, compare sourced terms, open insurer quote journeys, and download a quote checklist. Their uploaded documents survive library navigation within the same session. No product reference becomes a quote document, reviewed offer, final-contract approval or payment grant. Refresh clears the session selections.

Next evidence: insurer quotes on the same cover/household and frequency; selected variant/riders; total first/later premiums and expiry; matching contract UIN; underwriting; health continuity and named-hospital confirmation. Users then add their dated offer to the existing document-review flow. The separate reviewed-fact check now checks entered cover/budget, both years’ premiums, dates and matching comparison basis. It can prioritise a follow-up only when one complete, comparable offer is no dearer in both years. It does not retrieve quotes, determine suitability, compute credited continuity or authorise a purchase.

## Broader provider discovery

The [Life Insurance Council list](https://www.lifeinscouncil.org/election/ListOfCouncilMembers) and [General Insurance Council office locator](https://www.gicouncil.in/office-locator/) were fetched successfully on 4 October using bounded public requests. The collector strips HTML comments (so an old commented-out Exide entry is not included) and drops reinsurance entries. It retains only company name, category, listed website, source date/hash and verification flags—no officers, contacts or addresses.

The dashboard's expandable directory contains 26 life, 7 standalone-health and 27 general-insurer listings. General-insurer listings do not establish retail health availability. Sahara remains a source-listed historical/status-check entry. The council lists can contain historical names and differ from membership counts; none of these 60 entries is marked as a verified current IRDAI registration or an obtained offer. Reconcile the current regulator register before claiming completeness. The regulator directory still returns 403 to our reader.

Reproduce with `python3 scripts/capture-provider-directory.py`; review a source/hash/name change before publishing. Curated output is [provider-directory.json](../../apps/web/src/lib/provider-directory.json). Directory breadth, the ten detailed product references and personalised quote coverage are separate measures.
