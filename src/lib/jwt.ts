import jwt from "jsonwebtoken";
import type { SignOptions } from "jsonwebtoken";

export interface AccessTokenPayload {
  sub: string;
  role: string;
}

const DEFAULT_EXPIRES_IN = "1h";

function getSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error("JWT_SECRET is not configured. Add it to your .env file.");
  }
  return secret;
}

export function signAccessToken(payload: AccessTokenPayload): string {
  const expiresIn = (process.env.JWT_EXPIRES_IN ??
    DEFAULT_EXPIRES_IN) as SignOptions["expiresIn"];
  return jwt.sign(payload, getSecret(), { expiresIn });
}

export function verifyAccessToken(token: string): AccessTokenPayload | null {
  try {
    const decoded = jwt.verify(token, getSecret(), {
      algorithms: ["HS256"],
    });
    if (typeof decoded === "string") {
      return null;
    }
    const { sub, role } = decoded;
    if (typeof sub !== "string" || typeof role !== "string") {
      return null;
    }
    return { sub, role };
  } catch {
    return null;
  }
}
