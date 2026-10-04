import Link from "next/link";
import { formatINR, quotes } from "@/lib/demo";
import { FamilyShell, MemberAvatar } from "./family-shell";

export function FamilyRecommendation() {
  const recommended = quotes.find((quote) => quote.id === "migrate")!;
  return (
    <FamilyShell active="recommendation">
      <div className="family-page-heading">
        <span className="family-kicker">
          Your cover, with a little more care
        </span>
        <h1>More protection. Still familiar.</h1>
        <p>One proposal for Kamla & Suresh. Here’s what would change.</p>
      </div>
      <section
        className="family-before-after"
        aria-label="Recommended plan before and after"
      >
        <div className="family-before-after-head">
          <div>
            <span className="family-plan-label">
              Proposed · Same insurer, new plan
            </span>
            <h2>Suraksha Family Plus</h2>
          </div>
          <div className="family-people-pair">
            <MemberAvatar member="Kamla" />
            <MemberAvatar member="Suresh" />
          </div>
        </div>
        <dl className="family-changes">
          <div>
            <dt>Shared base cover</dt>
            <dd>
              <strong>₹10 lakh</strong>
              <span>was ₹5 lakh</span>
            </dd>
          </div>
          <div>
            <dt>Room eligibility</dt>
            <dd>
              <strong>Any room</strong>
              <span>was ₹5,000/day</span>
            </dd>
          </div>
          <div>
            <dt>Annual premium</dt>
            <dd>
              <strong>
                ₹44,200<span>/yr</span>
              </strong>
              <span>₹5,300 more than renewing</span>
            </dd>
          </div>
        </dl>
        <div className="family-keeps">
          <span>✓ No co-pay</span>
          <span>✓ Kokilaben Hospital in demo network</span>
          <span>✓ Served waits credited on first ₹5 lakh</span>
        </div>
        <div className="family-open-questions">
          <span aria-hidden="true">!</span>
          <p>
            <strong>Two things still need checking.</strong> Will your ₹3 lakh
            bonus transfer? Could underwriting change the final premium? New
            waits apply to the extra ₹5 lakh.
          </p>
        </div>
        <div className="family-recommendation-action">
          <p>Within your ₹45,000 budget. Kamla decides after we talk.</p>
          <Link className="family-button" href="/conversation">
            Talk it through with Kamla <span aria-hidden="true">→</span>
          </Link>
        </div>
      </section>
      <details className="family-recommendation-detail">
        <summary>
          Waiting periods & open questions <span aria-hidden="true">+</span>
        </summary>
        <div>
          <h3>Family Plus: the full picture</h3>
          <ul>
            {recommended.reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
          <p>{recommended.continuity}</p>
          <p>{recommended.unknown}</p>
        </div>
      </details>
      <details className="family-other-options">
        <summary>
          <span>
            <span>Why not the others</span>
            <small>We looked at 3 other demo quotes.</small>
          </span>
          <span aria-hidden="true">+</span>
        </summary>
        <div className="family-option-list">
          {quotes
            .filter((quote) => quote.id !== "migrate")
            .map((quote) => (
              <article key={quote.id} className="family-option">
                <div className="family-option-heading">
                  <div>
                    <span>
                      {quote.insurer} · {quote.route.toLowerCase()}
                    </span>
                    <h3>{quote.name}</h3>
                  </div>
                  <strong>
                    {formatINR(quote.premium)}
                    <span>/ year</span>
                  </strong>
                </div>
                <p>
                  {quote.status === "Doesn't meet preferences"
                    ? "Keeps your continuity, but cover and the room cap miss your preferences."
                    : quote.id === "nirmal"
                      ? "Costs ₹1,000 more than renewing. You only want to switch insurers for at least 15% savings."
                      : "Costs less, but Kokilaben isn’t listed and both members have a 20% co-pay."}
                </p>
                <details>
                  <summary>View trade-offs</summary>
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
                      <dd>
                        {quote.hospital ? "In demo network" : "Not listed"}
                      </dd>
                    </div>
                  </dl>
                  <h4>{quote.name}: the full picture</h4>
                  <ul>
                    {quote.reasons.map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                  </ul>
                  <p>{quote.continuity}</p>
                  <p>{quote.unknown}</p>
                </details>
              </article>
            ))}
        </div>
      </details>
      <p className="family-recommendation-note">
        Based on the saved demo quotes. Final insurer terms still need
        verification; this is not an issued policy.
      </p>
    </FamilyShell>
  );
}
