import { RateWindows } from "./rate-windows.js";

// One inbox, whoever is asking: stops flooding someone with verification and reset emails.
const MAX_PER_INBOX = 5;
// One IP across all addresses: stops sending a few emails each to a long list of people.
const MAX_PER_IP = 50;

const requests = new RateWindows(60 * 60 * 1000);

/**
 * Call before sending an email someone asked for. Returns how many seconds to wait if blocked.
 * It counts the address as typed, whether or not it has an account, so a 429 reveals nothing.
 */
export function startEmailRequest(ip: string, email: string) {
  const wait =
    requests.waitFor(`inbox:${email}`, MAX_PER_INBOX) ||
    requests.waitFor(`ip:${ip}`, MAX_PER_IP);
  if (wait > 0) return wait;
  requests.add(`inbox:${email}`);
  requests.add(`ip:${ip}`);
  return 0;
}
