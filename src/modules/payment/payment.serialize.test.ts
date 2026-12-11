import test from "node:test";
import assert from "node:assert/strict";
import { Long, ObjectId } from "mongodb";

import type { Payment } from "./payment.model.ts";
import { serializePayment } from "./payment.serialize.ts";

function makePayment(amountMinor: Long): Payment {
  const when = new Date("2026-01-01T00:00:00.000Z");
  return {
    _id: new ObjectId(),
    bookingId: new ObjectId(),
    provider: "SSLCOMMERZ",
    providerTransactionId: "txn_test",
    providerValidationId: "val_test",
    status: "SUCCEEDED",
    amount: { amountMinor, currency: "BDT" },
    receivedAt: when,
    createdAt: when,
    updatedAt: when,
  };
}

test("serializes a normal amount to a plain number", () => {
  const result = serializePayment(makePayment(Long.fromNumber(125000)));

  assert.equal(typeof result.amount.amountMinor, "number");
  assert.equal(result.amount.amountMinor, 125000);
  assert.equal(result.amount.currency, "BDT");
  assert.equal(result.provider, "SSLCOMMERZ");
  assert.match(result._id, /^[0-9a-f]{24}$/);
  assert.match(result.bookingId, /^[0-9a-f]{24}$/);
  assert.equal(result.receivedAt, "2026-01-01T00:00:00.000Z");
});

test("preserves a large (max safe) amount exactly", () => {
  const max = Number.MAX_SAFE_INTEGER; // 9007199254740991
  const result = serializePayment(makePayment(Long.fromString(String(max))));

  assert.equal(Number.isSafeInteger(result.amount.amountMinor), true);
  assert.equal(result.amount.amountMinor, max);
});

test("throws for a value greater than Number.MAX_SAFE_INTEGER", () => {
  // MAX_SAFE_INTEGER + 1 — exactly representable as a double but not "safe".
  const unsafe = Long.fromString("9007199254740992");
  assert.throws(
    () => serializePayment(makePayment(unsafe)),
    /safe integer range/,
  );
});

test("throws for a very large value outside the safe range", () => {
  const huge = Long.fromString("10000000000000000000"); // 1e19
  assert.throws(
    () => serializePayment(makePayment(huge)),
    /safe integer range/,
  );
});

test("does not leak a BSON Long object ({low,high,unsigned})", () => {
  const result = serializePayment(makePayment(Long.fromNumber(1))) as unknown as {
    amount: { amountMinor: unknown };
  };
  assert.equal(
    typeof result.amount.amountMinor === "object",
    false,
    "amountMinor must not be a Long object",
  );
});