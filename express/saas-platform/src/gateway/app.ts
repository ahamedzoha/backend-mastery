import { createService } from "../shared/service.js";
import { proxyTo } from "./proxy.js";

/**
 * The only service the outside world can reach. A path not listed here (like the auth service's
 * /.well-known/jwks.json) stays internal.
 */
export const createGateway = (urls: { auth: string; products: string }) =>
  createService(
    "gateway",
    (app) => {
      app.use("/auth", proxyTo("auth", urls.auth));
      app.use("/products", proxyTo("products", urls.products));
    },
    { startsRequests: true },
  );
