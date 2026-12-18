import {
  bookingsCollection,
  type BookingStatus,
} from "../booking/booking.model.ts";
import { trainCollection } from "../train/train.model.ts";

export interface BookingStatusRow {
  _id: BookingStatus;
  bookings: number;
  confirmedRevenueMinor: number;
}

export interface RecentBookingRow {
  _id: BookingStatus;
  bookings: number;
}

export interface TrainTotalsRow {
  totalTrains: number;
  totalCapacity: number;
  confirmedTickets: number;
  soldOutTrains: number;
}

export interface TopTrainRow {
  trainId: string;
  name?: string;
  number?: string;
  origin?: string;
  destination?: string;
  confirmedBookings: number;
  confirmedTickets: number;
}

/**
 * Bookings grouped by lifecycle status, with confirmed revenue summed only for
 * CONFIRMED bookings. PENDING_PAYMENT and PAID_UNCONFIRMED contribute zero.
 */
const getBookingStatusRows = (): Promise<BookingStatusRow[]> =>
  bookingsCollection
    .aggregate<BookingStatusRow>([
      {
        $group: {
          _id: "$status",
          bookings: { $sum: 1 },
          confirmedRevenueMinor: {
            $sum: {
              $cond: [
                { $eq: ["$status", "CONFIRMED"] },
                { $ifNull: ["$totalPaid.amountMinor", 0] },
                0,
              ],
            },
          },
        },
      },
    ])
    .toArray();

/** Bookings created since `since`, grouped by status. */
const getRecentBookingRows = (since: Date): Promise<RecentBookingRow[]> =>
  bookingsCollection
    .aggregate<RecentBookingRow>([
      { $match: { createdAt: { $gte: since } } },
      {
        $group: {
          _id: "$status",
          bookings: { $sum: 1 },
        },
      },
    ])
    .toArray();

/** Fleet totals from the authoritative train confirmed counter. */
const getTrainTotals = async (): Promise<TrainTotalsRow | null> => {
  const rows = await trainCollection
    .aggregate<TrainTotalsRow>([
      {
        $group: {
          _id: null,
          totalTrains: { $sum: 1 },
          totalCapacity: { $sum: "$capacity" },
          confirmedTickets: { $sum: "$confirmedCount" },
          soldOutTrains: {
            $sum: {
              $cond: [{ $gte: ["$confirmedCount", "$capacity"] }, 1, 0],
            },
          },
        },
      },
      { $project: { _id: 0 } },
    ])
    .toArray();

  return rows[0] ?? null;
};

/**
 * Top trains by confirmed ticket quantity. `bookings.trainId` and `trains._id`
 * are both strings, so the lookup uses them directly. Deleted trains are kept
 * with null fields (preserveNullAndEmptyArrays).
 */
const getTopTrains = (limit: number): Promise<TopTrainRow[]> =>
  bookingsCollection
    .aggregate<TopTrainRow>([
      { $match: { status: "CONFIRMED" } },
      {
        $group: {
          _id: "$trainId",
          confirmedBookings: { $sum: 1 },
          confirmedTickets: { $sum: "$quantity" },
        },
      },
      { $sort: { confirmedTickets: -1, confirmedBookings: -1 } },
      { $limit: limit },
      {
        $lookup: {
          from: "trains",
          localField: "_id",
          foreignField: "_id",
          as: "train",
        },
      },
      { $unwind: { path: "$train", preserveNullAndEmptyArrays: true } },
      {
        $project: {
          _id: 0,
          trainId: "$_id",
          name: "$train.name",
          number: "$train.number",
          origin: "$train.origin",
          destination: "$train.destination",
          confirmedBookings: 1,
          confirmedTickets: 1,
        },
      },
    ])
    .toArray();

export default {
  getBookingStatusRows,
  getRecentBookingRows,
  getTrainTotals,
  getTopTrains,
};