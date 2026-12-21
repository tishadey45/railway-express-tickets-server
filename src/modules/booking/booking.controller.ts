import type { Request, Response } from "express";

import { sendError } from "../../lib/http-error.ts";
import { isUserRole, type UserRole } from "../identity/user.model.ts";
import bookingService, { isValidIdempotencyKey } from "./booking.service.ts";
import type { Ticket } from "./booking.model.ts";
import { toPublicBooking, toPublicBookings } from "./booking.presenter.ts";

const ID_PATTERN = /^[0-9a-fA-F]{24}$/;
const MAX_PASSENGER_NAME_LENGTH = 80;
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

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

const getSessionViewer = (
  res: Response,
): { userId: string; role: UserRole } | null => {
  const session = res.locals.session as
    | { user?: { id?: unknown; role?: unknown } }
    | undefined;
  const userId =
    typeof session?.user?.id === "string" ? session.user.id : null;
  const role = session?.user?.role;
  if (!userId || !isUserRole(role)) {
    return null;
  }
  return { userId, role };
};

const parsePositiveInteger = (
  value: unknown,
  fallback: number,
  max?: number,
): number | null => {
  if (value === undefined) {
    return fallback;
  }
  if (typeof value !== "string" || !/^\d+$/.test(value)) {
    return null;
  }
  const parsed = Number.parseInt(value, 10);
  if (parsed < 1 || (max !== undefined && parsed > max)) {
    return null;
  }
  return parsed;
};

const createBooking = async (req: Request, res: Response) => {
  // Ownership always comes from the verified session, never the request body.
  const userId = getSessionUserId(res);
  if (!userId) {
    sendError(res, 401, "UNAUTHENTICATED", "Authentication required.");
    return;
  }

  const idempotencyKey = req.get("Idempotency-Key");
  if (!isValidIdempotencyKey(idempotencyKey)) {
    sendError(
      res,
      400,
      "VALIDATION_ERROR",
      "Idempotency-Key header must be a UUIDv4.",
    );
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
    idempotencyKey,
  });

  switch (result.status) {
    case "created":
      res.status(201).json({ data: toPublicBooking(result.booking) });
      return;
    case "replayed":
      res.setHeader("Idempotency-Replayed", "true");
      res.status(201).json({ data: toPublicBooking(result.booking) });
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
    case "idempotency_key_reuse":
      sendError(
        res,
        409,
        "IDEMPOTENCY_KEY_REUSE",
        "Idempotency key was already used with a different payload.",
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
  res.json({ data: toPublicBookings(bookings) });
};

/**
 * Role-scoped, paginated list. Also backs `GET /train/:trainId` (staff only),
 * where `trainId` comes from the route params. `userId` and `role` are always
 * read from the verified session, never from query parameters.
 */
const listBookings = async (req: Request, res: Response) => {
  const viewer = getSessionViewer(res);
  if (!viewer) {
    sendError(res, 401, "UNAUTHENTICATED", "Authentication required.");
    return;
  }

  const page = parsePositiveInteger(req.query.page, 1);
  const pageSize = parsePositiveInteger(
    req.query.pageSize,
    DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE,
  );

  if (page === null || pageSize === null) {
    sendError(
      res,
      400,
      "VALIDATION_ERROR",
      `page must be a positive integer and pageSize must be between 1 and ${MAX_PAGE_SIZE}.`,
    );
    return;
  }

  const trainIdValue = req.params.trainId ?? req.query.trainId;
  let trainId: string | undefined;
  if (trainIdValue !== undefined) {
    if (
      typeof trainIdValue !== "string" ||
      !ID_PATTERN.test(trainIdValue)
    ) {
      sendError(
        res,
        400,
        "VALIDATION_ERROR",
        "trainId must be a 24-character hexadecimal id.",
      );
      return;
    }
    trainId = trainIdValue;
  }

  const result = await bookingService.listBookings({
    userId: viewer.userId,
    role: viewer.role,
    page,
    pageSize,
    ...(trainId ? { trainId } : {}),
  });
  const totalPages = Math.ceil(result.totalItems / pageSize);

  res.json({
    data: toPublicBookings(result.bookings),
    pagination: {
      page,
      pageSize,
      totalItems: result.totalItems,
      totalPages,
      hasNext: page < totalPages,
    },
  });
};

const getBookingById = async (req: Request, res: Response) => {
  const viewer = getSessionViewer(res);
  if (!viewer) {
    sendError(res, 401, "UNAUTHENTICATED", "Authentication required.");
    return;
  }

  const id = req.params.id;
  if (typeof id !== "string" || !ID_PATTERN.test(id)) {
    // Invalid id is treated as "not found" so record existence is not leaked.
    sendError(res, 404, "NOT_FOUND", "Booking not found.");
    return;
  }

  const booking = await bookingService.getBookingForViewer(id, viewer);
  if (!booking) {
    sendError(res, 404, "NOT_FOUND", "Booking not found.");
    return;
  }

  res.json({ data: toPublicBooking(booking) });
};

export default {
  createBooking,
  listMyBookings,
  listBookings,
  getBookingById,
};