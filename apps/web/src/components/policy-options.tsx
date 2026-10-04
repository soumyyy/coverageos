"use client";

import { useState } from "react";
import { ProviderDirectory } from "./provider-directory";
import {
  evidenceLabels,
  policyOptions,
  PolicyOption,
} from "../lib/policy-options";

const quoteNeeds = {
  life: [
    "Same death cover, policy term, premium-paying term and payment frequency.",
    "Exact variant, riders, first-year and later-year total premiums, and quote expiry.",
    "Age, tobacco use and underwriting assumptions confirmed by the insurer.",
    "Matching UIN, illustration and final contract before approval.",
  ],
  health: [
    "Same household members, ages, location and base sum insured.",
    "Exact variant, room eligibility, copay, deductible and optional covers.",
    "PED disclosures, waiting-period continuity and portability acceptance in writing.",
    "Required hospitals checked against the selected network; dated premium and expiry.",
  ],
};
function factLink(option: PolicyOption, source: number, pages: number[]) {
  return `${option.sources[source].url}${pages.length ? `#page=${pages[0]}` : ""}`;
}

export function PolicyOptions({
  kind,
  shortlisted,
  onShortlist,
  onBack,
}: {
  kind: "life" | "health";
  shortlisted: string[];
  onShortlist: (ids: string[]) => void;
  onBack: () => void;
}) {
  const [filter, setFilter] = useState("all");
  const options = policyOptions.filter((option) => option.kind === kind);
  const selected = options.filter((option) => shortlisted.includes(option.id));
  const visible = options.filter(
    (option) =>
      filter === "all" ||
      (filter === "wording"
        ? option.evidence_status === "wording_captured"
        : option.evidence_status !== "wording_captured"),
  );
  const rows = [
    ...new Set(
      selected.flatMap((option) => option.facts.map((fact) => fact.label)),
    ),
  ];
  function toggle(id: string) {
    if (shortlisted.includes(id))
      onShortlist(shortlisted.filter((value) => value !== id));
    else if (selected.length < 3) onShortlist([...shortlisted, id]);
  }
  function download() {
    const plan = {
      purpose:
        "Request comparable insurer quotes for shortlisted reference products",
      comparison_type: kind,
      payment_authorized: false,
      quote_obtained: false,
      required_evidence: quoteNeeds[kind],
      reference_options: selected,
    };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(plan, null, 2)], { type: "application/json" }),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `coverage-${kind}-quote-checklist.json`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <div className="policy-library">
      <section className="onboard-notice">
        Ten mainstream products across life and health, checked on 4 October
        2026. This is a starter shortlist, not a popularity ranking or the
        entire Indian market. Public documents describe products; your price,
        eligibility and availability need a fresh insurer quote.
      </section>
      <ProviderDirectory kind={kind} />
      <div className="policy-library-toolbar">
        <p>
          <strong>
            {options.length} {kind} options
          </strong>{" "}
          · {selected.length}/3 shortlisted in this category
        </p>
        <label>
          Evidence
          <select
            aria-label="Filter product evidence"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="all">All sources</option>
            <option value="wording">Captured policy wording</option>
            <option value="pending">Contract check remaining</option>
          </select>
        </label>
        <button className="button secondary" onClick={onBack}>
          Back to my documents →
        </button>
      </div>
      {selected.length > 0 && (
        <section
          className="onboard-card policy-shortlist"
          aria-label={`${kind} reference shortlist`}
        >
          <div className="onboard-card-heading">
            <div>
              <span className="eyebrow">
                REFERENCE SHORTLIST · QUOTES STILL NEEDED
              </span>
              <h2>Compare the product terms.</h2>
            </div>
            <button className="button secondary" onClick={download}>
              Download quote checklist
            </button>
          </div>
          <div
            className="policy-table-scroll"
            tabIndex={0}
            role="region"
            aria-label="Scroll shortlisted product comparison"
          >
            <table>
              <caption>
                {kind === "life" ? "Life" : "Health"} references · no
                personalised premiums obtained
              </caption>
              <thead>
                <tr>
                  <th scope="col">Check</th>
                  {selected.map((option) => (
                    <th scope="col" key={option.id}>
                      {option.provider}
                      <br />
                      <strong>{option.product}</strong>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">Document version</th>
                  {selected.map((option) => (
                    <td key={option.id}>
                      {option.uin}
                      <small>{evidenceLabels[option.evidence_status]}</small>
                    </td>
                  ))}
                </tr>
                {rows.map((label) => (
                  <tr key={label}>
                    <th scope="row">{label}</th>
                    {selected.map((option) => {
                      const fact = option.facts.find(
                        (item) => item.label === label,
                      );
                      return (
                        <td key={option.id}>
                          {fact ? (
                            <>
                              <span>{fact.value}</span>
                              <a
                                href={factLink(option, fact.source, fact.pages)}
                                target="_blank"
                                rel="noreferrer"
                              >
                                {fact.pages.length
                                  ? `PDF p. ${fact.pages.join(", ")}`
                                  : "Official source"}{" "}
                                ↗
                              </a>
                            </>
                          ) : (
                            "Unknown · matching evidence needed"
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
                <tr>
                  <th scope="row">Your premium</th>
                  {selected.map((option) => (
                    <td key={option.id}>
                      Not obtained · request a comparable quote
                    </td>
                  ))}
                </tr>
                <tr>
                  <th scope="row">Variant & availability</th>
                  {selected.map((option) => (
                    <td key={option.id}>
                      {option.scope}
                      <small>New-business availability not verified.</small>
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
          <p className="onboard-small">
            Shortlisting references doesn’t add a quote to your documents or
            approve a purchase. Bring the insurer’s dated offer back into Add
            documents.
          </p>
        </section>
      )}
      <div className="policy-options-grid">
        {visible.map((option) => {
          const kept = shortlisted.includes(option.id);
          return (
            <article
              className={`onboard-card policy-reference ${kept ? "kept" : ""}`}
              key={option.id}
            >
              <span
                className={`onboard-chip ${option.evidence_status !== "wording_captured" ? "policy-evidence-gap" : ""}`}
              >
                {evidenceLabels[option.evidence_status]}
              </span>
              <p className="policy-provider">{option.provider}</p>
              <h2>{option.product}</h2>
              <p className="policy-uin">UIN {option.uin}</p>
              <p className="policy-scope">{option.scope}</p>
              {option.notes.map((note) => (
                <p className="policy-source-note" key={note}>
                  {note}
                </p>
              ))}
              <dl>
                {option.facts.map((fact) => (
                  <div key={fact.label}>
                    <dt>{fact.label}</dt>
                    <dd>
                      {fact.value}
                      <a
                        href={factLink(option, fact.source, fact.pages)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {fact.pages.length
                          ? `PDF p. ${fact.pages.join(", ")}`
                          : "Official source"}{" "}
                        ↗
                      </a>
                    </dd>
                  </div>
                ))}
              </dl>
              <details>
                <summary>Sources & document checks</summary>
                <ul>
                  {option.sources.map((source) => (
                    <li key={source.url}>
                      <a href={source.url} target="_blank" rel="noreferrer">
                        {source.label} ↗
                      </a>
                      <small>
                        {source.uin_verified_in_capture
                          ? "UIN verified inside captured PDF"
                          : "Matching captured UIN not verified"}
                        {source.pages ? ` · ${source.pages} pages` : ""}
                      </small>
                      {source.sha256 && (
                        <code title={source.sha256}>
                          SHA-256 {source.sha256.slice(0, 16)}…
                        </code>
                      )}
                    </li>
                  ))}
                </ul>
                <p className="onboard-small">
                  Checked {option.checked_on}. Sources can change. Document
                  capture establishes reference evidence; the insurer must
                  confirm the selected offer.
                </p>
              </details>
              <div className="policy-reference-bottom">
                <p>
                  <strong>Your premium: not obtained</strong>
                  <span>A personalised insurer quote is needed.</span>
                </p>
                <button
                  className={`button ${kept ? "primary" : "secondary"}`}
                  disabled={!kept && selected.length >= 3}
                  aria-pressed={kept}
                  aria-label={`${kept ? "Remove" : "Shortlist"} ${option.provider} ${option.product}`}
                  onClick={() => toggle(option.id)}
                >
                  {kept ? "Shortlisted · remove" : "Shortlist for a quote"}
                </button>
                <a
                  className="policy-insurer-link"
                  href={option.product_url}
                  target="_blank"
                  rel="noreferrer"
                >
                  Visit insurer for a quote ↗
                </a>
              </div>
            </article>
          );
        })}
      </div>
      {!visible.length && (
        <p>No products match this evidence filter in this category.</p>
      )}
      <section className="onboard-card policy-quote-needs">
        <span className="eyebrow">NEXT · MAKE THE QUOTES COMPARABLE</span>
        <h2>Ask each insurer for the same basis.</h2>
        <ol>
          {quoteNeeds[kind].map((need) => (
            <li key={need}>{need}</li>
          ))}
        </ol>
        <button className="button primary" onClick={onBack}>
          Return to the document journey →
        </button>
      </section>
    </div>
  );
}
