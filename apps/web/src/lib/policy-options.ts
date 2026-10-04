import data from "./policy-options-catalogue.json";

export type PolicyOption = {
  id: string;
  kind: "life" | "health";
  provider: string;
  product: string;
  uin: string;
  product_url: string;
  checked_on: string;
  scope: string;
  evidence_status:
    | "wording_captured"
    | "brochure_captured"
    | "verification_pending";
  notes: string[];
  facts: { label: string; value: string; pages: number[]; source: number }[];
  sources: {
    label: string;
    url: string;
    capture_status: string;
    sha256: string | null;
    pages: number | null;
    uin_verified_in_capture: boolean;
  }[];
  personalised_premium: null;
  quote_obtained: false;
  final_offer_verified: false;
  new_business_availability_verified: false;
};
export const policyOptions = data as PolicyOption[];
export const evidenceLabels = {
  wording_captured: "Wording captured · UIN checked",
  brochure_captured: "Brochure captured · contract needed",
  verification_pending: "Document verification incomplete",
};
export const withdrawnAxisUin = "104N127V05";
export const axisWithdrawalSource =
  "https://www.axismaxlife.com/customer-servicing/withdrawn-plans";
export const isWithdrawnAxisVersion = (uin: string | undefined) =>
  uin?.replace(/\s+/g, "").toUpperCase() === withdrawnAxisUin;
