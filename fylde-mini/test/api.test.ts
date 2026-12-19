import { beforeEach, describe, expect, it } from "vitest";
import { app } from "../src/app";
import { db, resetDb } from "../src/db";
import type { Order } from "../src/types";

beforeEach(() => resetDb());

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  app.request(path, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

describe("API", () => {
  it("lists products", async () => {
    const res = await app.request("/products");
    expect(res.status).toBe(200);
    const json = (await res.json()) as { data: unknown[] };
    expect(json.data.length).toBe(4);
  });

  it("refuses to place an order without a user", async () => {
    const res = await post("/orders", { lines: [{ productId: 1, quantity: 1 }] });
    expect(res.status).toBe(401);
  });

  it("places an order at the standard price for a first-time customer", async () => {
    const res = await post(
      "/orders",
      { lines: [{ productId: 1, quantity: 1 }] },
      { "x-user-id": "u_alice" },
    );
    expect(res.status).toBe(201);
    const json = (await res.json()) as { data: { total: string; status: string } };
    expect(json.data.status).toBe("pending");
    expect(json.data.total).toBe("153.99");
  });

  it("rejects an unknown product", async () => {
    const res = await post(
      "/orders",
      { lines: [{ productId: 999, quantity: 1 }] },
      { "x-user-id": "u_alice" },
    );
    expect(res.status).toBe(400);
  });

  it.each([-1, 0, 1.5])("rejects quantity %s", async (quantity) => {
    const res = await post(
      "/orders",
      { lines: [{ productId: 1, quantity }] },
      { "x-user-id": "u_alice" },
    );
    expect(res.status).toBe(400);
  });

  it("gives the lock price based on the MOST RECENT pen dispatch", async () => {
    const DAY = 24 * 60 * 60 * 1000;
    const past = (days: number) => new Date(Date.now() - days * DAY);
    const old: Order = {
      id: 100, userId: "u_alice", status: "dispatched",
      lines: [{ productId: 1, quantity: 1, unitPrice: "149.00" }],
      subtotal: "149.00", vat: "0.00", delivery: "4.99", total: "153.99",
      createdAt: past(62), dispatchedAt: past(60), paymentId: "p1",
    };
    db.orders.push(old, { ...old, id: 101, createdAt: past(7), dispatchedAt: past(5), paymentId: "p2" });

    const res = await post(
      "/orders",
      { lines: [{ productId: 1, quantity: 1 }] },
      { "x-user-id": "u_alice" },
    );
    const json = (await res.json()) as { data: { total: string } };
    expect(json.data.total).toBe("113.99");
  });
});

describe("Order privacy", () => {
  const createOrder = async (user: string) => {
    const res = await post("/orders", { lines: [{ productId: 1, quantity: 1 }] }, { "x-user-id": user });
    return ((await res.json()) as { data: { id: number } }).data.id;
  };

  it("lets a customer read their own order", async () => {
    const id = await createOrder("u_alice");
    const res = await app.request(`/orders/${id}`, { headers: { "x-user-id": "u_alice" } });
    expect(res.status).toBe(200);
  });

  // Bug: any logged-in user could read any order by id (health data leak).
  it("does not let a customer read someone else's order", async () => {
    const id = await createOrder("u_alice");
    const res = await app.request(`/orders/${id}`, { headers: { "x-user-id": "u_bob" } });
    expect(res.status).toBe(404);
  });

  it("requires a user to read an order", async () => {
    const id = await createOrder("u_alice");
    const res = await app.request(`/orders/${id}`);
    expect(res.status).toBe(401);
  });
});

describe("Payment webhook", () => {
  const SECRET = { "x-webhook-secret": "test-secret" };
  const bobOrder = async () => {
    const res = await post("/orders", { lines: [{ productId: 3, quantity: 1 }] }, { "x-user-id": "u_bob" });
    return ((await res.json()) as { data: { id: number } }).data.id;
  };
  const alice = () => db.users.find((u) => u.id === "u_alice")!;

  it("rejects a webhook without the secret", async () => {
    const id = await bobOrder();
    const res = await post("/webhooks/payment", { orderId: id, paymentId: "pay_1", status: "paid" });
    expect(res.status).toBe(401);
    expect(db.orders[0]!.status).toBe("pending");
  });

  it("marks the order paid and credits the referrer GBP 5", async () => {
    const id = await bobOrder();
    const res = await post("/webhooks/payment", { orderId: id, paymentId: "pay_1", status: "paid" }, SECRET);
    expect(res.status).toBe(200);
    expect(db.orders[0]!.status).toBe("paid");
    expect(alice().credit).toBe("5.00");
  });

  // Bug: every retried webhook added another GBP 5.
  it("credits the referrer only once when the webhook is retried", async () => {
    const id = await bobOrder();
    for (let i = 0; i < 3; i++) {
      await post("/webhooks/payment", { orderId: id, paymentId: "pay_1", status: "paid" }, SECRET);
    }
    expect(alice().credit).toBe("5.00");
  });

  // Bug: every paid order from a referred customer paid out, not just the first.
  it("does not credit the referrer for the friend's second order", async () => {
    const first = await bobOrder();
    await post("/webhooks/payment", { orderId: first, paymentId: "pay_1", status: "paid" }, SECRET);
    const second = await bobOrder();
    await post("/webhooks/payment", { orderId: second, paymentId: "pay_2", status: "paid" }, SECRET);
    expect(alice().credit).toBe("5.00");
  });

  it("a late retry does not move a dispatched order back to paid", async () => {
    const id = await bobOrder();
    await post("/webhooks/payment", { orderId: id, paymentId: "pay_1", status: "paid" }, SECRET);
    db.orders[0]!.status = "dispatched";
    await post("/webhooks/payment", { orderId: id, paymentId: "pay_1", status: "paid" }, SECRET);
    expect(db.orders[0]!.status).toBe("dispatched");
  });

  it("does not reward the referrer for a failed payment", async () => {
    const id = await bobOrder();
    await post("/webhooks/payment", { orderId: id, paymentId: "pay_1", status: "failed" }, SECRET);
    expect(alice().credit).toBe("0.00");
  });
});
