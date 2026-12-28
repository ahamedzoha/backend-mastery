import { start } from "../shared/service.js";
import { createProducts } from "./app.js";

start(
  "products",
  createProducts(process.env.AUTH_URL ?? "http://localhost:3041"),
  Number(process.env.PRODUCTS_PORT ?? 3042),
);
