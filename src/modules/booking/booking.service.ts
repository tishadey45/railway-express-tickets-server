import { randomUUID } from "node:crypto";
import { ObjectId, type Filter } from "mongodb";

import type { UserRole } from "../identity/user.model.ts";
import trainService from "../train/train.service.ts";
import bookingRepository from "./booking.repository.ts";
import { type Booking, type Ticket } from "./booking.model.ts";

const UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const isValidIdempotencyKey = (value: unknown): value is string =>
  typeof value === "string" && UUID_V4_PATTERN.test(value);

export interface CreateBookingInput {
  /** Better Auth user id, taken from the verified session. */
  userId: string;
  trainId: string;
  quantity: number;
  tickets: Ticket[];
  /** UUIDv4 Idempotency-Key from the request header. */
  idempotencyKey: string;
}

export type CreateBookingResult =
  | { status: "created"; booking: Booking }
  | { status: "replayed"; booking: Booking }
  | { status: "train_not_found" }
  | { status: "quantity_exceeds_availability"; remainingSeats: number }
  | { status: "idempotency_key_reuse" };

export interface BookingViewer {
  userId: string;
  role: UserRole;
}

export interface ListBookingsQuery {
  userId: string;
  role: UserRole;
  page: number;
  pageSize: number;
  /** Optional `?trainId=` (or `/train/:trainId`) filter. */
  trainId?: string;
}

export interface ListBookingsResult {
  bookings: Booking[];
  totalItems: number;
}

const normalizeTrainId = (value: string): string => value.trim().toLowerCase();

const sameTickets = (left: Ticket[], right: Ticket[]): boolean =>
  left.length === right.length &&
  left.every(
    (ticket, index) =>
      ticket.passengerName.trim() === right[index]?.passengerName.trim(),
  );

/**
 * A replay with the same key must match the original payload (trainId,
 * quantity, ordered tickets). A different payload means key reuse → 409.
 */
const existingSubmissionResult = (
  existing: Booking,
  input: CreateBookingInput,
): CreateBookingResult => {
  const sameSubmission =
    existing.userId === input.userId &&
    normalizeTrainId(existing.trainId) === normalizeTrainId(input.trainId) &&
    existing.quantity === input.quantity &&
    sameTickets(existing.tickets, input.tickets);

  return sameSubmission
    ? { status: "replayed", booking: existing }
    : { status: "idempotency_key_reuse" };
};

const createBooking = async (
  input: CreateBookingInput,
): Promise<CreateBookingResult> => {
  // Replay check first so a retried accepted request keeps its original
  // outcome even if the advisory remaining-seat figure has changed since.
  const existing = await bookingRepository.findByUserIdAndIdempotencyKey(
    input.userId,
    input.idempotencyKey,
  );
  if (existing) {
    return existingSubmissionResult(existing, input);
  }

  const train = await trainService.findTrainById(input.trainId);
  if (!train) {
    return { status: "train_not_found" };
  }

  // Advisory availability only (BINV-006): nothing is held or decremented
  // here. The authoritative check happens atomically after payment succeeds.
  const remainingSeats = Math.max(0, train.capacity - train.confirmedCount);
  if (input.quantity > remainingSeats) {
    return { status: "quantity_exceeds_availability", remainingSeats };
  }

  const now = new Date();
  // The booking document is built explicitly so a client cannot mass-assign
  // server-owned fields (userId, status, providerTransactionId, timestamps).
  const booking: Booking = {
    _id: new ObjectId(),
    userId: input.userId,
    trainId: input.trainId,
    providerTransactionId: `txn_${randomUUID()}`,
    idempotencyKey: input.idempotencyKey,
    status: "PENDING_PAYMENT",
    quantity: input.quantity,
    tickets: input.tickets,
    totalPaid: null,
    bookingReference: null,
    paymentSucceededAt: null,
    confirmedAt: null,
    refundNotice: null,
    createdAt: now,
    updatedAt: now,
  };

  try {
    await bookingRepository.insert(booking);
    return { status: "created", booking };
  } catch (error) {
    if (!bookingRepository.isDuplicateKeyError(error)) {
      throw error;
    }

    // A concurrent request with the same key won the insert.
    const raced = await bookingRepository.findByUserIdAndIdempotencyKey(
      input.userId,
      input.idempotencyKey,
    );
    if (!raced) {
      throw error;
    }

    return existingSubmissionResult(raced, input);
  }
};

const listMyBookings = async (userId: string): Promise<Booking[]> => {
  return bookingRepository.findMany({ userId });
};

/**
 * Role-scoped, paginated booking list. Passengers are always narrowed to
 * their own session user id; staff see every booking. `trainId` only narrows
 * the already-scoped query.
 */
const listBookings = async (
  query: ListBookingsQuery,
): Promise<ListBookingsResult> => {
  const skip = (query.page - 1) * query.pageSize;
  const filter: Filter<Booking> = {};

  if (query.role === "PASSENGER") {
    filter.userId = query.userId;
  }

  if (query.trainId) {
    filter.trainId = query.trainId;
  }

  const [bookings, totalItems] = await Promise.all([
    bookingRepository.findPage(filter, skip, query.pageSize),
    bookingRepository.count(filter),
  ]);

  return { bookings, totalItems };
};

/**
 * A Passenger may read only their own booking (another user's booking is
 * reported as missing → 404). Staff may read any existing booking.
 */
const getBookingForViewer = async (
  bookingId: string,
  viewer: BookingViewer,
): Promise<Booking | null> => {
  if (!ObjectId.isValid(bookingId)) {
    return null;
  }

  const booking = await bookingRepository.findById(new ObjectId(bookingId));
  if (!booking) {
    return null;
  }

  if (viewer.role === "PASSENGER" && booking.userId !== viewer.userId) {
    return null;
  }

  return booking;
};

export default {
  createBooking,
  listMyBookings,
  listBookings,
  getBookingForViewer,
};