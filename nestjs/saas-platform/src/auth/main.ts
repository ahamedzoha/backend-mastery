import '../shared/env.js';
import { start } from '../shared/service.js';
import { AuthModule } from './auth.module.js';

await start('auth', Number(process.env.AUTH_PORT ?? 3141), AuthModule);
