import express, { type Express, type Request, type Response } from 'express';
import cors from 'cors';
import { toNodeHandler } from 'better-auth/node';

import { auth } from './auth/auth.ts';
import router from './routes/index.ts';

const app: Express = express();

const authOrigin = process.env.BETTER_AUTH_URL ?? 'http://localhost:3000';

// Allow the SPA origin; credentials enables Better Auth session cookies.
app.use(
  cors({
    origin: authOrigin,
    credentials: true,
  }),
);

// Better Auth handler MUST be mounted before express.json(), which would
// otherwise consume the raw request body it needs.
app.all('/api/auth/*splat', toNodeHandler(auth));

app.use(express.json());
// SSLCommerz posts callbacks as application/x-www-form-urlencoded.
app.use(express.urlencoded({ extended: true }));

app.use('/api/v1', router);

app.get('/', (req: Request, res: Response) => {
  res.send('Hello Railway Express!');
});

export default app;