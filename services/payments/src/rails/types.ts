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
  /** True when execute() should poll refresh() for up to 30 s (P3P debit status). */
  readonly pollOnExecute: boolean;
  /** True when a pending payment with no order/checkout_url recorded may safely re-run execute() (order creation is deduped on payment_id). */
  readonly resumable: boolean;
  execute(i: { payment: PaymentRow; mandate: MandateRow | null; grantToken: string | null }): Promise<RailResult>;
  /** Re-read the truth from Pine. null = unknown or transient failure: keep the stored state. */
  refresh(payment: PaymentRow): Promise<RailResult | null>;
  ping(): Promise<boolean>;
}
