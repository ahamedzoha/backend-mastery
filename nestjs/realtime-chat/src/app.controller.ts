import { Controller, Get } from '@nestjs/common';
import { AppService } from './app.service.js';

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get('health')
  health() {
    return this.appService.health();
  }

  // What the demo page (public/) needs to know about its environment.
  @Get('client-config')
  clientConfig() {
    return {
      framework: 'NestJS',
      // The auth service as the browser sees it, if different from AUTH_URL.
      authUrl:
        process.env.PUBLIC_AUTH_URL ??
        process.env.AUTH_URL ??
        'http://localhost:3102',
      peerDemoUrl: process.env.PEER_DEMO_URL ?? null,
    };
  }
}
