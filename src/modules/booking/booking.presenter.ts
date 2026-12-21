import type { Booking } from "./booking.model.ts";

/**
 * Public API shape of a booking. Built from an explicit whitelist so internal
 * fields (`idempotencyKey`, `providerTransactionId`) and any future internal
 * fields are never exposed by accident.
 */
export interface PublicBooking {
  _id: string;
  userId: string;
  trainId: string;
  status: Booking["status"];
  quantity: number;
  tickets: Booking["tickets"];
  totalPaid: Booking["totalPaid"];
  bookingReference: string | null;
  paymentSucceededAt: string | null;
  confirmedAt: string | null;
  refundNotice: { code: "REFUND_48H"; shownAt: string } | null;
  createdAt: string;
  updatedAt: string;
}

const toIso = (value: Date | string): string =>
  value instanceof Date ? value.toISOString() : new Date(value).toISOString();

const toIsoOrNull = (value: Date | string | null): string | null =>
  value === null ? null : toIso(value);

/** Maps a persisted booking to its public API representation. */
export function toPublicBooking(booking: Booking): PublicBooking {
  return {
    _id: booking._id.toHexString(),
    userId: booking.userId,
    trainId: booking.trainId,
    status: booking.status,
    quantity: booking.quantity,
    tickets: booking.tickets,
    totalPaid: booking.totalPaid,
    bookingReference: booking.bookingReference,
    paymentSucceededAt: toIsoOrNull(booking.paymentSucceededAt),
    confirmedAt: toIsoOrNull(booking.confirmedAt),
    refundNotice: booking.refundNotice
      ? {
          code: booking.refundNotice.code,
          shownAt: toIso(booking.refundNotice.shownAt),
        }
      : null,
    createdAt: toIso(booking.createdAt),
    updatedAt: toIso(booking.updatedAt),
  };
}

/** Maps a list of persisted bookings to their public API representations. */
export function toPublicBookings(bookings: Booking[]): PublicBooking[] {
  return bookings.map(toPublicBooking);
}