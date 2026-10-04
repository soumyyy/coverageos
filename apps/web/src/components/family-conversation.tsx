"use client";

import Link from "next/link";
import { ReactNode, useEffect, useReducer, useRef, useState } from "react";
import { consentReducer } from "@/lib/demo";
import { CoverageMark, FamilyShell, MemberAvatar } from "./family-shell";

export function VoiceNote({ children }: { children: ReactNode }) {
  const bars = [
    10, 18, 13, 27, 19, 32, 22, 14, 25, 35, 20, 29, 15, 23, 34, 18, 27, 13, 22,
    31, 17, 25, 12, 20,
  ];
  return (
    <div className="family-voice">
      <div className="family-wave" aria-hidden="true">
        <span className="family-voice-icon">♪</span>
        {bars.map((height, i) => (
          <i key={i} style={{ height }} />
        ))}
      </div>
      <span className="family-voice-label">
        Voice-note illustration · demo transcript
      </span>
      <p>{children}</p>
    </div>
  );
}

function ChatTurn({
  speaker,
  children,
  voice = false,
}: {
  speaker: "Coverage" | "Kamla";
  children: ReactNode;
  voice?: boolean;
}) {
  return (
    <div
      className={`family-chat-turn ${speaker === "Kamla" ? "from-kamla" : "from-coverage"}`}
    >
      <span className="family-speaker">{speaker}</span>
      <div className="family-bubble">
        {voice ? <VoiceNote>{children}</VoiceNote> : <p>{children}</p>}
      </div>
    </div>
  );
}

