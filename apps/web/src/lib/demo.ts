import snapshot from "./demo-snapshot.json";

export { snapshot };
export const formatINR = (paise: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: paise % 100 ? 2 : 0,
    minimumFractionDigits: paise % 100 ? 2 : 0,
  }).format(paise / 100);

export const quotes = [
  {
    id: "renew",
    route: "RENEW",
    name: "Family Floater",
    insurer: "Suraksha Health",
    premium: 3890000,
    cover: 50000000,
    room: "₹5,000 / day",
    copay: "None",
    hospital: true,
    label: "Continuity fallback",
    status: "Doesn't meet preferences",
    reasons: [
      "Keeps all existing continuity and bonus.",
      "Cover stays below your ₹10 lakh minimum.",
      "Room cap can lead to proportionate deductions.",
    ],
    continuity: "All served waiting periods and accrued bonus carry forward.",
    unknown: "No unknowns in this snapshot.",
  },
  {
    id: "migrate",
    route: "MIGRATE",
    name: "Family Plus",
    insurer: "Suraksha Health",
    premium: 4420000,
    cover: 100000000,
    room: "No cap",
    copay: "None",
    hospital: true,
    label: "Recommended",
    status: "Meets stated preferences",
    reasons: [
      "Doubles base cover to ₹10 lakh, within budget.",
      "Removes the room-rent cap and related deductions.",
      "Retains access to Kokilaben Hospital.",
    ],
    continuity:
      "Served waits carry on the first ₹5 lakh. New waits apply to the extra ₹5 lakh.",
    unknown:
      "₹3 lakh bonus transfer is unresolved. Enhanced cover may require underwriting and change the final premium.",
  },
  {
    id: "nirmal",
    route: "PORT",
    name: "Arogya Shield",
    insurer: "Nirmal General",
    premium: 3990000,
    cover: 100000000,
    room: "No cap",
    copay: "None",
    hospital: true,
    label: "Alternative",
    status: "Savings rule fails",
    reasons: [
      "Meets cover, room and hospital preferences.",
      "Costs ₹1,000 more than current renewal.",
      "Porting requires at least 15% savings for this household.",
    ],
    continuity:
      "Credit on prior cover plus bonus (₹8 lakh); new waits on the remaining ₹2 lakh. Bonus itself does not continue.",
    unknown:
      "New insurer underwriting is required; the premium may be loaded or the proposal declined.",
  },
  {
    id: "sahyog",
    route: "PORT",
    name: "Senior Care Plus",
    insurer: "Sahyog Health",
    premium: 3120000,
    cover: 100000000,
    room: "Single private room",
    copay: "20% mandatory",
    hospital: false,
    label: "Alternative",
    status: "Hospital preference fails",
    reasons: [
      "Saves 19.8% against the renewal quote.",
      "Kokilaben is not listed in the cashless network.",
      "20% co-pay applies to both members; proportionate deductions still apply.",
    ],
    continuity:
      "Credit on prior cover plus bonus; new waits apply on the remainder.",
    unknown: "Underwriting is required.",
  },
] as const;

export type ConsentState =
  "idle" | "readback" | "confirmed" | "declined" | "changed";
export type ConsentAction =
  "start" | "confirm" | "decline" | "change" | "reset";
export function consentReducer(
  state: ConsentState,
  action: ConsentAction,
): ConsentState {
  if (action === "reset") return "idle";
  if (action === "change") return "changed";
  if (action === "decline") return "declined";
  if (action === "start" && state === "idle") return "readback";
  if (action === "confirm" && state === "readback") return "confirmed";
  return state;
}
