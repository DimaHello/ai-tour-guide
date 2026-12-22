import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import pg from 'pg';
import { haversineMeters } from '../services/geo.js';

const { Pool } = pg;

/**
 * Unified async database layer supporting PostgreSQL (Railway DATABASE_URL)
 * and local Node 22 built-in SQLite (zero native compilation required).
 */
export class TourGuideDB {
  constructor({ databaseUrl = '', sqlitePath = './data/tour_guide.sqlite' } = {}) {
    this.databaseUrl = databaseUrl.trim();
    this.sqlitePath = sqlitePath;
    this.driver = this.databaseUrl ? 'postgres' : 'sqlite';
    this.pool = null;
    this.sqlite = null;
  }

  async init() {
    if (this.driver === 'postgres') {
      const isLocal =
        this.databaseUrl.includes('localhost') ||
        this.databaseUrl.includes('127.0.0.1');
      this.pool = new Pool({
        connectionString: this.databaseUrl,
        ssl: isLocal ? false : { rejectUnauthorized: false },
      });
      await this._migratePostgres();
    } else {
      const dir = path.dirname(this.sqlitePath);
      fs.mkdirSync(dir, { recursive: true });
      this.sqlite = new DatabaseSync(this.sqlitePath);
      this.sqlite.exec('PRAGMA journal_mode = WAL;');
      this._migrateSqlite();
    }
  }

  _migrateSqlite() {
    this.sqlite.exec(`
      CREATE TABLE IF NOT EXISTS usage_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at TEXT NOT NULL,
        mode TEXT NOT NULL,
        model TEXT NOT NULL,
        lang TEXT NOT NULL DEFAULT 'ru',
        location_name TEXT,
        lat REAL,
        lon REAL,
        input_text_tokens INTEGER DEFAULT 0,
        input_image_tokens INTEGER DEFAULT 0,
        input_audio_tokens INTEGER DEFAULT 0,
        output_text_tokens INTEGER DEFAULT 0,
        output_audio_tokens INTEGER DEFAULT 0,
        cached_tokens INTEGER DEFAULT 0,
        duration_sec REAL DEFAULT 0,
        cache_hit INTEGER DEFAULT 0,
        latency_ms INTEGER DEFAULT 0,
        cost_usd REAL DEFAULT 0,
        cost_rub REAL DEFAULT 0,
        metadata_json TEXT
      );

      CREATE TABLE IF NOT EXISTS geo_cache (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at TEXT NOT NULL,
        lat REAL NOT NULL,
        lon REAL NOT NULL,
        lang TEXT NOT NULL,
        style TEXT NOT NULL,
        preset_id TEXT,
        title TEXT NOT NULL,
        story TEXT NOT NULL,
        source_tag TEXT NOT NULL,
        fun_fact TEXT,
        suggested_questions_json TEXT,
        audio_base64 TEXT,
        audio_mime_type TEXT,
        rag_sources_json TEXT
      );

      CREATE TABLE IF NOT EXISTS geo_rag_cache (
        cache_key TEXT PRIMARY KEY,
        created_at TEXT NOT NULL,
        payload_json TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_usage_logs_created ON usage_logs(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_geo_cache_lookup ON geo_cache(lang, style, created_at DESC);
    `);
  }

