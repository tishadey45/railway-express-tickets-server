// নির্দিষ্ট port-এ server চালু করা

import app from './app.ts';
import { connectToMongoDB } from './config/db.ts';
import { ensureUserIndexes } from './modules/identity/user.model.ts';

const port = Number(process.env.PORT ?? 5000);

const client = await connectToMongoDB();
if (client) {
  await ensureUserIndexes();
}

app.listen(port, () => {
  console.log(`API listening on http://localhost:${port}`);
});
