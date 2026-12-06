import "dotenv/config";

import { connectToMongoDB, disconnectFromMongoDB } from "../config/db.ts";
import {
  ensureUserIndexes,
  type UserRole,
} from "../modules/identity/user.model.ts";
import userService from "../modules/identity/user.service.ts";

function readEnv(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

const run = async (): Promise<void> => {
  const client = await connectToMongoDB();
  if (!client) {
    throw new Error("Could not connect to MongoDB. Seed aborted.");
  }

  await ensureUserIndexes();

  const name = readEnv("SEED_ADMIN_NAME", "Railway Admin");
  const email = readEnv("SEED_ADMIN_EMAIL").trim().toLowerCase();
  const password = readEnv("SEED_ADMIN_PASSWORD");

  const roleValue = (process.env.SEED_ADMIN_ROLE ?? "OPERATOR").toUpperCase();
  if (roleValue !== "OPERATOR" && roleValue !== "ADMIN") {
    throw new Error("SEED_ADMIN_ROLE must be either OPERATOR or ADMIN.");
  }
  const role: UserRole = roleValue;

  // Idempotent: never create a second user for an existing email.
  const existing = await userService.findByEmail(email);
  if (existing) {
    console.log(
      `User ${email} already exists with role ${existing.role}. Nothing created.`,
    );
    return;
  }

  const user = await userService.createUser({ name, email, password, role });
  console.log(`Created ${user.role} user ${user.email}.`);
};

run()
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectFromMongoDB();
  });
