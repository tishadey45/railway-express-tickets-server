import type { Request, Response } from "express";

import { sendError } from "../../lib/http-error.ts";
import { signAccessToken } from "../../lib/jwt.ts";
import { toPublicUser, type UserRole } from "./user.model.ts";
import userService from "./user.service.ts";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;

// Public sign-up can only ever create passengers.
const PUBLIC_ROLE: UserRole = "PASSENGER";

type TextResult = { ok: true; value: string } | { ok: false; error: string };

function text(value: unknown, label: string, maxLength: number): TextResult {
  if (typeof value !== "string" || value.trim().length === 0) {
    return { ok: false, error: `${label} is required.` };
  }
  if (value.trim().length > maxLength) {
    return {
      ok: false,
      error: `${label} must be ${maxLength} characters or fewer.`,
    };
  }
  return { ok: true, value: value.trim() };
}

function asObject(body: unknown): Record<string, unknown> | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return null;
  }
  return body as Record<string, unknown>;
}

const isDuplicateKeyError = (err: unknown): boolean =>
  typeof err === "object" &&
  err !== null &&
  "code" in err &&
  (err as { code?: unknown }).code === 11000;

const register = async (req: Request, res: Response): Promise<void> => {
  const body = asObject(req.body);
  if (!body) {
    sendError(res, 400, "VALIDATION_ERROR", "Request body must be a JSON object.");
    return;
  }

  const name = text(body.name, "Name", 80);
  if (!name.ok) {
    sendError(res, 400, "VALIDATION_ERROR", name.error);
    return;
  }

  const email = text(body.email, "Email", 254);
  if (!email.ok || !EMAIL_PATTERN.test(email.value)) {
    sendError(res, 400, "VALIDATION_ERROR", "A valid email is required.");
    return;
  }

  const password = body.password;
  if (
    typeof password !== "string" ||
    password.length < MIN_PASSWORD_LENGTH ||
    password.length > MAX_PASSWORD_LENGTH
  ) {
    sendError(
      res,
      400,
      "VALIDATION_ERROR",
      `Password must be between ${MIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters.`,
    );
    return;
  }

  const normalizedEmail = email.value.toLowerCase();

  if (await userService.findByEmail(normalizedEmail)) {
    sendError(res, 409, "EMAIL_IN_USE", "Email is already registered.");
    return;
  }

  try {
    const user = await userService.createUser({
      name: name.value,
      email: normalizedEmail,
      password,
      role: PUBLIC_ROLE,
    });
    res.status(201).json({ data: toPublicUser(user) });
  } catch (err) {
    // Unique email index guards against races between the check and the insert.
    if (isDuplicateKeyError(err)) {
      sendError(res, 409, "EMAIL_IN_USE", "Email is already registered.");
      return;
    }
    throw err;
  }
};

const login = async (req: Request, res: Response): Promise<void> => {
  const body = asObject(req.body);
  if (!body) {
    sendError(res, 400, "VALIDATION_ERROR", "Request body must be a JSON object.");
    return;
  }

  const email = text(body.email, "Email", 254);
  const password = body.password;

  if (!email.ok || typeof password !== "string" || password.length === 0) {
    sendError(res, 401, "INVALID_CREDENTIALS", "Invalid email or password.");
    return;
  }

  const user = await userService.findByEmail(email.value.toLowerCase());
  if (!user) {
    sendError(res, 401, "INVALID_CREDENTIALS", "Invalid email or password.");
    return;
  }

  const passwordMatches = await userService.verifyPassword(
    password,
    user.passwordHash,
  );
  if (!passwordMatches) {
    sendError(res, 401, "INVALID_CREDENTIALS", "Invalid email or password.");
    return;
  }

  const accessToken = signAccessToken({ sub: user._id, role: user.role });

  res.json({ data: { accessToken, user: toPublicUser(user) } });
};

export default {
  register,
  login,
};
