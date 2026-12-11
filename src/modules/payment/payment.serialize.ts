import type { Long } from "mongodb";

import type { Payment } from "./payment.model.ts";

/** Normalized, JSON-safe payment representation returned by the API. */
export interface PaymentResponse {
  _id: string;
  bookingId: string;
  provider: "SSLCOMMERZ";
  providerTransactionId: string;
  providerValidationId: string | null;
  status: "SUCCEEDED";
  amount: {
    amountMinor: number;
    currency: "BDT";
  };
  receivedAt: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * BSON `Long` has no `toJSON`, so returning a raw payment serializes
 * `amountMinor` as `{ low, high, unsigned }`. We convert it to a plain integer
 * (BDT minor units) so the API matches the booking representation.
 *
 * BDT amounts are far below `Number.MAX_SAFE_INTEGER`. If a value ever falls
 * outside the safe integer range, `Long.toNumber()` would be lossy, so we
 * refuse to serialize it rather than return an inaccurate amount.
 */
function longToMinorNumber(value: Long): number {
  const asNumber = value.toNumber();
  if (!Number.isSafeInteger(asNumber)) {
    throw new Error(
      "Payment amount is outside the safe integer range and cannot be serialized exactly.",
    );
  }
  return asNumber;
}

export function serializePayment(payment: Payment): PaymentResponse {
  return {
    _id: payment._id.toHexString(),
    bookingId: payment.bookingId.toHexString(),
    provider: payment.provider,
    providerTransactionId: payment.providerTransactionId,
    providerValidationId: payment.providerValidationId ?? null,
    status: payment.status,
    amount: {
      amountMinor: longToMinorNumber(payment.amount.amountMinor),
      currency: payment.amount.currency,
    },
    receivedAt: payment.receivedAt.toISOString(),
    createdAt: payment.createdAt.toISOString(),
    updatedAt: payment.updatedAt.toISOString(),
  };
}