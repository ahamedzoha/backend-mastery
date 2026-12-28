import {
  All,
  Controller,
  type DynamicModule,
  Inject,
  Module,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { forward } from './proxy.js';

const SERVICE_URLS = Symbol('SERVICE_URLS');
type ServiceUrls = { auth: string; products: string; timeoutMs?: number };

/**
 * The only service the outside world can reach. A path not listed here (like the auth service's
 * /.well-known/jwks.json) stays internal. `{/*path}` means: this path and everything under it.
 */
@Controller()
export class GatewayController {
  constructor(@Inject(SERVICE_URLS) private readonly urls: ServiceUrls) {}

  // @Res() hands us the response, so Nest doesn't send one itself.
  @All('auth{/*path}')
  auth(@Req() req: Request, @Res() res: Response) {
    const { auth, timeoutMs } = this.urls;
    return forward('auth', auth, req, res, timeoutMs);
  }

  @All('products{/*path}')
  products(@Req() req: Request, @Res() res: Response) {
    const { products, timeoutMs } = this.urls;
    return forward('products', products, req, res, timeoutMs);
  }
}

@Module({})
export class GatewayModule {
  static register(urls: ServiceUrls): DynamicModule {
    return {
      module: GatewayModule,
      controllers: [GatewayController],
      providers: [{ provide: SERVICE_URLS, useValue: urls }],
    };
  }
}
