import type { Request, Response } from "express";

import { sendError } from "../../lib/http-error.ts";
import bookingService from "./booking.service.ts";
import type { Ticket } from "./booking.model.ts";

const ID_PATTERN = /^[0-9a-fA-F]{24}$/;
const MAX_PASSENGER_NAME_LENGTH = 80;

// Only these fields are accepted from the client. Anything else (notably
// userId, status, providerTransactionId, totalPaid, bookingReference and
// timestamps) is rejected to prevent mass assignment.
const ALLOWED_FIELDS = ["trainId", "quantity", "tickets"] as const;

type ValidationResult =
  | {
      ok: true;
      value: { trainId: string; quantity: number; tickets: Ticket[] };
    }
  | { ok: false; message: string };

function validateCreateBooking(
  body: Record<string, unknown>,
): ValidationResult {
  for (const key of Object.keys(body)) {
    if (!(ALLOWED_FIELDS as readonly string[]).includes(key)) {
      return { ok: false, message: `Field '${key}' is not allowed.` };
    }
  }

  const { trainId, quantity, tickets } = body;

  if (typeof trainId !== "string" || !ID_PATTERN.test(trainId)) {
    return {
      ok: false,
      message: "trainId must be a 24-character hexadecimal id.",
    };
  }

  if (
    typeof quantity !== "number" ||
    !Number.isSafeInteger(quantity) ||
    quantity < 1 ||
    quantity > 100
  ) {
    return {
      ok: false,
      message: "quantity must be an integer between 1 and 100.",
    };
  }

  if (!Array.isArray(tickets)) {
    return { ok: false, message: "tickets must be an array." };
  }
  if (tickets.length !== quantity) {
    return { ok: false, message: "tickets length must equal quantity." };
  }

  const parsedTickets: Ticket[] = [];
  for (const ticket of tickets) {
    if (typeof ticket !== "object" || ticket === null || Array.isArray(ticket)) {
      return {
        ok: false,
        message: "Each ticket must be an object with a passengerName.",
      };
    }
    const { passengerName } = ticket as Record<string, unknown>;
    if (typeof passengerName !== "string" || passengerName.trim().length === 0) {
      return {
        ok: false,
        message: "Each ticket must have a non-empty passengerName.",
      };
    }
    if (passengerName.trim().length > MAX_PASSENGER_NAME_LENGTH) {
      return {
        ok: false,
        message: `Each passengerName must be ${MAX_PASSENGER_NAME_LENGTH} characters or fewer.`,
      };
    }
    parsedTickets.push({ passengerName: passengerName.trim() });
  }

  return { ok: true, value: { trainId, quantity, tickets: parsedTickets } };
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const getSessionUserId = (res: Response): string | null => {
  const session = res.locals.session as
    | { user?: { id?: unknown } }
    | undefined;
  return typeof session?.user?.id === "string" ? session.user.id : null;
};

const createBooking = async (req: Request, res: Response) => {
  // Ownership always comes from the verified session, never the request body.
  const userId = getSessionUserId(res);
  if (!userId) {
    sendError(res, 401, "UNAUTHENTICATED", "Authentication required.");
    return;
  }

  if (!isPlainObject(req.body)) {
    sendError(
      res,
      400,
      "VALIDATION_ERROR",
      "Request body must be a JSON object.",
    );
    return;
  }

  const validated = validateCreateBooking(req.body);
  if (!validated.ok) {
    sendError(res, 400, "VALIDATION_ERROR", validated.message);
    return;
  }

  const result = await bookingService.createBooking({
    userId,
    trainId: validated.value.trainId,
    quantity: validated.value.quantity,
    tickets: validated.value.tickets,
  });

  switch (result.status) {
    case "created":
      res.status(201).json({ data: result.booking });
      return;
    case "train_not_found":
      sendError(res, 404, "NOT_FOUND", "Train not found.");
      return;
    case "quantity_exceeds_availability":
      sendError(
        res,
        409,
        "QUANTITY_EXCEEDS_AVAILABILITY",
        `Only ${result.remainingSeats} seat(s) remain. Availability is advisory until payment succeeds.`,
      );
      return;
  }
};

const listMyBookings = async (_req: Request, res: Response) => {
  const userId = getSessionUserId(res);
  if (!userId) {
    sendError(res, 401, "UNAUTHENTICATED", "Authentication required.");
    return;
  }

  const bookings = await bookingService.listMyBookings(userId);
  res.json({ data: bookings });
};

const getBookingById = async (req: Request, res: Response) => {
  const userId = getSessionUserId(res);
  if (!userId) {
    sendError(res, 401, "UNAUTHENTICATED", "Authentication required.");
    return;
  }

  const id = req.params.id;
  if (typeof id !== "string" || !ID_PATTERN.test(id)) {
    // Invalid id is treated as "not found" so record existence is not leaked.
    sendError(res, 404, "NOT_FOUND", "Booking not found.");
    return;
  }

  const booking = await bookingService.getBookingByIdForUser(id, userId);
  if (!booking) {
    sendError(res, 404, "NOT_FOUND", "Booking not found.");
    return;
  }

  res.json({ data: booking });
};

export default {
  createBooking,
  listMyBookings,
  getBookingById,
};