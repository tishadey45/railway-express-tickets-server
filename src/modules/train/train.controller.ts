import type { Request, Response } from "express";

import { sendError } from "../../lib/http-error.ts";
import trainService from "./train.service.ts";
import type { NewTrain } from "./train.model.ts";

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const ID_PATTERN = /^[0-9a-fA-F]{24}$/;

type ValidationResult =
  | { ok: true; value: NewTrain }
  | { ok: false; message: string };

type UpdateValidationResult =
  | { ok: true; value: Partial<NewTrain> }
  | { ok: false; message: string };

type TextResult = { ok: true; value: string } | { ok: false; error: string };

type TimeResult =
  | { ok: true; value: string }
  | { ok: false; message: string };

type FareResult =
  | { ok: true; value: NewTrain["fare"] }
  | { ok: false; message: string };

// Fields a client may change via PATCH. Everything else (including _id,
// createdBy, createdAt, updatedAt, capacity, confirmedCount and timezone) is
// server-managed and rejected.
const UPDATABLE_FIELDS = [
  "name",
  "number",
  "origin",
  "destination",
  "departureTime",
  "arrivalTime",
  "fare",
] as const;

function text(value: unknown, label: string, maxLength: number): TextResult {
  if (typeof value !== "string" || value.trim().length === 0) {
    return { ok: false, error: `${label} is required.` };
  }
  if (value.trim().length > maxLength) {
    return {
      ok: false,
      error: `${label} must be ${maxLength} characters or fewer.`,
    };
  }
  return { ok: true, value: value.trim() };
}

function validateTime(value: unknown, label: string): TimeResult {
  if (typeof value !== "string" || !TIME_PATTERN.test(value)) {
    return { ok: false, message: `${label} must use HH:mm (24-hour).` };
  }
  return { ok: true, value };
}

function validateFare(value: unknown): FareResult {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return {
      ok: false,
      message: "Fare must include amountMinor and currency.",
    };
  }

  const { amountMinor, currency } = value as Record<string, unknown>;
  if (
    typeof amountMinor !== "number" ||
    !Number.isSafeInteger(amountMinor) ||
    amountMinor <= 0
  ) {
    return {
      ok: false,
      message: "Fare amountMinor must be a positive integer.",
    };
  }

  if (currency !== "BDT") {
    return { ok: false, message: "Fare currency must be BDT." };
  }

  return { ok: true, value: { amountMinor, currency: "BDT" } };
}

function validateTrain(body: Record<string, unknown>): ValidationResult {
  const name = text(body.name, "Train name", 80);
  if (!name.ok) return { ok: false, message: name.error };

  const number = text(body.number, "Train number", 40);
  if (!number.ok) return { ok: false, message: number.error };

  const origin = text(body.origin, "Origin", 80);
  if (!origin.ok) return { ok: false, message: origin.error };

  const destination = text(body.destination, "Destination", 80);
  if (!destination.ok) return { ok: false, message: destination.error };

  const departureTime = validateTime(body.departureTime, "Departure time");
  if (!departureTime.ok) return { ok: false, message: departureTime.message };

  const arrivalTime = validateTime(body.arrivalTime, "Arrival time");
  if (!arrivalTime.ok) return { ok: false, message: arrivalTime.message };

  const fare = validateFare(body.fare);
  if (!fare.ok) return { ok: false, message: fare.message };

  return {
    ok: true,
    value: {
      name: name.value,
      number: number.value,
      origin: origin.value,
      destination: destination.value,
      departureTime: departureTime.value,
      arrivalTime: arrivalTime.value,
      fare: fare.value,
    },
  };
}

