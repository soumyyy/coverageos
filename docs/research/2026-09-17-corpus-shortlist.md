# CoverageOS policy corpus shortlist (checked 2026-09-17)

Scope: Indian retail health insurance, individual and family floater indemnity products only. Working city is Mumbai.

## How this was checked

- **Sources.** Every document URL below comes from an official insurer domain or an insurer CDN linked from the insurer's own downloads page:
  - `customer-portal-assets.hdfcergo.com`
  - `transactions.nivabupa.com`
  - `cms.careinsurance.com`
  - `d28c6jni2fmamz.cloudfront.net`, linked from starhealth.in/downloads
  - `icicilombard.com`, `adityabirlacapital.com`, `tataaig.com`, `manipalcigna.com`, `bajajgeneralinsurance.com`
- **Third-party copies were not used as sources.** That includes Ditto, PolicyBazaar, PolicyX and Scribd.
- **Download test.** A plain `curl` GET (no cookies, no login) was run on each PDF on 2026-09-17. "200 PDF" means the file downloaded as `application/pdf` without logging in.
- **UINs.** Each UIN was read from the PDF text itself (headers and footers), not from marketing pages. Where the marketing page and the PDF disagree, the PDF wins and the mismatch is noted.
- **Page numbers.** "p." means the PDF page index (1-based) of the downloaded file. This can differ by 1–2 from the number printed in the footer.
- **Status.** "On offer" means all of these hold:
  - the product page is live;
  - the current wording, CIS and prospectus appear on the insurer's download centre;
  - the wording is a 2025-26 or 2026-27 filing.
- **Not done.** No product's status was cross-checked against the IRDAI product list, which the earlier fact sheet flags as possibly stale after 2024. See Gaps.
- **UNVERIFIED** marks anything not confirmed from an official document.

---

## 1. Recommendation

### 1a. Final 10 (6 insurers, 4 migration pairs inside the same insurer)

| # | Insurer | Product | Role | One-line reason |
|---|---|---|---|---|
| 1 | Star Health | Family Health Optima (FHO) | **Legacy / primary "current policy" anchor** | Floater only. Room rent capped by sum insured (₹5,000/day at 3–5L). Mandatory 20% co-pay for entry age 61+. Cataract sub-limits. The gaps show up as rupee amounts in a comparison. |
| 2 | Star Health | Super Star | **Flagship / migration target for #1** | Same insurer. Any room, unlimited restoration, 50%/yr cumulative bonus. Mumbai sits in the top pricing zone. |
| 3 | HDFC ERGO | Optima Restore | Legacy / secondary anchor | Very common in-force policy. No room cap. Restore only once a year. The 50% multiplier is its strength. |
| 4 | HDFC ERGO | my:Optima Secure | Flagship / migration target for #3; port target | Secure Benefit (2x cover from day 1), 50% Plus Benefit, restore, deductible ladder. |
| 5 | Niva Bupa | ReAssure 2.0 | Legacy (still live, revised 2026-27) | Booster+ carry-forward capped at 3/5/10x depending on variant. Mumbai is in Zone 1 of 2. |
| 6 | Niva Bupa | ReAssure 3.0 | Flagship / port target | Co-pay depends on the room category claimed (0–50% by variant). 10% co-pay for late intimation. Booster+ up to 10x. |
| 7 | Care Health | Care (base plan) | Legacy | Room rent 1% of SI/day at lower sums insured. NCB only 10%/yr and it falls after a claim. Optional 20% co-pay for age 61+. |
| 8 | Care Health | Care Supreme | Flagship / port target | No room limit. Unlimited automatic recharge. 50% CB up to 100%. 7 pricing zones, with Mumbai MMR in Zone 2. |
| 9 | ICICI Lombard | Elevate | Port target | Room capped at a single private AC room. 20% Loyalty Bonus every year even after a claim. Reset does not work on the first claim. Wording states "no zone-based co-payment". |
| 10 | Aditya Birla Health | Activ One (NXT) | Port target (wellness-linked) | Room at actuals. Super Reload is unlimited but starts from the 2nd claim. HealthReturns lets up to 100% of premium be earned back. Mumbai MMR is in Zone 1. |

**Reserves**

| # | Insurer | Product | Why reserve |
|---|---|---|---|
| R1 | Tata AIG | MediCare Premier | **PED waiting is 24 months** (all others: 36), a good contrast. Only the CIS was read; the wording was not parsed in depth. |
| R2 | ManipalCigna | Sarvah – Param | **No initial or specific-disease waiting unless the "Pratiksha" option is taken.** Has daily-deductible options. The legacy ManipalCigna product was not checked. |

Alternate: Bajaj General My Health Care Plan (Plan 1). The UIN `BAJHLIP26074V022526` was read from the wording, which downloaded without login from https://www.bajajgeneralinsurance.com/download-documents/health-insurance/My-Health-Care-Plan/My-Health-Care-Plan-PW.pdf. No terms were extracted.

### 1b. Demo pairings

