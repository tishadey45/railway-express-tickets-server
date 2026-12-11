import { Long, ObjectId } from "mongodb";
import { db } from "../../config/db.ts";

export type PaymentProvider = "SSLCOMMERZ";

export type PaymentTransactionStatus = "SUCCEEDED";

export type Currency = "BDT";

export interface Money {
  amountMinor: Long;
  currency: Currency;
}

export interface Payment {
  _id: ObjectId;

  bookingId: ObjectId;

  provider: PaymentProvider;

  providerTransactionId: string;

  providerValidationId?: string | null;

  status: PaymentTransactionStatus;

  amount: Money;

  receivedAt: Date;

  createdAt: Date;

  updatedAt: Date;
}

export const paymentsCollection = db.collection<Payment>("payments");

/**
 * Creates the indexes the payment record relies on. Idempotent — safe to call
 * on every startup.
 */
export async function ensurePaymentIndexes(): Promise<void> {
  // Idempotency guard for callbacks/IPNs: only one payment per provider
  // transaction can exist. A duplicate callback fails this and becomes a no-op.
  await paymentsCollection.createIndex(
    { providerTransactionId: 1 },
    { unique: true },
  );

  // Finding the payment record(s) for a booking.
  await paymentsCollection.createIndex({ bookingId: 1 });
}
