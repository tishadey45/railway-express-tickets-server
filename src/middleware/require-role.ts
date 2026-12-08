import type {
  NextFunction,
  Request,
  RequestHandler,
  Response,
} from "express";

import { sendError } from "../lib/http-error.ts";
import { verifyAccessToken } from "../lib/jwt.ts";
import { isUserRole, type UserRole } from "../modules/identity/user.model.ts";

/**
 * Verifies the `Authorization: Bearer <token>` header (legacy HS256 JWT),
 * stores the authenticated user on `res.locals.session`, and (optionally)
 * enforces the allowed roles.
 */
export function requireRole(...allowedRoles: UserRole[]): RequestHandler {
  return (req: Request, res: Response, next: NextFunction): void => {
    const header = req.headers.authorization;

    if (!header || !header.startsWith("Bearer ")) {
      sendError(res, 401, "UNAUTHENTICATED", "Authentication required.");
      return;
    }

    const token = header.slice("Bearer ".length).trim();
    const payload = token ? verifyAccessToken(token) : null;

    if (!payload || !isUserRole(payload.role)) {
      sendError(res, 401, "UNAUTHENTICATED", "Invalid or expired token.");
      return;
    }

    // Shape must match what trainController.createTrain reads.
    res.locals.session = { user: { id: payload.sub, role: payload.role } };

    if (allowedRoles.length > 0 && !allowedRoles.includes(payload.role)) {
      sendError(res, 403, "FORBIDDEN", "Insufficient permissions.");
      return;
    }

    next();
  };
}