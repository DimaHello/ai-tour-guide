import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateUsageCost,
  extractUsageTokens,
  calculateUnitEconomics,
} from '../../src/services/pricing.js';

test('extractUsageTokens parses Interactions API modality breakdown', () => {
  const usage = {
    total_input_tokens: 1200,
    total_output_tokens: 150,
    total_cached_tokens: 200,
    input_tokens_by_modality: [
      { modality: 'text', tokens: 942 },
      { modality: 'image', tokens: 258 },
    ],
    output_tokens_by_modality: [{ modality: 'text', tokens: 150 }],
  };
  const t = extractUsageTokens(usage);
  assert.equal(t.inputTextTokens, 942);
  assert.equal(t.inputImageTokens, 258);
  assert.equal(t.outputTextTokens, 150);
  assert.equal(t.cachedTokens, 200);
});

test('calculateUsageCost calculates gemini-3.5-flash-lite cost in USD and RUB', () => {
  const res = calculateUsageCost(
    {
      inputTextTokens: 1000,
      inputImageTokens: 258,
      outputTextTokens: 200,
    },
    'gemini-3.5-flash-lite',
    100
  );
  // (1258/1e6)*0.30 + (200/1e6)*2.50 = 0.0003774 + 0.0005 = 0.0008774
  assert.ok(Math.abs(res.costUsd - 0.0008774) < 1e-7);
  assert.ok(Math.abs(res.costRub - 0.08774) < 1e-5);
});

test('calculateUsageCost applies 95% cached input discount on gemini-live-1', () => {
  const noCache = calculateUsageCost(
    { inputTextTokens: 100_000, outputAudioTokens: 0 },
    'gemini-live-1',
    95
  );
  const withCache = calculateUsageCost(
    { inputTextTokens: 100_000, cachedTokens: 100_000, outputAudioTokens: 0 },
    'gemini-live-1',
    95
  );
  assert.ok(withCache.costUsd < noCache.costUsd * 0.1);
});

test('calculateUsageCost returns $0 for browser-tts', () => {
  const res = calculateUsageCost({ audioDurationSec: 60 }, 'browser-tts', 95);
  assert.equal(res.costUsd, 0);
  assert.equal(res.costRub, 0);
});

test('calculateUnitEconomics returns 5 architectures matching TZ economics ranges', () => {
  const econ = calculateUnitEconomics({
    durationMin: 60,
    frameIntervalSec: 4.5,
    scansPerHour: 28,
    cacheHitPct: 35,
    passPriceUsd: 14.99,
    fairUseMin: 180,
    utilizationPct: 33,
    paymentFeePct: 15,
    usdToRub: 95,
  });
  assert.equal(econ.rows.length, 5);
  const byId = Object.fromEntries(econ.rows.map((r) => [r.id, r]));
  assert.ok(byId.live_naive.costPerHourUsd > byId.live_opt.costPerHourUsd);
  assert.ok(byId.live_opt.costPerHourUsd > byId.scan_gemini_tts.costPerHourUsd);
  assert.ok(byId.scan_gemini_tts.marginPct > 90);
  assert.ok(byId.hybrid.costPerHourUsd < byId.live_opt.costPerHourUsd);
  assert.ok(byId.hybrid.costPerHourUsd > byId.scan_gemini_tts.costPerHourUsd);
});

test('calculateUnitEconomics Web-to-App (3%) yields higher profit than App Store (15%)', () => {
  const appStore = calculateUnitEconomics({ passPriceUsd: 14.99, paymentFeePct: 15 });
  const web = calculateUnitEconomics({ passPriceUsd: 14.99, paymentFeePct: 3 });
  assert.ok(web.inputs.netRevenueUsd > appStore.inputs.netRevenueUsd);
  assert.ok(web.rows[4].grossProfitUsd > appStore.rows[4].grossProfitUsd);
});
