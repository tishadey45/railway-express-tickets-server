import type { Filter, ObjectId } from "mongodb";

import { bookingsCollection, type Booking } from "./booking.model.ts";

const insert = async (booking: Booking): Promise<Booking> => {
  await bookingsCollection.insertOne(booking);
  return booking;
};

const findById = (bookingId: ObjectId): Promise<Booking | null> =>
  bookingsCollection.findOne({ _id: bookingId });

/** All bookings matching `filter`, newest first. */
const findMany = (filter: Filter<Booking>): Promise<Booking[]> =>
  bookingsCollection.find(filter).sort({ createdAt: -1 }).toArray();

/** Newest-first page of bookings matching the caller's scoped filter. */
const findPage = (
  filter: Filter<Booking>,
  skip: number,
  limit: number,
): Promise<Booking[]> =>
  bookingsCollection
    .find(filter)
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limit)
    .toArray();

const count = (filter: Filter<Booking>): Promise<number> =>
  bookingsCollection.countDocuments(filter);

/** Looks up a booking previously created with this passenger's idempotency key. */
const findByUserIdAndIdempotencyKey = (
  userId: string,
  idempotencyKey: string,
): Promise<Booking | null> =>
  bookingsCollection.findOne({ userId, idempotencyKey });

/** MongoDB duplicate-key error (unique index violation, code 11000). */
const isDuplicateKeyError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  (error as { code?: unknown }).code === 11000;

export default {
  insert,
  findById,
  findMany,
  findPage,
  count,
  findByUserIdAndIdempotencyKey,
  isDuplicateKeyError,
};