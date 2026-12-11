import { randomUUID } from "node:crypto";
import { Long, ObjectId } from "mongodb";

import { bookingsCollection } from "../booking/booking.model.ts";
import { client } from "../../config/db.ts";
import { trainCollection } from "../train/train.model.ts";
import trainService from "../train/train.service.ts";
import { parseBdtMajorToMinor } from "./payment.amount.ts";
import { paymentsCollection } from "./payment.model.ts";
import {
  initSslcommerzCheckout,
  isSslcommerzConfigured,
  validateSslcommerzPayment,
} from "./sslcommerz.client.ts";
import { isValidValId } from "./sslcommerz.val-id.ts";

const REFUND_NOTICE_CODE = "REFUND_48H" as const;

const loadAllPayments = async () => {
  const cursor = paymentsCollection.find();
  const result = await cursor.toArray();
  return result;
};

export type InitCheckoutResult =
  | { status: "initiated"; gatewayUrl: string }
  | { status: "booking_not_found" }
  | { status: "booking_not_pending" }
  | { status: "train_not_found" }
  | { status: "not_configured" }
  | { status: "gateway_error" };

const initCheckout = async (
  bookingId: string,
  userId: string,
): Promise<InitCheckoutResult> => {
  if (!ObjectId.isValid(bookingId)) {
    return { status: "booking_not_found" };
  }

  const booking = await bookingsCollection.findOne({
    _id: new ObjectId(bookingId),
    userId,
  });
  if (!booking) {
    return { status: "booking_not_found" };
  }

  if (booking.status !== "PENDING_PAYMENT") {
    return { status: "booking_not_pending" };
  }

  const train = await trainService.findTrainById(booking.trainId);
  if (!train) {
    return { status: "train_not_found" };
  }

  const amountMinor = train.fare.amountMinor * booking.quantity;
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    return { status: "gateway_error" };
  }
  const totalAmount = Number((amountMinor / 100).toFixed(2));

  if (!isSslcommerzConfigured()) {
    return { status: "not_configured" };
  }

  const serverHost = process.env.SERVER_HOST_URL ?? "http://localhost:5000";

  try {
    const gatewayUrl = await initSslcommerzCheckout({
      totalAmount,
      tranId: booking.providerTransactionId,
      successUrl: `${serverHost}/api/v1/payment/success`,
      failUrl: `${serverHost}/api/v1/payment/fail`,
      cancelUrl: `${serverHost}/api/v1/payment/cancel`,
      ipnUrl: `${serverHost}/api/v1/payment/ipn`,
      customerName: "Passenger",
      customerEmail: "passenger@example.com",
    });
    return { status: "initiated", gatewayUrl };
  } catch {
    return { status: "gateway_error" };
  }
};

export type ProcessNotificationResult =
  | { status: "confirmed" }
  | { status: "paid_unconfirmed" }
  | { status: "already_final" }
  | { status: "unknown_transaction" }
  | { status: "verification_failed" }
  | { status: "amount_mismatch" }
  | { status: "not_configured" }
  | { status: "provider_error" };

const hasErrorLabel = (error: unknown, label: string): boolean =>
  typeof error === "object" &&
  error !== null &&
  "hasErrorLabel" in error &&
  typeof (error as { hasErrorLabel?: unknown }).hasErrorLabel === "function" &&
  (error as { hasErrorLabel: (l: string) => boolean }).hasErrorLabel(label);

const isDuplicateKey = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  (error as { code?: unknown }).code === 11000;

const isRetryableTransactionError = (error: unknown): boolean =>
  isDuplicateKey(error) ||
  (typeof error === "object" &&
    error !== null &&
    "code" in error &&
    ((error as { code?: unknown }).code === 112 ||
      (error as { code?: unknown }).code === 251)) ||
  hasErrorLabel(error, "TransientTransactionError") ||
  hasErrorLabel(error, "UnknownTransactionCommitResult") ||
  (error instanceof Error && error.message === "BOOKING_NOT_PENDING");

type FinalizeOutcome =
  | "confirmed"
  | "paid_unconfirmed"
  | "already_final"
  | "retry_exhausted";

interface FinalizeParams {
  bookingId: ObjectId;
  tranId: string;
  valId: string;
  amountMinor: number;
}

type TransactionalOutcome = "confirmed" | "paid_unconfirmed" | "already_final";

/**
 * Performs payment finalization in a single transaction: ensure the payment
 * record exists (idempotency lock), atomically reserve capacity, and move the
 * booking to a terminal state. All operations share the same session.
 */
