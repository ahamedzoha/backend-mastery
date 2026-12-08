import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { AppException } from '../common/app.exception.js';

// Counts login attempts in memory, in this one process. That's enough for a single instance.
// With several instances each would count on its own (and a restart forgets everything):
// that's when the counters move to Redis.

const WINDOW_MS = 15 * 60 * 1000;
// One email from one IP: stops guessing one person's password.
// Keyed by IP too, so an attacker can't lock a real user out of their own account.
const MAX_PER_ACCOUNT = 5;
// One IP across all emails: stops trying a leaked password list against many accounts.
const MAX_PER_IP = 100;

type Window = { count: number; resetAt: number };

const keys = (ip: string, email: string) =>
  [
    [`account:${ip}:${email}`, MAX_PER_ACCOUNT],
    [`ip:${ip}`, MAX_PER_IP],
  ] as const;

@Injectable()
export class LoginLimiter implements OnModuleDestroy {
  private readonly windows = new Map<string, Window>();

  // Drop expired windows now and then, so the map doesn't grow forever.
  // unref(): this timer alone shouldn't keep the process (or a test run) alive.
  private readonly sweeper = setInterval(() => {
    const now = Date.now();
    for (const [key, window] of this.windows) {
      if (window.resetAt <= now) this.windows.delete(key);
    }
  }, WINDOW_MS).unref();

  onModuleDestroy() {
    clearInterval(this.sweeper);
  }

  /**
   * Call before checking the password. Throws 429 (with Retry-After) when blocked.
   * The attempt is counted up front: if it were counted after argon2, a burst of parallel
   * requests would all pass the check before the first failure was recorded.
   */
  startAttempt(ip: string, email: string) {
    const now = Date.now();
    for (const [key, max] of keys(ip, email)) {
      const window = this.live(key, now);
      if (window && window.count >= max) {
        const wait = Math.ceil((window.resetAt - now) / 1000);
        throw new AppException(
          429,
          'TOO_MANY_ATTEMPTS',
          'Too many login attempts. Try again later',
          { 'Retry-After': String(wait) },
        );
      }
    }
    for (const [key] of keys(ip, email)) {
      const window = this.live(key, now);
      if (window) window.count++;
      else this.windows.set(key, { count: 1, resetAt: now + WINDOW_MS });
    }
  }

  /** Only failures should count: forget this account's attempts and give the IP its attempt back. */
  succeeded(ip: string, email: string) {
    this.windows.delete(`account:${ip}:${email}`);
    const window = this.live(`ip:${ip}`, Date.now());
    if (window) window.count--;
  }

  private live(key: string, now: number) {
    const window = this.windows.get(key);
    return window && window.resetAt > now ? window : undefined;
  }
}