- **Primary "current policy" anchor: Star Family Health Optima.** Use a family floater at 5L sum insured, Mumbai, with an elder aged 61+ at entry if the persona allows.
  - Its restrictions turn into computable deductions:
    - proportionate deduction above ₹5,000/day room rent;
    - a flat 20% co-pay for entry age 61+;
    - per-eye cataract caps.
  - Star lists Mumbai in pricing Zone B for FHO but in Zone A (top) for Super Star, so a like-for-like premium comparison must re-zone the household.
- **Migration target in the same insurer: Star Super Star.**
  - Any room.
  - Unlimited 100% restoration.
  - 50% cumulative bonus up to 100%.
  - No mandatory age co-pay found in the CIS; co-pay is voluntary only.
  - Migration keeps PED and specific waiting credits.
- **Best port targets for the FHO anchor:**
  1. **HDFC ERGO my:Optima Secure (Optima Secure plan).** No room cap, and 2x cover from day 1 through the Secure Benefit. Compare room rules and the 50% Plus Benefit, which accrues regardless of claims, against FHO.
  2. **Care Supreme.** No room or ICU limit and unlimited recharge. Pricing is zone-based, but no zone-based co-pay was found in the CIS. Needs the underwriting and age check that comes with porting.
  3. **Niva Bupa ReAssure 3.0.** Shows that a "better" product can still carry a new trap: co-pay tied to the room category, depending on variant. Good for the "don't just chase features" point.
- **Second migration demo:** HDFC Optima Restore → my:Optima Secure. This is the cleanest same-insurer move, and both files are 2025-26 filings. **Backup pair:** Care → Care Supreme. **Weakest pair:** ReAssure 2.0 → 3.0, because the benefit structures are nearly identical.

---

## 2. Product tables

Abbreviations: PW = policy wording, CIS = Customer Information Sheet, SI = sum insured, CB = cumulative bonus, PED = pre-existing disease.

### P1. Star Health – Family Health Optima Insurance Plan

| Field | Value | Source |
|---|---|---|
| Insurer (legal) | Star Health and Allied Insurance Company Limited | PW header |
| UIN | `SHAHLIP26046V092526` (PW version POL/FHO/V.26/2026; CIS/FHO/V.6/2026) | PW all pages; CIS |
| Policy type | Family floater (the product "provides for regular hospitalization benefits on floater basis") | Prospectus p.1 |
| Status | On offer. Listed on the Downloads page and product page, and the wording is a 2026 version. | https://www.starhealth.in/downloads/ ; https://www.starhealth.in/health-insurance/family-health-optima/ |
| Policy wording | https://d28c6jni2fmamz.cloudfront.net/Policy_Family_Health_Optima_Insurance_Plan_V_21_bbe089bd74.pdf (200 PDF, 44 pp, no login) | |
| CIS | https://d28c6jni2fmamz.cloudfront.net/CIS_Family_Health_Optima_Insurance_Plan_V_2_b5d9cdf635.pdf (200 PDF) | |
| Prospectus | https://d28c6jni2fmamz.cloudfront.net/Prospectus_Family_Health_Optima_Insurance_Plan_V_10_79f547c311.pdf (200 PDF, UIN matches) | |
| Brochure | https://d28c6jni2fmamz.cloudfront.net/Brochure_Family_Health_Optima_Insurance_Plan_V_15_Web_74cee1b82f.pdf (200 PDF, UIN matches) | |
| Quote journey | Generic instant-buy journey: https://www.starhealth.in/buy-now/health/instantbuy/userDetails/?leadSource=instantbuy. **UNVERIFIED** whether this journey leads to FHO specifically. | Linked from the Super Star page |
| Room rent | SI 1–2L: up to ₹2,000/day. SI 3–5L: up to ₹5,000/day. SI 10–25L: single standard A/C room. Associated medical expenses are cut in proportion. | CIS p.9 "Financial limits"; PW p.10 |
| Co-pay | **Mandatory 20% of every claim for insured persons whose entry age is 61+.** Applies to fresh and renewal policies. Voluntary co-pay (10% for a 10% discount) is added on top. | CIS p.12; PW p.21 (clause II.28), p.28 |
| PED waiting | 36 months | CIS p.8 |
| Specific waiting | 24 months | CIS p.7 |
| Restoration | Automatic restoration 3 times per policy period at 100% each, plus a Recharge Benefit | CIS p.3 (II.14, II.15) |
| Bonus / NCB | Loyalty Bonus 10% of expiring SI (SI ≥ ₹3L), capped at 100% of SI | CIS p.3 (II.13) |
| Demo contrasts | Cataract caps by SI (e.g., 5L SI: ₹40k per eye / ₹60k per policy period). Pricing zones: Mumbai (including suburbs), Thane, Palghar, Raigad = **Zone B**. Floater only. | CIS p.9; PW p.9 |

### P2. Star Health – Super Star

