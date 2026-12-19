import { describe, expect, it } from "vitest";
import { db, resetDb } from "../src/db";
import {
  computeTotals,
  isPriceLockActive,
  lastSinglePenDispatch,
} from "../src/lib/pricing";
import type { Order } from "../src/types";

const DAY = 24 * 60 * 60 * 1000;
const now = new Date("2027-01-20T10:00:00Z");

describe("isPriceLockActive", () => {
  it("is off when there was no previous single pen", () => {
    expect(isPriceLockActive(null, now)).toBe(false);
  });
  it("is on 24 days after dispatch", () => {
    expect(isPriceLockActive(new Date(now.getTime() - 24 * DAY), now)).toBe(true);
  });
  it("is off 25 days and 1 hour after dispatch", () => {
    const dispatched = new Date(now.getTime() - 25 * DAY - 60 * 60 * 1000);
    expect(isPriceLockActive(dispatched, now)).toBe(false);
  });
  // Bug: flooring to whole days and using <= kept the lock for ~26 days.
  it("is on 1ms before the 25 days are up", () => {
    expect(isPriceLockActive(new Date(now.getTime() - 25 * DAY + 1), now)).toBe(true);
  });
  it("is off at exactly 25 days", () => {
    expect(isPriceLockActive(new Date(now.getTime() - 25 * DAY), now)).toBe(false);
  });
  it("is off 25 days and 23 hours after dispatch", () => {
    const dispatched = new Date(now.getTime() - 25 * DAY - 23 * 60 * 60 * 1000);
    expect(isPriceLockActive(dispatched, now)).toBe(false);
  });
});

describe("lastSinglePenDispatch", () => {
  resetDb();
  const order = (id: number, productId: number, dispatchedAt: Date | null): Order => ({
    id, userId: "u_alice", status: dispatchedAt ? "dispatched" : "paid",
    lines: [{ productId, quantity: 1, unitPrice: "149.00" }],
    subtotal: "149.00", vat: "0.00", delivery: "4.99", total: "153.99",
    createdAt: new Date("2026-01-01T00:00:00Z"), dispatchedAt, paymentId: "p",
  });

  // Bug: used .find(), which returned the OLDEST dispatched pen.
  it("returns the most recent single-pen dispatch, not the first", () => {
    const older = new Date("2026-11-01T10:00:00Z");
    const newer = new Date("2026-12-10T10:00:00Z");
    const orders = [order(1, 1, older), order(2, 2, newer), order(3, 1, null)];
    expect(lastSinglePenDispatch(orders, db.products)).toEqual(newer);
  });
  it("ignores orders without a single pen", () => {
    const orders = [order(1, 1, new Date("2026-11-01T10:00:00Z")), order(2, 3, new Date("2026-12-10T10:00:00Z"))];
    expect(lastSinglePenDispatch(orders, db.products)).toEqual(new Date("2026-11-01T10:00:00Z"));
  });
});

describe("computeTotals", () => {
  resetDb();

  it("adds delivery to a zero-VAT order", () => {
    const t = computeTotals(
      [{ productId: 1, quantity: 1, unitPrice: "109.00" }],
      db.products,
      "4.99",
    );
    expect(t).toEqual({
      subtotal: "109.00",
      vat: "0.00",
      delivery: "4.99",
      total: "113.99",
    });
  });

  it("works out the VAT included in a 20% item", () => {
    const t = computeTotals(
      [{ productId: 3, quantity: 1, unitPrice: "12.00" }],
      db.products,
      "4.99",
    );
    expect(t.vat).toBe("2.00");
    expect(t.total).toBe("16.99");
  });

  it("handles mixed VAT rates and quantities", () => {
    const t = computeTotals(
      [
        { productId: 1, quantity: 1, unitPrice: "149.00" },
        { productId: 3, quantity: 3, unitPrice: "12.00" },
        { productId: 4, quantity: 1, unitPrice: "3.50" },
      ],
      db.products,
      "4.99",
    );
    // VAT = 36.00/6 + 3.50/6 = 6.00 + 0.58
    expect(t).toEqual({ subtotal: "188.50", vat: "6.58", delivery: "4.99", total: "193.49" });
  });

  it("always returns totals with exactly 2 decimals (no float noise)", () => {
    const t = computeTotals(
      [{ productId: 4, quantity: 3, unitPrice: "0.10" }],
      db.products,
      "4.99",
    );
    expect(t.subtotal).toBe("0.30");
    expect(t.total).toBe("5.29");
  });
});
