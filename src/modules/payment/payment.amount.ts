/**
 * Converts a provider-reported BDT amount (major units, e.g. "100.50") into
 * integer minor units (paisa) without floating-point arithmetic.
 * Returns null for invalid/malformed input.
 */
export function parseBdtMajorToMinor(amount: unknown): number | null {
  if (typeof amount === "number") {
    if (!Number.isFinite(amount) || amount < 0) {
      return null;
    }
    return parseMajorString(amount.toFixed(2));
  }
  if (typeof amount === "string") {
    return parseMajorString(amount.trim());
  }
  return null;
}

function parseMajorString(value: string): number | null {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value);
  if (!match) {
    return null;
  }

  const whole = Number(match[1]);
  const fraction = (match[2] ?? "").padEnd(2, "0");
  const minor = whole * 100 + Number(fraction);

  return Number.isSafeInteger(minor) ? minor : null;
}

