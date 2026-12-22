import test from 'node:test';
import assert from 'node:assert/strict';
import { RateLimiter, RateLimitError, isRetryableError } from '../../src/services/rateLimiter.js';

test('isRetryableError detects 429 and 503', () => {
  assert.equal(isRetryableError({ status: 429 }), true);
  assert.equal(isRetryableError({ status: 503 }), true);
  assert.equal(isRetryableError(new Error('RESOURCE_EXHAUSTED quota exceeded')), true);
  assert.equal(isRetryableError({ status: 400, message: 'Bad request' }), false);
});

test('RateLimiter retries 429 with exponential backoff and succeeds', async () => {
  const sleeps = [];
  const limiter = new RateLimiter({
    rpm: 10,
    sleepFn: async (ms) => { sleeps.push(ms); },
  });
  let calls = 0;
  const result = await limiter.withRetry(
    async () => {
      calls += 1;
      if (calls < 3) {
        const err = new Error('Too Many Requests');
        err.status = 429;
        throw err;
      }
      return 'ok';
    },
    { maxRetries: 3, baseDelayMs: 1000 }
  );
  assert.equal(result, 'ok');
  assert.equal(calls, 3);
  assert.equal(sleeps.length, 2);
  assert.ok(sleeps[0] >= 1000 && sleeps[0] <= 1250);
  assert.ok(sleeps[1] >= 2000 && sleeps[1] <= 2250);
  assert.ok(sleeps[1] > sleeps[0]);
});

test('RateLimiter throws RateLimitError when window exhausted and wait exceeds maxWaitMs', async () => {
  let fakeNow = 1000;
  const limiter = new RateLimiter({
    rpm: 2,
    windowMs: 60_000,
    maxWaitMs: 500,
    nowFn: () => fakeNow,
    sleepFn: async (ms) => { fakeNow += ms; },
  });
  await limiter.acquire();
  await limiter.acquire();
  await assert.rejects(() => limiter.acquire(), RateLimitError);
});