  async _migratePostgres() {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS usage_logs (
        id SERIAL PRIMARY KEY,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        mode TEXT NOT NULL,
        model TEXT NOT NULL,
        lang TEXT NOT NULL DEFAULT 'ru',
        location_name TEXT,
        lat DOUBLE PRECISION,
        lon DOUBLE PRECISION,
        input_text_tokens INTEGER DEFAULT 0,
        input_image_tokens INTEGER DEFAULT 0,
        input_audio_tokens INTEGER DEFAULT 0,
        output_text_tokens INTEGER DEFAULT 0,
        output_audio_tokens INTEGER DEFAULT 0,
        cached_tokens INTEGER DEFAULT 0,
        duration_sec DOUBLE PRECISION DEFAULT 0,
        cache_hit BOOLEAN DEFAULT FALSE,
        latency_ms INTEGER DEFAULT 0,
        cost_usd DOUBLE PRECISION DEFAULT 0,
        cost_rub DOUBLE PRECISION DEFAULT 0,
        metadata_json TEXT
      );

      CREATE TABLE IF NOT EXISTS geo_cache (
        id SERIAL PRIMARY KEY,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        lat DOUBLE PRECISION NOT NULL,
        lon DOUBLE PRECISION NOT NULL,
        lang TEXT NOT NULL,
        style TEXT NOT NULL,
        preset_id TEXT,
        title TEXT NOT NULL,
        story TEXT NOT NULL,
        source_tag TEXT NOT NULL,
        fun_fact TEXT,
        suggested_questions_json TEXT,
        audio_base64 TEXT,
        audio_mime_type TEXT,
        rag_sources_json TEXT
      );

      CREATE TABLE IF NOT EXISTS geo_rag_cache (
        cache_key TEXT PRIMARY KEY,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        payload_json TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_usage_logs_created ON usage_logs(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_geo_cache_lookup ON geo_cache(lang, style, created_at DESC);
    `);
  }

  async insertUsageLog(entry) {
    const createdAt = entry.createdAt || new Date().toISOString();
    const row = {
      created_at: createdAt,
      mode: entry.mode || 'scan',
      model: entry.model || 'unknown',
      lang: entry.lang || 'ru',
      location_name: entry.locationName || null,
      lat: entry.lat ?? null,
      lon: entry.lon ?? null,
      input_text_tokens: Math.round(entry.inputTextTokens || 0),
      input_image_tokens: Math.round(entry.inputImageTokens || 0),
      input_audio_tokens: Math.round(entry.inputAudioTokens || 0),
      output_text_tokens: Math.round(entry.outputTextTokens || 0),
      output_audio_tokens: Math.round(entry.outputAudioTokens || 0),
      cached_tokens: Math.round(entry.cachedTokens || 0),
      duration_sec: Number(entry.durationSec || 0),
      cache_hit: Boolean(entry.cacheHit),
      latency_ms: Math.round(entry.latencyMs || 0),
      cost_usd: Number(entry.costUsd || 0),
      cost_rub: Number(entry.costRub || 0),
      metadata_json: entry.metadata ? JSON.stringify(entry.metadata) : null,
    };

    if (this.driver === 'postgres') {
      const res = await this.pool.query(
        `INSERT INTO usage_logs (
          created_at, mode, model, lang, location_name, lat, lon,
          input_text_tokens, input_image_tokens, input_audio_tokens,
          output_text_tokens, output_audio_tokens, cached_tokens,
          duration_sec, cache_hit, latency_ms, cost_usd, cost_rub, metadata_json
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)
        RETURNING id`,
        [
          row.created_at, row.mode, row.model, row.lang, row.location_name, row.lat, row.lon,
          row.input_text_tokens, row.input_image_tokens, row.input_audio_tokens,
          row.output_text_tokens, row.output_audio_tokens, row.cached_tokens,
          row.duration_sec, row.cache_hit, row.latency_ms, row.cost_usd, row.cost_rub, row.metadata_json,
        ]
      );
      return { id: res.rows[0].id, ...row };
    }

    const stmt = this.sqlite.prepare(`
      INSERT INTO usage_logs (
        created_at, mode, model, lang, location_name, lat, lon,
        input_text_tokens, input_image_tokens, input_audio_tokens,
        output_text_tokens, output_audio_tokens, cached_tokens,
        duration_sec, cache_hit, latency_ms, cost_usd, cost_rub, metadata_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const info = stmt.run(
      row.created_at, row.mode, row.model, row.lang, row.location_name, row.lat, row.lon,
      row.input_text_tokens, row.input_image_tokens, row.input_audio_tokens,
      row.output_text_tokens, row.output_audio_tokens, row.cached_tokens,
      row.duration_sec, row.cache_hit ? 1 : 0, row.latency_ms, row.cost_usd, row.cost_rub, row.metadata_json
    );
    return { id: Number(info.lastInsertRowid), ...row };
  }

  _normalizeLog(r) {
    return {
      id: Number(r.id),
      createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at,
      mode: r.mode,
      model: r.model,
      lang: r.lang,
      locationName: r.location_name,
      lat: r.lat,
      lon: r.lon,
      inputTextTokens: Number(r.input_text_tokens || 0),
      inputImageTokens: Number(r.input_image_tokens || 0),
      inputAudioTokens: Number(r.input_audio_tokens || 0),
      outputTextTokens: Number(r.output_text_tokens || 0),
      outputAudioTokens: Number(r.output_audio_tokens || 0),
      cachedTokens: Number(r.cached_tokens || 0),
      durationSec: Number(r.duration_sec || 0),
      cacheHit: Boolean(r.cache_hit),
      latencyMs: Number(r.latency_ms || 0),
      costUsd: Number(r.cost_usd || 0),
      costRub: Number(r.cost_rub || 0),
      metadata: r.metadata_json ? JSON.parse(r.metadata_json) : null,
    };
  }

  async getUsageLogs(limit = 50) {
    const safeLimit = Math.min(200, Math.max(1, Number(limit || 50)));
    if (this.driver === 'postgres') {
      const res = await this.pool.query(
        'SELECT * FROM usage_logs ORDER BY created_at DESC, id DESC LIMIT $1',
        [safeLimit]
      );
      return res.rows.map((r) => this._normalizeLog(r));
    }
    const rows = this.sqlite
      .prepare('SELECT * FROM usage_logs ORDER BY created_at DESC, id DESC LIMIT ?')
      .all(safeLimit);
    return rows.map((r) => this._normalizeLog(r));
  }

  async getUsageSummary() {
    const logs = await this.getUsageLogs(200);
    const todayPrefix = new Date().toISOString().slice(0, 10);

    let todayUsd = 0;
    let todayRub = 0;
    let totalUsd = 0;
    let totalRub = 0;
    let scanCount = 0;
    let scanCostSum = 0;
    let cacheHits = 0;
    let liveDurationSec = 0;
    let liveCostSum = 0;
    let liveSessions = 0;

    for (const log of logs) {
      totalUsd += log.costUsd;
      totalRub += log.costRub;
      if (String(log.createdAt || '').startsWith(todayPrefix)) {
        todayUsd += log.costUsd;
        todayRub += log.costRub;
      }
      if (log.mode === 'scan') {
        scanCount += 1;
        scanCostSum += log.costUsd;
        if (log.cacheHit) cacheHits += 1;
      }
      if (log.mode === 'live') {
        liveSessions += 1;
        liveDurationSec += Math.max(0, log.durationSec);
        liveCostSum += log.costUsd;
      }
    }

    const avgScanUsd = scanCount > 0 ? scanCostSum / scanCount : 0;
    const avgLivePerMinUsd =
      liveDurationSec > 0 ? liveCostSum / (liveDurationSec / 60) : 0;
    const cacheHitPct = scanCount > 0 ? (cacheHits / scanCount) * 100 : 0;

    return {
      driver: this.driver,
      totalEntries: logs.length,
      todayUsd: Number(todayUsd.toFixed(6)),
      todayRub: Number(todayRub.toFixed(4)),
      totalUsd: Number(totalUsd.toFixed(6)),
      totalRub: Number(totalRub.toFixed(4)),
      scanCount,
      cacheHits,
      cacheHitPct: Number(cacheHitPct.toFixed(1)),
      avgScanUsd: Number(avgScanUsd.toFixed(6)),
      liveSessions,
      liveDurationSec: Number(liveDurationSec.toFixed(1)),
      avgLivePerMinUsd: Number(avgLivePerMinUsd.toFixed(6)),
    };
  }

  async clearUsageLogs() {
    if (this.driver === 'postgres') {
      await this.pool.query('DELETE FROM usage_logs');
    } else {
      this.sqlite.exec('DELETE FROM usage_logs');
    }
  }

  async findGeoCache({
    lat,
    lon,
    lang = 'ru',
    style = 'intrigue',
    presetId = null,
    radiusMeters = 75,
    maxAgeMs = 7 * 24 * 60 * 60 * 1000,
  }) {
    if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lon))) {
      return null;
    }

    let rows;
    if (this.driver === 'postgres') {
      const res = await this.pool.query(
        'SELECT * FROM geo_cache WHERE lang = $1 AND style = $2 ORDER BY created_at DESC LIMIT 100',
        [lang, style]
      );
      rows = res.rows;
    } else {
      rows = this.sqlite
        .prepare(
          'SELECT * FROM geo_cache WHERE lang = ? AND style = ? ORDER BY created_at DESC LIMIT 100'
        )
        .all(lang, style);
    }

    const now = Date.now();
    for (const r of rows) {
      const createdAtMs = new Date(r.created_at).getTime();
      if (now - createdAtMs > maxAgeMs) continue;
      if (presetId && r.preset_id && r.preset_id !== presetId) continue;
      const distanceM = haversineMeters(lat, lon, r.lat, r.lon);
      if (distanceM <= radiusMeters) {
        return {
          id: Number(r.id),
          distanceM: Math.round(distanceM),
          lat: r.lat,
          lon: r.lon,
          lang: r.lang,
          style: r.style,
          presetId: r.preset_id,
          title: r.title,
          story: r.story,
          sourceTag: r.source_tag,
          funFact: r.fun_fact,
          suggestedQuestions: r.suggested_questions_json
            ? JSON.parse(r.suggested_questions_json)
            : [],
          audioBase64: r.audio_base64 || null,
          audioMimeType: r.audio_mime_type || null,
          ragSources: r.rag_sources_json ? JSON.parse(r.rag_sources_json) : [],
          createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at,
        };
      }
    }
    return null;
  }

