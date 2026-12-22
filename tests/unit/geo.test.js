import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { haversineMeters, gridCacheKey, isValidCoords } from '../../src/services/geo.js';
import { TourGuideDB } from '../../src/db/database.js';

test('haversineMeters measures Moscow landmark distances accurately', () => {
  // Kremlin -> St. Basil's (~210m)
  const dist = haversineMeters(55.7539, 37.6208, 55.7525, 37.6231);
  assert.ok(dist > 180 && dist < 260, `Expected ~210m, got ${dist}`);
  assert.equal(Math.round(haversineMeters(55.7539, 37.6208, 55.7539, 37.6208)), 0);
});

test('gridCacheKey groups nearby points into the same bucket', () => {
  const k1 = gridCacheKey(55.75391, 37.62081, 'ru');
  const k2 = gridCacheKey(55.75395, 37.62085, 'ru');
  assert.equal(k1, k2);
  assert.notEqual(k1, gridCacheKey(55.75391, 37.62081, 'en'));
});

test('isValidCoords rejects invalid values', () => {
  assert.equal(isValidCoords(55.7539, 37.6208), true);
  assert.equal(isValidCoords(95, 37), false);
  assert.equal(isValidCoords('bad', 37), false);
});

test('TourGuideDB geo-cache hits within 75m and misses beyond radius', async () => {
  const tmpFile = path.join(os.tmpdir(), `tg_test_${Date.now()}.sqlite`);
  const db = new TourGuideDB({ sqlitePath: tmpFile });
  await db.init();
  try {
    await db.saveGeoCache({
      lat: 55.7539,
      lon: 37.6208,
      lang: 'ru',
      style: 'intrigue',
      presetId: 'kremlin',
      title: 'Спасская башня',
      story: 'Тестовая история.',
      sourceTag: 'Wikipedia',
    });

    // ~30m away -> HIT
    const hit = await db.findGeoCache({
      lat: 55.7541,
      lon: 37.621,
      lang: 'ru',
      style: 'intrigue',
      radiusMeters: 75,
    });
    assert.ok(hit);
    assert.equal(hit.title, 'Спасская башня');
    assert.ok(hit.distanceM < 75);

    // ~210m away (St. Basil's) -> MISS
    const miss = await db.findGeoCache({
      lat: 55.7525,
      lon: 37.6231,
      lang: 'ru',
      style: 'intrigue',
      radiusMeters: 75,
    });
    assert.equal(miss, null);

    // Usage log roundtrip
    await db.insertUsageLog({
      mode: 'scan',
      model: 'geo-cache',
      lang: 'ru',
      locationName: 'Спасская башня',
      cacheHit: true,
      costUsd: 0,
      costRub: 0,
    });
    const summary = await db.getUsageSummary();
    assert.equal(summary.scanCount, 1);
    assert.equal(summary.cacheHits, 1);
    assert.equal(summary.cacheHitPct, 100);
  } finally {
    await db.close();
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
});
