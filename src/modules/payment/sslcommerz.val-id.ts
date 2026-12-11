/**
 * Strict allowlist for SSLCommerz validation IDs.
 *
 * SSLCommerz `val_id` values are opaque tokens, but they consist only of
 * alphanumerics with `.`, `_` and `-`. Rejecting anything else prevents special
 * characters (e.g. `&`, `?`, whitespace, newlines) from being interpolated into
 * the provider validation URL, and the length is bounded.
 */
const MAX_VAL_ID_LENGTH = 120;
const VAL_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export function isValidValId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= MAX_VAL_ID_LENGTH &&
    VAL_ID_PATTERN.test(value)
  );
}