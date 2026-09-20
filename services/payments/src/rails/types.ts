import type { MandateRow, PaymentRow, PaymentStatus } from "../store.js";

export interface RailResult {
  status: PaymentStatus;
  p3p_receipt?: string | null;
  pine_order_id?: string | null;
  checkout_url?: string | null;
  failure_code?: string | null;
}

export interface PayRail {
  /** P3P rails need an active mandate; checkout does not. */
  readonly needsMandate: boolean;
  execute(i: { payment: PaymentRow; mandate: MandateRow | null; grantToken: string | null }): Promise<RailResult>;
  ping(): Promise<boolean>;
}