| Field | Value | Source |
|---|---|---|
| Insurer | Star Health and Allied Insurance Company Limited | PW |
| UIN | `SHAHLIP27049V022627` (POL/SS/V.5/2026) | PW, CIS, prospectus and brochure all match |
| Policy type | Individual and floater (premium illustration covers "individual and family floater basis") | CIS p.17 |
| Status | On offer. Product page is live with brochure, wording, proposal forms and prospectus. | https://www.starhealth.in/health-insurance/super-star/ |
| Policy wording | https://d28c6jni2fmamz.cloudfront.net/Policy_Super_Star_V_3_80e5dd8988.pdf (200 PDF, 67 pp) | |
| CIS | https://d28c6jni2fmamz.cloudfront.net/CIS_Super_Star_V_2_89eb6ddab6.pdf (200 PDF) | |
| Prospectus | https://d28c6jni2fmamz.cloudfront.net/Prospectus_Super_Star_V_1_without_Premium_Chart_Single_Page_25b70db850.pdf (200 PDF, UIN matches) | |
| Brochure | https://d28c6jni2fmamz.cloudfront.net/Brochure_Super_Star_Web_026575d7c4.pdf (200 PDF, UIN matches) | |
| Quote journey | https://www.starhealth.in/buy-now/health/instantbuy/userDetails/?leadSource=instantbuy (linked from the Super Star page) | Product page links |
| Room rent | "Room Rent (Any Room)". Optional Room Rent Modification can step down to single private AC, shared room or general ward for a discount. | PW p.10; PW p.31 |
| Co-pay | No mandatory age co-pay found in the CIS. Voluntary 10/20/30/40/50%. Optional "Smart Network" gives a 15% discount but charges a **15% co-pay outside the network** (not available in Zone C). | CIS p.11; PW p.23, p.67 |
| PED waiting | 36 months (reduction available as an option) | CIS p.10, p.5 |
| Specific waiting | 24 months (reduction available as an option) | CIS p.8 |
| Restoration | Unlimited times, up to 100% each time | CIS p.4 |
| Bonus / NCB | 50% of SI per claim-free year, capped at 100%. Optional "Super Star Bonus (Guaranteed Bonus)". | CIS p.3 (II.14), p.5 |
| Demo contrasts | Voluntary deductible 10k–5L. Mumbai, Thane, Palghar, Raigad are in **Zone A** (top) here but Zone B in FHO. | CIS p.11; PW p.9 |

### P3. HDFC ERGO – Optima Restore

| Field | Value | Source |
|---|---|---|
| Insurer | HDFC ERGO General Insurance Company Limited (IRDAI Reg. No. 146) | PW header |
| UIN | `HDFHLIP26055V102526` | PW, CIS and prospectus all match |
| Policy type | Individual and family floater (separate schedule-of-benefit tables) | PW p.51–52 |
| Status | On offer. Wording is listed "for policies with period of insurance starting 03-March-2026 onwards"; individual and floater product pages return 200. The older URL `/health-insurance/optima-restore` returns 404. | https://www.hdfcergo.com/download/policy-wordings/health |
| Policy wording | https://customer-portal-assets.hdfcergo.com/documents/PolicyWordings_OptimaRestore-811520192624.pdf (200 PDF, 53 pp) | |
| CIS | https://customer-portal-assets.hdfcergo.com/documents/CIS_Website_OptimaRestore-207342910205.pdf (200 PDF) | From https://www.hdfcergo.com/download/cis |
| Prospectus | https://customer-portal-assets.hdfcergo.com/documents/Prospectus_OptimaRestore-835159031432.pdf (200 PDF, UIN matches) | From https://www.hdfcergo.com/download/prospectus |
| Brochure | **Not found** on https://www.hdfcergo.com/download/brochure. UNVERIFIED. | |
| Quote journey | On-page quote form (`#buy-1`) at https://www.hdfcergo.com/health-insurance/optima-restore-family-floater-plan and https://www.hdfcergo.com/health-insurance/optima-restore-individual-health-insurance-plan. Retrieve-quote page: https://www.hdfcergo.com/OnlineProducts/medisureonline/searchquote.aspx | Page HTML |
| Room rent | No cap stated. In-patient treatment covers "Hospital room rent or boarding". Pays daily cash for choosing shared accommodation (₹800/day, max ₹4,800; ₹1,000/day for 20L+). | PW p.11, p.51 |
| Co-pay | Optional only (10% / 20%). The zone clause says "No co-payment shall apply if Insured Person from a lower tier avails a treatment in higher tier". | PW p.16, p.51; p.32 |
| PED waiting | 36 months | PW p.21 |
| Specific waiting | 24 months | PW p.19 |
| Restoration | Restore Benefit: 100% of basic SI, **once a policy year**. Unlimited Restore is an optional add-on. | PW p.14; CIS p.2 |
| Bonus / NCB | Multiplier Benefit: +50% of basic SI per renewal **irrespective of claims**, capped at 100% | PW p.18; CIS p.2 |
| Demo contrasts | Optional aggregate deductible 25K/50K/1L. Premium tiers: **Mumbai, Mumbai Suburban, Thane, Navi Mumbai = Tier 2**. Emergency air ambulance only at SI ≥ 10L. | PW p.15, p.51; p.32 |

