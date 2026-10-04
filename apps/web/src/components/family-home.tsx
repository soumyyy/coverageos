import Link from "next/link";
import { FamilyShell, MemberAvatar } from "./family-shell";

// A fixed demo clock keeps the countdown honest and screenshots reproducible.
const renewalDays = Math.round(
  (Date.parse("2026-11-15") - Date.parse("2026-10-04")) / 86_400_000,
);

export function FamilyHome() {
  return (
    <FamilyShell>
      <div className="family-welcome">
        <div>
          <span className="family-kicker">The Sharma family</span>
          <h1>
            A little less worry.
            <br />A lot more care.
          </h1>
          <p>
            Your family’s cover, looked after.
            <br className="desktop-break" /> Here’s what needs your attention.
          </p>
        </div>
        <div className="family-welcome-art" aria-hidden="true">
          <div className="family-orbit" />
          <MemberAvatar member="Kamla" />
          <MemberAvatar member="Suresh" />
          <span>Two people. One promise.</span>
        </div>
      </div>
      <section
        className="family-members"
        aria-label="Your family’s health insurance"
      >
        {(["Kamla", "Suresh"] as const).map((member) => (
          <article className="family-member-card" key={member}>
            <div className="family-member-top">
              <MemberAvatar member={member} />
              <div>
                <h2>{member}</h2>
                <span>
                  {member === "Kamla" ? "63 · Policyholder" : "66 · Spouse"}
                </span>
              </div>
              <span className="family-health-label">Health</span>
            </div>
            <div className="family-member-policy">
              <strong>Suraksha Family Floater</strong>
              <p>Shared ₹5 lakh cover + ₹3 lakh bonus</p>
            </div>
            <div className="family-renewal">
              <span className="family-calendar" aria-hidden="true">
                ◷
              </span>
              <strong>Renews in {renewalDays} days</strong>
              <span>15 November</span>
            </div>
            <p className="family-member-status">
              <span aria-hidden="true">✓</span> Coverage found a better plan
            </p>
          </article>
        ))}
      </section>
      <section className="family-home-suggestion">
        <div className="family-suggestion-copy">
          <span className="family-kicker">A little more protection</span>
          <h2>
            A bigger safety net.
            <br />
            With room to recover.
          </h2>
          <p>
            Double your base cover. Remove the room-rent cap.
            <br />
            Stay with the insurer you already know.
          </p>
          <Link className="family-button light" href="/recommendation">
            See what changes <span aria-hidden="true">→</span>
          </Link>
        </div>
        <div className="family-suggestion-aside">
          <span>Suraksha Family Plus</span>
          <strong>₹10 lakh</strong>
          <span>proposed shared base cover</span>
          <div className="family-suggestion-rule" />
          <p>
            ₹44,200 / year
            <br />
            <small>₹5,300 more than renewing</small>
          </p>
          <span className="family-provisional">
            Proposed, not final insurer terms
          </span>
        </div>
      </section>
      <div className="family-home-bottom">
        <p>
          <span aria-hidden="true">♡</span> We’ll explain the trade-offs, then
          ask Kamla.
        </p>
        <Link href="/conversation">
          Talk it through <span aria-hidden="true">→</span>
        </Link>
      </div>
    </FamilyShell>
  );
}
