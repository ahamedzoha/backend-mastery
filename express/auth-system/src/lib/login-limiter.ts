import { RateWindows } from "./rate-windows.js";

// One email from one IP: stops guessing one person's password.
// Keyed by IP too, so an attacker can't lock a real user out of their own account.
const MAX_PER_ACCOUNT = 5;
// One IP across all emails: stops trying a leaked password list against many accounts.
const MAX_PER_IP = 100;

const attempts = new RateWindows(15 * 60 * 1000);
const accountKey = (ip: string, email: string) => `account:${ip}:${email}`;
const ipKey = (ip: string) => `ip:${ip}`;

/**
 * Call before checking the password. Returns how many seconds to wait if blocked.
 * The attempt is counted up front: if it were counted after argon2, a burst of parallel
 * requests would all pass the check before the first failure was recorded.
 */
export function startLoginAttempt(ip: string, email: string) {
  const wait =
    attempts.waitFor(accountKey(ip, email), MAX_PER_ACCOUNT) ||
    attempts.waitFor(ipKey(ip), MAX_PER_IP);
  if (wait > 0) return wait;
  attempts.add(accountKey(ip, email));
  attempts.add(ipKey(ip));
  return 0;
}

/** Only failures should count: forget this account's attempts and give the IP its attempt back. */
export function loginSucceeded(ip: string, email: string) {
  attempts.clear(accountKey(ip, email));
  attempts.giveBack(ipKey(ip));
}