async function runFinalizeTransaction(
  params: FinalizeParams,
): Promise<TransactionalOutcome> {
  const session = client.startSession();

  try {
    return await session.withTransaction(async (): Promise<TransactionalOutcome> => {
      const booking = await bookingsCollection.findOne(
        { _id: params.bookingId },
        { session },
      );
      if (!booking) {
        throw new Error("BOOKING_NOT_FOUND");
      }

      // Never re-finalize a terminal booking.
      if (booking.status !== "PENDING_PAYMENT") {
        return "already_final";
      }

      // Idempotency lock: insert the payment only if it does not exist yet.
      const existingPayment = await paymentsCollection.findOne(
        { providerTransactionId: params.tranId },
        { session },
      );
      if (!existingPayment) {
        await paymentsCollection.insertOne(
          {
            _id: new ObjectId(),
            bookingId: booking._id,
            provider: "SSLCOMMERZ",
            providerTransactionId: params.tranId,
            providerValidationId: params.valId,
            status: "SUCCEEDED",
            amount: {
              amountMinor: Long.fromNumber(params.amountMinor),
              currency: "BDT",
            },
            receivedAt: new Date(),
            createdAt: new Date(),
            updatedAt: new Date(),
          },
          { session },
        );
      }

      const now = new Date();

      // Atomic capacity guard: the ONLY place confirmedCount increases.
      const capacity = await trainCollection.updateOne(
        {
          _id: booking.trainId,
          $expr: {
            $lte: [
              { $add: ["$confirmedCount", booking.quantity] },
              "$capacity",
            ],
          },
        },
        { $inc: { confirmedCount: booking.quantity } },
        { session },
      );

      const confirmed = capacity.modifiedCount === 1;
      const terminal = confirmed
        ? {
            status: "CONFIRMED" as const,
            bookingReference: `REF-${randomUUID()}`,
            confirmedAt: now,
            refundNotice: null,
          }
        : {
            status: "PAID_UNCONFIRMED" as const,
            bookingReference: null,
            confirmedAt: null,
            refundNotice: { code: REFUND_NOTICE_CODE, shownAt: now },
          };

      const updated = await bookingsCollection.updateOne(
        { _id: booking._id, status: "PENDING_PAYMENT" },
        {
          $set: {
            ...terminal,
            totalPaid: { amountMinor: params.amountMinor, currency: "BDT" },
            paymentSucceededAt: now,
            updatedAt: now,
          },
        },
        { session },
      );

      // A concurrent transaction already finalized this booking: abort so the
      // capacity increment in this attempt is rolled back.
      if (updated.modifiedCount !== 1) {
        throw new Error("BOOKING_NOT_PENDING");
      }

      return confirmed ? "confirmed" : "paid_unconfirmed";
    });
  } finally {
    await session.endSession();
  }
}

/**
 * Finalizes a verified payment with bounded retries. Duplicate-key / transient
 * conflicts re-read state; if the booking is terminal we stop (no double
 * increment). If a payment exists but the booking is still PENDING, we retry
 * finalization (reconciliation).
 */
async function finalizePayment(params: FinalizeParams): Promise<FinalizeOutcome> {
  const MAX_ATTEMPTS = 5;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      return await runFinalizeTransaction(params);
    } catch (error) {
      if (!isRetryableTransactionError(error)) {
        throw error;
      }

      const booking = await bookingsCollection.findOne({ _id: params.bookingId });
      if (!booking) {
        throw error;
      }
      if (booking.status !== "PENDING_PAYMENT") {
        return "already_final";
      }
      // Still pending -> retry finalization (may reconcile an existing payment).
    }
  }

  const booking = await bookingsCollection.findOne({ _id: params.bookingId });
  if (booking && booking.status !== "PENDING_PAYMENT") {
    return "already_final";
  }
  return "retry_exhausted";
}

/**
 * Verifies a success/IPN notification (outside any DB transaction) and then
 * finalizes the booking transactionally. Stage 5 owns booking status and
 * capacity; no automatic refund is performed.
 */
const processNotification = async (
  notification: Record<string, unknown>,
): Promise<ProcessNotificationResult> => {
  const valId = notification.val_id;
  if (!isValidValId(valId)) {
    // Reject empty/oversized/malformed ids before any provider call or write.
    return { status: "verification_failed" };
  }

  if (!isSslcommerzConfigured()) {
    return { status: "not_configured" };
  }

  // Provider validation happens OUTSIDE the DB transaction.
  let validation: Record<string, unknown>;
  try {
    validation = await validateSslcommerzPayment(valId);
  } catch {
    return { status: "provider_error" };
  }

  const providerStatus = validation.status;
  if (providerStatus !== "VALID" && providerStatus !== "VALIDATED") {
    return { status: "verification_failed" };
  }

  // Use ONLY the validated response's transaction id — never the request body.
  const tranId =
    typeof validation.tran_id === "string" && validation.tran_id.length > 0
      ? validation.tran_id
      : null;
  if (!tranId) {
    return { status: "verification_failed" };
  }

  const booking = await bookingsCollection.findOne({
    providerTransactionId: tranId,
  });
  if (!booking) {
    return { status: "unknown_transaction" };
  }

  const train = await trainService.findTrainById(booking.trainId);
  if (!train) {
    return { status: "unknown_transaction" };
  }

  const amountMinor = train.fare.amountMinor * booking.quantity;
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    return { status: "amount_mismatch" };
  }

  const reportedMinor = parseBdtMajorToMinor(validation.amount);
  const reportedCurrency = validation.currency ?? validation.currency_type;
  if (
    reportedMinor === null ||
    reportedMinor !== amountMinor ||
    reportedCurrency !== "BDT"
  ) {
    return { status: "amount_mismatch" };
  }

  const outcome = await finalizePayment({
    bookingId: booking._id,
    tranId,
    valId,
    amountMinor,
  });

  switch (outcome) {
    case "confirmed":
      return { status: "confirmed" };
    case "paid_unconfirmed":
      return { status: "paid_unconfirmed" };
    case "already_final":
      return { status: "already_final" };
    case "retry_exhausted":
      return { status: "provider_error" };
  }
};

export default {
  loadAllPayments,
  initCheckout,
  processNotification,
};