  async saveGeoCache(entry) {
    const createdAt = new Date().toISOString();
    const values = [
      createdAt,
      Number(entry.lat),
      Number(entry.lon),
      entry.lang || 'ru',
      entry.style || 'intrigue',
      entry.presetId || null,
      entry.title,
      entry.story,
      entry.sourceTag || 'Vision',
      entry.funFact || null,
      JSON.stringify(entry.suggestedQuestions || []),
      entry.audioBase64 || null,
      entry.audioMimeType || null,
      JSON.stringify(entry.ragSources || []),
    ];

    if (this.driver === 'postgres') {
      const res = await this.pool.query(
        `INSERT INTO geo_cache (
          created_at, lat, lon, lang, style, preset_id, title, story, source_tag,
          fun_fact, suggested_questions_json, audio_base64, audio_mime_type, rag_sources_json
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
        values
      );
      return Number(res.rows[0].id);
    }

    const stmt = this.sqlite.prepare(`
      INSERT INTO geo_cache (
        created_at, lat, lon, lang, style, preset_id, title, story, source_tag,
        fun_fact, suggested_questions_json, audio_base64, audio_mime_type, rag_sources_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const info = stmt.run(...values);
    return Number(info.lastInsertRowid);
  }

  async getRagCache(cacheKey, maxAgeMs = 24 * 60 * 60 * 1000) {
    let row;
    if (this.driver === 'postgres') {
      const res = await this.pool.query(
        'SELECT created_at, payload_json FROM geo_rag_cache WHERE cache_key = $1',
        [cacheKey]
      );
      row = res.rows[0];
    } else {
      row = this.sqlite
        .prepare('SELECT created_at, payload_json FROM geo_rag_cache WHERE cache_key = ?')
        .get(cacheKey);
    }
    if (!row) return null;
    if (Date.now() - new Date(row.created_at).getTime() > maxAgeMs) return null;
    return JSON.parse(row.payload_json);
  }

  async setRagCache(cacheKey, payload) {
    const createdAt = new Date().toISOString();
    const json = JSON.stringify(payload);
    if (this.driver === 'postgres') {
      await this.pool.query(
        `INSERT INTO geo_rag_cache (cache_key, created_at, payload_json)
         VALUES ($1, $2, $3)
         ON CONFLICT (cache_key) DO UPDATE SET created_at = EXCLUDED.created_at, payload_json = EXCLUDED.payload_json`,
        [cacheKey, createdAt, json]
      );
    } else {
      this.sqlite
        .prepare(
          `INSERT INTO geo_rag_cache (cache_key, created_at, payload_json)
           VALUES (?, ?, ?)
           ON CONFLICT(cache_key) DO UPDATE SET created_at = excluded.created_at, payload_json = excluded.payload_json`
        )
        .run(cacheKey, createdAt, json);
    }
  }

  async close() {
    if (this.pool) {
      await this.pool.end();
      this.pool = null;
    }
    if (this.sqlite) {
      this.sqlite.close();
      this.sqlite = null;
    }
  }
}
