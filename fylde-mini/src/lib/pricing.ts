import type { Money, Order, OrderLine, Product } from "../types";

/** A single pen keeps the lower price if it's reordered within this many days. */
export const PRICE_LOCK_DAYS = 25;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * When the customer's most recent single-pen order was dispatched, or null if
 * they have never had one dispatched.
 */
export function lastSinglePenDispatch(
  orders: Order[],
  products: Product[],
): Date | null {
  const singlePenIds = new Set(
    products.filter((p) => p.singlePen).map((p) => p.id),
  );
  // Must be the MOST RECENT dispatch, not the first one in the array: orders
  // are stored oldest-first, so `find` would return the customer's first ever
  // pen and the lock would expire 25 days after that, not after the latest.
  let latest: Date | null = null;
  for (const o of orders) {
    if (o.dispatchedAt === null) continue;
    if (!o.lines.some((l) => singlePenIds.has(l.productId))) continue;
    if (latest === null || o.dispatchedAt.getTime() > latest.getTime()) {
      latest = o.dispatchedAt;
    }
  }
  return latest;
}

/**
 * Price-lock rule: the lock lasts exactly 25 days (25 x 24 hours) from the
 * moment the last single pen was dispatched. Ordering at any point before
 * that moment gets the lock price; at or after it, the standard price.
 */
export function isPriceLockActive(
  lastDispatch: Date | null,
  now: Date,
): boolean {
  if (!lastDispatch) return false;
  // Compare exact milliseconds: flooring to whole days (and using <=) kept the
  // lock open for up to 25 days 23h 59m, almost a full extra day.
  const elapsed = now.getTime() - lastDispatch.getTime();
  return elapsed >= 0 && elapsed < PRICE_LOCK_DAYS * DAY_MS;
}

/** The price a customer pays for one unit of `product` right now. */
export function unitPriceFor(product: Product, lockActive: boolean): Money {
  if (product.singlePen && lockActive && product.lockPrice) {
    return product.lockPrice;
  }
  return product.standardPrice;
}

export type Totals = {
  subtotal: Money;
  vat: Money;
  delivery: Money;
  total: Money;
};

/**
 * Order totals. All prices INCLUDE VAT (UK retail), so `vat` is the VAT
 * contained in the subtotal, for the invoice - it is not added on top.
 * total = subtotal + delivery. Every value is a string with 2 decimals.
 */
export function computeTotals(
  lines: OrderLine[],
  products: Product[],
  delivery: Money,
): Totals {
  // Work in integer pence so floating-point error never reaches the invoice.
  let subtotalP = 0;
  let vatP = 0;
  for (const line of lines) {
    const product = products.find((p) => p.id === line.productId);
    if (!product) throw new Error(`Unknown product ${line.productId}`);
    const lineP = toPence(line.unitPrice) * line.quantity;
    subtotalP += lineP;
    // Prices are VAT-inclusive, so the VAT inside a line is
    // gross * rate / (100 + rate), e.g. 12.00 at 20% contains 2.00 VAT.
    vatP += Math.round((lineP * product.vatRate) / (100 + product.vatRate));
  }
  // `delivery` is a string: adding it to a number concatenated
  // ("109" + "4.99" = "1094.99"). Convert before adding.
  const totalP = subtotalP + toPence(delivery);
  return {
    subtotal: fromPence(subtotalP),
    vat: fromPence(vatP),
    delivery: fromPence(toPence(delivery)),
    total: fromPence(totalP),
  };
}

function toPence(m: Money): number {
  return Math.round(Number(m) * 100);
}

function fromPence(p: number): Money {
  return (p / 100).toFixed(2);
}
