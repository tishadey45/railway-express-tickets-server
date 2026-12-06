// নির্দিষ্ট port-এ server চালু করা

import app from './app.ts';
import { connectToMongoDB } from './config/db.ts';

const port = Number(process.env.PORT ?? 5000);

await connectToMongoDB();

app.listen(port, () => {
  console.log(`API listening on http://localhost:${port}`);
});
