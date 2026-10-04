"use client";
import { useState } from "react";

type Doc = {
  id: string;
  label: string;
  sample: boolean;
  confirmed: boolean;
  document_type: string;
  fields: Record<string, { value: string }>;
};
type Result = {
  as_of: string;
  preferred_followup_document: string | null;
  explanation: string;
  outcome: string;
  rows: {
    id: string;
    status: string;
    price_comparable: boolean;
    checks: { code: string; status: string; text: string }[];
    basis: { dimension: string; status: string }[];
  }[];
  trace: unknown[];
  limitations: string[];
  payment_authorized: false;
  final_offer_verified: false;
  underwriting_verified: false;
  continuity_computed: false;
};
const checkNames: Record<string, string> = {
  minimum_cover: "Minimum cover",
  premium_first_paise: "First-year premium",
  premium_later_paise: "Later-year premium",
  quote_date: "Document date",
  quote_expiry: "Quote expiry",
  product_version: "Product UIN",
  offer_type: "Document type",
  term_consistency: "Policy / paying term",
  payment_frequency: "Payment frequency",
};
const basisNames: Record<string, string> = {
  cover_paise: "Cover amount",
  frequency: "Payment frequency",
  term_years: "Policy term",
  pay_years: "Paying term",
  riders: "Riders",
  variant: "Variant / benefit option",
  exclusions: "Exclusions / loadings",
  room: "Room eligibility",
  copay: "Copay",
  waiting: "Waiting / continuity",
  network: "Hospital evidence",
};
const paise = (value?: string) => {
  if (!value || !/^\d+(\.\d{1,2})?$/.test(value)) return null;
  const amount = Math.round(Number(value) * 100);
  return Number.isSafeInteger(amount) && amount > 0 && amount <= 10 ** 13
    ? amount
    : null;
};
const years = (value?: string) =>
  value && /^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= 120
    ? Number(value)
    : null;
const isoDate = (value?: string) =>
  value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
const frequencies: Record<string, string> = {
  annual: "annual",
  annually: "annual",
  yearly: "annual",
  "half-yearly": "half_yearly",
  "half yearly": "half_yearly",
  quarterly: "quarterly",
  monthly: "monthly",
  single: "single",
};
async function fingerprint(value?: string) {
  if (
    !value?.trim() ||
    /^(?:unknown|not provided|not verified|unverified|pending|n\/a|tbd)(?:$|\s|[—:;-])/i.test(
      value.trim(),
    )
  )
    return null;
  const data = new TextEncoder().encode(
    value.trim().toLowerCase().replace(/\s+/g, " "),
  );
  return Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", data)),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
}

