import { createApp } from "./app.js";
import { signingKeys } from "./lib/signing-keys.js";

signingKeys();

const port = Number(process.env.PORT ?? 3002);

createApp().listen(port, () => {
  console.log(`express auth-system listening on http://localhost:${port}`);
});
