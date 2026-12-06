import { db } from "../../config/db.ts";

// Roles are a string-literal union (not an enum) to stay compatible with the
// project's `erasableSyntaxOnly` compiler option.
export const ROLES = ["ADMIN", "OPERATOR", "PASSENGER"] as const;

export type UserRole = (typeof ROLES)[number];

export const isUserRole = (value: unknown): value is UserRole =>
  typeof value === "string" && (ROLES as readonly string[]).includes(value);

export interface User {
  _id: string;
  name: string;
  email: string;
  /** bcrypt hash. Never returned by the API. */
  passwordHash: string;
  role: UserRole;
  createdAt: string;
  updatedAt: string;
}

/** Safe, client-facing projection of a user (no passwordHash). */
export interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

export const toPublicUser = (user: User): PublicUser => ({
  id: user._id,
  name: user.name,
  email: user.email,
  role: user.role,
});

export const usersCollection = db.collection<User>("users");

/** Creates the unique email index. Idempotent, so it is safe to call on boot. */
export async function ensureUserIndexes(): Promise<void> {
  await usersCollection.createIndex({ email: 1 }, { unique: true });
}