export function ReviewedComparison({
  kind,
  docs,
  onChoose,
}: {
  kind: "life" | "health";
  docs: Doc[];
  onChoose: (id: string) => void;
}) {
  const [baseline, setBaseline] = useState(docs[0]?.id || "");
  const [minimum, setMinimum] = useState("");
  const [budget, setBudget] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const labelFor = (id: string) =>
    docs.find((doc) => doc.id === id)?.fields.product?.value ||
    docs.find((doc) => doc.id === id)?.label ||
    "Document";
  async function analyse() {
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const documents = await Promise.all(
        docs.slice(0, 5).map(async (doc) => {
          const f = doc.fields;
          const basis: Record<string, string | null> = {};
          for (const key of [
            "variant",
            "exclusions",
            ...(kind === "life"
              ? ["riders"]
              : ["room", "copay", "waiting", "network"]),
          ])
            basis[key] = await fingerprint(f[key]?.value);
          const uin = f.uin?.value?.replace(/\s+/g, "").toUpperCase();
          return {
            id: doc.id,
            reviewed: doc.confirmed,
            sample: doc.sample,
            document_type: [
              "quote",
              "benefit_illustration",
              "existing_policy",
              "renewal_offer",
              "synthetic_example",
            ].includes(doc.document_type)
              ? doc.document_type
              : "unclassified",
            uin:
              uin &&
              /^(?:\d{3}[NBL]\d{3}V\d{2}|[A-Z]{3}HLIP\d{5}V\d{6})$/.test(uin)
                ? uin
                : null,
            cover_paise: paise(f.cover?.value),
            premium_first_paise: paise(f.premium_first?.value),
            premium_later_paise: paise(f.premium_later?.value),
            term_years: years(f.term_years?.value),
            pay_years: years(f.pay_years?.value),
            frequency:
              frequencies[f.frequency?.value?.trim().toLowerCase()] || null,
            illustrated_on: isoDate(f.illustrated_on?.value),
            quote_valid_until: isoDate(f.quote_valid_until?.value),
            basis,
          };
        }),
      );
      const response = await fetch(
        `${process.env.NEXT_PUBLIC_BASE_PATH || ""}/api/comparison`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kind,
            baseline_id: baseline,
            documents,
            preferences: {
              min_cover_paise: paise(minimum),
              max_premium_paise: paise(budget),
            },
          }),
        },
      );
      const body = await response.json();
      if (!response.ok) throw Error(body.error || "Comparison unavailable.");
      setResult(body);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Comparison unavailable.");
    } finally {
      setBusy(false);
    }
  }
  function exportChecks() {
    const url = URL.createObjectURL(
      new Blob(
        [
          JSON.stringify(
            {
              kind,
              purpose: "Reviewed-fact comparison; not insurer approval",
              result,
            },
            null,
            2,
          ),
        ],
        { type: "application/json" },
      ),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `coverage-${kind}-comparison-checks.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <section className="onboard-card reviewed-analysis">
      <span className="eyebrow">CHECK THE COMPARISON BASIS</span>
      <h2>Which offers are actually comparable?</h2>
      <p>
        Enter your requirements. We check both years’ prices and the reviewed
        terms. Health text is compared for exact wording only; continuity
        credits and underwriting still require insurer evidence.
      </p>
      <div className="onboard-field-grid">
        <label>
          <span>Baseline document</span>
          <select
            disabled={busy}
            aria-label="Baseline document"
            value={baseline}
            onChange={(e) => {
              setBaseline(e.target.value);
              setResult(null);
            }}
          >
            {docs.slice(0, 5).map((doc) => (
              <option key={doc.id} value={doc.id}>
                {labelFor(doc.id)}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Minimum base cover (₹)</span>
          <input
            disabled={busy}
            aria-label="Minimum base cover (₹)"
            type="number"
            min="1"
            step="0.01"
            placeholder="Enter your requirement"
            value={minimum}
            onChange={(e) => {
              setMinimum(e.target.value);
              setResult(null);
            }}
          />
        </label>
        <label>
          <span>Maximum premium per payment (₹)</span>
          <input
            disabled={busy}
            aria-label="Maximum premium per payment (₹)"
            type="number"
            min="1"
            step="0.01"
            placeholder="Same frequency as baseline"
            value={budget}
            onChange={(e) => {
              setBudget(e.target.value);
              setResult(null);
            }}
          />
          <small>
            Applies separately to first and later years; no monthly-to-annual
            estimate is made.
          </small>
        </label>
      </div>
      {docs.length > 5 && (
        <p className="onboard-notice">
          The check supports five documents. Remove extras to compare all your
          offers.
        </p>
      )}
      <button
        className="button secondary"
        onClick={analyse}
        disabled={
          busy || docs.length > 5 || !docs.every((doc) => doc.confirmed)
        }
      >
        {busy ? "Checking reviewed facts…" : "Check comparable offers"}
      </button>
      {error && (
        <p role="alert" className="onboard-error">
          {error}
        </p>
      )}
      {result && (
        <div aria-live="polite" className="reviewed-analysis-result">
          <h3>
            {result.preferred_followup_document
              ? `Follow up: ${labelFor(result.preferred_followup_document)}`
              : "More evidence or a human choice is needed."}
          </h3>
          <p>{result.explanation}</p>
          <p className="onboard-small">
            Checked {result.as_of} · source: your reviewed entries
            {docs.some((doc) => doc.sample) ? " and synthetic examples" : ""}.
            Final offer and underwriting not verified. No payment is authorised.
          </p>
          {result.rows.map((row) => (
            <details key={row.id}>
              <summary>
                {labelFor(row.id)} · {row.status.replaceAll("_", " ")}
              </summary>
              <ul>
                {row.checks.map((check) => (
                  <li key={check.code}>
                    <strong>{checkNames[check.code]}</strong>
                    <span className={`analysis-${check.status}`}>
                      {check.status === "unknown"
                        ? "Needs evidence"
                        : check.status === "pass"
                          ? "Entry passes check"
                          : "Review required"}
                    </span>
                    <small>{check.text}</small>
                  </li>
                ))}
              </ul>
              <p className="onboard-small">
                Baseline terms:{" "}
                {row.basis
                  .map(
                    (item) =>
                      `${basisNames[item.dimension]}: ${item.status === "unknown" ? "unknown" : item.status}`,
                  )
                  .join(" · ")}
              </p>
            </details>
          ))}
          <div className="onboard-actions">
            <button className="button secondary" onClick={exportChecks}>
              Download comparison checks
            </button>
            {result.preferred_followup_document && (
              <button
                className="button secondary"
                onClick={() => onChoose(result.preferred_followup_document!)}
              >
                Keep suggested offer for follow-up
              </button>
            )}
          </div>
          <p className="onboard-small">
            No insurer calls or original text are sent by this check. Benefit
            text is fingerprinted in your browser; inputs are processed
            transiently.
          </p>
        </div>
      )}
    </section>
  );
}
