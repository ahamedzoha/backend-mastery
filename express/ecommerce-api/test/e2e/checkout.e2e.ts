import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { prisma } from "../../src/lib/db.js";

// Real HTTP requests against a real database: the races these tests check only happen in
// Postgres, so mocking the database would test nothing.
const app = createApp();
let seq = 0;
const unique = (label: string) => `${label}-${Date.now()}-${seq++}`;

async function customer() {
  const res = await request(app)
    .post("/auth/register")
    .send({
      email: `${unique("buyer")}@example.com`,
      password: "correct-horse-battery",
      name: "Buyer",
    })
    .expect(201);
  return { authorization: `Bearer ${res.body.token}` };
}

async function product(stock: number) {
  const category = await prisma.category.create({
    data: { name: unique("category") },
  });
  return prisma.product.create({
    data: {
      name: unique("product"),
      priceCents: 1000,
      stock,
      categoryId: category.id,
    },
  });
}

async function addToCart(
  auth: { authorization: string },
  productId: number,
  quantity: number,
) {
  await request(app)
    .put(`/cart/items/${productId}`)
    .set(auth)
    .send({ quantity })
    .expect((res) => expect(res.status).toBeLessThan(300));
}

const stockOf = async (id: number) =>
  (await prisma.product.findUniqueOrThrow({ where: { id } })).stock;

afterAll(() => prisma.$disconnect());

describe("checkout", () => {
  it("can't oversell: two buyers, one unit left, one order", async () => {
    const item = await product(1);
    const [ada, bob] = [await customer(), await customer()];
    await addToCart(ada, item.id, 1);
    await addToCart(bob, item.id, 1);

    const results = await Promise.all(
      [ada, bob].map((auth) => request(app).post("/orders").set(auth)),
    );

    expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([
      201, 409,
    ]);
    expect(results.find((r) => r.status === 409)!.body.error.code).toBe(
      "OUT_OF_STOCK",
    );
    expect(await stockOf(item.id)).toBe(0);
  });

  it("turns one cart into one order, even when checkout is sent twice at once", async () => {
    const item = await product(10);
    const auth = await customer();
    await addToCart(auth, item.id, 2);

    const results = await Promise.all(
      [1, 2].map(() => request(app).post("/orders").set(auth)),
    );

    expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([
      201, 409,
    ]);
    expect(results.find((r) => r.status === 409)!.body.error.code).toBe(
      "CART_EMPTY",
    );
    const orders = await request(app).get("/orders").set(auth).expect(200);
    expect(orders.body).toHaveLength(1);
    expect(await stockOf(item.id)).toBe(8);
  });

  it("returns stock once when the same order is cancelled twice at once", async () => {
    const item = await product(5);
    const auth = await customer();
    await addToCart(auth, item.id, 2);
    const order = await request(app).post("/orders").set(auth).expect(201);
    expect(await stockOf(item.id)).toBe(3);

    const results = await Promise.all(
      [1, 2].map(() =>
        request(app).post(`/orders/${order.body.id}/cancel`).set(auth),
      ),
    );

    expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([
      200, 409,
    ]);
    expect(results.find((r) => r.status === 409)!.body.error.code).toBe(
      "NOT_CANCELLABLE",
    );
    expect(await stockOf(item.id)).toBe(5);
  });
});
