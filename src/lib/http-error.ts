import type { Response } from "express";
import { randomUUID } from "node:crypto";

/**
 * Sends the API error envelope defined in `docs/api/API_DESIGN.md`:
 * `{ error: { code, message, requestId } }`.
 */
export function sendError(
  res: Response,
  status: number,
  code: string,
  message: string,
) {
  res.status(status).json({
    error: {
      code,
      message,
      requestId: `req_${randomUUID()}`,
    },
  });
}
