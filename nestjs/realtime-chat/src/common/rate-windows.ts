type Window = { count: number; resetAt: number };

/**
 * Counts events per key in fixed time windows. In memory, so it covers this one process: with
 * several instances each would count on its own (and a restart forgets everything). That's when
 * the counters move to Redis.
 */
export class RateWindows {
  private readonly windows = new Map<string, Window>();
  private readonly sweeper: NodeJS.Timeout;

  constructor(private readonly windowMs: number) {
    // Drop expired windows now and then, so the map doesn't grow forever.
    // unref(): this timer alone shouldn't keep the process (or a test run) alive.
    this.sweeper = setInterval(() => {
      const now = Date.now();
      for (const [key, window] of this.windows) {
        if (window.resetAt <= now) this.windows.delete(key);
      }
    }, windowMs).unref();
  }

  /** Seconds until this key may go again, or 0 if it is still under `max`. */
  waitFor(key: string, max: number) {
    const window = this.live(key);
    if (!window || window.count < max) return 0;
    return Math.ceil((window.resetAt - Date.now()) / 1000);
  }

  add(key: string) {
    const window = this.live(key);
    if (window) window.count++;
    else {
      this.windows.set(key, { count: 1, resetAt: Date.now() + this.windowMs });
    }
  }

  /** Takes one event back, for something that turned out not to count. */
  giveBack(key: string) {
    const window = this.live(key);
    if (window) window.count--;
  }

  clear(key: string) {
    this.windows.delete(key);
  }

  stop() {
    clearInterval(this.sweeper);
  }

  private live(key: string) {
    const window = this.windows.get(key);
    return window && window.resetAt > Date.now() ? window : undefined;
  }
}