### P4. HDFC ERGO – my:Optima Secure

| Field | Value | Source |
|---|---|---|
| Insurer | HDFC ERGO General Insurance Company Limited | PW |
| UIN | `HDFHLIP26058V082526` | PW, CIS, prospectus and brochure all match. The marketing page footer still shows `HDFHLIP25041V062425`, which is stale. |
| Policy type | Individual and family floater | PW p.30, p.68 |
| Status | On offer. Wording is listed "for policies with period of insurance starting 02-April-2026 onwards"; product page returns 200. | https://www.hdfcergo.com/download/policy-wordings/health |
| Policy wording | https://customer-portal-assets.hdfcergo.com/documents/PolicyWordings_myOptimaSecure-76673175551.pdf (200 PDF, 69 pp) | |
| CIS | https://customer-portal-assets.hdfcergo.com/documents/CIS_Website_myOptimaSecure-751325733632.pdf (200 PDF) | |
| Prospectus | https://customer-portal-assets.hdfcergo.com//documents/Prospectus_myOptimaSecure-676203564982.pdf (200 PDF, 291 pp) | |
| Brochure | https://customer-portal-assets.hdfcergo.com/documents/OptimaSecure4-pageleaflet-274011732900.pdf (200 PDF) | |
| Quote journey | https://www.hdfcergo.com/health-insurance/optima-secure (on-page `#buy-1` form) | Page HTML |
| Room rent | Optima Suraksha, Optima Secure, Super Secure, Global, Global Plus, Secure+: **at actuals**. Optima Select: up to single private room. Optima Lite: up to 1% of base SI/day, ICU 2%/day. Proportionate deduction applies above eligibility. | PW Annex C p.61; p.11–12, p.26–27 |
| Co-pay | No inbuilt or optional co-pay found in the wording. Same tier clause as Optima Restore: no co-pay for treatment in a higher tier. | PW p.44 |
| PED waiting | 36 months (a 1- or 2-year option exists at channel level only) | PW p.30; p.67–68 |
| Specific waiting | 24 months | PW p.31 |
| Restoration | Automatic Restore 100% of base SI once a year. Unlimited times in the Select, Lite and Secure+ plans. | PW p.18; p.66 |
| Bonus / NCB | **Plus Benefit** +50%/yr up to 100% regardless of claims (Secure, Super Secure, Global plans). CB is 10%/yr up to 100% (Suraksha, Lite) or 25%/yr (Select), regardless of claims. | PW p.17; p.64–65 |
| Demo contrasts | **Secure Benefit**: +100% of base SI from day 1 (200% in Super Secure). Aggregate deductible 10K to 25L; benefits are lost at 10L+. Mumbai is Tier 2. | PW p.18, p.65; p.66, p.68; p.44 |

### P5. Niva Bupa – ReAssure 2.0

| Field | Value | Source |
|---|---|---|
| Insurer | Niva Bupa Health Insurance Company Limited | PW |
| UIN | `NBHHLIP27054V032627` | PW, CIS, prospectus and brochure all match |
| Policy type | Individual and floater (Booster+ rules cover converting individual to floater) | PW p.9 |
| Status | On offer. Product page returns 200; documents are on the Download Center; revised filing for 2026-27. **UNVERIFIED** whether new-business sales continue alongside ReAssure 3.0. | https://www.nivabupa.com/family-health-insurance-plans/reassurev2-insurance.html ; https://transactions.nivabupa.com/pages/downloads.aspx |
| Policy wording | https://transactions.nivabupa.com/pages/doc/policy_wording/ReAssure-2.0-Policy-Wording.pdf?v=1.8 (200 PDF, 34 pp) | |
| CIS | https://transactions.nivabupa.com/pages/doc/Customer-Information/CIS_ReAssure-2-0.pdf (200 PDF) | |
| Prospectus | https://transactions.nivabupa.com/pages/doc/prospectus/ReAssure-2.0-Prospectus-cum-Sales-Literature.pdf?v=1.10 (200 PDF) | |
| Brochure | https://transactions.nivabupa.com/pages/doc/brochure/ReAssure_2.0_Titanium_plus_&_Platinumplus_SS_with_Deductible.pdf (200 PDF) | |
| Quote journey | Generic: https://www.nivabupa.com/health-insurance-plans/get-quote.html. **UNVERIFIED** that it pre-selects ReAssure 2.0. | Linked from Niva product page |
| Room rent | "We don't limit your choice. Choose the room you like". Optional Room Type Modification to single private or sharing room. | PW p.6; p.14 |
| Co-pay | Optional only (percentage chosen) | PW p.14; CIS p.5 |
| PED waiting | 36 months | CIS p.4 |
| Specific waiting | 24 months; personal waiting period up to 48 months | CIS p.4 |
| Restoration | ReAssure+ / ReAssureX "Forever": triggered by the first paid claim; any single claim capped at base SI | CIS p.1 |
| Bonus / NCB | Booster+ carries unused base SI forward, up to 3x / 5x / 10x depending on plan | PW p.9 |
| Demo contrasts | **Two pricing zones only: Zone 1 = Delhi NCR, Mumbai (incl. Navi Mumbai and Thane), Kolkata, Gujarat.** Safeguard/Safeguard+ protect Booster+ for yearly claims up to ₹50k / ₹1L. | PW p.27; p.13 |

