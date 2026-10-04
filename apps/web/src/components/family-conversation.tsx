"use client";

import Link from "next/link";
import { ReactNode, useEffect, useReducer, useRef, useState } from "react";
import { consentReducer } from "@/lib/demo";
import { CoverageMark, FamilyShell, MemberAvatar } from "./family-shell";

export function VoiceNote({ children }: { children: ReactNode }) {
  const bars = [10, 18, 13, 27, 19, 32, 22, 14, 25, 35, 20, 29, 15, 23, 34, 18, 27, 13, 22, 31, 17, 25, 12, 20];
  return <div className="family-voice"><div className="family-wave" aria-hidden="true"><span className="family-voice-icon">♪</span>{bars.map((height, i) => <i key={i} style={{ height }}/>)}</div><span className="family-voice-label">Voice-note illustration · demo transcript</span><p>{children}</p></div>;
}

function ChatTurn({ speaker, children, voice = false }: { speaker: "Coverage" | "Kamla"; children: ReactNode; voice?: boolean }) {
  return <div className={`family-chat-turn ${speaker === "Kamla" ? "from-kamla" : "from-coverage"}`}>
    <span className="family-speaker">{speaker}</span>
    <div className="family-bubble">{voice ? <VoiceNote>{children}</VoiceNote> : <p>{children}</p>}</div>
  </div>;
}

