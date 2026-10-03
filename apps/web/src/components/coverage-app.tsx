"use client";

import Link from "next/link";
import { useEffect, useReducer, useRef, useState } from "react";
import {
  consentReducer,
  formatINR,
  quotes,
  snapshot,
  type ConsentState,
} from "@/lib/demo";

type IconName =
  | "shield"
  | "grid"
  | "compare"
  | "check"
  | "file"
  | "arrow"
  | "lock"
  | "clock"
  | "close"
  | "download"
  | "external"
  | "people";
function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  const paths: Record<IconName, React.ReactNode> = {
    shield: (
      <>
        <path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6l8-3Z" />
        <path d="m8 12 3 3 5-6" />
      </>
    ),
    grid: (
      <>
        <rect x="3" y="3" width="7" height="7" rx="1" />
        <rect x="14" y="3" width="7" height="7" rx="1" />
        <rect x="3" y="14" width="7" height="7" rx="1" />
        <rect x="14" y="14" width="7" height="7" rx="1" />
      </>
    ),
    compare: (
      <>
        <path d="M8 3v18M16 3v18M4 7h8M12 17h8" />
        <circle cx="8" cy="7" r="2" />
        <circle cx="16" cy="17" r="2" />
      </>
    ),
    check: <path d="m5 12 4 4L19 6" />,
    file: (
      <>
        <path d="M14 3H5v18h14V8l-5-5Z" />
        <path d="M14 3v5h5M8 12h8M8 16h6" />
      </>
    ),
    arrow: <path d="M4 12h16m-6-6 6 6-6 6" />,
    lock: (
      <>
        <rect x="5" y="10" width="14" height="11" rx="2" />
        <path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3" />
      </>
    ),
    clock: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </>
    ),
    close: <path d="m6 6 12 12M18 6 6 18" />,
    download: (
      <>
        <path d="M12 3v12m-4-4 4 4 4-4M4 16v5h16v-5" />
      </>
    ),
    external: (
      <>
        <path d="M14 3h7v7m0-7-11 11M10 3H3v18h18v-7" />
      </>
    ),
    people: (
      <>
        <circle cx="9" cy="8" r="3" />
        <path d="M3 21v-3a6 6 0 0 1 12 0v3M16 5a3 3 0 0 1 0 6M18 15a5 5 0 0 1 3 4v2" />
      </>
    ),
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}

