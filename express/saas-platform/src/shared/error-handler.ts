import type { ErrorRequestHandler, RequestHandler } from "express";
import { ZodError } from "zod";
import { AppError } from "./errors.js";

export const notFound: RequestHandler = (req, _res, next) => {
  next(
    new AppError(404, "NOT_FOUND", `No route for ${req.method} ${req.path}`),
  );
};

/** Every service answers errors as { error: { code, message } }, so clients can't tell them apart. */
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ZodError) {
    res
      .status(400)
      .json({ error: { code: "VALIDATION", details: err.issues } });
  } else if (err instanceof AppError) {
    res
      .status(err.status)
      .json({ error: { code: err.code, message: err.message } });
  } else if (err?.code === "P2002") {
    // Prisma's unique constraint error. Checked by code, so the gateway needn't load Prisma.
    res.status(409).json({
      error: {
        code: "ALREADY_EXISTS",
        message: "A record with that value already exists",
      },
    });
  } else if (err?.type === "entity.parse.failed") {
    res
      .status(400)
      .json({ error: { code: "INVALID_JSON", message: "Malformed JSON" } });
  } else {
    console.error(err);
    res
      .status(500)
      .json({ error: { code: "INTERNAL", message: "Something went wrong" } });
  }
};
