"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { formatINR } from "@/lib/demo";

type Terms = {
  product_id: string;
  sum_insured_paise: number;
  premium_paise: number;
  member_tokens: string[];
  period_start: string;
};
type Info = {
  mode: "mock" | "fallback_checkout";
  amount_paise: number;
  terms: Terms;
  terms_hash: string;
  consent_return_url: string;
  note: string;
};
type Run = {
  run_id: string;
  mode: Info["mode"];
  state: string;
  scenario: string;
  busy: boolean;
  consent_url: string | null;
  checkout_url: string | null;
  error: string | null;
  approval: { terms: Terms; terms_hash: string; max_payable_paise: number };
  receipt: {
    payment_id: string;
    pine_order_id: string | null;
    amount_paise: number;
    status: string;
    failure_code: string | null;
    mode: string;
  } | null;
  diff: {
    matched: boolean;
    changes: {
      path: string;
      message: string;
      approved: unknown;
      final: unknown;
    }[];
  } | null;
  issuance: { simulated_policy_ref: string } | null;
  history: { to: string; at: string; reason: string }[];
};
const terminal = [
  "paid",
  "memory_updated",
  "paused_terms_changed",
  "cancelled",
  "expired",
];
const label = (value: string) => value.replaceAll("_", " ");
function safeLink(raw: string | null) {
  try {
    const url = new URL(raw ?? "");
    return url.protocol === "https:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

async function api(body?: Record<string, unknown>, info = false) {
  const response = await fetch(
    `${process.env.NEXT_PUBLIC_BASE_PATH || ""}${info ? "/api/checkout?view=info" : "/api/checkout"}`,
    {
      method: body ? "POST" : "GET",
      headers: { "Content-Type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
      cache: "no-store",
    },
  );
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Rail request failed.");
  return data;
}

export function SandboxCheckout() {
  const [info, setInfo] = useState<Info | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [scenario, setScenario] = useState("match");
  const [callback, setCallback] = useState("");
  const refresh = useCallback(async () => {
    try {
      const data = await api();
      setRun(data.run_id ? data : null);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Status unavailable.");
    }
  }, []);
  useEffect(() => {
    let disposed = false;
    Promise.all([api(undefined, true), api()])
      .then(([details, status]) => {
        if (!disposed) {
          setInfo(details);
          setRun(status.run_id ? status : null);
        }
      })
      .catch((e) => {
        if (!disposed) setError(e.message);
      })
      .finally(() => {
        if (!disposed) setLoading(false);
      });
    return () => {
      disposed = true;
    };
  }, []);
  const poll =
    !!run &&
    (run.busy ||
      ["consent_pending", "mandate_pending", "paying"].includes(run.state));
  useEffect(() => {
    if (!poll) return;
    const id = setInterval(refresh, 2000);
    return () => clearInterval(id);
  }, [poll, refresh]);

  async function act(body: Record<string, unknown>) {
    setWorking(true);
    setError("");
    try {
      const result = await api(body);
      setRun(result);
      setCallback("");
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Request failed. Refresh status before retrying.",
      );
    } finally {
      setWorking(false);
    }
  }
  function start() {
    let requestId = localStorage.getItem("coverage-rail-request-id");
    if (!requestId || (run && terminal.includes(run.state))) {
      requestId = crypto.randomUUID();
      localStorage.setItem("coverage-rail-request-id", requestId);
    }
    void act({
      action: "start",
      request_id: requestId,
      scenario,
      acknowledge_fixture: acknowledged,
    });
  }
  function finishConsent() {
    try {
      const url = new URL(callback);
      const expected = new URL(
        info?.consent_return_url ?? "https://example.com/grantex/callback",
      );
      if (
        url.protocol !== "https:" ||
        url.origin !== expected.origin ||
        url.pathname !== expected.pathname
      )
        throw new Error();
      if (url.searchParams.get("error")) {
        void act({ action: "cancel" });
        return;
      }
      const code = url.searchParams.get("code"),
        state = url.searchParams.get("state");
      if (!code || !state) throw new Error();
      void act({ action: "callback", code, state });
    } catch {
      setError(
        "Paste the complete Grantex return URL, including code and state. Do not paste an OTP or card details.",
      );
    }
  }
  function exportReceipt() {
    if (!run) return;
    const receipt = {
      run_id: run.run_id,
      mode: run.mode,
      source: "technical_fixture",
      state: run.state,
      amount_paise: run.approval.max_payable_paise,
      terms_hash: run.approval.terms_hash,
      receipt: run.receipt
        ? {
            payment_id: run.receipt.payment_id,
            pine_order_id: run.receipt.pine_order_id,
            amount_paise: run.receipt.amount_paise,
            status: run.receipt.status,
            mode: run.receipt.mode,
            failure_code: run.receipt.failure_code,
          }
        : null,
      diff: run.diff,
      issuance: run.issuance,
      history: run.history,
      note: "Synthetic policyholder confirmation and simulated insurer. Separate from the Sharma quote and from AgenticOrg connector execution.",
    };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(receipt, null, 2)], {
        type: "application/json",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "coverage-rail-rehearsal.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const terms = run?.approval.terms ?? info?.terms;
  const mode = run?.mode ?? info?.mode;
  const live = mode === "fallback_checkout";
  return (
    <div className="personal-shell rail-shell">
      <header className="topbar">
        <Link className="brand personal-brand" href="/">
          coverage<span className="brand-dot">.</span>
        </Link>
        <div className="topbar-actions">
          <span className="demo-badge">TECHNICAL RAIL REHEARSAL</span>
          <Link className="view-link" href="/">
            Back to case
          </Link>
        </div>
      </header>
      <main className="main-content">
        <div className="page-heading">
          <div>
            <div className="eyebrow">THE EARLIER PINE CHECKOUT FLOW</div>
            <h1>Consent first. Check terms. Then pay.</h1>
            <p>
              A working backend flow, with each step and its evidence visible.
            </p>
          </div>
          <span className={`pill ${live ? "amber" : "neutral"}`}>
            {mode
              ? live
                ? "Pine UAT + real Grantex"
                : "Mock rails · no real payment"
              : "Checking server mode…"}
          </span>
        </div>
        <div className="rail-disclosure">
          This uses the older Test Flagship technical fixture, with synthetic
          policyholder confirmation and a simulated insurer. It does not
          authorize the ₹44,200 Sharma recommendation or run through AgenticOrg
          connectors.
        </div>
        {error && (
          <div className="rail-error" role="alert">
            <strong>Couldn’t complete this step.</strong>
            <p>{error}</p>
            <button
              className="button secondary"
              onClick={() => {
                setLoading(true);
                Promise.all([api(undefined, true), refresh()])
                  .then(([data]) => setInfo(data))
                  .catch((e) => setError(e.message))
                  .finally(() => setLoading(false));
              }}
            >
              Refresh connection & status
            </button>
          </div>
        )}
        {loading ? (
          <section className="panel rail-loading" aria-busy="true">
            Connecting to core and the payment service…
          </section>
        ) : (
          <div className="rail-grid">
            <div>
              <section className="panel">
                <div className="panel-title">
                  <h3>The exact technical proposal</h3>
                  <span className="pill neutral">Synthetic fixture</span>
                </div>
                {terms ? (
                  <>
                    <h2 className="rail-plan">Test Flagship · migration</h2>
                    <div className="rail-terms">
                      <div>
                        <span>Premium to authorize</span>
                        <strong>{formatINR(terms.premium_paise)}</strong>
                      </div>
                      <div>
                        <span>Base cover</span>
                        <strong>{formatINR(terms.sum_insured_paise)}</strong>
                      </div>
                      <div>
                        <span>Members</span>
                        <strong>
                          {terms.member_tokens.length} fixture members
                        </strong>
                      </div>
                      <div>
                        <span>Renewal date</span>
                        <strong>{terms.period_start}</strong>
                      </div>
                    </div>
                    <details className="rail-fingerprint">
                      <summary>
                        Inspect the exact approved terms and fingerprint
                      </summary>
                      <code>
                        {run?.approval.terms_hash ?? info?.terms_hash}
                      </code>
                      <pre>{JSON.stringify(terms, null, 2)}</pre>
                    </details>
                  </>
                ) : (
                  <p className="muted">
                    Proposal unavailable until the server connection is
                    configured.
                  </p>
                )}
              </section>
              <section className="panel rail-step">
                <div className="eyebrow">01 / START A FRESH TECHNICAL RUN</div>
                <h3>Choose the condition to practice.</h3>
                <div className="rail-scenarios">
                  <label>
                    <input
                      type="radio"
                      name="scenario"
                      value="match"
                      checked={scenario === "match"}
                      disabled={!!run && !terminal.includes(run.state)}
                      onChange={() => setScenario("match")}
                    />
                    <span>
                      <strong>Final terms match</strong>Continue to payment
                      after consent.
                    </span>
                  </label>
                  <label>
                    <input
                      type="radio"
                      name="scenario"
                      value="room_rent_modified"
                      checked={scenario === "room_rent_modified"}
                      disabled={!!run && !terminal.includes(run.state)}
                      onChange={() => setScenario("room_rent_modified")}
                    />
                    <span>
                      <strong>Room eligibility changes</strong>Pause, even
                      though the final premium is lower.
                    </span>
                  </label>
                </div>
                <label className="rail-ack">
                  <input
                    type="checkbox"
                    checked={acknowledged}
                    onChange={(e) => setAcknowledged(e.target.checked)}
                  />
                  <span>
                    I understand this is a separate fixture test, not real
                    insurance approval.
                    {live && " I will use Pine UAT test-card details only."}
                  </span>
                </label>
                <button
                  className="button primary"
                  disabled={
                    !info ||
                    !acknowledged ||
                    working ||
                    (!!run && !terminal.includes(run.state))
                  }
                  onClick={start}
                >
                  {run && terminal.includes(run.state)
                    ? "Start another technical run"
                    : "Start consent request"}
                </button>
                {!live && (
                  <p className="footnote">
                    Mock consent grants automatically after about one second. No
                    hosted approval or real payment occurs in this mode.
                  </p>
                )}
              </section>
              {run && (
                <>
                  <section className="panel rail-step">
                    <div className="panel-title">
                      <h3>02 / Payment permission</h3>
                      <span className="pill neutral">
                        {run.state === "consent_pending"
                          ? "Awaiting consent"
                          : run.state === "cancelled"
                            ? "Stopped"
                            : "See backend status below"}
                      </span>
                    </div>
                    {run.state === "consent_pending" && live ? (
                      <>
                        <p>
                          Open Grantex, review the exact spending permission and
                          approve with your passkey. The registered return page
                          is currently an example page; copy its complete
                          address back here.
                        </p>
                        {safeLink(run.consent_url) && (
                          <a
                            className="button primary"
                            href={safeLink(run.consent_url)}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Open Grantex consent ↗
                          </a>
                        )}
                        <label className="rail-callback">
                          Grantex return URL
                          <input
                            type="url"
                            value={callback}
                            onChange={(e) => setCallback(e.target.value)}
                            autoComplete="off"
                            placeholder="https://example.com/grantex/callback?code=…&state=…"
                          />
                        </label>
                        <button
                          className="button secondary"
                          disabled={!callback || working}
                          onClick={finishConsent}
                        >
                          Validate returned consent
                        </button>
                        <p className="footnote">
                          The server checks the original state and consent ID.
                          The returned URL is cleared after submission and
                          excluded from exports.
                        </p>
                      </>
                    ) : (
                      <p>
                        {live
                          ? "The backend retains the consent outcome for this run."
                          : "Consent is simulated in mock mode; this is not a real Grantex approval."}
                      </p>
                    )}
                    {["consent_pending", "mandate_pending", "ready"].includes(
                      run.state,
                    ) && (
                      <button
                        className="text-button"
                        disabled={working}
                        onClick={() => void act({ action: "cancel" })}
                      >
                        Stop this rehearsal
                      </button>
                    )}
                  </section>
                  <section className="panel rail-step">
                    <div className="eyebrow">03 / FRESH FINAL-TERMS CHECK</div>
                    <h3>
                      {run.state === "paused_terms_changed"
                        ? "Stopped. The contract changed."
                        : "The backend checks before creating an order."}
                    </h3>
                    <p>
                      The existing gate compares the final contract with the
                      approved fingerprint and amount. A mismatch cannot reach
                      Pine checkout.
                    </p>
                    {run.diff && (
                      <div
                        className={`rail-diff ${run.diff.matched ? "match" : "pause"}`}
                      >
                        <strong>
                          {run.diff.matched
                            ? "Final terms matched"
                            : "Fresh approval required"}
                        </strong>
                        {run.diff.changes.map((change) => (
                          <p key={change.path}>{change.message}</p>
                        ))}
                      </div>
                    )}
                    {["ready", "payment_failed", "paying"].includes(
                      run.state,
                    ) && (
                      <button
                        className="button primary"
                        disabled={working || run.busy}
                        onClick={() => void act({ action: "execute" })}
                      >
                        {run.busy
                          ? "Checking / tracking…"
                          : run.state === "paying"
                            ? "Resume original payment status"
                            : run.state === "payment_failed"
                              ? "Recheck terms and retry"
                              : live
                                ? "Check final terms & create UAT checkout"
                                : "Check final terms & simulate payment"}
                      </button>
                    )}
                    {run.error && (
                      <p className="warning-text">
                        Backend error: {run.error}. Refresh status before
                        retrying.
                      </p>
                    )}
                  </section>
                  <section className="panel rail-step">
                    <div className="panel-title">
                      <h3>04 / Checkout & receipt</h3>
                      <span className="pill neutral">
                        {run.receipt?.status ?? "Not started"}
                      </span>
                    </div>
                    {run.state === "paying" &&
                      live &&
                      safeLink(run.checkout_url) && (
                        <>
                          <p>
                            The original Pine order is waiting. Complete it with
                            a UAT test card; refreshing this page won’t create a
                            second order.
                          </p>
                          <a
                            className="button primary"
                            href={safeLink(run.checkout_url)}
                            target="_blank"
                            rel="noreferrer"
                          >
                            Open Pine UAT checkout ↗
                          </a>
                        </>
                      )}
                    {run.receipt ? (
                      <dl className="rail-receipt">
                        <div>
                          <dt>Payment</dt>
                          <dd>{run.receipt.payment_id}</dd>
                        </div>
                        <div>
                          <dt>Pine order</dt>
                          <dd>{run.receipt.pine_order_id ?? "None"}</dd>
                        </div>
                        <div>
                          <dt>Amount</dt>
                          <dd>{formatINR(run.receipt.amount_paise)}</dd>
                        </div>
                        <div>
                          <dt>Mode</dt>
                          <dd>{run.receipt.mode}</dd>
                        </div>
                        {run.receipt.failure_code && (
                          <div>
                            <dt>Failure</dt>
                            <dd>{run.receipt.failure_code}</dd>
                          </div>
                        )}
                        <div>
                          <dt>Simulated issuance</dt>
                          <dd>
                            {run.issuance?.simulated_policy_ref ??
                              "Not confirmed"}
                          </dd>
                        </div>
                      </dl>
                    ) : (
                      <p>
                        No payment receipt or policy issuance exists for this
                        run.
                      </p>
                    )}
                    <p className="footnote">
                      Only a confirmed successful payment can lead to simulated
                      issuance. Pine UAT and mock payments are not production
                      payments.
                    </p>
                    <button
                      className="button secondary"
                      onClick={exportReceipt}
                    >
                      Export redacted run evidence
                    </button>
                  </section>
                </>
              )}
            </div>
            <aside>
              <section className="payment-card">
                <span className="eyebrow">BACKEND RUN STATUS</span>
                <h2>{run ? label(run.state) : "Not started"}</h2>
                <p>
                  {live
                    ? "Direct Pine UAT checkout with real Grantex permission."
                    : "Mock consent and payment rails. No real checkout will open."}
                </p>
                {run && (
                  <>
                    <span className="rail-run-id">{run.run_id}</span>
                    <ol className="rail-history">
                      {run.history.map((event, index) => (
                        <li key={index}>
                          <strong>{label(event.to)}</strong>
                          <span>{event.reason}</span>
                        </li>
                      ))}
                    </ol>
                    <button
                      className="button secondary full-width"
                      disabled={working}
                      onClick={refresh}
                    >
                      Refresh saved status
                    </button>
                  </>
                )}
                <div className="rail-safe-note">
                  The server retains pending run state and payment attempt keys.
                  It reads the existing order when a payment outcome is pending.
                </div>
              </section>
              <section className="panel scenario-panel">
                <h3>What this proves</h3>
                <p>
                  The UI can drive the existing consent → fresh contract check →
                  payment → simulated issuance flow.
                </p>
                <h3>What remains separate</h3>
                <p>
                  Actual policyholder identity/voice evidence, fresh Sharma
                  insurer terms, and autonomous AgenticOrg connector execution.
                </p>
              </section>
            </aside>
          </div>
        )}
        <footer className="content-footer">
          <span>Operator practice · exact-term payment gate</span>
          <span>Technical fixture · no real policy issued</span>
        </footer>
      </main>
    </div>
  );
}
