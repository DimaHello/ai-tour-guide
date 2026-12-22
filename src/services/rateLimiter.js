function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isRetryableError(err) {
  const status = Number(
    err?.status ?? err?.statusCode ?? err?.code ?? err?.response?.status ?? 0
  );
  if (status === 429 || status === 503 || status === 500 || status === 504) {
    return true;
  }
  const msg = String(err?.message || '').toLowerCase();
  return (
    msg.includes('429') ||
    msg.includes('503') ||
    msg.includes('rate limit') ||
    msg.includes('quota') ||
    msg.includes('resource_exhausted') ||
    msg.includes('unavailable') ||
    msg.includes('overloaded')
  );
}

export class RateLimitError extends Error {
  constructor(message, retryAfterMs = 15000) {
    super(message);
    this.name = 'RateLimitError';
    this.status = 429;
    this.retryAfterMs = retryAfterMs;
  }
}

/**
 * Sliding-window RPM rate limiter with sequential queue and exponential backoff retry.
 * Protects Free Tier Gemini API limits (5-15 RPM).
 */
export class RateLimiter {
  constructor({
    rpm = 12,
    windowMs = 60_000,
    maxWaitMs = 20_000,
    sleepFn = defaultSleep,
    nowFn = () => Date.now(),
  } = {}) {
    this.rpm = Math.max(1, Number(rpm || 12));
    this.windowMs = windowMs;
    this.maxWaitMs = maxWaitMs;
    this.sleepFn = sleepFn;
    this.nowFn = nowFn;
    this.timestamps = [];
    this.queue = Promise.resolve();
  }

  _prune(now) {
    const cutoff = now - this.windowMs;
    while (this.timestamps.length > 0 && this.timestamps[0] <= cutoff) {
      this.timestamps.shift();
    }
  }

  getStats() {
    this._prune(this.nowFn());
    return {
      rpm: this.rpm,
      usedInWindow: this.timestamps.length,
      remaining: Math.max(0, this.rpm - this.timestamps.length),
    };
  }

  async acquire() {
    const run = async () => {
      const start = this.nowFn();
      while (true) {
        const now = this.nowFn();
        this._prune(now);
        if (this.timestamps.length < this.rpm) {
          this.timestamps.push(now);
          return;
        }
        const oldest = this.timestamps[0];
        const waitMs = Math.max(50, oldest + this.windowMs - now + 25);
        if (now - start + waitMs > this.maxWaitMs) {
          throw new RateLimitError(
            `Rate limit reached (${this.rpm} RPM). Retry in ${Math.ceil(waitMs / 1000)}s.`,
            waitMs
          );
        }
        await this.sleepFn(waitMs);
      }
    };

    const next = this.queue.then(run, run);
    this.queue = next.catch(() => {});
    return next;
  }

  async withRetry(fn, { maxRetries = 2, baseDelayMs = 800 } = {}) {
    let lastError;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        await this.acquire();
        return await fn(attempt);
      } catch (err) {
        lastError = err;
        if (err instanceof RateLimitError) {
          throw err;
        }
        if (attempt >= maxRetries || !isRetryableError(err)) {
          throw err;
        }
        const jitter = Math.floor(Math.random() * 250);
        const delayMs = baseDelayMs * Math.pow(2, attempt) + jitter;
        await this.sleepFn(delayMs);
      }
    }
    throw lastError;
  }
}
