import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MOSCOW_PRESETS } from './data/moscowPresets.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ROOT_DIR = path.resolve(__dirname, '..');

dotenv.config({ path: path.join(ROOT_DIR, '.env') });

export const MODELS = {
  VLM: 'gemini-3.5-flash-lite',
  VLM_BUDGET_REF: 'gemini-2.5-flash-lite',
  TTS: 'gemini-3.8-flash-lite-tts',
  LIVE: 'gemini-4-live',
  LIVE_LEGACY_REF: 'gemini-live-1',
};

export function loadConfig() {
  return {
    port: Number(process.env.PORT || 3000),
    host: process.env.HOST || '0.0.0.0',
    geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
    openaiApiKey: (process.env.OPENAI_API_KEY || '').trim(),
    databaseUrl: (process.env.DATABASE_URL || '').trim(),
    sqlitePath: process.env.SQLITE_PATH || path.join(ROOT_DIR, 'data', 'tour_guide.sqlite'),
    usdToRub: Number(process.env.USD_TO_RUB || 95),
    geoCacheRadiusM: Number(process.env.GEO_CACHE_RADIUS_M || 75),
    geoCacheTtlMs: Number(process.env.GEO_CACHE_TTL_HOURS || 168) * 60 * 60 * 1000,
    ragCacheTtlMs: 24 * 60 * 60 * 1000,
    rateLimitRpm: Number(process.env.RATE_LIMIT_RPM || 12),
    liveFrameIntervalMs: Number(process.env.LIVE_FRAME_INTERVAL_MS || 4500),
    liveRolloverMs: Number(process.env.LIVE_ROLLOVER_MS || 360000),
    defaultLang: 'ru',
    presets: MOSCOW_PRESETS,
    models: MODELS,
  };
}
