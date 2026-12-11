import type {
  NextFunction,
  Request,
  RequestHandler,
  Response,
} from "express";
import { fromNodeHeaders } from "better-auth/node";

import { auth } from "../auth/auth.ts";
import { sendError } from "../lib/http-error.ts";
import { isUserRole, type UserRole } from "../modules/identity/user.model.ts";

/**
 * Verifies the Better Auth session (from the session cookie), stores the
 * authenticated user on `res.locals.session`, and (optionally) enforces roles.
 *
 * The role is read from the server-side Better Auth session — never from the
 * client-supplied data.
 */
export function requireRole(...allowedRoles: UserRole[]): RequestHandler {
  return async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    let session: Awaited<ReturnType<typeof auth.api.getSession>>;

    try {
      session = await auth.api.getSession({
        headers: fromNodeHeaders(req.headers),
      });
    } catch {
      sendError(res, 401, "UNAUTHENTICATED", "Authentication required.");
      return;
    }

    if (!session?.user) {
      sendError(res, 401, "UNAUTHENTICATED", "Authentication required.");
      return;
    }

    const role = (session.user as { role?: unknown }).role;
    if (!isUserRole(role)) {
      // Authenticated, but has no valid application role.
      sendError(res, 403, "FORBIDDEN", "Insufficient permissions.");
      return;
    }

    // Shape expected by existing controllers (trainController.createTrain).
    res.locals.session = { user: { id: session.user.id, role } };

    if (allowedRoles.length > 0 && !allowedRoles.includes(role)) {
      sendError(res, 403, "FORBIDDEN", "Insufficient permissions.");
      return;
    }

    next();
  };
}