function validateTrainUpdate(
  body: Record<string, unknown>,
): UpdateValidationResult {
  // Reject any server-managed or unknown field up front.
  for (const key of Object.keys(body)) {
    if (!(UPDATABLE_FIELDS as readonly string[]).includes(key)) {
      return { ok: false, message: `Field '${key}' cannot be updated.` };
    }
  }

  const changes: Partial<NewTrain> = {};

  if (Object.prototype.hasOwnProperty.call(body, "name")) {
    const value = text(body.name, "Train name", 80);
    if (!value.ok) return { ok: false, message: value.error };
    changes.name = value.value;
  }

  if (Object.prototype.hasOwnProperty.call(body, "number")) {
    const value = text(body.number, "Train number", 40);
    if (!value.ok) return { ok: false, message: value.error };
    changes.number = value.value;
  }

  if (Object.prototype.hasOwnProperty.call(body, "origin")) {
    const value = text(body.origin, "Origin", 80);
    if (!value.ok) return { ok: false, message: value.error };
    changes.origin = value.value;
  }

  if (Object.prototype.hasOwnProperty.call(body, "destination")) {
    const value = text(body.destination, "Destination", 80);
    if (!value.ok) return { ok: false, message: value.error };
    changes.destination = value.value;
  }

  if (Object.prototype.hasOwnProperty.call(body, "departureTime")) {
    const value = validateTime(body.departureTime, "Departure time");
    if (!value.ok) return { ok: false, message: value.message };
    changes.departureTime = value.value;
  }

  if (Object.prototype.hasOwnProperty.call(body, "arrivalTime")) {
    const value = validateTime(body.arrivalTime, "Arrival time");
    if (!value.ok) return { ok: false, message: value.message };
    changes.arrivalTime = value.value;
  }

  if (Object.prototype.hasOwnProperty.call(body, "fare")) {
    const value = validateFare(body.fare);
    if (!value.ok) return { ok: false, message: value.message };
    changes.fare = value.value;
  }

  if (Object.keys(changes).length === 0) {
    return { ok: false, message: "No updatable fields provided." };
  }

  return { ok: true, value: changes };
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const queryText = (value: unknown) =>
  typeof value === "string" && value.trim().length > 0 ? value.trim() : null;

const getAllTrains = async (req: Request, res: Response) => {
  const originValue = req.query.origin;
  const destinationValue = req.query.destination;

  if (
    (originValue !== undefined && typeof originValue !== "string") ||
    (destinationValue !== undefined && typeof destinationValue !== "string")
  ) {
    sendError(
      res,
      400,
      "VALIDATION_ERROR",
      "origin and destination must be strings.",
    );
    return;
  }

  const origin = queryText(originValue);
  const destination = queryText(destinationValue);

  const trains = await trainService.loadTrains(
    origin || destination
      ? {
          ...(origin ? { origin } : {}),
          ...(destination ? { destination } : {}),
        }
      : undefined,
  );
  res.send({ data: trains });
};

const getTrainById = async (req: Request, res: Response) => {
  const id = req.params.id;
  if (typeof id !== "string" || !ID_PATTERN.test(id)) {
    sendError(res, 400, "VALIDATION_ERROR", "Invalid train id.");
    return;
  }

  const train = await trainService.findTrainById(id);
  if (!train) {
    sendError(res, 404, "NOT_FOUND", "Train not found.");
    return;
  }

  res.json({ data: train });
};

const createTrain = async (req: Request, res: Response) => {
  const body = req.body;
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    sendError(
      res,
      400,
      "VALIDATION_ERROR",
      "Request body must be a JSON object.",
    );
    return;
  }

  // Capacity and confirmedCount are server-owned (BINV-001).
  if ("capacity" in body || "confirmedCount" in body) {
    sendError(
      res,
      403,
      "CAPACITY_CHANGE_FORBIDDEN",
      "Train capacity is fixed at 100 and cannot be set or changed.",
    );
    return;
  }

  const validated = validateTrain(body as Record<string, unknown>);
  if (!validated.ok) {
    sendError(res, 400, "VALIDATION_ERROR", validated.message);
    return;
  }

  // Ownership comes from the verified session set by requireRole, never from
  // the request body. It is stored for future owner-scoped edit/delete.
  const session = res.locals.session as { user?: { id?: unknown } } | undefined;
  const createdBy =
    typeof session?.user?.id === "string" ? session.user.id : null;

  if (!createdBy) {
    sendError(res, 401, "UNAUTHENTICATED", "Authentication required.");
    return;
  }

  const train = await trainService.createTrain(validated.value, createdBy);
  res.status(201).json({ data: train });
};

const updateTrain = async (req: Request, res: Response) => {
  const id = req.params.id;
  if (typeof id !== "string" || !ID_PATTERN.test(id)) {
    sendError(res, 400, "VALIDATION_ERROR", "Invalid train id.");
    return;
  }

  const body = req.body;
  if (!isPlainObject(body)) {
    sendError(
      res,
      400,
      "VALIDATION_ERROR",
      "Request body must be a JSON object.",
    );
    return;
  }

  const validated = validateTrainUpdate(body);
  if (!validated.ok) {
    sendError(res, 400, "VALIDATION_ERROR", validated.message);
    return;
  }

  const train = await trainService.updateTrain(id, validated.value);
  if (!train) {
    sendError(res, 404, "NOT_FOUND", "Train not found.");
    return;
  }

  res.json({ data: train });
};

const deleteTrain = async (req: Request, res: Response) => {
  const id = req.params.id;
  if (typeof id !== "string" || !ID_PATTERN.test(id)) {
    sendError(res, 400, "VALIDATION_ERROR", "Invalid train id.");
    return;
  }

  const deleted = await trainService.deleteTrain(id);
  if (!deleted) {
    sendError(res, 404, "NOT_FOUND", "Train not found.");
    return;
  }

  res.json({ data: { id } });
};

export default {
  getAllTrains,
  getTrainById,
  createTrain,
  updateTrain,
  deleteTrain,
};
