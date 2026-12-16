import { Router } from "express";

import { availabilityRouter } from "../modules/availability/availability.route.ts";
import { bookingRouter } from "../modules/booking/booking.routes.ts";
import { paymentRouter } from "../modules/payment/payment.routes.ts";
import { trainRouter } from "../modules/train/train.routes.ts";

const router = Router();



router.use('/train', trainRouter);
router.use('/payment', paymentRouter);
router.use('/availability', availabilityRouter);
router.use('/booking', bookingRouter);

export default router;