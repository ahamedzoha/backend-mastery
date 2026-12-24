import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { AppException } from '../common/app.exception.js';
import { RateWindows } from '../common/rate-windows.js';

// One email from one IP: stops guessing one person's password.
// Keyed by IP too, so an attacker can't lock a real user out of their own account.
const MAX_PER_ACCOUNT = 5;
// One IP across all emails: stops trying a leaked password list against many accounts.
const MAX_PER_IP = 100;

const accountKey = (ip: string, email: string) => `account:${ip}:${email}`;
const ipKey = (ip: string) => `ip:${ip}`;

@Injectable()
export class LoginLimiter implements OnModuleDestroy {
  private readonly attempts = new RateWindows(15 * 60 * 1000);

  onModuleDestroy() {
    this.attempts.stop();
  }

  /**
   * Call before checking the password. Throws 429 (with Retry-After) when blocked.
   * The attempt is counted up front: if it were counted after argon2, a burst of parallel
   * requests would all pass the check before the first failure was recorded.
   */
  startAttempt(ip: string, email: string) {
    const wait =
      this.attempts.waitFor(accountKey(ip, email), MAX_PER_ACCOUNT) ||
      this.attempts.waitFor(ipKey(ip), MAX_PER_IP);
    if (wait > 0) {
      throw new AppException(
        429,
        'TOO_MANY_ATTEMPTS',
        'Too many login attempts. Try again later',
        { 'Retry-After': String(wait) },
      );
    }
    this.attempts.add(accountKey(ip, email));
    this.attempts.add(ipKey(ip));
  }

  /** Only failures should count: forget this account's attempts and give the IP its attempt back. */
  succeeded(ip: string, email: string) {
    this.attempts.clear(accountKey(ip, email));
    this.attempts.giveBack(ipKey(ip));
  }
}
