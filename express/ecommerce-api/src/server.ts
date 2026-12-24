import { createApp } from './app.js';
import { jwtSecret } from './lib/auth.js';

jwtSecret();

const port = Number(process.env.PORT ?? 3001);

createApp().listen(port, () => {
  console.log(`express ecommerce-api listening on http://localhost:${port}`);
});
