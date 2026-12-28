import express from "express";
import { createRemoteJWKSet } from "jose";
import { z } from "zod";
import { prisma } from "../shared/db.js";
import { createService } from "../shared/service.js";
import { requireAuth } from "../shared/tokens.js";

const productBody = z.object({
  name: z.string().trim().min(1).max(200),
  priceCents: z.number().int().min(0).max(100_000_000),
});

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

    app.get("/products", async (_req, res) => {
      res.json(await prisma.product.findMany({ orderBy: { id: "asc" } }));
    });

    app.post("/products", async (req, res) => {
      const data = productBody.parse(req.body);
      const product = await prisma.product.create({
        data: { ...data, createdBy: req.user!.id },
      });
      res.status(201).json(product);
    });
  });
