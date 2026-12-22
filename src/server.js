import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { loadConfig, ROOT_DIR } from './config.js';
import { TourGuideDB } from './db/database.js';
import { RateLimiter, RateLimitError } from './services/rateLimiter.js';
import { DEFAULT_TARIFFS, TRIP_PASS_TIERS, calculateUnitEconomics } from './services/pricing.js';
import { fetchNearbyFacts } from './services/geoRag.js';
import { runScan, runFollowUp } from './services/geminiScan.js';
import { attachLiveProxy } from './services/geminiLiveProxy.js';

export async function createAppServer(overrides = {}) {
  const config = { ...loadConfig(), ...overrides };
  const db =
    overrides.db ||
    new TourGuideDB({
      databaseUrl: config.databaseUrl,
      sqlitePath: config.sqlitePath,
    });
  await db.init();

  const rateLimiter = new RateLimiter({ rpm: config.rateLimitRpm });
  const app = express();
  const publicDir = path.join(ROOT_DIR, 'public');

  app.disable('x-powered-by');
  app.use(express.json({ limit: '10mb' }));

  // Healthcheck for Railway / CI
  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      db: db.driver,
      hasGeminiKey: Boolean(config.geminiApiKey),
      hasOpenAiKey: Boolean(config.openaiApiKey),
      uptimeSec: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  // Safe public config (NEVER includes secrets or API keys)
  app.get('/api/config', (_req, res) => {
    res.json({
      defaultLang: config.defaultLang,
      usdToRub: config.usdToRub,
      geoCacheRadiusM: config.geoCacheRadiusM,
      rateLimitRpm: config.rateLimitRpm,
      liveFrameIntervalMs: config.liveFrameIntervalMs,
      liveRolloverMs: config.liveRolloverMs,
      models: config.models,
      hasGeminiKey: Boolean(config.geminiApiKey),
      hasOpenAiKey: Boolean(config.openaiApiKey),
      presets: config.presets,
      tariffs: DEFAULT_TARIFFS,
      tripPasses: TRIP_PASS_TIERS,
      rateLimit: rateLimiter.getStats(),
    });
  });

  // Free Wikipedia + OSM preview for Moscow test presets / custom coordinates
  app.get('/api/rag/preview', async (req, res) => {
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    const lang = req.query.lang === 'en' ? 'en' : 'ru';
    try {
      const result = await fetchNearbyFacts({
        lat,
        lon,
        lang,
        db,
        ragCacheTtlMs: config.ragCacheTtlMs,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // Mode B: Scan + Geo-Cache + Wikipedia/OSM RAG + Gemini Flash-Lite + TTS
  app.post('/api/scan', async (req, res) => {
    try {
      const result = await runScan({
        ...req.body,
        db,
        rateLimiter,
        config,
      });
      res.json({ ...result, rateLimit: rateLimiter.getStats() });
    } catch (err) {
      if (err instanceof RateLimitError || err?.status === 429) {
        return res.status(429).json({
          error: err.message || 'Rate limit exceeded',
          retryAfterMs: err.retryAfterMs || 15000,
          rateLimit: rateLimiter.getStats(),
        });
      }
      const status = Number(err?.status || 500);
      res.status(status >= 400 && status < 600 ? status : 500).json({
        error: err?.message || 'Scan failed',
      });
    }
  });

  // Follow-up question on last scanned object (no image resend)
  app.post('/api/followup', async (req, res) => {
    try {
      const result = await runFollowUp({
        ...req.body,
        db,
        rateLimiter,
        config,
      });
      res.json({ ...result, rateLimit: rateLimiter.getStats() });
    } catch (err) {
      if (err instanceof RateLimitError || err?.status === 429) {
        return res.status(429).json({
          error: err.message || 'Rate limit exceeded',
          retryAfterMs: err.retryAfterMs || 15000,
        });
      }
      const status = Number(err?.status || 500);
      res.status(status >= 400 && status < 600 ? status : 500).json({
        error: err?.message || 'Follow-up failed',
      });
    }
  });

  // Economics tab endpoints
  app.get('/api/analytics/summary', async (_req, res) => {
    try {
      const summary = await db.getUsageSummary();
      res.json({ ...summary, usdToRub: config.usdToRub });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/analytics/logs', async (req, res) => {
    try {
      const limit = Number(req.query.limit || 50);
      const logs = await db.getUsageLogs(limit);
      res.json({ logs });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/analytics/calculate', (req, res) => {
    try {
      const result = calculateUnitEconomics({
        usdToRub: config.usdToRub,
        ...(req.body || {}),
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  app.delete('/api/analytics/logs', async (_req, res) => {
    try {
      await db.clearUsageLogs();
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.use(express.static(publicDir));

  // SPA fallback for non-API routes
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/ws/')) return next();
    res.sendFile(path.join(publicDir, 'index.html'));
  });

  const server = http.createServer(app);
  attachLiveProxy(server, { db, config });

  return { app, server, db, config, rateLimiter };
}

// Start when run directly
const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(ROOT_DIR, 'src/server.js');

if (isMain) {
  const { server, config, db } = await createAppServer();
  server.listen(config.port, config.host, () => {
    console.log(
      `[ai-tour-guide] Listening on http://${config.host}:${config.port} | DB=${db.driver} | Gemini=${config.geminiApiKey ? 'configured' : 'MISSING'}`
    );
  });

  const shutdown = async () => {
    server.close();
    await db.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