export function FamilyConversation({ revisedTerms = false }: { revisedTerms?: boolean }) {
  const [consent, dispatch] = useReducer(consentReducer, "idle");
  const [speaker, setSpeaker] = useState<"Kamla" | "Anjali" | null>(null);
  const [bonusAck, setBonusAck] = useState(false);
  const [priceAck, setPriceAck] = useState(false);
  const [question, setQuestion] = useState(false);
  const thread = useRef<HTMLDivElement>(null);
  const acks = [bonusAck, priceAck, speaker === "Kamla"];
  const ready = acks.every(Boolean);
  const premium = revisedTerms ? "₹44,500" : "₹44,200";
  const room = revisedTerms ? "₹3,000/day room cap" : "koi room-rent cap nahi";
  useEffect(() => {
    if (consent === "idle" && speaker === null && !bonusAck && !priceAck && !question) return;
    if (thread.current) thread.current.scrollTop = thread.current.scrollHeight;
  }, [consent, speaker, bonusAck, priceAck, question]);
  function reset() {
    dispatch("reset"); setSpeaker(null); setBonusAck(false); setPriceAck(false); setQuestion(false);
  }
  function askQuestion() { setQuestion(true); dispatch("reset"); }
  return <FamilyShell active="conversation" consent={consent} acknowledgements={acks}>
    <div className="family-page-heading"><span className="family-kicker">A conversation, not a form</span><h1>Kamla, pehle baat kar lete hain.</h1><p>Aaram se samjhein. Phir aap apna faisla lein.</p></div>
    <div className="family-conversation-layout">
      <section className="family-chat" aria-label="Conversation with Kamla" lang="hi-Latn">
        <div className="family-chat-header"><span className="family-chat-mark"><CoverageMark/></span><div><strong>Coverage & Kamla</strong><span>Hindi + English · Demo roleplay</span></div><MemberAvatar member="Kamla"/></div>
        <div className="family-role-picker" role="group" aria-label="Who is replying in this demo?"><span>Demo mein kaun bol raha hai?</span><button aria-pressed={speaker === "Kamla"} onClick={() => setSpeaker("Kamla")}>Kamla</button><button aria-pressed={speaker === "Anjali"} onClick={() => setSpeaker("Anjali")}>Anjali</button></div>
        <div className="family-chat-thread" ref={thread} tabIndex={0} aria-label="Chat messages">
          <ChatTurn speaker="Coverage">Kamla ji, Family Plus se aap dono ka base cover ₹5 lakh se ₹10 lakh ho sakta hai. {revisedTerms ? "Lekin nayi terms pehle wale proposal se badal gayi hain." : "Aur room-rent cap hat jaayega."}</ChatTurn>
          <ChatTurn speaker="Kamla" voice>Haan, lekin premium kitna hai?</ChatTurn>
          <ChatTurn speaker="Coverage">{premium} saal ka — renewal ke ₹38,900 se {revisedTerms ? "₹5,600" : "₹5,300"} zyada. {revisedTerms ? "Room par ab ₹3,000/day ka cap hai. Yeh aapki no-cap preference ko meet nahi karta. Purani haan is par lagu nahi hoti." : "No room cap, no co-pay. Kokilaben Hospital demo quote ke network mein hai."} Aapka sawaal haan nahi maana gaya.</ChatTurn>
          <ChatTurn speaker="Coverage">Pehle ₹5 lakh par purane waiting periods ka credit rahega. Extra ₹5 lakh par naye waits lagenge. ₹3 lakh bonus ka transfer abhi clear nahi hai. Underwriting se final premium badal sakta hai.</ChatTurn>
          {speaker === "Anjali" && <ChatTurn speaker="Coverage">Anjali, aap madad kar sakti hain, lekin Kamla ke liye approve nahi kar sakti. Kamla ji ko khud jawab dena hoga.</ChatTurn>}
          {bonusAck && <ChatTurn speaker="Kamla">Samajh gayi — ₹3 lakh bonus transfer abhi confirm nahi hai.</ChatTurn>}
          {priceAck && <ChatTurn speaker="Kamla">Samajh gayi — final premium abhi verify nahi hua hai.</ChatTurn>}
          {question && <><ChatTurn speaker="Kamla" voice>Haan, lekin premium kitna hai?</ChatTurn><ChatTurn speaker="Coverage">{premium} saal ka. Sawaal ka jawab diya hai; abhi koi confirmation nahi liya. Aage badhna ho toh alag se haan boliye.</ChatTurn></>}
          {(consent === "readback" || consent === "confirmed") && <><ChatTurn speaker="Kamla">Haan, terms dobara sunaaiye.</ChatTurn><div className="family-readback-label">Step 2 of 2 · Read-back</div><ChatTurn speaker="Coverage" voice>{premium} saal ka. Kamla aur Suresh ke liye ₹10 lakh shared base cover; {room}, no co-pay. Kokilaben Hospital demo network mein. Purane ₹5 lakh par waits ka credit; extra ₹5 lakh par initial 30 days, pre-existing illness 36 months aur specific illness 24 months ke waits. Bonus transfer aur final underwriting unresolved hain. Kya aapne yahi samjha?</ChatTurn></>}
          {consent === "confirmed" && <><ChatTurn speaker="Kamla" voice>Haan, sahi hai.</ChatTurn><ChatTurn speaker="Coverage">Theek hai. Demo read-back confirmed. Payment abhi bhi paused hai. Pehle final insurer terms, identity aur alag payment permission chahiye.</ChatTurn></>}
          {consent === "declined" && <><ChatTurn speaker="Kamla">Nahi, aage nahi badhna.</ChatTurn><ChatTurn speaker="Coverage">Aapka faisla. Proposal declined in roleplay. Current renewal at ₹38,900 remains the fallback. Usmein ₹5 lakh base cover aur ₹5,000/day room cap rahega.</ChatTurn></>}
          {consent === "changed" && <ChatTurn speaker="Coverage">Approval invalidated. Demo variation: premium ₹44,200 → ₹44,500; room rent No cap → ₹3,000/day. Earlier confirmation cannot approve these changed terms. ₹0 charged.</ChatTurn>}
        </div>
        <div className="family-chat-replies" aria-label="Your demo replies">
          {(consent === "idle" || consent === "readback") && <>
            <span className="family-reply-caption">Apne words mein confirm karein</span>
            <div className="family-risk-replies"><button aria-pressed={bonusAck} onClick={() => setBonusAck(!bonusAck)}>Bonus transfer abhi clear nahi hai {bonusAck && "✓"}</button><button aria-pressed={priceAck} onClick={() => setPriceAck(!priceAck)}>Final premium abhi verify nahi hua {priceAck && "✓"}</button></div>
            <div className="family-chat-actions"><button className="family-button" disabled={!ready} onClick={() => dispatch(consent === "idle" ? "start" : "confirm")}>{consent === "idle" ? "Haan, terms dobara sunaaiye" : "Haan, sahi hai"}<span aria-hidden="true">→</span></button><button className="family-quiet-button" onClick={() => dispatch("decline")}>Nahi, aage nahi badhna</button></div>
            <button className="family-question-reply" onClick={askQuestion}>Haan, lekin premium kitna hai?</button>
          </>}
          {consent === "confirmed" && <p className="family-confirmed" role="status">✓ Demo read-back confirmed · Payment paused</p>}
          {consent === "declined" && <p role="status">Aapka faisla respect kiya gaya.</p>}
          <button className="family-reset" onClick={reset}>Reset local rehearsal</button>
        </div>
      </section>
      <aside className="family-conversation-aside">
        <div className="family-conversation-summary"><span className="family-kicker">What you’re discussing</span><h2>Suraksha<br/>Family Plus</h2><div className="family-conversation-price">{premium}<span>/ year</span></div><ul><li>₹10 lakh shared cover</li><li>{revisedTerms ? "₹3,000/day room cap" : "Any room · no rent cap"}</li><li>No co-pay</li><li>Kokilaben in demo network</li></ul><Link href="/recommendation">See the before & after →</Link></div>
        <div className="family-payment-paused"><span className="family-lock" aria-hidden="true">⌑</span><h3>Your money stays with you.</h3><p>₹0 charged. No order created.</p><button className="family-button secondary" disabled>Checkout unavailable</button><p className="family-small">Local roleplay only. No real voice captured or identity verified.</p></div>
        {!revisedTerms && <button className="family-change-example" onClick={() => dispatch("change")}>Try changed terms <span aria-hidden="true">→</span></button>}
      </aside>
    </div>
  </FamilyShell>;
}
