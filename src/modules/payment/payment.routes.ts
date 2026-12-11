import { Router } from "express";

import { requireRole } from "../../middleware/require-role.ts";
import paymentController from "./payment.controller.ts";

export const paymentRouter = Router();

// Payment data is sensitive: ADMIN only.
paymentRouter.get("/", requireRole("ADMIN"), paymentController.getAllPayments);

// A Passenger starts SSLCommerz checkout for one of their own bookings.
paymentRouter.post(
  "/init",
  requireRole("PASSENGER"),
  paymentController.initPayment,
);

// Provider notifications. These are called by SSLCommerz (no session); they
// verify every request server-side. Success and IPN share one idempotent path.
// Failure/cancel are safe no-ops.
paymentRouter.post("/success", paymentController.handleSuccess);
paymentRouter.post("/ipn", paymentController.handleIpn);
paymentRouter.post("/fail", paymentController.handleFail);
paymentRouter.post("/cancel", paymentController.handleCancel);