### P6. Niva Bupa – ReAssure 3.0

| Field | Value | Source |
|---|---|---|
| Insurer | Niva Bupa Health Insurance Company Limited | PW |
| UIN | `NBHHLIP26047V012526` | PW, CIS, prospectus and brochure all match |
| Policy type | Individual and floater (CIS illustration shows individual, multi-individual and floater) | CIS p.11–13 |
| Status | On offer. Product page returns 200; documents are on the Download Center. | https://www.nivabupa.com/family-health-insurance-plans/reassurev3-insurance.html |
| Policy wording | https://transactions.nivabupa.com/pages/doc/policy_wording/ReAssure30_Policy_Wordings.pdf?v=1.5 (200 PDF, 62 pp) | |
| CIS | https://transactions.nivabupa.com/pages/doc/Customer-Information/CIS_ReAssure-3-0.pdf (200 PDF) | |
| Prospectus | https://transactions.nivabupa.com/pages/doc/prospectus/ReAssure30_Prospectus.pdf?v=1.2 (200 PDF) | |
| Brochure | https://transactions.nivabupa.com/pages/doc/brochure/Reassure30_SS_Unlimited.pdf (200 PDF) | |
| Quote journey | https://www.nivabupa.com/health-insurance-plans/get-quote.html (generic; UNVERIFIED that it pre-selects the product) | |
| Room rent | Room eligibility is fixed by variant (Classic, Select, Elite, Black). **Annexure V applies co-pay to the room category claimed:** Classic: general ward 0%, twin sharing 20%, any room except deluxe/suite 40%, any room 50%. Select: 0 / 0 / 20% / 40%. Elite: 0 / 0 / 0 / 20%. Proportionate deduction above eligibility. | PW p.6; **p.62**; p.42 |
| Co-pay | Room-category co-pay (above). Optional 20/30/40/50%. HeadsUp and Tiered Network options: 20% co-pay outside the network. **Extra 10% co-pay if a hospital stay over 7 days is not reported within 7 days.** | PW p.62; CIS p.2, p.7; PW p.19; **p.44** |
| PED waiting | 36 months (modifiable to 12 or 24) | CIS p.5, p.2 |
| Specific waiting | 24 months (modifiable to 12 or 36); personal waiting period up to 48 months | CIS p.5, p.4 |
| Restoration | ReAssure Forever: single claim up to base SI; triggers unlimited times after the first claim | PW p.8; CIS p.1 |
| Bonus / NCB | Booster+ carries unused base SI forward, up to 10x. Lock the Clock freezes entry-age pricing until the first claim. | PW p.9; p.8 |
| Demo contrasts | Modern treatments sub-limit ₹1L for Classic and Select. Aggregate deductible ₹10k–5L. **8 pricing zones; Mumbai, Thane, Palghar, Raigarh = Zone 3.** | CIS p.5; p.7; PW p.43 |

### P7. Care Health – Care (base "Care" plan)

| Field | Value | Source |
|---|---|---|
| Insurer | Care Health Insurance Limited (IRDAI Reg. 148) | PW |
| UIN | `CHIHLIP26055V092526` | PW, CIS, prospectus and brochure all match |
| Policy type | Individual and floater | CIS; PW p.9 |
| Status | On offer. Download centre lists "Care – Policy Terms & Conditions (effective from 21-March-2026)"; product page is live in Firecrawl (plain curl gets 403 from bot protection). | https://www.careinsurance.com/other-downloads.html ; https://www.careinsurance.com/product/care |
| Policy wording | https://cms.careinsurance.com/cms/public/uploads/download_center/care---policy-terms-&-conditions-(effective-from-21-march-2026).pdf (200 PDF, 80 pp; encrypted with an empty password but parses) | |
| CIS | https://cms.careinsurance.com/cms/public/uploads/download_center/care---customer-information-sheet.pdf.pdf (200 PDF; the double ".pdf" is in the official link) | |
| Prospectus | https://cms.careinsurance.com/cms/public/uploads/download_center/care-(health-insurance-product)--prospectus-cum-sales-literature.pdf (200 PDF) | |
| Brochure | https://cms.careinsurance.com/cms/public/uploads/download_center/care-(health-insurance-product)---brochure.pdf (200 PDF) | |
| Quote journey | On-page quote widget ("Select the members to be insured") at https://www.careinsurance.com/product/care. **UNVERIFIED** that it completes to a premium. | |
| Room rent | By plan/SI: **up to 1% of SI per day (ICU 2%)** on lower plans; single private room (upgradable) on higher plans. Room Rent Modification option. | CIS p.17; PW p.11, p.31 |
| Co-pay | **Optional cover: 20% per claim where the insured or eldest member is 61+.** Smart Select: 20% co-pay outside listed hospitals. Travel/global benefit: mandatory 10%. | CIS p.13, p.17; PW p.31; CIS p.10; PW p.18 |
| PED waiting | 36 months (24 months with the optional cover) | CIS p.15; PW p.32, p.30 |
| Specific waiting | 24 months | CIS p.15; PW p.32 |
| Restoration | Automatic Recharge up to SI, **once per policy year**. Unlimited Automatic Recharge is optional. | CIS p.3; PW p.14, p.26 |
| Bonus / NCB | **NCB 10% per claim-free year, capped at 50%; drops 10% after a claim.** NCB Super optional (50%/yr). Loyalty Bonus optional. | CIS p.4; PW p.17, p.26; CIS p.13 |
| Demo contrasts | Strong "legacy trap" example: a room cap at 1% of SI combined with a low, reducible NCB. Contrasts directly with Care Supreme from the same insurer. | |

