import { Router } from "express";

import { requireRole } from "../../middleware/require-role.ts";
import bookingController from "./booking.controller.ts";

export const bookingRouter = Router();

// Only an authenticated Passenger may create a booking. Staff cannot.
bookingRouter.post(
  "/",
  requireRole("PASSENGER"),
  bookingController.createBooking,
);

// A Passenger sees only their own bookings. Registered before "/:id" so it is
// not captured as an id.
bookingRouter.get(
  "/my-bookings",
  requireRole("PASSENGER"),
  bookingController.listMyBookings,
);

// A Passenger may read only their own booking; ownership is enforced in the
// service via the session user id.
bookingRouter.get(
  "/:id",
  requireRole("PASSENGER"),
  bookingController.getBookingById,
);