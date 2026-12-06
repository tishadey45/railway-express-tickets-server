
import { Router } from "express";
import { trainRouter } from "../modules/train/train.routes.ts";
import { availabilityRouter } from "../modules/availability/availability.route.ts";
import { paymentRouter } from "../modules/payment/payment.routes.ts";
import { userRouter } from "../modules/identity/user.routes.ts";

const router = Router();

router.use('/train', trainRouter);
router.use('/payment', paymentRouter);
router.use('/availability', availabilityRouter);
router.use('/auth', userRouter);
// router.use('/admin/users', adminUserRouter);

export default router;






