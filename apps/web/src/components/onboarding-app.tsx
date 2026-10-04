"use client";

import Link from "next/link";
import { ChangeEvent, useEffect, useRef, useState } from "react";
import { PolicyOptions } from "./policy-options";
import { ReviewedComparison } from "./reviewed-comparison";
import { FamilyShell } from "./family-shell";
import {
  axisWithdrawalSource,
  isWithdrawnAxisVersion,
  policyOptions,
} from "../lib/policy-options";

type Kind = "life" | "health";
type Fact = { value: string; page: number | null; status?: string };
type Fields = Record<string, Fact>;
type Reading = {
  pages: number;
  page: number;
  facts: { key: string; value: string; page: number }[];
  done: boolean;
  sourceUrl: string;
};
function revealPause(signal: AbortSignal, milliseconds: number) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException("Cancelled", "AbortError"));
      return;
    }
    const cancel = () => {
      clearTimeout(timer);
      reject(new DOMException("Cancelled", "AbortError"));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", cancel);
      resolve();
    }, milliseconds);
    signal.addEventListener("abort", cancel, { once: true });
  });
}
type Document = {
  id: string;
  label: string;
  kind: Kind;
  document_type: string;
  fields: Fields;
  confirmed: boolean;
  sample: boolean;
  pages: number;
  sha256?: string;
  sourceUrl?: string;
};
const steps = [
  "Get started",
  "Add documents",
  "Review facts",
  "Compare cover",
  "Your next step",
];
const hostedDemo = process.env.NEXT_PUBLIC_HOSTED_DEMO === "1";
const money = (value?: string) =>
  value && Number.isFinite(Number(value)) && Number(value) > 0
    ? new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        maximumFractionDigits: 2,
      }).format(Number(value))
    : "Not provided";
const labels: Record<string, string> = {
  provider: "Insurer",
  product: "Product",
  uin: "Product UIN",
  variant: "Variant / benefit option",
  exclusions: "Exclusions / loadings",
  illustrated_on: "Document / illustration date",
  quote_valid_until: "Quote validity date",
  cover: "Cover amount (₹)",
  premium_first: "First-year total premium (₹)",
  premium_later: "Year-two total premium (₹)",
  term_years: "Policy term (years)",
  pay_years: "Premium-paying term (years)",
  frequency: "Payment frequency",
  riders: "Riders and options",
  room: "Room eligibility",
  copay: "Copay",
  waiting: "Waiting periods / continuity",
  network: "Required hospital evidence",
};
const common = [
  "provider",
  "product",
  "uin",
  "variant",
  "exclusions",
  "cover",
  "premium_first",
  "premium_later",
  "frequency",
  "illustrated_on",
  "quote_valid_until",
];
const factKeys = (kind: Kind) => [
  ...common,
  ...(kind === "life"
    ? ["term_years", "pay_years", "riders"]
    : ["room", "copay", "waiting", "network"]),
];
const numberKeys = [
  "cover",
  "premium_first",
  "premium_later",
  "term_years",
  "pay_years",
];
function sampleDoc(kind: Kind): Document {
  const values =
    kind === "life"
      ? {
          provider: "Example Life",
          product: "Sample Term Cover",
          uin: "DEMO — not a registered product",
          cover: "10000000",
          premium_first: "9000",
          premium_later: "11000",
          term_years: "35",
          pay_years: "35",
          frequency: "Annual",
          riders: "No rider included in this synthetic example",
        }
      : {
          provider: "Example Health",
          product: "Sample Family Cover",
          uin: "DEMO — not a registered product",
          cover: "1000000",
          premium_first: "42000",
          premium_later: "",
          frequency: "Annual",
          room: "Single private room — synthetic",
          copay: "0% — synthetic",
          waiting: "Not verified",
          network: "Not verified",
        };
  return {
    id: crypto.randomUUID(),
    label: `Sample ${kind} document`,
    kind,
    document_type: "synthetic_example",
    fields: Object.fromEntries(
      Object.entries(values).map(([key, value]) => [
        key,
        { value, page: null },
      ]),
    ),
    confirmed: false,
    sample: true,
    pages: 1,
  };
}

