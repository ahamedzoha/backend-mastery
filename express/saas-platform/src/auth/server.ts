import { start } from "../shared/service.js";
import { createAuth } from "./app.js";

start("auth", createAuth(), Number(process.env.AUTH_PORT ?? 3041));
