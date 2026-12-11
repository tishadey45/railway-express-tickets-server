import { randomUUID } from "node:crypto";
import { ObjectId } from "mongodb";

import trainService from "../train/train.service.ts";
import { bookingsCollection, type Booking, type Ticket } from "./booking.model.ts";

export interface CreateBookingInput {
  /** Better Auth user id, taken from the verified session. */
  userId: string;
  trainId: string;
  quantity: number;
  tickets: Ticket[];
}

export type CreateBookingResult =
  | { status: "created"; booking: Booking }
  | { status: "train_not_found" }
  | { status: "quantity_exceeds_availability"; remainingSeats: number };

const createBooking = async (
  input: CreateBookingInput,
): Promise<CreateBookingResult> => {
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

  await bookingsCollection.insertOne(booking);
  return { status: "created", booking };
};

const listMyBookings = async (userId: string): Promise<Booking[]> => {
  return bookingsCollection
    .find({ userId })
    .sort({ createdAt: -1 })
    .toArray();
};

const getBookingByIdForUser = async (
  bookingId: string,
  userId: string,
): Promise<Booking | null> => {
  if (!ObjectId.isValid(bookingId)) {
    return null;
  }
  // Ownership is part of the query: a booking owned by someone else is
  // indistinguishable from a missing one (returns null -> 404).
  return bookingsCollection.findOne({
    _id: new ObjectId(bookingId),
    userId,
  });
};

export default {
  createBooking,
  listMyBookings,
  getBookingByIdForUser,
};