export function FamilyConversation({
  revisedTerms = false,
}: {
  revisedTerms?: boolean;
}) {
  const [hindi, setHindi] = useState(false);
  const say = (english: string, hinglish: string) =>
    hindi ? hinglish : english;
  const [consent, dispatch] = useReducer(consentReducer, "idle");
  const [speaker, setSpeaker] = useState<"Kamla" | "Anjali" | null>(null);
  const [bonusAck, setBonusAck] = useState(false);
  const [priceAck, setPriceAck] = useState(false);
  const [question, setQuestion] = useState(false);
  const thread = useRef<HTMLDivElement>(null);
  const acks = [bonusAck, priceAck, speaker === "Kamla"];
  const ready = acks.every(Boolean);
  const premium = revisedTerms ? "₹44,500" : "₹44,200";
  const room = revisedTerms
    ? "₹3,000/day room cap"
    : say("no room-rent cap", "koi room-rent cap nahi");
  useEffect(() => {
    if (!thread.current) return;
    if (
      consent === "idle" &&
      speaker === null &&
      !bonusAck &&
      !priceAck &&
      !question
    ) {
      const firstReply = thread.current.querySelector(".from-kamla");
      if (firstReply)
        thread.current.scrollTop +=
          firstReply.getBoundingClientRect().top -
          thread.current.getBoundingClientRect().top -
          6;
      return;
    }
    thread.current.scrollTop = thread.current.scrollHeight;
  }, [consent, speaker, bonusAck, priceAck, question, hindi]);

  function reset() {
    dispatch("reset");
    setSpeaker(null);
    setBonusAck(false);
    setPriceAck(false);
    setQuestion(false);
  }
  function askQuestion() {
    setQuestion(true);
    dispatch("reset");
  }
  return (
    <FamilyShell
      active="conversation"
      consent={consent}
      acknowledgements={acks}
      revisedTerms={revisedTerms}
    >
      <div className="family-page-heading">
        <span className="family-kicker">A conversation, not a form</span>
        <h1>
          {say(
            "Let’s talk it through, Kamla.",
            "Kamla, pehle baat kar lete hain.",
          )}
        </h1>
        <p>
          {say(
            "Take your time. Understand the terms, then make your own decision.",
            "Aaram se samjhein. Phir aap apna faisla lein.",
          )}
        </p>
        <div
          className="family-language"
          role="group"
          aria-label="Conversation language"
        >
          <span>Kamla, 63 · Choose your language</span>
          <button aria-pressed={!hindi} onClick={() => setHindi(false)}>
            English
          </button>
          <button aria-pressed={hindi} onClick={() => setHindi(true)}>
            Hindi (opt in)
          </button>
        </div>
      </div>
      <div className="family-conversation-layout">
        <section
          className="family-chat"
          aria-label="Conversation with Kamla"
          lang={hindi ? "hi-Latn" : "en"}
        >
          <div className="family-chat-header">
            <span className="family-chat-mark">
              <CoverageMark />
            </span>
            <div>
              <strong>Coverage & Kamla</strong>
              <span>
                {hindi ? "Hindi · opted in" : "English"} · Demo roleplay
              </span>
            </div>
            <MemberAvatar member="Kamla" />
          </div>
          <div
            className="family-role-picker"
            role="group"
            aria-label="Who is replying in this demo?"
          >
            <span>
              {say(
                "Who is replying in this demo?",
                "Demo mein kaun bol raha hai?",
              )}
            </span>
            <button
              aria-pressed={speaker === "Kamla"}
              onClick={() => setSpeaker("Kamla")}
            >
              Kamla
            </button>
            <button
              aria-pressed={speaker === "Anjali"}
              onClick={() => setSpeaker("Anjali")}
            >
              Anjali
            </button>
          </div>
          <div
            className="family-chat-thread"
            ref={thread}
            tabIndex={0}
            aria-label="Chat messages"
          >
            <ChatTurn speaker="Coverage">
              {say(
                "Kamla, Family Plus could increase your shared base cover from ₹5 lakh to ₹10 lakh.",
                "Kamla ji, Family Plus se aap dono ka base cover ₹5 lakh se ₹10 lakh ho sakta hai.",
              )}{" "}
              {revisedTerms
                ? say(
                    "The new terms have changed from the earlier proposal.",
                    "Lekin nayi terms pehle wale proposal se badal gayi hain.",
                  )
                : say(
                    "And remove the room-rent cap.",
                    "Aur room-rent cap hat jaayega.",
                  )}
            </ChatTurn>
            <ChatTurn speaker="Kamla" voice>
              {say(
                "Yes, but how much is the premium?",
                "Haan, lekin premium kitna hai?",
              )}
            </ChatTurn>
            <ChatTurn speaker="Coverage">
              {premium} {say("a year", "saal ka")} —{" "}
              {revisedTerms ? "₹5,600" : "₹5,300"}{" "}
              {say(
                "more than renewing at ₹38,900.",
                "renewal ke ₹38,900 se zyada.",
              )}{" "}
              {revisedTerms
                ? say(
                    "There is now a ₹3,000/day room cap. This misses your no-cap preference. Your earlier yes does not apply.",
                    "Room par ab ₹3,000/day ka cap hai. Yeh aapki no-cap preference ko meet nahi karta. Purani haan is par lagu nahi hoti.",
                  )
                : say(
                    "No room cap, no co-pay. Kokilaben Hospital is in the demo quote’s network.",
                    "No room cap, no co-pay. Kokilaben Hospital demo quote ke network mein hai.",
                  )}{" "}
              {say(
                "Your question does not count as confirmation.",
                "Aapka sawaal haan nahi maana gaya.",
              )}
            </ChatTurn>
            <ChatTurn speaker="Coverage">
              {say(
                "Served waits carry on the first ₹5 lakh. New waits apply to the extra ₹5 lakh. The ₹3 lakh bonus transfer is unresolved. Underwriting could change the final premium.",
                "Pehle ₹5 lakh par purane waiting periods ka credit rahega. Extra ₹5 lakh par naye waits lagenge. ₹3 lakh bonus ka transfer abhi clear nahi hai. Underwriting se final premium badal sakta hai.",
              )}
            </ChatTurn>
            {speaker === "Anjali" && (
              <ChatTurn speaker="Coverage">
                {say(
                  "Anjali, you can help, but cannot approve for Kamla. Kamla must answer for herself.",
                  "Anjali, aap madad kar sakti hain, lekin Kamla ke liye approve nahi kar sakti. Kamla ji ko khud jawab dena hoga.",
                )}
              </ChatTurn>
            )}
            {bonusAck && (
              <ChatTurn speaker="Kamla">
                {say(
                  "I understand — the ₹3 lakh bonus transfer is still unresolved.",
                  "Samajh gayi — ₹3 lakh bonus transfer abhi confirm nahi hai.",
                )}
              </ChatTurn>
            )}
            {priceAck && (
              <ChatTurn speaker="Kamla">
                {say(
                  "I understand — the final premium has not been verified.",
                  "Samajh gayi — final premium abhi verify nahi hua hai.",
                )}
              </ChatTurn>
            )}
            {question && (
              <>
                <ChatTurn speaker="Kamla" voice>
                  {say(
                    "Yes, but how much is the premium?",
                    "Haan, lekin premium kitna hai?",
                  )}
                </ChatTurn>
                <ChatTurn speaker="Coverage">
                  {premium}{" "}
                  {say(
                    "a year. I’ve answered the question; it is not confirmation. Please give a separate yes if you wish to consider the proposal.",
                    "saal ka. Sawaal ka jawab diya hai; abhi koi confirmation nahi liya. Aage badhna ho toh alag se haan boliye.",
                  )}
                </ChatTurn>
              </>
            )}
            {(consent === "readback" || consent === "confirmed") && (
              <>
                <ChatTurn speaker="Kamla">
                  {say("Yes, read it back.", "Haan, terms dobara sunaaiye.")}
                </ChatTurn>
                <div className="family-readback-label">
                  Step 2 of 2 · Read-back
                </div>
                <ChatTurn speaker="Coverage" voice>
                  {premium}{" "}
                  {say(
                    "a year. ₹10 lakh shared base cover for Kamla and Suresh;",
                    "saal ka. Kamla aur Suresh ke liye ₹10 lakh shared base cover;",
                  )}{" "}
                  {room}, no co-pay.{" "}
                  {say(
                    "Kokilaben Hospital is in the demo network. Served waits carry on the first ₹5 lakh; on the extra ₹5 lakh, initial waiting is 30 days, pre-existing illness 36 months and specific illness 24 months. Bonus transfer and final underwriting are unresolved. Is this what you understood?",
                    "Kokilaben Hospital demo network mein. Purane ₹5 lakh par waits ka credit; extra ₹5 lakh par initial 30 days, pre-existing illness 36 months aur specific illness 24 months ke waits. Bonus transfer aur final underwriting unresolved hain. Kya aapne yahi samjha?",
                  )}
                </ChatTurn>
              </>
            )}
            {consent === "confirmed" && (
              <>
                <ChatTurn speaker="Kamla" voice>
                  {say("Yes, these terms are right.", "Haan, sahi hai.")}
                </ChatTurn>
                <ChatTurn speaker="Coverage">
                  {say(
                    "Understood. Demo read-back confirmed. Payment is still paused. Final insurer terms, verified identity and separate payment permission are still needed.",
                    "Theek hai. Demo read-back confirmed. Payment abhi bhi paused hai. Pehle final insurer terms, identity aur alag payment permission chahiye.",
                  )}
                </ChatTurn>
              </>
            )}
            {consent === "declined" && (
              <>
                <ChatTurn speaker="Kamla">
                  {say(
                    "No, I don’t want to proceed.",
                    "Nahi, aage nahi badhna.",
                  )}
                </ChatTurn>
                <ChatTurn speaker="Coverage">
                  {say(
                    "Your decision is respected. Proposal declined in roleplay. Current renewal at ₹38,900 remains the fallback. It keeps ₹5 lakh base cover and a ₹5,000/day room cap.",
                    "Aapka faisla. Proposal declined in roleplay. Current renewal at ₹38,900 remains the fallback. Usmein ₹5 lakh base cover aur ₹5,000/day room cap rahega.",
                  )}
                </ChatTurn>
              </>
            )}
            {consent === "changed" && (
              <ChatTurn speaker="Coverage">
                Approval invalidated. Demo variation: premium ₹44,200 → ₹44,500;
                room rent No cap → ₹3,000/day. Earlier confirmation cannot
                approve these changed terms. ₹0 charged.
              </ChatTurn>
            )}
          </div>
          <div className="family-chat-replies" aria-label="Your demo replies">
            {(consent === "idle" || consent === "readback") && (
              <>
                <span className="family-reply-caption">
                  {say(
                    "Confirm in your own words",
                    "Apne words mein confirm karein",
                  )}
                </span>
                <div className="family-risk-replies">
                  <button
                    aria-pressed={bonusAck}
                    onClick={() => setBonusAck(!bonusAck)}
                  >
                    {say(
                      "Bonus transfer is still unresolved",
                      "Bonus transfer abhi clear nahi hai",
                    )}{" "}
                    {bonusAck && "✓"}
                  </button>
                  <button
                    aria-pressed={priceAck}
                    onClick={() => setPriceAck(!priceAck)}
                  >
                    {say(
                      "Final premium is not verified",
                      "Final premium abhi verify nahi hua",
                    )}{" "}
                    {priceAck && "✓"}
                  </button>
                </div>
                <div className="family-chat-actions">
                  <button
                    className="family-button"
                    disabled={!ready}
                    onClick={() =>
                      dispatch(consent === "idle" ? "start" : "confirm")
                    }
                  >
                    {consent === "idle"
                      ? say("Yes, read it back", "Haan, terms dobara sunaaiye")
                      : say("Yes, these terms are right", "Haan, sahi hai")}
                    <span aria-hidden="true">→</span>
                  </button>
                  <button
                    className="family-quiet-button"
                    onClick={() => dispatch("decline")}
                  >
                    {say(
                      "No, I don’t want to proceed",
                      "Nahi, aage nahi badhna",
                    )}
                  </button>
                </div>
                <button className="family-question-reply" onClick={askQuestion}>
                  {say(
                    "Yes, but how much is the premium?",
                    "Haan, lekin premium kitna hai?",
                  )}
                </button>
              </>
            )}
            {consent === "confirmed" && (
              <p className="family-confirmed" role="status">
                ✓ Demo read-back confirmed · Payment paused
              </p>
            )}
            {consent === "declined" && (
              <p role="status">
                {say(
                  "Your decision is respected.",
                  "Aapka faisla respect kiya gaya.",
                )}
              </p>
            )}
            <button className="family-reset" onClick={reset}>
              Reset local rehearsal
            </button>
          </div>
        </section>
        <aside className="family-conversation-aside">
          <div className="family-conversation-summary">
            <span className="family-kicker">
              {revisedTerms
                ? "Changed terms · Demo variation"
                : "What you’re discussing"}
            </span>
            <h2>
              Suraksha
              <br />
              Family Plus
            </h2>
            <div className="family-conversation-price">
              {premium}
              <span>/ year</span>
            </div>
            <ul>
              <li>₹10 lakh shared cover</li>
              <li>
                {revisedTerms
                  ? "₹3,000/day room cap"
                  : "Any room · no rent cap"}
              </li>
              <li>No co-pay</li>
              <li>Kokilaben in demo network</li>
            </ul>
            <Link href="/recommendation">
              {revisedTerms
                ? "See the original proposal →"
                : "See the before & after →"}
            </Link>
          </div>
          <div className="family-payment-paused">
            <span className="family-lock" aria-hidden="true">
              ⌑
            </span>
            <h3>Your money stays with you.</h3>
            <p>₹0 charged. No order created.</p>
            <button className="family-button secondary" disabled>
              Checkout unavailable
            </button>
            <p className="family-small">
              Local roleplay only. No real voice captured or identity verified.
            </p>
          </div>
          {!revisedTerms && (
            <Link
              className="family-change-example"
              href="/payment-stopped"
              onClick={() => dispatch("change")}
            >
              Try changed terms <span aria-hidden="true">→</span>
            </Link>
          )}
        </aside>
      </div>
    </FamilyShell>
  );
}
