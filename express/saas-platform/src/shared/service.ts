import { randomUUID } from "node:crypto";
import express, { type Express, type RequestHandler } from "express";
import helmet from "helmet";
import { errorHandler, notFound } from "./error-handler.js";

/**
 * One line per request, with an id that follows it through every service. The gateway makes the id
 * and passes it on, so searching the logs for it shows everything one request did.
 */
const logRequests =
  (service: string, startsHere: boolean): RequestHandler =>
  (req, res, next) => {
    // The gateway ignores an id sent from outside: callers don't get to write our logs.
    const given = startsHere ? undefined : req.get("x-request-id");
    const id = given ?? randomUUID();
    req.headers["x-request-id"] = id;
    res.set("x-request-id", id);

    const start = performance.now();
    res.on("finish", () => {
      const ms = Math.round(performance.now() - start);
      console.log(
        `${id.slice(0, 8)} ${service} ${req.method} ${req.originalUrl.split("?")[0]} ${res.statusCode} ${ms}ms`,
      );
    });
    next();
  };

/** What every service has in common. `routes` adds the rest. */
export function createService(
  name: string,
  routes: (app: Express) => void,
  { startsRequests = false } = {},
) {
  const app = express();
  app.use(helmet());
  app.use(logRequests(name, startsRequests));

  // Only says "this process is up". If it also checked the other services, one of them being down
  // would make the platform restart the healthy ones.
  app.get("/health", (_req, res) => {
    res.json({ status: "ok", service: name });
  });

  routes(app);
  app.use(notFound);
  app.use(errorHandler);
  return app;
}

export function start(name: string, app: Express, port: number) {
  app.listen(port, (err) => {
    if (err) throw err;
    console.log(`${name} listening on http://localhost:${port}`);
  });
}
