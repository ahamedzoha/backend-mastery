import { createApp } from "./app.js";
import { jwtSecret } from "./lib/auth.js";

jwtSecret();

const port = Number(process.env.PORT ?? 3002);

createApp().listen(port, () => {
  console.log(`express auth-system listening on http://localhost:${port}`);
});
