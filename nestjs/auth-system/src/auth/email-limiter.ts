import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { AppException } from '../common/app.exception.js';
import { RateWindows } from '../common/rate-windows.js';

// One inbox, whoever is asking: stops flooding someone with verification and reset emails.
const MAX_PER_INBOX = 5;
// One IP across all addresses: stops sending a few emails each to a long list of people.
const MAX_PER_IP = 50;

@Injectable()
export class EmailLimiter implements OnModuleDestroy {
  private readonly requests = new RateWindows(60 * 60 * 1000);

  onModuleDestroy() {
    this.requests.stop();
  }

  /**
   * Call before sending an email someone asked for. Throws 429 (with Retry-After) when blocked.
   * It counts the address as typed, whether or not it has an account, so a 429 reveals nothing.
   */
  startRequest(ip: string, email: string) {
    const wait =
      this.requests.waitFor(`inbox:${email}`, MAX_PER_INBOX) ||
      this.requests.waitFor(`ip:${ip}`, MAX_PER_IP);
    if (wait > 0) {
      throw new AppException(
        429,
        'TOO_MANY_REQUESTS',
        'Too many emails requested. Try again later',
        { 'Retry-After': String(wait) },
      );
    }
    this.requests.add(`inbox:${email}`);
    this.requests.add(`ip:${ip}`);
  }
}
