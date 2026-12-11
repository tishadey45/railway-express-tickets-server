// নির্দিষ্ট port-এ server চালু করা

import app from './app.ts';
import { connectToMongoDB } from './config/db.ts';
import { ensureUserIndexes } from './modules/identity/user.model.ts';
import { ensureBookingIndexes } from './modules/booking/booking.model.ts';
import { ensurePaymentIndexes } from './modules/payment/payment.model.ts';

const port = Number(process.env.PORT ?? 5000);

const client = await connectToMongoDB();
if (!client) {
  console.error('Could not connect to MongoDB. Server will not start.');
  process.exit(1);
}

try {
  await ensureUserIndexes();
  await ensureBookingIndexes();
  await ensurePaymentIndexes();
} catch (error) {
  console.error(
    'Required database indexes could not be initialized. Server will not start.',
  );
  console.dir(error);
  process.exit(1);
}

app.listen(port, () => {
  console.log(`API listening on http://localhost:${port}`);
});