export function OnboardingApp({
  personal = false,
  explore = false,
}: {
  personal?: boolean;
  explore?: boolean;
}) {
  const [isPersonal, setIsPersonal] = useState(personal);
  const [showOptions, setShowOptions] = useState(explore);
  const [shortlisted, setShortlisted] = useState<string[]>([]);
  const [step, setStep] = useState(0);
  const [kind, setKind] = useState<Kind>("life");
  const [docs, setDocs] = useState<Document[]>([]);
  const [ack, setAck] = useState(false);
  const [reviewAck, setReviewAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState<Reading | null>(null);
  const readingRequest = useRef<AbortController | null>(null);
  const [error, setError] = useState("");
  const [chosen, setChosen] = useState("");
  const [decisionAck, setDecisionAck] = useState(false);
  const [savedDecision, setSavedDecision] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const revealedFacts = useRef<HTMLDivElement>(null);
  const readingPanel = useRef<HTMLDivElement>(null);
  const shownReading = useRef("");
  const heading = useRef<HTMLHeadingElement>(null);
  const previousStage = useRef(`${step}:${kind}:${showOptions}`);
  const blobs = useRef<string[]>([]);
  useEffect(
    () => () => {
      readingRequest.current?.abort();
      blobs.current.forEach(URL.revokeObjectURL);
    },
    [],
  );
  useEffect(() => {
    window.scrollTo(0, 0);
    if (previousStage.current !== `${step}:${kind}:${showOptions}`) {
      heading.current?.focus({ preventScroll: true });
      previousStage.current = `${step}:${kind}:${showOptions}`;
    }
  }, [step, kind, showOptions]);
  useEffect(() => {
    if (revealedFacts.current)
      revealedFacts.current.scrollTop = reading?.done
        ? 0
        : revealedFacts.current.scrollHeight;
  }, [reading]);
  useEffect(() => {
    if (reading && reading.sourceUrl !== shownReading.current) {
      shownReading.current = reading.sourceUrl;
      if (window.innerWidth <= 600)
        readingPanel.current?.scrollIntoView({
          block: "start",
          behavior: "auto",
        });
    }
  }, [reading]);
  const active = docs.filter((doc) => doc.kind === kind);
  const reviewed = active.length > 0 && active.every((doc) => doc.confirmed);
  const selected = active.find((doc) => doc.id === chosen);
  function invalidate() {
    setChosen("");
    setDecisionAck(false);
    setSavedDecision(false);
    setReviewAck(false);
  }
  function changeKind(value: Kind) {
    setKind(value);
    setReading(null);
    invalidate();
    setError("");
    setStep(0);
  }
  function navigate(index: number) {
    if (index >= 2 && !active.length) return;
    if (index >= 3 && !reviewed) return;
    setStep(index);
    setShowOptions(false);
    setError("");
  }
  function addSample() {
    setDocs((previous) => [...previous, sampleDoc(kind)]);
    invalidate();
  }
  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      setError("Choose a PDF of 8 MB or smaller.");
      return;
    }
    setBusy(true);
    setReading(null);
    setError("");
    const controller = new AbortController();
    readingRequest.current = controller;
    try {
      const response = await fetch(
        `${process.env.NEXT_PUBLIC_BASE_PATH || ""}/api/intake`,
        {
          method: "POST",
          signal: controller.signal,
          headers: { "Content-Type": "application/pdf" },
          body: file,
        },
      );
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error || "The PDF could not be read.");
      if (result.kind !== "unknown" && result.kind !== kind)
        throw new Error(
          `This looks like ${result.kind} insurance. Switch the comparison type before adding it.`,
        );
      if (docs.some((doc) => doc.sha256 === result.sha256))
        throw new Error("This document is already in your review.");
      const sourceUrl = URL.createObjectURL(file);
      blobs.current.push(sourceUrl);
      const extracted = Object.entries(result.fields as Fields)
        .filter(
          ([, fact]) =>
            fact.value &&
            Number.isInteger(fact.page) &&
            fact.page! >= 1 &&
            fact.page! <= result.pages,
        )
        .map(([key, fact]) => ({ key, value: fact.value, page: fact.page! }));
      const reducedMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      setReading({
        pages: result.pages,
        page: 1,
        facts: [],
        done: false,
        sourceUrl,
      });
      // Reveal the reader's actual page-backed results; no guessed facts or page count.
      for (let page = 1; page <= result.pages; page++) {
        setReading((previous) => (previous ? { ...previous, page } : null));
        await revealPause(controller.signal, reducedMotion ? 0 : 220);
        for (const fact of extracted.filter((fact) => fact.page === page)) {
          setReading((previous) =>
            previous ? { ...previous, facts: [...previous.facts, fact] } : null,
          );
          await revealPause(controller.signal, reducedMotion ? 0 : 260);
        }
      }
      setReading((previous) => (previous ? { ...previous, done: true } : null));
      setDocs((previous) => [
        ...previous,
        {
          id: crypto.randomUUID(),
          label: `${kind === "life" ? "Life" : "Health"} document ${previous.filter((doc) => doc.kind === kind).length + 1}`,
          kind,
          document_type: result.document_type,
          fields: result.fields,
          confirmed: false,
          sample: false,
          pages: result.pages,
          sha256: result.sha256,
          sourceUrl,
        },
      ]);
      invalidate();
    } catch (e) {
      if (!controller.signal.aborted) {
        setReading(null);
        setError(
          e instanceof Error ? e.message : "The document could not be read.",
        );
      }
    } finally {
      setBusy(false);
    }
  }
  function edit(id: string, key: string, value: string) {
    setDocs((previous) =>
      previous.map((doc) =>
        doc.id !== id
          ? doc
          : {
              ...doc,
              confirmed: false,
              fields: {
                ...doc.fields,
                [key]: { value, page: null, status: "user_entered" },
              },
            },
      ),
    );
    invalidate();
  }
  function classifyDocument(id: string, value: string) {
    setDocs((previous) =>
      previous.map((doc) =>
        doc.id === id
          ? { ...doc, document_type: value, confirmed: false }
          : doc,
      ),
    );
    invalidate();
  }
  function confirm() {
    if (!reviewAck) return;
    const invalid = active.some(
      (doc) =>
        !doc.fields.provider?.value.trim() ||
        !doc.fields.product?.value.trim() ||
        !doc.fields.cover?.value ||
        Number(doc.fields.cover.value) <= 0 ||
        !doc.fields.frequency?.value.trim() ||
        numberKeys.some(
          (key) =>
            doc.fields[key]?.value &&
            (!Number.isFinite(Number(doc.fields[key].value)) ||
              Number(doc.fields[key].value) < 0),
        ),
    );
    if (invalid) {
      setError(
        "Add an insurer, product, positive cover amount and payment frequency. Numeric fields must contain valid amounts; leave unknown values blank.",
      );
      return;
    }
    setDocs((previous) =>
      previous.map((doc) =>
        doc.kind === kind ? { ...doc, confirmed: true } : doc,
      ),
    );
    setError("");
    setStep(3);
  }
  function remove(id: string) {
    setReading(null);
    const doc = docs.find((doc) => doc.id === id);
    if (doc?.sourceUrl) {
      URL.revokeObjectURL(doc.sourceUrl);
      blobs.current = blobs.current.filter((url) => url !== doc.sourceUrl);
    }
    setDocs((previous) => previous.filter((doc) => doc.id !== id));
    invalidate();
  }
  function exportReview() {
    const evidence = {
      comparison_type: kind,
      payment_authorized: false,
      preferred_document: chosen || null,
      purpose: "Reviewed comparison, not a final offer or payment approval",
      reference_shortlist: policyOptions.filter(
        (option) => option.kind === kind && shortlisted.includes(option.id),
      ),
      documents: active.map(
        ({ id, document_type, fields, confirmed, sample, sha256 }) => ({
          id,
          document_type,
          fields,
          confirmed,
          sample,
          sha256,
        }),
      ),
    };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(evidence, null, 2)], {
        type: "application/json",
      }),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `coverage-${kind}-review.json`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const titles = [
    "A clearer picture of your cover.",
    "Start with the documents you have.",
    "Make sure we understood it correctly.",
    "Compare the cover, not just the price.",
    "Know exactly what happens next.",
  ];
  const descriptions = [
    "Life and health insurance, understood separately. One guided journey for your household.",
    "An existing policy tells us what you own. An illustration tells us what is being offered.",
    "Check the source, correct any gaps, and confirm the facts before we compare.",
    "Your reviewed documents, side by side. Unknowns stay visible.",
    "Keep your shortlist. Resolve the missing evidence. Approve only the final contract.",
  ];
  return (
    <FamilyShell active="documents">
      <div className={`onboard-shell ${isPersonal ? "onboard-personal" : ""}`}>
        <nav className="family-document-steps" aria-label="Onboarding steps">
          {steps.map((label, index) => (
            <button
              key={label}
              className={`onboard-nav ${!showOptions && step === index ? "current" : ""}`}
              aria-current={!showOptions && step === index ? "step" : undefined}
              disabled={
                busy ||
                (index >= 2 && !active.length) ||
                (index >= 3 && !reviewed)
              }
              onClick={() => navigate(index)}
            >
              <span>{String(index + 1).padStart(2, "0")}</span>
              {label}
              <i>{index < step ? "✓" : ""}</i>
            </button>
          ))}
          <button
            className={`onboard-nav ${showOptions ? "current" : ""}`}
            aria-label="Explore insurer options"
            aria-current={showOptions ? "page" : undefined}
            disabled={busy}
            onClick={() => {
              setShowOptions(true);
              setError("");
            }}
          >
            Explore insurer options ↗
          </button>
        </nav>
        <div className="onboard-workspace">
          <div className="family-documents-toolbar">
            <span>Documents · Your session only</span>
            <button
              className="onboard-view-toggle"
              onClick={() => setIsPersonal(!isPersonal)}
            >
              {isPersonal ? "Dashboard" : "Policyholder view"} ↗
            </button>
          </div>
          <section id="onboard-main" className="onboard-main">
            <div className="onboard-heading">
              <div className="eyebrow">
                {showOptions
                  ? "OFFICIAL PRODUCT REFERENCES"
                  : `STEP ${step + 1} OF 5`}{" "}
                · {kind.toUpperCase()} INSURANCE
              </div>
              <h1 ref={heading} tabIndex={-1}>
                {showOptions
                  ? "Find options worth asking about."
                  : titles[step]}
              </h1>
              <p>
                {showOptions
                  ? "Explore product terms, check the evidence, and shortlist for comparable quotes."
                  : descriptions[step]}
              </p>
            </div>
            <div
              className="onboard-type-switch"
              role="group"
              aria-label="Comparison type"
            >
              {(["life", "health"] as Kind[]).map((value) => (
                <button
                  key={value}
                  aria-pressed={kind === value}
                  disabled={busy}
                  onClick={() => changeKind(value)}
                >
                  {value === "life" ? "Life insurance" : "Health insurance"}
                  <span>
                    {docs.filter((doc) => doc.kind === value).length ||
                      "Separate comparison"}
                  </span>
                </button>
              ))}
            </div>
            {error && (
              <div className="onboard-error" role="alert">
                {error}
              </div>
            )}
            {showOptions && (
              <PolicyOptions
                kind={kind}
                shortlisted={shortlisted}
                onShortlist={setShortlisted}
                onBack={() => setShowOptions(false)}
              />
            )}
            {!showOptions &&
              active.some((doc) =>
                isWithdrawnAxisVersion(doc.fields.uin?.value),
              ) &&
              (step === 2 || step === 3 || step === 4) && (
                <div
                  className="onboard-notice policy-version-warning"
                  role="note"
                >
                  <strong>
                    This document uses a withdrawn product version.
                  </strong>{" "}
                  Axis Max Life lists 104N127V05 under withdrawn plans. Its
                  current Smart Term Plan Plus contract uses 104N132V01. Retain
                  this document as historical evidence and obtain a fresh quote
                  for a new purchase. This finding does not establish the status
                  of an existing issued policy.{" "}
                  <a
                    href={axisWithdrawalSource}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Check the insurer’s version list ↗
                  </a>
                </div>
              )}
            {!showOptions && step === 0 && (
              <div className="onboard-intro-grid">
                <section className="onboard-card onboard-intro">
                  <span className="eyebrow">
                    FROM PAPERWORK TO A CLEAR NEXT STEP
                  </span>
                  <h2>Your policy is the starting point.</h2>
                  <p>
                    Bring your existing schedule or a new benefit illustration.
                    We’ll help you organise the facts, understand the trade-offs
                    and see what still needs verification.
                  </p>
                  <ol className="onboard-explainer">
                    <li>
                      <strong>Add your documents</strong>
                      <span>
                        Policy schedule, renewal notice, endorsements or an
                        insurer illustration.
                      </span>
                    </li>
                    <li>
                      <strong>Review what they say</strong>
                      <span>
                        Cover, premiums, terms and riders. Check the source page
                        for each extracted fact.
                      </span>
                    </li>
                    <li>
                      <strong>Compare within one category</strong>
                      <span>
                        Health against health. Life against life. Prices on the
                        same payment basis.
                      </span>
                    </li>
                    <li>
                      <strong>Decide with the gaps visible</strong>
                      <span>
                        Get a fresh quote and final terms before any payment.
                      </span>
                    </li>
                  </ol>
                  <button className="button primary" onClick={() => setStep(1)}>
                    Start with {kind} insurance <span>→</span>
                  </button>
                </section>
                <aside className="onboard-card onboard-soft">
                  <span className="eyebrow">WHAT TO BRING</span>
                  <h3>
                    {kind === "life"
                      ? "A policy or benefit illustration."
                      : "A schedule and renewal notice."}
                  </h3>
                  <p>
                    {kind === "life"
                      ? "For term cover, include the premium summary and rider details. An illustration is an offer example, not proof that cover has started."
                      : "Include members, cover, renewal premium, endorsements and continuity evidence. Hospital access and portability need policy-specific verification."}
                  </p>
                  <div className="onboard-rule" />
                  <h3>Protect your identity.</h3>
                  <p>
                    Use a redacted copy. Remove names, policy numbers, contact
                    and identity details. Keep benefits, amounts, dates and
                    exclusions readable.
                  </p>
                  <p className="onboard-small">
                    Files are read transiently by this local service. No model
                    receives them and no copy is saved. This workspace resets
                    when you refresh.
                  </p>
                </aside>
              </div>
            )}
            {!showOptions && step === 1 && (
              <div
                className={`onboard-document-grid ${reading ? "has-reading" : ""}`}
              >
                <section className="onboard-card">
                  <div className="onboard-upload-icon">↑</div>
                  <h2>Add a {kind} document.</h2>
                  <p>
                    Choose a redacted PDF, up to 8 MB and 40 pages. Text PDFs
                    can be read; scanned or unfamiliar layouts need manual
                    review.
                  </p>
                  <label className="onboard-checkbox">
                    <input
                      type="checkbox"
                      checked={ack}
                      onChange={(e) => setAck(e.target.checked)}
                    />
                    I have removed identity and contact details from this copy.
                  </label>
                  <input
                    ref={input}
                    type="file"
                    accept="application/pdf,.pdf"
                    onChange={upload}
                    className="onboard-hidden-input"
                    aria-label="Upload redacted PDF"
                    disabled={!ack || busy}
                  />
                  <button
                    className="button primary"
                    onClick={() => input.current?.click()}
                    disabled={!ack || busy}
                  >
                    {busy ? "Reading your PDF…" : "Choose PDF"}
                  </button>
                  <div className="onboard-rule" />
                  <button
                    className="onboard-text-button"
                    onClick={addSample}
                    disabled={busy}
                  >
                    Try a clearly labelled sample instead →
                  </button>
                  <p className="onboard-small">
                    The sample uses fictional products and premiums. Your
                    uploaded document is never included in the public sample.
                  </p>
                </section>
                <section className="onboard-card">
                  {busy && !reading && (
                    <div className="family-pdf-opening" role="status">
                      <span className="family-pdf-icon" aria-hidden="true">
                        ▤
                      </span>
                      <h3>Opening your PDF…</h3>
                      <p>Finding the pages and readable text.</p>
                    </div>
                  )}
                  {reading && (
                    <div
                      className="family-pdf-reading"
                      ref={readingPanel}
                      aria-label="Extracted document facts"
                    >
                      <div className="family-reading-head">
                        <span className="family-pdf-icon" aria-hidden="true">
                          ▤
                        </span>
                        <div>
                          <h3 role="status">
                            {reading.done
                              ? "Here’s what we found."
                              : `Reading page ${reading.page} of ${reading.pages}…`}
                          </h3>
                          <span>
                            {reading.done
                              ? "Check each fact before comparing."
                              : "Facts appear as we go through the pages."}
                          </span>
                        </div>
                      </div>
                      <div
                        className="family-reading-progress"
                        aria-hidden="true"
                      >
                        <span
                          style={{
                            width: `${reading.done ? 100 : (reading.page / reading.pages) * 100}%`,
                          }}
                        />
                      </div>
                      <div
                        className="family-extracted-facts"
                        ref={revealedFacts}
                        tabIndex={0}
                        aria-label="Page-backed facts"
                        aria-live="polite"
                        aria-relevant="additions"
                      >
                        {reading.facts.map((fact) => (
                          <div key={fact.key} className="family-extracted-fact">
                            <div>
                              <span>{labels[fact.key] || fact.key}</span>
                              <strong>
                                {[
                                  "cover",
                                  "premium_first",
                                  "premium_later",
                                ].includes(fact.key)
                                  ? money(fact.value)
                                  : fact.value}
                              </strong>
                            </div>
                            <a
                              href={`${reading.sourceUrl}#page=${fact.page}`}
                              target="_blank"
                              rel="noreferrer"
                              className="family-page-chip"
                              aria-label={`Open page ${fact.page} for ${labels[fact.key] || fact.key}`}
                            >
                              Page {fact.page} ↗
                            </a>
                          </div>
                        ))}
                      </div>
                      {reading.done && !reading.facts.length && (
                        <p className="family-reader-gap">
                          No page-backed benefit facts were extracted. You can
                          enter them from the PDF in the review step; unknowns
                          stay blank.
                        </p>
                      )}
                      {reading.done && reading.facts.length > 0 && (
                        <p className="family-reader-gap">
                          These are extracted facts, not verified cover. Missing
                          terms need your review.
                        </p>
                      )}
                    </div>
                  )}
                  {!busy && (
                    <>
                      <div className="onboard-card-heading">
                        <h3>Your documents</h3>
                        <span className="onboard-count">{active.length}</span>
                      </div>
                      {!active.length && !busy ? (
                        <div className="onboard-empty">
                          <span>▤</span>
                          <h3>Your first document goes here.</h3>
                          <p>
                            Add an existing policy first, then an alternative
                            illustration or quote for comparison.
                          </p>
                        </div>
                      ) : (
                        <div className="onboard-doc-list">
                          {active.map((doc) => (
                            <article key={doc.id}>
                              <div>
                                <strong>{doc.label}</strong>
                                <span>
                                  {doc.sample
                                    ? "Synthetic example"
                                    : doc.document_type ===
                                        "benefit_illustration"
                                      ? "Benefit illustration · not issued cover"
                                      : "Document type needs review"}{" "}
                                  · {doc.pages} pages
                                </span>
                                <small>
                                  {Object.keys(doc.fields).length} fields found
                                  ·{" "}
                                  {doc.confirmed ? "Reviewed" : "Review needed"}
                                </small>
                              </div>
                              <button
                                aria-label={`Remove ${doc.label}`}
                                onClick={() => remove(doc.id)}
                              >
                                ×
                              </button>
                            </article>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                  <button
                    className="button primary"
                    disabled={!active.length || busy}
                    onClick={() => setStep(2)}
                  >
                    Review document facts →
                  </button>
                </section>
              </div>
            )}
            {!showOptions && step === 2 && (
              <>
                <div className="onboard-notice">
                  Extracted fields are a starting point. Blank fields mean
                  unknown; do not treat them as zero or “not applicable”.
                  Corrections are labelled as your entries.
                </div>
                {active.map((doc) => (
                  <section className="onboard-card onboard-review" key={doc.id}>
                    <div className="onboard-card-heading">
                      <div>
                        <span className="eyebrow">
                          {doc.sample ? "SYNTHETIC SAMPLE" : "YOUR DOCUMENT"}
                        </span>
                        <h2>{doc.label}</h2>
                      </div>
                      {doc.sourceUrl && (
                        <a
                          className="button secondary"
                          href={doc.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Open source PDF ↗
                        </a>
                      )}
                    </div>
                    <p>
                      {doc.document_type === "benefit_illustration"
                        ? "Benefit illustration: premiums and benefits shown at preparation time. Issuance, eligibility and current quote validity are not confirmed."
                        : "Confirm whether this is an issued policy, renewal or offer using the original document. The reader does not establish policy status."}
                    </p>
                    {!doc.sample && (
                      <label className="onboard-document-type">
                        <span>Document type · your review</span>
                        <select
                          aria-label={`Document type for ${doc.label}`}
                          value={doc.document_type}
                          onChange={(e) =>
                            classifyDocument(doc.id, e.target.value)
                          }
                        >
                          <option value="unclassified">Not confirmed</option>
                          <option value="existing_policy">
                            Existing issued policy
                          </option>
                          <option value="benefit_illustration">
                            Benefit illustration
                          </option>
                          <option value="quote">Dated insurer quote</option>
                          <option value="renewal_offer">Renewal offer</option>
                        </select>
                      </label>
                    )}
                    <div className="onboard-field-grid">
                      {factKeys(kind).map((key) => (
                        <label key={key}>
                          <span>{labels[key]}</span>
                          {numberKeys.includes(key) ? (
                            <input
                              type="number"
                              aria-label={labels[key]}
                              aria-describedby={`${doc.id}-${key}-source`}
                              min="0"
                              step={key.includes("years") ? "1" : "0.01"}
                              value={doc.fields[key]?.value ?? ""}
                              onChange={(e) =>
                                edit(doc.id, key, e.target.value)
                              }
                              placeholder="Unknown"
                            />
                          ) : (
                            <input
                              aria-label={labels[key]}
                              aria-describedby={`${doc.id}-${key}-source`}
                              value={doc.fields[key]?.value ?? ""}
                              onChange={(e) =>
                                edit(doc.id, key, e.target.value)
                              }
                              maxLength={300}
                              placeholder="Unknown — add from source"
                            />
                          )}
                          <small id={`${doc.id}-${key}-source`}>
                            {doc.sample
                              ? "Synthetic example"
                              : doc.fields[key]?.page
                                ? `Extracted · PDF page ${doc.fields[key].page} · check source`
                                : doc.fields[key]?.value
                                  ? "Your entry · verify against source"
                                  : "No extracted evidence"}
                          </small>
                        </label>
                      ))}
                    </div>
                  </section>
                ))}
                <section className="onboard-card onboard-review-confirm">
                  <label className="onboard-checkbox">
                    <input
                      type="checkbox"
                      checked={reviewAck}
                      onChange={(e) => setReviewAck(e.target.checked)}
                    />
                    I checked these facts against the documents. Blank fields
                    remain unknown.
                  </label>
                  <button
                    className="button primary"
                    onClick={confirm}
                    disabled={!active.length || !reviewAck}
                  >
                    Confirm facts & compare →
                  </button>
                </section>
              </>
            )}
            {step === 3 && reviewed && (
              <div hidden={showOptions}>
                <ReviewedComparison
                  key={kind}
                  kind={kind}
                  docs={active}
                  onChoose={(id) => {
                    setChosen(id);
                    setSavedDecision(false);
                    setDecisionAck(false);
                  }}
                />
              </div>
            )}
            {!showOptions && step === 3 && (
              <>
                <div className="policy-explore-invite">
                  <p>
                    Need an alternative? Explore official {kind} product
                    references, then request a quote on the same basis.
                  </p>
                  <button
                    className="button secondary"
                    onClick={() => setShowOptions(true)}
                  >
                    Explore insurer options →
                  </button>
                </div>
                <div className="onboard-comparison-heading">
                  <h2>
                    {kind === "life"
                      ? "Term cover, on the same basis."
                      : "Benefits and continuity, together."}
                  </h2>
                  <button
                    className="button secondary"
                    onClick={() => setStep(1)}
                  >
                    + Add another document
                  </button>
                </div>
                {active.length === 1 && (
                  <div className="onboard-notice">
                    You have one reviewed document. Add another {kind} quote or
                    illustration for a side-by-side comparison. We won’t invent
                    alternative premiums.
                  </div>
                )}
                <div className="onboard-compare-grid">
                  {active.map((doc) => (
                    <section
                      className={`onboard-card onboard-option ${chosen === doc.id ? "chosen" : ""}`}
                      key={doc.id}
                    >
                      <span className="onboard-chip">
                        {doc.sample
                          ? "Synthetic example"
                          : "User-reviewed document"}
                      </span>
                      <h2>{doc.fields.product?.value || doc.label}</h2>
                      <p>{doc.fields.provider?.value}</p>
                      <div className="onboard-price">
                        <strong>
                          {money(doc.fields.premium_first?.value)}
                        </strong>
                        <span>
                          first year ·{" "}
                          {doc.fields.frequency?.value || "frequency unknown"}
                        </span>
                      </div>
                      <div className="onboard-second-price">
                        Year two:{" "}
                        <strong>
                          {money(doc.fields.premium_later?.value)}
                        </strong>{" "}
                        · same stated frequency
                      </div>
                      <p className="onboard-small">
                        Document date:{" "}
                        {doc.fields.illustrated_on?.value || "Unknown"}
                        <br />
                        Quote valid until:{" "}
                        {doc.fields.quote_valid_until?.value || "Not verified"}
                      </p>
                      <dl>
                        <div>
                          <dt>
                            {kind === "life" ? "Death cover" : "Insured amount"}
                          </dt>
                          <dd>{money(doc.fields.cover?.value)}</dd>
                        </div>
                        {[
                          "variant",
                          "exclusions",
                          ...(kind === "life"
                            ? ["term_years", "pay_years", "riders"]
                            : ["room", "copay", "waiting", "network"]),
                        ].map((key) => (
                          <div key={key}>
                            <dt>{labels[key].replace(/ \(.*\)/, "")}</dt>
                            <dd>
                              {doc.fields[key]?.value ||
                                "Unknown · evidence needed"}
                              {key.includes("years") && doc.fields[key]?.value
                                ? " years"
                                : ""}
                            </dd>
                          </div>
                        ))}
                      </dl>
                      <p className="onboard-small">
                        {doc.sample
                          ? "Fictional terms for demonstration."
                          : "Source: your reviewed PDF. No fresh insurer offer, underwriting or issued-policy status is verified."}
                      </p>
                      <button
                        className={`button ${chosen === doc.id ? "primary" : "secondary"}`}
                        onClick={() => {
                          setChosen(doc.id);
                          setSavedDecision(false);
                          setDecisionAck(false);
                        }}
                      >
                        {chosen === doc.id
                          ? "Selected for follow-up ✓"
                          : "Keep for follow-up"}
                      </button>
                    </section>
                  ))}
                  {active.length === 1 && (
                    <section className="onboard-card onboard-empty-option">
                      <span>＋</span>
                      <h3>Bring a comparable alternative.</h3>
                      <p>
                        {kind === "life"
                          ? "Same cover, term, premium-paying term, payment frequency and comparable riders."
                          : "Same members and cover. Check room eligibility, copay, waiting periods and required hospitals."}
                      </p>
                      <button
                        className="button secondary"
                        onClick={() => setStep(1)}
                      >
                        Add alternative document
                      </button>
                    </section>
                  )}
                </div>
                <div className="onboard-notice">
                  Different frequencies, terms or riders make headline premiums
                  incomparable. This screen organises evidence; it does not rank
                  products or calculate a protection need.
                </div>
                <div className="onboard-actions">
                  <button
                    className="button secondary"
                    onClick={() => setStep(2)}
                  >
                    ← Correct facts
                  </button>
                  <button
                    className="button primary"
                    onClick={() => setStep(4)}
                    disabled={!chosen}
                  >
                    Continue with selected option →
                  </button>
                </div>
              </>
            )}
            {!showOptions && step === 4 && (
              <div className="onboard-next-grid">
                <section className="onboard-card">
                  <span className="eyebrow">YOUR FOLLOW-UP OPTION</span>
                  <h2>
                    {selected?.fields.product?.value ||
                      "Choose an option first."}
                  </h2>
                  <p>
                    {selected?.fields.provider?.value} · {kind} insurance
                  </p>
                  <div className="onboard-final-summary">
                    <span>
                      Cover
                      <strong>{money(selected?.fields.cover?.value)}</strong>
                    </span>
                    <span>
                      First year
                      <strong>
                        {money(selected?.fields.premium_first?.value)}
                      </strong>
                    </span>
                    <span>
                      Year two
                      <strong>
                        {money(selected?.fields.premium_later?.value)}
                      </strong>
                    </span>
                  </div>
                  <h3>Before this can become a purchase</h3>
                  <ul className="onboard-checklist">
                    <li>A fresh personalised quote with a validity date.</li>
                    <li>
                      {kind === "life"
                        ? "Underwriting outcome, exclusions and complete rider conditions."
                        : "Policy-specific continuity, waiting periods and hospital evidence."}
                    </li>
                    <li>
                      Verified policyholder identity and explicit approval of
                      exact final terms.
                    </li>
                    <li>
                      A final contract check, then a separately authorised
                      payment.
                    </li>
                  </ul>
                  <label className="onboard-checkbox">
                    <input
                      type="checkbox"
                      checked={decisionAck}
                      onChange={(e) => setDecisionAck(e.target.checked)}
                    />
                    I’m saving a follow-up preference. This does not approve a
                    payment.
                  </label>
                  <button
                    className="button primary"
                    disabled={!selected || !decisionAck}
                    onClick={() => setSavedDecision(true)}
                  >
                    {savedDecision
                      ? "Preference saved for this session ✓"
                      : "Save follow-up preference"}
                  </button>
                  {savedDecision && (
                    <p role="status" className="onboard-success">
                      Your choice is recorded in this session. Checkout stays
                      blocked until the missing evidence and final approval are
                      complete.
                    </p>
                  )}
                </section>
                <aside>
                  <section className="onboard-card onboard-soft">
                    <span className="eyebrow">PAYMENT STATUS</span>
                    <h3>Waiting for verified final terms.</h3>
                    <p>
                      An illustration is not a final contract. Your uploaded
                      policy comparison cannot start a payment here.
                    </p>
                    <button className="button secondary" disabled>
                      Checkout unavailable
                    </button>
                    <div className="onboard-rule" />
                    <h3>See how the safeguard works.</h3>
                    <p>
                      {hostedDemo
                        ? "The sample health case lets you rehearse consent and see why a changed contract stops the journey."
                        : "A separate synthetic fixture lets you practice consent, a changed-contract stop, and Pine UAT checkout."}
                    </p>
                    <Link
                      className="onboard-text-button"
                      href={hostedDemo ? "/demo" : "/sandbox-checkout"}
                    >
                      {hostedDemo
                        ? "Explore the consent demo →"
                        : "Open sandbox practice →"}
                    </Link>
                  </section>
                  <section className="onboard-card">
                    <h3>Keep your reviewed facts.</h3>
                    <p>
                      Download the facts and their source-page references. The
                      original PDF is excluded.
                    </p>
                    <button
                      className="button secondary"
                      onClick={exportReview}
                      disabled={!active.length}
                    >
                      Download review
                    </button>
                  </section>
                </aside>
              </div>
            )}
          </section>
        </div>
      </div>
    </FamilyShell>
  );
}
