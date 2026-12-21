import { ObjectId } from "mongodb";

import { db } from "../../config/db.ts";

/** Approved MVP booking lifecycle states (reference: DOMAIN_MODEL VO-014). */
export const BOOKING_STATUSES = [
  "PENDING_PAYMENT",
  "CONFIRMED",
  "PAID_UNCONFIRMED",
] as const;

export type BookingStatus = (typeof BOOKING_STATUSES)[number];

/** One ticket per passenger. No seat/coach/class exists in MVP. */
export interface Ticket {
  passengerName: string;
}

/** Money in BDT minor units (paisa). Integer, never floating point. */
export interface Money {
  amountMinor: number;
  currency: "BDT";
}

/**
 * Set on a paid-but-unconfirmed booking. The user-facing message is rendered
 * from a server-side constant in a later stage, never stored here.
 */
export interface RefundNotice {
  code: "REFUND_48H";
  shownAt: Date;
}

export interface Booking {
  /** Application identifier. */
  _id: ObjectId;
  /** Better Auth user id (string). Owner of the booking. */
  userId: string;
  /** Matches the existing Train `_id` (a 24-char hex string). */
  trainId: string;
  /**
   * Server-generated opaque transaction id sent to SSLCommerz. Always present.
   * Kept separate from the client Idempotency-Key.
   */
  providerTransactionId: string;
  /**
   * Client-supplied UUIDv4 Idempotency-Key, stored once per created booking.
   * Optional because bookings created before P2 do not have it.
   */
  idempotencyKey?: string;
  status: BookingStatus;
  quantity: number;
  tickets: Ticket[];
  /** Absolute payment fact; present once payment success is recorded. */
  totalPaid: Money | null;
  /** Present only when status is CONFIRMED. */
  bookingReference: string | null;
  paymentSucceededAt: Date | null;
  confirmedAt: Date | null;
  refundNotice: RefundNotice | null;
  createdAt: Date;
  updatedAt: Date;
}

export const bookingsCollection = db.collection<Booking>("bookings");

/**
 * Creates the indexes the booking lifecycle and idempotency depend on.
 * Idempotent — safe to call on every startup.
 */
export async function ensureBookingIndexes(): Promise<void> {
  // Correlates a verified provider callback to its booking; also the
  // idempotency anchor (always present, so a plain unique index is correct).
  await bookingsCollection.createIndex(
    { providerTransactionId: 1 },
    { unique: true },
  );

  // Passenger's own booking history.
  await bookingsCollection.createIndex({ userId: 1, createdAt: -1 });

  // Staff filtering by train + status.
  await bookingsCollection.createIndex({ trainId: 1, status: 1 });

  // Staff status-filtered lists.
  await bookingsCollection.createIndex({ status: 1, createdAt: -1 });

  // Distinct reference per confirmed booking. Partial so pending /
  // paid-unconfirmed bookings (null/absent reference) never collide.
  await bookingsCollection.createIndex(
    { bookingReference: 1 },
    {
      unique: true,
      partialFilterExpression: { bookingReference: { $type: "string" } },
    },
  );

  // P2 idempotency: at most one booking per (passenger, Idempotency-Key).
  // Partial so bookings created before idempotency keys existed never collide.
  await bookingsCollection.createIndex(
    { userId: 1, idempotencyKey: 1 },
    {
      unique: true,
      partialFilterExpression: { idempotencyKey: { $type: "string" } },
    },
  );
}
