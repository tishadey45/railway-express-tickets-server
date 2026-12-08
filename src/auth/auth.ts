import "dotenv/config";

import { betterAuth } from "better-auth";
import { admin } from "better-auth/plugins";
import { mongodbAdapter } from "@better-auth/mongo-adapter";

import { client, db } from "../config/db.ts";

const baseURL = process.env.BETTER_AUTH_URL ?? "http://localhost:3000";

const secret = process.env.BETTER_AUTH_SECRET;
if (!secret) {
  throw new Error(
    "BETTER_AUTH_SECRET is not configured. Add it to backend/.env before starting the server.",
  );
}

// Google OAuth is optional: the provider is only registered when BOTH
// credentials are present, so email/password keeps working without Google.
const googleClientId = process.env.GOOGLE_CLIENT_ID;
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET;
const googleProvider =
  googleClientId && googleClientSecret
    ? {
        socialProviders: {
          google: {
            clientId: googleClientId,
            clientSecret: googleClientSecret,
          },
        },
      }
    : {};

/**
 * Better Auth server (email/password + optional Google).
 *
 * - MongoDB adapter reuses the app's existing, shared connection.
 * - Admin plugin adds `role`; new sign-ups default to PASSENGER.
 */
export const auth = betterAuth({
  database: mongodbAdapter(db, { client }),
  baseURL,
  secret,
  trustedOrigins: [baseURL],
  emailAndPassword: {
    enabled: true,
  },
  ...googleProvider,
  plugins: [
    admin({
      defaultRole: "PASSENGER",
      adminRoles: ["ADMIN"],
    }),
  ],
});