### P8. Care Health – Care Supreme

| Field | Value | Source |
|---|---|---|
| Insurer | Care Health Insurance Limited | PW |
| UIN | `CHIHLIP27061V032627` | PW, CIS, prospectus and brochure all match. The product page footer shows `CHIHLIP25047V022425` (stale). An older wording at `.../care-supreme---policy-terms-and-conditions.pdf` is still live and carries V01 `CHIHLIP23128V012223`. **Do not use it.** |
| Policy type | Individual (up to 6 persons) and floater (up to 2A+2C) | CIS p.2 |
| Status | On offer. Wording "effective from 29-April-2026"; the modified/withdrawn page lists "Care Supreme – T&C (effective prior to 29 April 2026)". | https://www.careinsurance.com/modified-or-withdrawn-product.html |
| Policy wording | https://cms.careinsurance.com/cms/public/uploads/download_center/care-supreme---policy-terms-&-conditions-(effective-from-29-april-2026).pdf (200 PDF, 83 pp) | |
| CIS | https://cms.careinsurance.com/cms/public/uploads/download_center/care-supreme---customer-information-sheet.pdf (200 PDF) | |
| Prospectus | https://cms.careinsurance.com/cms/public/uploads/download_center/care-supreme---prospectus-cum-sales-literature.pdf (200 PDF) | |
| Brochure | https://cms.careinsurance.com/cms/public/uploads/download_center/care-supreme---brochure.pdf (200 PDF) | |
| Quote journey | On-page quote widget at https://www.careinsurance.com/product/care-supreme. The page title and search snippet advertise "No Zone-based Copayment". | Firecrawl search snippet (UNVERIFIED in a document) |
| Room rent | **Room/ICU: no limit.** Optional Room Rent Modification to twin sharing or single private for a discount. | CIS p.11; p.4 |
| Co-pay | None mandatory found. Optional co-pay (percentage opted). Smart Select: 20% outside the network. "True Connect": 10% co-pay if treated without first consulting the insurer's panel doctor. | CIS p.4; p.6 |
| PED waiting | 36 months (optional 1 or 2 years; "Instant Cover" removes PED waiting for diabetes, hypertension, hyperlipidemia, asthma) | CIS p.11; p.4 |
| Specific waiting | 24 months (optional 1 year) | CIS p.11; p.4 |
| Restoration | Unlimited Automatic Recharge of base SI, same or unrelated illness | CIS p.3 |
| Bonus / NCB | CB 50% of SI per year, capped at 100%. Optional CB Super: 100%/yr up to 500%. | CIS p.3; p.4 |
| Demo contrasts | Aggregate deductible option. **Seven pricing zones: Zone 1 Delhi NCR/Surat; Zone 2 Mumbai MMR.** | CIS p.4; brochure p.1 |

### P9. ICICI Lombard – Elevate

