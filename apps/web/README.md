# Coverage UI

The health case opens as a family home, with the same source-backed fictional
Sharma household and a small Demo badge. Provenance and export live in the
Evidence drawer. English is the default; Kamla (63) can explicitly opt into Hindi
for her conversation. Voice-note waveforms are labelled demo transcript
illustrations, not audio recordings or identity verification.

| Route                   | Screen                                                            |
| ----------------------- | ----------------------------------------------------------------- |
| `/`                     | Family home: Kamla and Suresh, shared cover and renewal countdown |
| `/conversation`         | Question, answer, risk acknowledgement and two-step read-back     |
| `/recommendation`       | Before/after proposal, with alternatives collapsed                |
| `/payment-stopped`      | Synthetic changed-term stop, zero charged                         |
| `/conversation/changed` | Fresh rehearsal using ₹44,500 and the ₹3,000/day cap              |
| `/documents`            | Guided PDF intake, facts, separate health/life comparisons        |
| `/policyholder`         | Personal presentation of the same document journey                |
| `/options`              | Official product references and provider discovery                |

`/demo` and `/demo/policyholder` remain aliases for the family home. The fixed
demo clock is 4 October 2026, so the 15 November renewal is 42 days away. Source
snapshots and the historical handoff remain unmodified. No family-screen action
creates a payment or policy; the local read-back never becomes a payment grant.

The five-step document journey keeps life and health documents in separate
lists. Its view toggle preserves documents and review state within the page.
After intake responds, the UI reveals only its actual page-backed facts, using
the returned page count. Unrecognised layouts do not acquire sample benefits.

## Run the connected local workspace

The UI branch lives at `CoverageOS/.worktrees/r3-ui`; the main CoverageOS
checkout stays on `master` until the PR is reviewed. Run the commands below from
that UI worktree. Claude’s trailer worktree lives beside it inside `.worktrees/`. The completed
handoff checkout was removed; its commits and branch remain in Git. A temporary `cos-r3-trailer` symlink supports Claude's active
recording; its source and captured files are preserved.

```sh
pnpm install --frozen-lockfile
python3 scripts/dev-rails.py --mode fallback_checkout
```

Open http://127.0.0.1:3100. The launcher starts UI, core, payments and insurer-sim
with private server keys and the existing UAT credentials. For simulated rails,
use `--mode mock`. Keys and run state live in ignored private data; never commit
or upload them to public hosting.

## Document intake

A redacted PDF is sent to the local server for transient reading. No copy is
persisted, no model is called, and the response includes only recognised facts,
page references and a hash. The original stays available as a browser blob for
source review; filenames are not forwarded. Facts live in React state and are
cleared on refresh or full navigation. Downloads contain reviewed facts, not the
PDF. User-entered fields may be sensitive; exports are not automatic redactions.

The reader supports the Axis Max Life Smart Term Plan Plus benefit-illustration
layout inspected during this task. It returns cover, base product identity, UIN,
terms, annual total premiums, document date and rider evidence for review. Other
layouts and scanned PDFs require manual entry; no OCR or general insurer parser
is claimed. PDF limits: 8 MB, 40 pages. Password-protected files are rejected.

The user must review facts before comparison. Editing a fact invalidates review
and the selected follow-up preference. A document date does not prove a current
quote. The screen does not rank products or infer eligibility, underwriting,
continuity, hospital access or issued-policy status. A second comparable document
must be supplied for a real side-by-side comparison. Follow-up preferences never
authorize a payment.

## Separate demonstrations

The family screens use the saved synthetic case/KB snapshot and recorded
portal handoff; run `pnpm --filter web demo:sync` when those files change.

`/sandbox-checkout` drives core → payments → insurer-sim using a separate Test
Flagship fixture (₹52,000). Mock mode simulates consent and payment. Fallback
mode uses hosted Grantex approval and Pine UAT checkout, with simulated issuance.
The user supplies the registered callback URL, then enters a test card only on
Pine's hosted page. Keep callback URLs private. Persisted pending runs reuse the
original attempt/order; exported evidence excludes hosted URLs and grant tokens.
The uploaded document comparison cannot trigger this fixture as its payment.

## Validation

```sh
pnpm --filter web lint
pnpm --filter web build
pnpm --filter web test:e2e
```

Tests cover review gating, corrections, category separation, phone layout,
family evidence, English/Hindi opt-in, consent, changed-term re-approval and PDF fact reveals, and connected mock checkout. Real UAT tests
are skipped automatically in fallback mode. No automated test creates a real
consent or checkout. The attached private illustration was checked separately
through upload → extraction → review → comparison and is not a repository fixture.

## Hosting

The public dashboard is live at https://coverage.eclipsn.com/dashboard, with the
policyholder entry at `/dashboard/policyholder`. It uses the existing `ssh e`
server and Cloudflare Tunnel. See [deployment notes](deploy/README.md) for
services, verification, redeploy and rollback.

The hosted app supports transient redacted-PDF intake and reviewed comparisons.
It has no stored accounts or policy history, and live checkout is disabled.
The Pine/Grantex operator practice remains available on the local stack. Private
persistent policy workspaces need an authenticated storage/access design.
