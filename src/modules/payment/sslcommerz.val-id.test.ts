import test from "node:test";
import assert from "node:assert/strict";

import { isValidValId } from "./sslcommerz.val-id.ts";

test("accepts valid SSLCommerz val_id values", () => {
  const valid = [
    "6A1B2C3D4E5F",
    "240612.1234567",
    "abc_DEF-123.456",
    "A1",
    "a".repeat(120),
  ];
  for (const value of valid) {
    assert.equal(isValidValId(value), true, `expected valid: ${value}`);
  }
});

test("rejects invalid SSLCommerz val_id values", () => {
  const invalid: unknown[] = [
    "",
    "   ",
    "a".repeat(121), // oversized
    "abc&store_id=evil", // parameter injection
    "abc?x=1",
    "abc/def",
    "abc def",
    "abc\n123",
    "-leadingPunct", // must start alphanumeric
    ".dotfirst",
    "abc%20",
    null,
    undefined,
    123,
    {},
  ];
  for (const value of invalid) {
    assert.equal(
      isValidValId(value),
      false,
      `expected invalid: ${String(value)}`,
    );
  }
});