| Field | Value | Source |
|---|---|---|
| Insurer | ICICI Lombard General Insurance Company Limited (IRDA Reg. 115) | PW |
| UIN | **UNVERIFIED version.** The same official URL gave two versions: Firecrawl's index showed `ICIHLIP27057V062627`; an Exa fetch of the full text showed `ICIHLIP26054V052526`. The insurer blocks plain curl (403), so no clean PDF was saved. Treat V06 (2026-27) as likely current, but confirm before ingesting. | https://www.icicilombard.com/docs/default-source/default-document-library/elevate.pdf |
| Policy type | Individual and family floater (wellness tables have individual and floater columns; Loyalty Bonus accrues on each basis) | PW text |
| Status | On offer. The product page is in the index with a "Get quote" section. **UNVERIFIED** by direct fetch (403). | https://www.icicilombard.com/health-insurance/elevate-health-policy |
| Policy wording | https://www.icicilombard.com/docs/default-source/default-document-library/elevate.pdf (curl 403; readable through search crawlers, so public, but blocks non-browser clients). Also https://www.icicilombard.com/docs/default-source/apps/elevateapp/assets/pdf/elevate-policy-wordings.pdf (403; version unknown). | |
| CIS | **UNVERIFIED. Not found.** | |
| Prospectus | **UNVERIFIED. Not found.** Downloads selector: https://www.icicilombard.com/downloads | |
| Brochure | https://www.icicilombard.com/docs/default-source/default-document-library/elevate-brochure_final_4-6-24.pdf (403 to curl; dated 2024, likely stale) | |
| Quote journey | https://www.icicilombard.com/health-insurance/elevate-health-policy ("Get quote") | Search index |
| Room rent | "Room Rent up to a Single Private AC room" | PW (V05 text), Basic Cover 1(i) |
| Co-pay | Voluntary co-pay (for a discount). Optional Preferred Provider Network: 20% co-pay outside the PPN. **"There shall be no zone-based Co-Payment applicable."** No age co-pay found. | PW optional covers 19, 29; premium clause |
| PED waiting | 36 months | PW Excl01 |
| Specific waiting | 24 months (optional reduction to 12) | PW Excl02; Optional Cover 26 |
| Restoration | Reset Benefit up to 100% of SI, unlimited times; **not triggered by the first claim**; not available with unlimited SI | PW Benefit 11 |
| Bonus / NCB | Loyalty Bonus 20% of SI per policy year **regardless of claims**, capped at 100%. Optional Power Booster and Inflation Protector. | PW Benefit 10 |
| Demo contrasts | Room cap versus HDFC and Care, which pay room at actuals. Voluntary deductible (aggregate). Premium depends on city and pin code. Page numbers not captured because of the 403. | |

### P10. Aditya Birla Health Insurance – Activ One (NXT variant)

| Field | Value | Source |
|---|---|---|
| Insurer | Aditya Birla Health Insurance Co. Limited (IRDA Reg. 153) | PW |
| UIN | `ADIHLIP27048V022627` | PW and CIS. The prospectus at the URL below still shows V01 `ADIHLIP24097V012324` (stale). |
| Policy type | Individual and family floater (up to 2 adults + 4 children) | PW Annex III p.46 |
| Status | On offer. Product page returns 200 and links the NXT CIS and wording. | https://www.adityabirlacapital.com/healthinsurance/activ-one |
| Policy wording | https://www.adityabirlacapital.com/healthinsurance/assets/pdf/active-one/NXT/product-information/policy-document.pdf (200 PDF, 56 pp). The MAX variant path returned HTML, not a PDF. | |
| CIS | https://www.adityabirlacapital.com/healthinsurance/assets/pdf/active-one/NXT/product-information/customer-information-sheet.pdf (200 PDF) | |
| Prospectus | https://www.adityabirlacapital.com/healthinsurance/assets/pdf/active-one/prospectus.pdf (200 PDF, **stale UIN V01**) | |
| Brochure | **UNVERIFIED. Not found** on the official domain. | |
| Quote journey | On the product page https://www.adityabirlacapital.com/healthinsurance/activ-one. **UNVERIFIED** deep-link. | |
| Room rent | Room rent and ICU at actuals up to SI. Optional Room Rent Type: single private or shared, for a discount. | PW Annex III p.46–47; p.34 |
| Co-pay | None found in the NXT benefit table. PPN option gives a 10% discount (the network condition was not extracted). | PW p.47 |
| PED waiting | 3 years (per the waiting-period rows of the NXT table: 3y / 2y / 30d) | PW p.47 |
| Specific waiting | 2 years (optional reduction to 1 year) | PW p.47; p.10 |
| Restoration | Super Reload: base SI, unlimited times, **from the 2nd claim onwards** ("2X – Day 1; 2nd claim onwards – unlimited") | PW p.30, p.46 |
| Bonus / NCB | Super Credit: 100% of base SI per year up to 500% (max ₹3 Cr), "increases irrespective of claim". **UNVERIFIED** whether inbuilt or optional in NXT, because the table columns did not extract cleanly. | PW p.47 |
| Demo contrasts | HealthReturns lets up to 100% of premium be earned back through activity (monthly grid up to 30%). Per-claim deductible ₹15k / ₹25k. **Pricing zones: Zone 1 = Delhi NCR, Mumbai Metropolis Area, Gujarat.** | PW p.31–33; p.47; p.26 |

### R1 (reserve). Tata AIG General Insurance – MediCare Premier

| Field | Value | Source |
|---|---|---|
| Insurer | TATA AIG General Insurance Company Limited | CIS |
| UIN | `TATHLIP26052V052526` | CIS; wording text; Downloads page label |
| Policy type | Individual/floater: **UNVERIFIED** (not extracted) | |
| Status | On offer. Listed under Downloads → Policy Wordings → Health Retail. | https://www.tataaig.com/downloads |
| Policy wording | https://www.tataaig.com/s3/tata_aig_medicare_premier_policy_wordings_781aa2fd94.pdf (200 PDF, 60 pp) | |
| CIS | https://www.tataaig.com/s3/TATA_AIG_Medicare_Premier_Customer_information_Sheet_2e2c10e8d0.pdf (200 PDF) | |
| Prospectus | https://www.tataaig.com/s3/Medicare_Premier_Prospectus_522bd7706d.PDF (200 PDF; the search snippet shows V04 `TATHLIP24159V042324`, **likely stale**) | |
| Brochure | **UNVERIFIED. Not found** on the official domain. | |
| Quote journey | https://www.tataaig.com/buy-online/health-insurance/premium-checker (linked from the MediCare page) | |
| Room rent | UNVERIFIED (not extracted) | |
| Co-pay | UNVERIFIED (the CIS co-pay row is blank / schedule-driven) | CIS p.4 |
| PED waiting | **24 months** | CIS p.3 |
| Specific waiting | 24 months | CIS p.3 |
| Restoration | Restore Benefit once per policy year | CIS p.1 (B7) |
| Bonus / NCB | CB 50% of base SI per claim-free year, capped at 100%; falls 50% after a claim. Or a 1% renewal discount instead. | CIS p.1–2 (B30) |

