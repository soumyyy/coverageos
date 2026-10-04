import Link from "next/link";
import { FamilyShell } from "./family-shell";

export function PaymentStopped() {
  return (
    <FamilyShell active="stopped" consent="changed" revisedTerms>
      <section className="family-stop-hero" aria-labelledby="stopped-title">
        <div className="family-stop-symbol" aria-hidden="true">
          <svg width="45" height="49" viewBox="0 0 32 34" fill="none">
            <path
              d="M16 2 29 7v10c0 8-13 15-13 15S3 25 3 17V7Z"
              stroke="currentColor"
              strokeWidth="1.5"
            />
            <path
              d="M12 11v11m8-11v11"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          </svg>
        </div>
        <span className="family-kicker">Changed terms · Demo scenario</span>
        <h1 id="stopped-title">
          Coverage stopped
          <br />
          this payment.
        </h1>
        <p className="family-stop-explanation">
          The price and room limit changed after the demo read-back.
          <br className="desktop-break" /> Kamla’s earlier confirmation cannot
          be used.
        </p>
        <div className="family-stopped-changes">
          <div>
            <span>Annual premium</span>
            <div>
              <span>₹44,200</span>
              {" → "}
              <strong>₹44,500</strong>
            </div>
          </div>
          <div>
            <span>Room-rent limit</span>
            <div>
              <span>No cap</span>
              {" → "}
              <strong>₹3,000/day</strong>
            </div>
          </div>
        </div>
        <div className="family-no-charge">
          <strong>₹0 charged</strong>
          <p>No order created. No payment started.</p>
        </div>
        <Link className="family-button" href="/conversation/changed">
          Ask Kamla again <span aria-hidden="true">→</span>
        </Link>
        <p className="family-stop-footnote">
          Approval invalidated · New terms need a fresh decision.
          <br />
          This is a synthetic variation, not a new insurer quote.
        </p>
      </section>
    </FamilyShell>
  );
}
