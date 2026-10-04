"use client";

import Link from "next/link";
import { ReactNode, useEffect, useRef, useState } from "react";
import { snapshot, type ConsentState } from "@/lib/demo";

export function CoverageMark() {
  return (
    <svg
      width="32"
      height="34"
      viewBox="0 0 32 34"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M16 2 29 7v10c0 8-13 15-13 15S3 25 3 17V7Z"
        fill="currentColor"
      />
      <path
        d="m10 16 4 4 8-9"
        stroke="#faf7ef"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function MemberAvatar({ member }: { member: "Kamla" | "Suresh" }) {
  const kamla = member === "Kamla";
  return (
    <svg
      className={`family-avatar ${kamla ? "kamla" : "suresh"}`}
      viewBox="0 0 100 100"
      role="img"
      aria-label={`${member}, illustrated demo avatar`}
    >
      <circle cx="50" cy="50" r="50" fill={kamla ? "#e4ead9" : "#dde6e1"} />
      <path
        d="M16 100c2-26 16-35 34-35s32 9 34 35"
        fill={kamla ? "#71836a" : "#627b72"}
      />
      {kamla && <circle cx="51" cy="25" r="16" fill="#5b5d50" />}
      <path d="M29 47c0-24 41-25 42 0v14c-2 19-39 19-42 0Z" fill="#dec6a7" />
      <path
        d={
          kamla
            ? "M27 48c-5-34 49-36 47 0-11-2-17-12-22-19-4 12-14 17-25 19Z"
            : "M28 44c-2-30 46-31 45 0l-7-9-12-2-15 3Z"
        }
        fill={kamla ? "#5b5d50" : "#a5aaa0"}
      />
      <path
        d="M39 51h4m14 0h4"
        stroke="#455146"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M44 62q6 5 12 0"
        stroke="#876e5b"
        strokeWidth="2"
        fill="none"
        strokeLinecap="round"
      />
      {!kamla && (
        <g stroke="#55655b" fill="none" strokeWidth="1.5">
          <rect x="33" y="46" width="15" height="11" rx="4" />
          <rect x="53" y="46" width="15" height="11" rx="4" />
          <path d="M48 50h5" />
        </g>
      )}
      {kamla && (
        <path
          d="M34 80 50 96 66 80"
          stroke="#cbd6bb"
          strokeWidth="3"
          fill="none"
        />
      )}
    </svg>
  );
}

function download(name: string, value: string, type: string) {
  const url = URL.createObjectURL(new Blob([value], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function FamilyShell({
  children,
  active = "home",
  consent = "idle",
  acknowledgements = [false, false, false],
  revisedTerms = false,
}: {
  children: ReactNode;
  active?: "home" | "conversation" | "recommendation" | "stopped" | "documents";
  consent?: ConsentState;
  acknowledgements?: boolean[];
  revisedTerms?: boolean;
}) {
  const [evidence, setEvidence] = useState(false);
  return (
    <div className="family-app">
      <a className="skip-link" href="#family-main">
        Skip to content
      </a>
      <header className="family-header">
        <Link
          className="family-brand"
          href="/"
          aria-label="Coverage family home"
        >
          <CoverageMark />
          <span>Coverage</span>
        </Link>
        <nav className="family-nav" aria-label="Family navigation">
          <Link href="/" aria-current={active === "home" ? "page" : undefined}>
            Our family
          </Link>
          <Link
            href="/conversation"
            aria-current={active === "conversation" ? "page" : undefined}
          >
            Conversation
          </Link>
          <Link
            href="/documents"
            aria-current={active === "documents" ? "page" : undefined}
          >
            Documents
          </Link>
        </nav>
        <div className="family-header-tools">
          <span className="family-demo">Demo</span>
          <button
            className="family-evidence-button"
            onClick={() => setEvidence(true)}
          >
            Evidence <span aria-hidden="true">↗</span>
          </button>
        </div>
      </header>
      <main id="family-main" className="family-main">
        {children}
      </main>
      <footer className="family-footer">
        <span>Looking after the people you love.</span>
        <span>
          {active === "documents"
            ? "Session only · refresh clears documents and choices"
            : "Illustrative family & insurers · No live quote or payment"}
        </span>
      </footer>
      {evidence && (
        <FamilyEvidence
          onClose={() => setEvidence(false)}
          consent={consent}
          acknowledgements={acknowledgements}
          revisedTerms={revisedTerms}
        />
      )}
    </div>
  );
}

function FamilyEvidence({
  onClose,
  consent,
  acknowledgements,
  revisedTerms,
}: {
  onClose: () => void;
  consent: ConsentState;
  acknowledgements: boolean[];
  revisedTerms: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [sourceIndex, setSourceIndex] = useState<number | null>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  const close = () => {
    ref.current?.close();
    onClose();
  };
  const source = sourceIndex === null ? null : snapshot.sources[sourceIndex];
  const labels = [
    "Household & current policy",
    "Renewal quotes & trade-offs",
    "Continuity & approval rules",
  ];
  return (
    <dialog
      ref={ref}
      className="family-evidence"
      aria-labelledby="family-evidence-title"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div className="family-drawer-head">
        <span className="family-kicker">Behind this recommendation</span>
        <button onClick={close} aria-label="Close evidence">
          ×
        </button>
      </div>
      <h2 id="family-evidence-title">Evidence</h2>
      <p>
        The Sharma family and its insurers are fictional. Figures match the
        saved demo sources, not live insurer quotes.
      </p>
      <dl className="family-provenance">
        <div>
          <dt>Source snapshot</dt>
          <dd>3 October 2026</dd>
        </div>
        <div>
          <dt>Demo clock</dt>
          <dd>4 October 2026 · renewal in 42 days</dd>
        </div>
        <div>
          <dt>Policy reference</dt>
          <dd>SHF-2019-004821</dd>
        </div>
        <div>
          <dt>Exact proposed terms</dt>
          <dd>
            <code>{snapshot.handoff.terms_hash}</code>
          </dd>
        </div>
      </dl>
      {revisedTerms && (
        <p className="family-small">
          Current screen: synthetic changed-terms variation, ₹44,500/year and
          ₹3,000/day room cap. The fingerprint above belongs to the original
          quote; it cannot approve the variation.
        </p>
      )}
      <h3>Source documents</h3>
      <div className="family-source-list">
        {snapshot.sources.map((item, i) => (
          <button
            key={item.name}
            aria-pressed={sourceIndex === i}
            onClick={() => setSourceIndex(i)}
          >
            {labels[i]} <span aria-hidden="true">↗</span>
          </button>
        ))}
      </div>
      {source && (
        <section className="family-source">
          <h3>{labels[sourceIndex!]}</h3>
          <p>{source.name}</p>
          <button
            className="family-button secondary"
            onClick={() =>
              download(source.name, source.content, "text/markdown")
            }
          >
            Download source
          </button>
          <pre className="source-text">{source.content}</pre>
        </section>
      )}
      <details className="family-evidence-history">
        <summary>Recorded platform results</summary>
        <p>
          Operator summaries from 3 October 2026, not verbatim transcripts.
          Displayed confidence 70%, floor 88%; seven human approvals pending at
          capture. Native Pine connector test failed. Fallback shadow agent: no
          tools or connectors.
        </p>
        <ol>
          <li>Recommendation returned with follow-up gaps.</li>
          <li>A yes with a premium question was not approval.</li>
          <li>Anjali could not approve for Kamla.</li>
          <li>Refusal preserved renewal as the fallback.</li>
          <li>First unconditional yes prompted read-back.</li>
          <li>Read-back confirmation produced a paused handoff.</li>
          <li>Changed terms invalidated earlier confirmation.</li>
        </ol>
      </details>
      <p className="family-small">
        This local rehearsal does not verify identity, capture real voice or
        grant payment permission. Final terms, bonus transfer, underwriting and
        separate payment authorisation remain unresolved.
      </p>
      <button
        className="family-button secondary"
        onClick={() =>
          download(
            "coverage-sharma-handoff.json",
            JSON.stringify(
              {
                ...snapshot.handoff,
                local_consent_rehearsal_state: consent,
                local_terms_variation: revisedTerms
                  ? {
                      source: "synthetic_changed_terms_fixture",
                      annual_premium_inr: 44500,
                      room_rent_limit_per_day_inr: 3000,
                      terms_hash: null,
                    }
                  : null,
                local_acknowledgements: acknowledgements,
                ui_mode: "synthetic_local_rehearsal",
                payment_state: "not_started",
                checkout_ready: false,
                final_terms_verified: false,
                export_note:
                  "Historical handoff is retained for provenance, not as payment permission. Local rehearsal requires fresh final terms, identity and a separate payment grant.",
              },
              null,
              2,
            ),
            "application/json",
          )
        }
      >
        Export case
      </button>
    </dialog>
  );
}
