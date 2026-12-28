import express from "express";
import { createRemoteJWKSet } from "jose";
import { z } from "zod";
import { AppError } from "../shared/errors.js";
import { createService } from "../shared/service.js";
import { requireAuth } from "../shared/tokens.js";
import { forTenant } from "./db.js";

const productBody = z.object({
  name: z.string().trim().min(1).max(200),
  priceCents: z.number().int().min(0).max(100_000_000),
});

// The max is Postgres INT's limit: a bigger number would fail in the database with a 500.
const idParams = z.object({
  id: z.coerce.number().int().positive().max(2_147_483_647),
});

// 404 for another company's product too. A 403 would confirm that the id exists.
const notFound = () => new AppError(404, "NOT_FOUND", "Product not found");

// Every query names the tenant itself AND runs inside forTenant. The first is how the code should
// read; the second is what saves us the day someone forgets the first.
export const createProducts = (authUrl: string) =>
  createService("products", (app) => {
    app.use(express.json());
    // Fetched from the auth service on first use, then cached. So tokens keep working here for a
    // while even if the auth service is down.
    app.use(
      requireAuth(
        createRemoteJWKSet(new URL("/.well-known/jwks.json", authUrl)),
      ),
    );

    app.get("/products", async (req, res) => {
      const { tenantId } = req.user!;
      const products = await forTenant(tenantId, (db) =>
        db.product.findMany({ where: { tenantId }, orderBy: { id: "asc" } }),
      );
      res.json(products);
    });

    app.post("/products", async (req, res) => {
      const { id: createdBy, tenantId } = req.user!;
      const data = productBody.parse(req.body);
      const product = await forTenant(tenantId, (db) =>
        db.product.create({ data: { ...data, tenantId, createdBy } }),
      );
      res.status(201).json(product);
    });

    app.get("/products/:id", async (req, res) => {
      const { tenantId } = req.user!;
      const { id } = idParams.parse(req.params);
      const product = await forTenant(tenantId, (db) =>
        db.product.findFirst({ where: { id, tenantId } }),
      );
      if (!product) throw notFound();
      res.json(product);
    });

    app.delete("/products/:id", async (req, res) => {
      const { tenantId } = req.user!;
      const { id } = idParams.parse(req.params);
      const { count } = await forTenant(tenantId, (db) =>
        db.product.deleteMany({ where: { id, tenantId } }),
      );
      if (count === 0) throw notFound();
      res.status(204).end();
    });
  });
