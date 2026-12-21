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

// Role-scoped list: passengers see only their own bookings, staff see all.
// Ownership is scoped by the service from the session, never from the query.
bookingRouter.get(
  "/",
  requireRole("PASSENGER", "OPERATOR", "ADMIN"),
  bookingController.listBookings,
);

// A Passenger sees only their own bookings. Registered before "/:id" so it is
// not captured as an id.
bookingRouter.get(
  "/my-bookings",
  requireRole("PASSENGER"),
  bookingController.listMyBookings,
);

// Staff load every booking for one train (paginated). Registered before
// "/:id" so "train" is not captured as an id.
bookingRouter.get(
  "/train/:trainId",
  requireRole("OPERATOR", "ADMIN"),
  bookingController.listBookings,
);

// A Passenger may read only their own booking; staff may read any booking.
// Ownership is enforced in the service via the session.
bookingRouter.get(
  "/:id",
  requireRole("PASSENGER", "OPERATOR", "ADMIN"),
  bookingController.getBookingById,
);