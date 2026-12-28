import { start } from "../shared/service.js";
import { createGateway } from "./app.js";

start(
  "gateway",
  createGateway({
    auth: process.env.AUTH_URL ?? "http://localhost:3041",
    products: process.env.PRODUCTS_URL ?? "http://localhost:3042",
  }),
  Number(process.env.GATEWAY_PORT ?? 3004),
);
