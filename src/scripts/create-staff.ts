import "dotenv/config";

import { auth } from "../auth/auth.ts";
import { connectToMongoDB, db, disconnectFromMongoDB } from "../config/db.ts";

// One-off staff provisioning script. Approved: single OPERATOR account.
// It uses Better Auth's supported server-side `auth.api.createUser` (which
// runs through the MongoDB adapter) and never writes to collections directly.
const APPROVED_EMAIL = "tishadey2025@outlook.com";
const APPROVED_NAME = "Tisha Dey";
const APPROVED_ROLE = "OPERATOR";

const MIN_PASSWORD_LENGTH = 12;

let connected = false;

async function main(): Promise<void> {
  const email = APPROVED_EMAIL.trim().toLowerCase();
  const password = process.env.STAFF_PROVISION_PASSWORD;

  if (!password || password.length < MIN_PASSWORD_LENGTH) {
    console.error(
      "STAFF_PROVISION_PASSWORD is not set (or shorter than " +
        MIN_PASSWORD_LENGTH +
        " characters). Aborting without creating anything.",
    );
    process.exitCode = 1;
    return;
  }

  const client = await connectToMongoDB();
  if (!client) {
    console.error("Could not connect to MongoDB. Aborting.");
    process.exitCode = 1;
    return;
  }
  connected = true;

  // Read-only existence check so we never touch an existing account.
  const existing = await db.collection("user").findOne({ email });
  if (existing) {
    const role = (existing as { role?: unknown }).role;
    console.log(
      `An account for ${email} already exists (role: ${
        typeof role === "string" ? role : "unknown"
      }). No changes made.`,
    );
    return;
  }

  try {
    // The admin plugin's inferred role union only lists its built-in roles, but
    // the server-side call accepts any role string while `roles` is unset.
    const params = {
      body: {
        name: APPROVED_NAME,
        email,
        password,
        role: APPROVED_ROLE,
      },
    } as unknown as Parameters<typeof auth.api.createUser>[0];
    const result = await auth.api.createUser(params);

    const user = (result as { user?: { id?: string; email?: string; role?: string } })
      .user;
    console.log(
      `Created staff account: id=${user?.id} email=${user?.email} role=${user?.role}`,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Failed to create the account: ${message}. No changes made.`);
    process.exitCode = 1;
  }
}

main()
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (connected) {
      await disconnectFromMongoDB();
    }
    // Explicit exit guarantees the process terminates even if the driver left
    // background handles open.
    process.exit(process.exitCode ?? 0);
  });