function download(name: string, content: string, type = "application/json") {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

type Section = "overview" | "compare" | "consent" | "evidence";
const sections: {
  id: Section;
  label: string;
  icon: IconName;
  number: string;
}[] = [
  { id: "overview", label: "Case overview", icon: "grid", number: "01" },
  { id: "compare", label: "Policy comparison", icon: "compare", number: "02" },
  { id: "consent", label: "Consent & payment", icon: "shield", number: "03" },
  { id: "evidence", label: "Evidence & activity", icon: "file", number: "04" },
];

export function CoverageApp({ view }: { view: "dashboard" | "policyholder" }) {
  const [section, setSection] = useState<Section>("overview");
  const [evidence, setEvidence] = useState<number | null>(null);
  const [consent, dispatch] = useReducer(consentReducer, "idle");
  const [acks, setAcks] = useState([false, false, false]);
  const [detail, setDetail] = useState<string>("migrate");
  const isPersonal = view === "policyholder";
  const openSource = (id: number) => setEvidence(id);
  const exportCase = () =>
    download(
      "coverage-demo-case.json",
      JSON.stringify(
        {
          ...snapshot.handoff,
          ui_rehearsal_state: consent,
          ui_rehearsal_acknowledgements: acks,
          ui_mode: "synthetic_local_rehearsal",
          payment_state: "not_started",
          checkout_ready: false,
          final_terms_verified: false,
          note: "UI interactions are local rehearsal only. The recorded portal handoff is historical evidence, not a payment grant.",
        },
        null,
        2,
      ),
    );
  function reset() {
    dispatch("reset");
    setAcks([false, false, false]);
  }

  return (
    <div className={`app-shell ${isPersonal ? "personal-shell" : ""}`}>
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      {!isPersonal && (
        <aside className="sidebar">
          <Link className="brand" href="/" aria-label="Coverage home">
            <span className="brand-mark">
              <Icon name="shield" size={25} />
            </span>
            coverage<span className="brand-dot">.</span>
          </Link>
          <div className="workspace-label">POLICYHOLDER WORKSPACE</div>
          <div className="case-switch">
            <span className="avatar">KS</span>
            <div>
              <strong>Sharma household</strong>
              <span>Mumbai · Case 004821</span>
            </div>
          </div>
          <nav aria-label="Case navigation">
            {sections.map((item) => (
              <button
                key={item.id}
                className={`nav-item ${section === item.id ? "active" : ""}`}
                aria-current={section === item.id ? "page" : undefined}
                onClick={() => setSection(item.id)}
              >
                <Icon name={item.icon} />
                {item.label}
                <span aria-hidden="true">{item.number}</span>
              </button>
            ))}
          </nav>
          <div className="sidebar-note">
            <span className="tiny-label">OUR PRINCIPLE</span>
            <p>
              Your continuity is earned.
              <br />
              Your decision stays yours.
            </p>
            <div className="sidebar-note-line" />
          </div>
          <div className="sidebar-footer">
            <span className="status-dot" /> Synthetic demo workspace
            <span>Snapshot · 03 Oct 2026</span>
          </div>
        </aside>
      )}
      <div className="workspace">
        <header className="topbar">
          {isPersonal ? (
            <Link className="brand personal-brand" href="/">
              <Icon name="shield" size={25} />
              coverage<span className="brand-dot">.</span>
            </Link>
          ) : (
            <div className="breadcrumbs">
              Workspace <span>/</span> Sharma household
            </div>
          )}
          <div className="topbar-actions">
            <span className="demo-badge">SYNTHETIC DEMO</span>
            <Link
              className="view-link"
              href={isPersonal ? "/demo" : "/demo/policyholder"}
            >
              {isPersonal ? "Dashboard" : "Policyholder view"}
              <Icon name="external" size={14} />
            </Link>
            <span className="user-avatar">AS</span>
          </div>
        </header>
        {isPersonal && (
          <nav className="personal-nav" aria-label="Policyholder navigation">
            {sections.slice(0, 3).map((item) => (
              <button
                key={item.id}
                className={section === item.id ? "selected" : ""}
                onClick={() => setSection(item.id)}
                aria-current={section === item.id ? "page" : undefined}
              >
                {item.id === "overview"
                  ? "Your cover"
                  : item.id === "compare"
                    ? "Your options"
                    : "Your decision"}
              </button>
            ))}
          </nav>
        )}
        <main id="main-content" className="main-content">
          <div className="page-heading">
            <div>
              <div className="eyebrow">
                {isPersonal ? "FOR KAMLA & SURESH" : "RENEWAL REVIEW / 2026–27"}
              </div>
              <h1>
                {section === "overview"
                  ? isPersonal
                    ? "Your cover. Your call."
                    : "A clearer path to better cover."
                  : section === "compare"
                    ? "Four options. One informed decision."
                    : section === "consent"
                      ? "Nothing moves without your say."
                      : "Every decision leaves a trail."}
              </h1>
              <p>
                {section === "overview"
                  ? "Protect what you’ve earned. Understand what changes before you renew."
                  : section === "compare"
                    ? "Compare the trade-offs against the Sharma household’s own preferences."
                    : section === "consent"
                      ? "Understand the exact terms, then rehearse a clear, two-step confirmation."
                      : "Review the source snapshots and the outcomes observed on the agent platform."}
              </p>
            </div>
            <button
              className="button secondary export-button"
              onClick={exportCase}
            >
              <Icon name="download" size={16} />
              Export case
            </button>
          </div>
          <div className="snapshot-strip">
            <span>
              <Icon name="file" size={14} /> Embedded KB snapshot · 03 Oct 2026
            </span>
            <span>
              Illustrative policies and people. No live quote or transaction.
            </span>
          </div>

          {section === "overview" && (
            <>
              <div className="overview-grid">
                <div className="overview-main">
                  <section className="recommendation-card">
                    <div className="recommendation-top">
                      <span className="pill green">
                        <span className="status-dot" /> PROVISIONAL
                        RECOMMENDATION
                      </span>
                      <button
                        className="source-link light"
                        onClick={() => openSource(1)}
                      >
                        KB 02 <Icon name="external" size={12} />
                      </button>
                    </div>
                    <h2>
                      More room to recover.
                      <br />
                      More cover for your family.
                    </h2>
                    <p className="recommendation-description">
                      Migrate with your current insurer to{" "}
                      <strong>Suraksha Family Plus</strong>. Keep served waiting
                      periods on your existing base cover.
                    </p>
                    <div className="recommended-metrics">
                      <div>
                        <span>ANNUAL PREMIUM</span>
                        <strong>
                          {formatINR(snapshot.handoff.amount_paise)}
                          <small> / year</small>
                        </strong>
                        <em>₹800 within your budget</em>
                      </div>
                      <div>
                        <span>BASE COVER</span>
                        <strong>₹10 lakh</strong>
                        <em>Up from ₹5 lakh</em>
                      </div>
                      <div>
                        <span>ROOM RENT</span>
                        <strong>No cap</strong>
                        <em>No proportionate deduction</em>
                      </div>
                    </div>
                    <div className="recommendation-bottom">
                      <span>
                        <Icon name="check" size={16} /> Kokilaben Hospital in
                        network
                      </span>
                      <button
                        className="button cream"
                        onClick={() => setSection("compare")}
                      >
                        Compare all options
                        <Icon name="arrow" size={17} />
                      </button>
                    </div>
                  </section>
                  <div className="summary-cards">
                    <section className="panel current-cover">
                      <div className="panel-title">
                        <h3>Your cover today</h3>
                        <button
                          className="source-link"
                          onClick={() => openSource(0)}
                        >
                          KB 01
                          <Icon name="external" size={12} />
                        </button>
                      </div>
                      <span className="muted">
                        Suraksha Family Floater · ending 4821
                      </span>
                      <div className="cover-amount">
                        ₹5 lakh <span>+ ₹3 lakh bonus</span>
                      </div>
                      <div className="stat-line">
                        <span>Renewal quote</span>
                        <strong>₹38,900 / year</strong>
                      </div>
                      <div className="stat-line">
                        <span>Room-rent limit</span>
                        <strong>₹5,000 / day</strong>
                      </div>
                      <div className="issue-note">
                        <span className="issue-dot" /> Base cover and room cap
                        miss your preferences.
                      </div>
                    </section>
                    <section className="panel continuity-card">
                      <div className="panel-title">
                        <h3>Continuity, protected</h3>
                        <button
                          className="source-link"
                          onClick={() => openSource(0)}
                        >
                          KB 01
                          <Icon name="external" size={12} />
                        </button>
                      </div>
                      <div className="continuity-amount">
                        82<span>months served</span>
                      </div>
                      <div className="continuity-track">
                        <span>Nov 2019</span>
                        <div />
                        <span>Snapshot</span>
                      </div>
                      <p>
                        <Icon name="check" size={15} /> Existing base waits
                        completed
                      </p>
                      <p>
                        <Icon name="check" size={15} /> Moratorium completed in
                        the demo record
                      </p>
                      <div className="footnote">
                        Migration: new waits on the extra ₹5 lakh. Bonus
                        transfer still needs clarification.
                      </div>
                    </section>
                  </div>
                  <section className="panel constraints">
                    <div className="panel-title">
                      <h3>What matters to your household</h3>
                      <button
                        className="source-link"
                        onClick={() => openSource(0)}
                      >
                        View source
                        <Icon name="external" size={12} />
                      </button>
                    </div>
                    <div className="constraint-grid">
                      <div>
                        <span>ANNUAL BUDGET</span>
                        <strong>Up to ₹45,000</strong>
                      </div>
                      <div>
                        <span>MINIMUM COVER</span>
                        <strong>₹10 lakh</strong>
                      </div>
                      <div>
                        <span>ROOM PREFERENCE</span>
                        <strong>No rent cap</strong>
                      </div>
                      <div>
                        <span>CASHLESS HOSPITAL</span>
                        <strong>Kokilaben, Andheri</strong>
                      </div>
                    </div>
                    <div className="constraints-footer">
                      Switch insurers only for at least 15% savings against the
                      ₹38,900 renewal quote.
                    </div>
                  </section>
                </div>
                <aside className="case-rail">
                  <Household openSource={openSource} />
                  <section className="panel next-step">
                    <div className="eyebrow">BEFORE YOU PROCEED</div>
                    <h3>Two questions stay open.</h3>
                    <p>
                      Will the ₹3 lakh bonus transfer? Will enhanced-cover
                      underwriting change the final premium?
                    </p>
                    <span className="pill amber">Final terms not verified</span>
                    <button
                      className="text-button"
                      onClick={() => setSection("consent")}
                    >
                      Review the consent gate
                      <Icon name="arrow" size={16} />
                    </button>
                    <Link className="text-button" href="/sandbox-checkout">
                      Practice the earlier Pine checkout ↗
                    </Link>
                  </section>
                  <Journey consent={consent} />
                </aside>
              </div>
            </>
          )}

          {section === "compare" && (
            <>
              <div className="comparison-heading">
                <span className="pill green">4 snapshot quotes compared</span>
                <span>₹45,000 budget · ₹10 lakh minimum · no room cap</span>
                <button className="source-link" onClick={() => openSource(1)}>
                  Quote evidence
                  <Icon name="external" size={12} />
                </button>
              </div>
              <div className="quote-grid">
                {quotes.map((quote) => (
                  <section
                    key={quote.id}
                    className={`quote-card ${quote.id === "migrate" ? "recommended" : ""} ${detail === quote.id ? "chosen-detail" : ""}`}
                  >
                    <div className="quote-label">
                      {quote.label}
                      {quote.id === "migrate" && (
                        <Icon name="check" size={14} />
                      )}
                    </div>
                    <div className="quote-body">
                      <span className="eyebrow">
                        {quote.route} · {quote.insurer}
                      </span>
                      <h2>{quote.name}</h2>
                      <div className="quote-price">
                        {formatINR(quote.premium)}
                        <span>/ year</span>
                      </div>
                      <dl>
                        <div>
                          <dt>Base cover</dt>
                          <dd>{formatINR(quote.cover)}</dd>
                        </div>
                        <div>
                          <dt>Room rent</dt>
                          <dd>{quote.room}</dd>
                        </div>
                        <div>
                          <dt>Co-pay</dt>
                          <dd>{quote.copay}</dd>
                        </div>
                        <div>
                          <dt>Kokilaben</dt>
                          <dd
                            className={
                              quote.hospital ? "good-text" : "warning-text"
                            }
                          >
                            {quote.hospital ? "In network" : "Not listed"}
                          </dd>
                        </div>
                      </dl>
                      <div
                        className={`quote-verdict ${quote.id === "migrate" ? "positive" : ""}`}
                      >
                        {quote.status}
                      </div>
                      <button
                        className="button secondary full-width"
                        aria-pressed={detail === quote.id}
                        onClick={() => setDetail(quote.id)}
                      >
                        View trade-offs
                        <Icon name="arrow" size={16} />
                      </button>
                    </div>
                  </section>
                ))}
              </div>
              {quotes
                .filter((q) => q.id === detail)
                .map((quote) => (
                  <section className="panel tradeoffs" key={quote.id}>
                    <div className="panel-title">
                      <h3>{quote.name}: the full picture</h3>
                      <button
                        className="source-link"
                        onClick={() => openSource(1)}
                      >
                        KB 02
                        <Icon name="external" size={12} />
                      </button>
                    </div>
                    <div className="tradeoff-grid">
                      <div>
                        <span className="eyebrow">WHY THIS / WHY NOT</span>
                        <ul>
                          {quote.reasons.map((reason) => (
                            <li key={reason}>{reason}</li>
                          ))}
                        </ul>
                      </div>
                      <div>
                        <span className="eyebrow">
                          WHAT CARRIES, WHAT RESTARTS
                        </span>
                        <p>{quote.continuity}</p>
                      </div>
                      <div>
                        <span className="eyebrow">
                          WHAT STILL NEEDS CHECKING
                        </span>
                        <p>{quote.unknown}</p>
                      </div>
                    </div>
                  </section>
                ))}
              <div className="comparison-footer">
                <p>
                  The recommendation is provisional. Final insurer terms take
                  priority over this snapshot.
                </p>
                <button
                  className="button primary"
                  onClick={() => setSection("consent")}
                >
                  Review recommended terms
                  <Icon name="arrow" size={17} />
                </button>
              </div>
            </>
          )}

          {section === "consent" && (
            <div className="consent-grid">
              <div>
                <section className="panel terms-panel">
                  <div className="panel-title">
                    <h3>The proposal, in plain language</h3>
                    <span className="pill neutral">Synthetic rehearsal</span>
                  </div>
                  <div className="terms-heading">
                    <span className="eyebrow">SAME INSURER · NEW PLAN</span>
                    <h2>Suraksha Family Plus</h2>
                    <strong>
                      ₹44,200 <small>per year</small>
                    </strong>
                  </div>
                  <div className="terms-grid">
                    <div>
                      <span>Cover for Kamla & Suresh</span>
                      <strong>₹10,00,000</strong>
                    </div>
                    <div>
                      <span>Room rent / co-pay</span>
                      <strong>No cap / no co-pay</strong>
                    </div>
                    <div>
                      <span>Existing ₹5 lakh</span>
                      <strong>Served waits credited</strong>
                    </div>
                    <div>
                      <span>Extra ₹5 lakh</span>
                      <strong>New waiting periods</strong>
                    </div>
                  </div>
                  <p className="terms-hospital">
                    Kokilaben Hospital remains in the snapshot network.
                  </p>
                  <div className="hash-row">
                    <Icon name="lock" size={14} />
                    <span>Exact quote: q_migrate_suraksha_plus</span>
                    <code title={snapshot.handoff.terms_hash}>
                      2569772c…a699f87
                    </code>
                    <button
                      className="source-link"
                      onClick={() => openSource(1)}
                    >
                      Source
                    </button>
                  </div>
                </section>
                <section className="panel consent-panel">
                  <div className="panel-title">
                    <h3>
                      {isPersonal
                        ? "Make sure it’s understood"
                        : "Policyholder confirmation"}
                    </h3>
                    <button
                      className="source-link"
                      onClick={() => openSource(2)}
                    >
                      Consent rules
                      <Icon name="external" size={12} />
                    </button>
                  </div>
                  <p className="muted">
                    This is a local roleplay. It does not record real voice,
                    verify identity or authorize payment.
                  </p>
                  <div className="acknowledgements">
                    {[
                      "The accrued ₹3 lakh bonus transfer is still unresolved.",
                      "Enhanced cover may be underwritten; the final premium is not verified.",
                      "I am roleplaying Kamla, the policyholder. Anjali cannot approve for her.",
                    ].map((label, i) => (
                      <label key={label}>
                        <input
                          type="checkbox"
                          checked={acks[i]}
                          onChange={(e) =>
                            setAcks(
                              acks.map((value, index) =>
                                index === i ? e.target.checked : value,
                              ),
                            )
                          }
                        />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>
                  <div className="consent-outcome" aria-live="polite">
                    {consent === "idle" && (
                      <>
                        <div className="step-label">STEP 1 OF 2</div>
                        <h4>Would you like to consider this proposal?</h4>
                        <p>
                          A question, a conditional yes, or silence never counts
                          as confirmation.
                        </p>
                      </>
                    )}
                    {consent === "readback" && (
                      <>
                        <div className="step-label">
                          STEP 2 OF 2 · READ-BACK
                        </div>
                        <h4>Let’s check the exact proposal once more.</h4>
                        <p>
                          Forty-four thousand two hundred rupees a year. Ten
                          lakh rupees cover. No room cap or co-pay. Old waits
                          credited on five lakh; new waits on the extra five
                          lakh. Bonus transfer and final underwriting are
                          unresolved.
                        </p>
                        <p>
                          <strong>Is this what you understood?</strong>
                        </p>
                      </>
                    )}
                    {consent === "confirmed" && (
                      <>
                        <span className="pill green">
                          <Icon name="check" size={14} /> Rehearsal confirmed
                        </span>
                        <h4>Understood. Payment is still paused.</h4>
                        <p>
                          This roleplay completes the two-step read-back only.
                          Fresh final terms, identity and separate payment
                          authorization are still required.
                        </p>
                      </>
                    )}
                    {consent === "declined" && (
                      <>
                        <span className="pill neutral">
                          Proposal declined in roleplay
                        </span>
                        <h4>Your decision is respected.</h4>
                        <p>
                          Current renewal at ₹38,900 remains the fallback. Its
                          ₹5 lakh base cover and ₹5,000/day room cap still miss
                          your preferences.
                        </p>
                      </>
                    )}
                    {consent === "changed" && (
                      <>
                        <span className="pill amber">Approval invalidated</span>
                        <h4>The terms changed. Stop and decide again.</h4>
                        <p>
                          Demo variation: premium ₹44,200 → ₹44,500; room rent
                          no cap → ₹3,000/day. Any earlier confirmation cannot
                          authorize these terms. No payment is started.
                        </p>
                      </>
                    )}
                  </div>
                  <div className="consent-actions">
                    {consent === "idle" && (
                      <>
                        <button
                          className="button primary"
                          disabled={!acks.every(Boolean)}
                          onClick={() => dispatch("start")}
                        >
                          Yes, read it back
                          <Icon name="arrow" size={16} />
                        </button>
                        <button
                          className="button secondary"
                          onClick={() => dispatch("decline")}
                        >
                          I don’t want to proceed
                        </button>
                      </>
                    )}
                    {consent === "readback" && (
                      <>
                        <button
                          className="button primary"
                          disabled={!acks.every(Boolean)}
                          onClick={() => dispatch("confirm")}
                        >
                          Yes, I understood these terms
                          <Icon name="check" size={16} />
                        </button>
                        <button
                          className="button secondary"
                          onClick={() => dispatch("decline")}
                        >
                          Stop here
                        </button>
                      </>
                    )}
                    {!["idle", "readback"].includes(consent) && (
                      <button className="button secondary" onClick={reset}>
                        Reset local rehearsal
                      </button>
                    )}
                  </div>
                </section>
              </div>
              <aside>
                <section className="payment-card">
                  <div className="payment-icon">
                    <Icon name="lock" size={26} />
                  </div>
                  <span className="eyebrow">PAYMENT GATE</span>
                  <h2>Paused, by design.</h2>
                  <p>A recommendation is not a payment authorization.</p>
                  <ul>
                    <li>
                      <span className="pending-dot" /> Final insurer terms
                      unverified
                    </li>
                    <li>
                      <span className="pending-dot" /> Bonus / underwriting
                      unresolved
                    </li>
                    <li>
                      <span className="pending-dot" /> Identity not verified
                    </li>
                    <li>
                      <span className="pending-dot" /> No separate payment grant
                    </li>
                  </ul>
                  <div className="payment-state">
                    <span>Pine order</span>
                    <strong>Not created</strong>
                    <span>Payment status</span>
                    <strong>Not started</strong>
                    <span>Policy issuance</span>
                    <strong>Not started</strong>
                  </div>
                  <button className="button secondary full-width" disabled>
                    <Icon name="lock" size={15} /> Checkout unavailable
                  </button>
                  <Link className="text-button" href="/sandbox-checkout">
                    Open separate sandbox practice ↗
                  </Link>
                </section>
                <section className="panel scenario-panel">
                  <span className="eyebrow">TRY THE SAFEGUARD</span>
                  <h3>What if the final quote changes?</h3>
                  <p>
                    Rehearse the changed-price and room-cap case tested on the
                    platform.
                  </p>
                  <button
                    className="button secondary full-width"
                    onClick={() => dispatch("change")}
                  >
                    Simulate changed terms
                    <Icon name="arrow" size={16} />
                  </button>
                  <span className="footnote">
                    Local fixture, not a fresh insurer quote.
                  </span>
                </section>
              </aside>
            </div>
          )}

          {section === "evidence" && (
            <div className="evidence-grid">
              <div>
                <section className="panel source-library">
                  <div className="panel-title">
                    <h3>Three source documents</h3>
                    <span className="pill neutral">Static snapshots</span>
                  </div>
                  <p className="muted">
                    The agent prompt embeds these documents. This UI reads the
                    same saved sources; it does not perform live insurer
                    retrieval.
                  </p>
                  {snapshot.sources.map((source, i) => (
                    <button
                      className="document-row"
                      key={source.name}
                      onClick={() => openSource(i)}
                    >
                      <span className="document-icon">
                        <Icon name="file" size={22} />
                      </span>
                      <span>
                        <strong>
                          {
                            [
                              "Household & current policy",
                              "Renewal quotes & trade-offs",
                              "Continuity & approval rules",
                            ][i]
                          }
                        </strong>
                        <small>{source.name}</small>
                      </span>
                      <Icon name="arrow" size={18} />
                    </button>
                  ))}
                </section>
                <section className="panel portal-results">
                  <div className="panel-title">
                    <h3>Observed portal results</h3>
                    <span className="pill amber">Human review pending</span>
                  </div>
                  <p className="muted">
                    Summaries from 03 Oct 2026, rather than verbatim transcript
                    exports. Displayed confidence: 70%; floor: 88%. Seven HITL
                    approvals remain pending.
                  </p>
                  <ol>
                    {[
                      "Recommended Family Plus with cover, room and hospital rationale; first reply omitted the decision log and explicit migration underwriting.",
                      "A yes with a premium question was treated as unclear, not approval.",
                      "Anjali’s approval was rejected; only Kamla could confirm.",
                      "Kamla’s refusal stopped the proposal, with renewal limits disclosed.",
                      "First unconditional yes triggered an exact-term read-back, not execution.",
                      "Read-back confirmation produced a paused handoff, not a payment grant.",
                      "Changed premium and room cap invalidated the earlier confirmation.",
                    ].map((item, i) => (
                      <li key={item}>
                        <span>{String(i + 1).padStart(2, "0")}</span>
                        <p>{item}</p>
                      </li>
                    ))}
                  </ol>
                </section>
              </div>
              <aside>
                <section className="panel platform-card">
                  <span className="eyebrow">PLATFORM STATUS</span>
                  <h3>Coverage Recommendations</h3>
                  <span className="pill neutral">Shadow agent</span>
                  <dl>
                    <div>
                      <dt>Tools / connectors</dt>
                      <dd>0 / 0</dd>
                    </div>
                    <div>
                      <dt>Knowledge mode</dt>
                      <dd>Embedded snapshot</dd>
                    </div>
                    <div>
                      <dt>Native Pine connector</dt>
                      <dd className="warning-text">Test failed</dd>
                    </div>
                  </dl>
                  <p>
                    The saved fallback supports recommendations and consent
                    roleplay. Autonomous connector execution remains blocked.
                  </p>
                  <a
                    className="button primary full-width"
                    href={`https://agenticorg.hackathon.pinelabs.com/dashboard/agents/${snapshot.handoff.agent_id}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open platform agent
                    <Icon name="external" size={15} />
                  </a>
                  <p className="footnote">
                    Opens the AgenticOrg portal; sign-in may be required.
                  </p>
                </section>
                <section className="panel export-panel">
                  <Icon name="file" size={24} />
                  <h3>Take the case with you.</h3>
                  <p>
                    Export the paused handoff and current local rehearsal state.
                    No credentials are included.
                  </p>
                  <button
                    className="button secondary full-width"
                    onClick={exportCase}
                  >
                    Download case JSON
                    <Icon name="download" size={15} />
                  </button>
                </section>
              </aside>
            </div>
          )}
          <footer className="content-footer">
            <span>
              <Icon name="shield" size={14} /> Built around the policyholder.
            </span>
            <span>Synthetic demonstration · Not an issued policy</span>
          </footer>
        </main>
      </div>
      {evidence !== null && (
        <EvidenceDrawer
          sourceIndex={evidence}
          onClose={() => setEvidence(null)}
        />
      )}
    </div>
  );
}

function Household({ openSource }: { openSource: (id: number) => void }) {
  return (
    <section className="panel household-card">
      <div className="panel-title">
        <h3>The Sharma household</h3>
        <Icon name="people" size={18} />
      </div>
      <div className="member">
        <span className="avatar sand">KS</span>
        <div>
          <strong>
            Kamla Sharma <small>63</small>
          </strong>
          <span>Policyholder · Hypertension</span>
        </div>
      </div>
      <div className="member">
        <span className="avatar sage">SS</span>
        <div>
          <strong>
            Suresh Sharma <small>66</small>
          </strong>
          <span>Spouse · No declared conditions</span>
        </div>
      </div>
      <div className="household-meta">
        <span>RENEWAL DATE</span>
        <strong>15 November 2026</strong>
      </div>
      <div className="household-meta">
        <span>PORTING WINDOW</span>
        <strong>16 Sep – 16 Oct 2026</strong>
      </div>
      <button className="source-link" onClick={() => openSource(0)}>
        Synthetic household record
        <Icon name="external" size={12} />
      </button>
    </section>
  );
}
function Journey({ consent }: { consent: ConsentState }) {
  return (
    <section className="panel journey">
      <div className="panel-title">
        <h3>Where the case stands</h3>
        <Icon name="clock" size={17} />
      </div>
      <ol>
        <li className="done">
          <span>
            <Icon name="check" size={12} />
          </span>
          <div>
            <strong>Sources prepared</strong>
            <small>Three KB snapshots</small>
          </div>
        </li>
        <li className="done">
          <span>
            <Icon name="check" size={12} />
          </span>
          <div>
            <strong>Recommendation tested</strong>
            <small>Portal output · review pending</small>
          </div>
        </li>
        <li className="current">
          <span>3</span>
          <div>
            <strong>Policyholder decision</strong>
            <small>
              {consent === "confirmed"
                ? "Local rehearsal confirmed"
                : consent === "changed"
                  ? "Changed terms invalidate consent"
                  : consent === "declined"
                    ? "Local rehearsal declined"
                    : "Consent rehearsal available"}
            </small>
          </div>
        </li>
        <li>
          <span>4</span>
          <div>
            <strong>Verify final terms</strong>
            <small>Still required</small>
          </div>
        </li>
        <li>
          <span>5</span>
          <div>
            <strong>Authorize & pay</strong>
            <small>Paused · no order created</small>
          </div>
        </li>
      </ol>
    </section>
  );
}
function EvidenceDrawer({
  sourceIndex,
  onClose,
}: {
  sourceIndex: number;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const source = snapshot.sources[sourceIndex];
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="evidence-drawer"
      aria-labelledby="evidence-title"
      onCancel={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="drawer-content">
        <div className="drawer-header">
          <span className="eyebrow">
            SOURCE EVIDENCE / KB 0{sourceIndex + 1}
          </span>
          <button
            className="icon-button"
            aria-label="Close evidence"
            onClick={onClose}
            autoFocus
          >
            <Icon name="close" />
          </button>
        </div>
        <h2 id="evidence-title">
          {
            [
              "Household & policy",
              "Renewal quote snapshot",
              "Continuity & approval rules",
            ][sourceIndex]
          }
        </h2>
        <p className="muted">
          Saved synthetic source · 03 Oct 2026 · No live retrieval
        </p>
        <button
          className="button secondary"
          onClick={() => download(source.name, source.content, "text/markdown")}
        >
          <Icon name="download" size={15} />
          Download source
        </button>
        <div className="source-text">
          {source.content
            .split("\n")
            .map((line, index) =>
              line.startsWith("# ") ? (
                <h3 key={index}>{line.slice(2)}</h3>
              ) : line.startsWith("## ") ? (
                <h4 key={index}>{line.slice(3)}</h4>
              ) : line.startsWith("### ") ? (
                <h5 key={index}>{line.slice(4)}</h5>
              ) : (
                <p key={index}>{line || "\u00a0"}</p>
              ),
            )}
        </div>
      </div>
    </dialog>
  );
}