### R2 (reserve). ManipalCigna Health Insurance – Sarvah (Param plan)

| Field | Value | Source |
|---|---|---|
| Insurer | ManipalCigna Health Insurance Company Limited | CIS |
| UIN | `MCIHLIP27040V032627` (CIS dated April 2026). The URL `/documents/d/guest/sarvah-param-tnc-1` shows an older V02 `MCIHLIP26038V022526` (stale). | CIS; wording |
| Policy type | Individual/floater: **UNVERIFIED** (not extracted) | |
| Status | On offer. Product page returns 200; the site also links a withdrawn-products list. | https://www.manipalcigna.com/hospitalization-cover/manipalcigna-sarvah |
| Policy wording | https://www.manipalcigna.com/documents/20124/0/Sarvah-Param-TnC/19341cbc-41ae-b938-feac-cc7e373fbc0d (200 PDF, 73 pp) | |
| CIS | https://www.manipalcigna.com/documents/20124/0/Sarvah-Param-Plan-CIS/d224d616-03a2-abf9-2273-94b3033e7e16 (200 PDF) | |
| Prospectus | https://www.manipalcigna.com/documents/20124/0/Sarvah-Param-Prospectus/c2543c7b-764d-2157-7f4c-214616f20ff4 (200 PDF) | |
| Brochure | UNVERIFIED | |
| Quote journey | https://online.manipalcigna.com/get-quick-quote/ (linked from the Sarvah page) | |
| Room rent | Single private AC room by default. Optional: any room, or twin sharing. | CIS p.8; p.4 |
| Co-pay | Voluntary 10/20/30%, or instead an aggregate deductible (10K–10L) or a daily deductible (₹1K–5K per day) | CIS p.4 |
| PED waiting | Not a fixed waiting period in the CIS: "Pre-existing Conditions will be reviewed as per the company's underwriting". A personal waiting period of up to 36 months may apply. **UNVERIFIED**, needs a wording read. | CIS p.6–7 |
| Specific waiting | **24 months only if the optional "Pratiksha" cover is taken**; otherwise none | CIS p.7 |
| Restoration | Multiple restorations per year; plus Surplus Benefit (+100% base SI for the first claim) | CIS p.2, p.4 |
| Bonus / NCB | Not extracted (UNVERIFIED) | |

---

## 3. Gaps and caveats

1. **ICICI Elevate.** The insurer's bot protection blocks direct PDF downloads, and two UIN versions (V05, V06) were seen for the same URL. No CIS or prospectus was found, and no page numbers were captured. Either download it in a real browser before ingesting, or swap in reserve R1.
2. **IRDAI registry not checked.** No product's status was cross-checked against the IRDAI product list. Status rests on each insurer's own download centre, wording effective dates and live product pages.
3. **Stale documents on official domains:**
   - HDFC my:Optima Secure marketing page footer (V06);
   - old Care Supreme wording URL (V01);
   - Care Supreme product page footer (V02);
   - ABHI Activ One prospectus (V01);
   - ManipalCigna `sarvah-param-tnc-1` (V02);
   - Tata AIG prospectus (likely V04).

   The corpus should key on the UIN inside each PDF, never on the URL.
4. **Brochures not found:** HDFC Optima Restore, ABHI Activ One (NXT), Tata AIG MediCare Premier, ManipalCigna Sarvah.
5. **Quote journeys.**
   - Deep-linked journeys: Star (instant buy), Tata AIG (premium checker), ManipalCigna (quick quote).
   - On-page forms only (Care and HDFC confirmed in page HTML; ICICI's "Get quote" section seen only in the search index):
     - HDFC: `#buy-1`
     - Care: member-selector widget
     - ICICI: "Get quote" section
   - Generic quote page: Niva.
   - No completed quote with a premium was run for any product.
6. **Values that need a second read before use:**
   - ABHI Super Credit: inbuilt or optional?
   - Star FHO room-rent table: SI band boundaries were parsed from a flattened table.
   - Niva ReAssure 3.0: base room eligibility per variant was not isolated; only the Annexure V co-pay grid was read.
   - ReAssure 2.0: still sold to new customers?
7. **Star Health site.** starhealth.in blocks curl, so pages were read through Firecrawl. The CDN PDFs download without login.
