import type { Request, Response } from "express";

import { sendError } from "../../lib/http-error.ts";
import paymentService, {
  type ProcessNotificationResult,
} from "./payment.service.ts";
import { serializePayment } from "./payment.serialize.ts";

const ID_PATTERN = /^[0-9a-fA-F]{24}$/;
const ALLOWED_FIELDS = ["bookingId"] as const;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const getSessionUserId = (res: Response): string | null => {
  const session = res.locals.session as
    | { user?: { id?: unknown } }
    | undefined;
  return typeof session?.user?.id === "string" ? session.user.id : null;
};

const getAllPayments = async (_req: Request, res: Response) => {
  const payments = await paymentService.loadAllPayments();
  // Normalize the BSON Long amount to a plain integer (BDT minor units).
  res.send({ data: payments.map(serializePayment) });
};

const initPayment = async (req: Request, res: Response) => {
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

  for (const key of Object.keys(req.body)) {
    if (!(ALLOWED_FIELDS as readonly string[]).includes(key)) {
      sendError(res, 400, "VALIDATION_ERROR", `Field '${key}' is not allowed.`);
      return;
    }
  }

  const bookingId = req.body.bookingId;
  if (typeof bookingId !== "string" || !ID_PATTERN.test(bookingId)) {
    sendError(
      res,
      400,
      "VALIDATION_ERROR",
      "bookingId must be a 24-character hexadecimal id.",
    );
    return;
  }

  const result = await paymentService.initCheckout(bookingId, userId);

  switch (result.status) {
    case "initiated":
      res.json({ data: { gatewayUrl: result.gatewayUrl } });
      return;
    case "booking_not_found":
      sendError(res, 404, "NOT_FOUND", "Booking not found.");
      return;
    case "booking_not_pending":
      sendError(
        res,
        409,
        "BOOKING_NOT_PENDING",
        "Only pending-payment bookings can start checkout.",
      );
      return;
    case "train_not_found":
      sendError(res, 404, "NOT_FOUND", "Train not found.");
      return;
    case "not_configured":
      sendError(
        res,
        503,
        "PAYMENT_NOT_CONFIGURED",
        "The payment gateway is not configured.",
      );
      return;
    case "gateway_error":
      sendError(
        res,
        502,
        "UPSTREAM_UNAVAILABLE",
        "Could not start payment checkout. Please try again.",
      );
      return;
  }
};

const notificationBody = (req: Request): Record<string, unknown> =>
  isPlainObject(req.body) ? req.body : {};

function respondProcessed(
  res: Response,
  result: ProcessNotificationResult,
): void {
  switch (result.status) {
    case "confirmed":
      res.json({ received: true, duplicate: false, outcome: "CONFIRMED" });
      return;
    case "paid_unconfirmed":
      res.json({
        received: true,
        duplicate: false,
        outcome: "PAID_UNCONFIRMED",
      });
      return;
    case "already_final":
      res.json({ received: true, duplicate: true, outcome: "DUPLICATE" });
      return;
    case "unknown_transaction":
      res.json({ received: true, outcome: "NO_OP" });
      return;
    case "verification_failed":
      sendError(
        res,
        401,
        "PROVIDER_VERIFICATION_FAILED",
        "Provider verification failed.",
      );
      return;
    case "amount_mismatch":
      sendError(
        res,
        400,
        "PAYMENT_MISMATCH",
        "Payment amount or currency did not match the booking.",
      );
      return;
    case "not_configured":
      sendError(
        res,
        503,
        "PAYMENT_NOT_CONFIGURED",
        "The payment gateway is not configured.",
      );
      return;
    case "provider_error":
      sendError(
        res,
        502,
        "UPSTREAM_UNAVAILABLE",
        "Could not verify the payment with the provider.",
      );
      return;
  }
}

const handleSuccess = async (req: Request, res: Response) => {
  const result = await paymentService.processNotification(notificationBody(req));
  respondProcessed(res, result);
};

const handleIpn = async (req: Request, res: Response) => {
  const result = await paymentService.processNotification(notificationBody(req));
  respondProcessed(res, result);
};

const handleFail = async (_req: Request, res: Response) => {
  res.json({ received: true, outcome: "NO_OP" });
};

const handleCancel = async (_req: Request, res: Response) => {
  res.json({ received: true, outcome: "NO_OP" });
};

export default {
  getAllPayments,
  initPayment,
  handleSuccess,
  handleIpn,
  handleFail,
  handleCancel,
};