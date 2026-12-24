import { Controller, Get, Header } from '@nestjs/common';
import { signingKeys } from './signing-keys.js';

@Controller('.well-known')
export class JwksController {
  // The public key, in the standard place. Other services (the chat apps) verify our tokens with it.
  @Get('jwks.json')
  @Header('Cache-Control', 'public, max-age=300')
  jwks() {
    return signingKeys().jwks;
  }
}
