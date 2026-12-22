import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import WebSocket from 'ws';
import { createAppServer } from '../../src/server.js';
import { ROOT_DIR } from '../../src/config.js';
import { TourGuideDB } from '../../src/db/database.js';

const hasKey = Boolean(process.env.GEMINI_API_KEY || fs.existsSync(path.join(ROOT_DIR, '.env')));

test(
  'Integration: Scan + Wikipedia/OSM RAG + Gemini TTS + Geo-Cache + Follow-Up + Live WS',
  { skip: !hasKey, timeout: 120_000 },
  async () => {
    const tmpDbPath = path.join(os.tmpdir(), `tg_int_${Date.now()}.sqlite`);
    const db = new TourGuideDB({ sqlitePath: tmpDbPath });
    const { server, config } = await createAppServer({ db, rateLimitRpm: 30 });
    assert.ok(config.geminiApiKey, 'GEMINI_API_KEY must be present');

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    const metrics = { scans: [], cacheHit: null, followUp: null, live: null };

    try {
      // 1. Test /api/scan on 3 Moscow landmarks
      const testPoints = [
        { id: 'kremlin', file: 'public/presets/kremlin.jpg', lat: 55.7539, lon: 37.6208 },
        { id: 'vdnh', file: 'public/presets/vdnh.jpg', lat: 55.8263, lon: 37.6377 },
        { id: 'st-basil', file: 'public/presets/st-basil.jpg', lat: 55.7525, lon: 37.6231 },
      ];

      let kremlinResult = null;
      for (const pt of testPoints) {
        const imgBuf = fs.readFileSync(path.join(ROOT_DIR, pt.file));
        const res = await fetch(`${baseUrl}/api/scan`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64: imgBuf.toString('base64'),
            mimeType: 'image/jpeg',
            lat: pt.lat,
            lon: pt.lon,
            lang: 'ru',
            style: 'intrigue',
            presetId: pt.id,
            ttsProvider: 'gemini',
          }),
        });
        assert.equal(res.status, 200, `Scan ${pt.id} failed with HTTP ${res.status}`);
        const data = await res.json();
        assert.ok(data.title && data.story.length > 20, `Scan ${pt.id} missing story`);
        assert.equal(data.cacheHit, false);
        assert.ok(data.costUsd > 0, `Scan ${pt.id} cost should be > 0`);

        metrics.scans.push({
          id: pt.id,
          title: data.title,
          sourceTag: data.sourceTag,
          ragCount: data.ragSources?.length || 0,
          ttsUsed: data.ttsUsed,
          ttsFallback: data.ttsFallback,
          hasAudio: Boolean(data.audioBase64),
          audioBytes: data.audioBase64 ? Buffer.byteLength(data.audioBase64, 'base64') : 0,
          latencyMs: data.latencyMs,
          costUsd: data.costUsd,
          costRub: data.costRub,
          vlmCostUsd: data.vlmCostUsd,
          ttsCostUsd: data.ttsCostUsd,
        });
        if (pt.id === 'kremlin') kremlinResult = data;
      }

      // 2. Repeat Kremlin scan -> MUST hit Geo-Cache at $0.00
      const kremlinBuf = fs.readFileSync(path.join(ROOT_DIR, 'public/presets/kremlin.jpg'));
      const cacheRes = await fetch(`${baseUrl}/api/scan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: kremlinBuf.toString('base64'),
          mimeType: 'image/jpeg',
          lat: 55.754, // ~12m away
          lon: 37.6209,
          lang: 'ru',
          style: 'intrigue',
          presetId: 'kremlin',
        }),
      });
      const cacheData = await cacheRes.json();
      assert.equal(cacheData.cacheHit, true);
      assert.equal(cacheData.costUsd, 0);
      metrics.cacheHit = { latencyMs: cacheData.latencyMs, distanceM: cacheData.cacheDistanceM, costUsd: 0 };

      // 3. Follow-up question without image resend
      const fuRes = await fetch(`${baseUrl}/api/followup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          previousInteractionId: kremlinResult.interactionId,
          title: kremlinResult.title,
          storyContext: kremlinResult.story,
          question: 'Когда появились рубиновые звёзды на башне?',
          lang: 'ru',
          ttsProvider: 'browser',
          lat: 55.7539,
          lon: 37.6208,
        }),
      });
      assert.equal(fuRes.status, 200);
      const fuData = await fuRes.json();
      assert.ok(fuData.answer.length > 15);
      metrics.followUp = { latencyMs: fuData.latencyMs, costUsd: fuData.costUsd, answerSample: fuData.answer.slice(0, 80) };

      // 4. Mode A: Gemini 4 Live WebSocket proxy test
      const liveMetrics = await new Promise((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/live`);
        let audioChunks = 0;
        let audioBytes = 0;
        let transcript = '';
        let firstAudioMs = null;
        let startTs = Date.now();
        let ready = false;
        let settled = false;

        const finish = (err, val) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          try { ws.close(); } catch {}
          if (err) reject(err);
          else resolve(val);
        };

        const timer = setTimeout(() => {
          if (audioChunks > 0 || transcript.length > 0) {
            finish(null, { audioChunks, audioBytes, transcript, firstAudioMs, timedOutAfterOutput: true });
          } else {
            finish(new Error('Gemini Live WS timed out with no audio or transcript'));
          }
        }, 28_000);

        ws.on('open', () => {
          ws.send(JSON.stringify({ type: 'start', lang: 'ru', lat: 55.7539, lon: 37.6208 }));
        });

        ws.on('message', (raw) => {
          const msg = JSON.parse(raw.toString());
          if (msg.type === 'ready' && !ready) {
            ready = true;
            startTs = Date.now();
            // Send Kremlin frame first, give server a moment to ingest frame, then ask question
            ws.send(JSON.stringify({ type: 'video', data: kremlinBuf.toString('base64'), mimeType: 'image/jpeg' }));
            setTimeout(() => {
              if (ws.readyState === ws.OPEN) {
                ws.send(JSON.stringify({ type: 'text', text: 'Что это за башня? Ответь очень коротко, в одном предложении.' }));
              }
            }, 600);
          } else if (msg.type === 'audio' && msg.data) {
            if (firstAudioMs === null) firstAudioMs = Date.now() - startTs;
            audioChunks += 1;
            audioBytes += Buffer.byteLength(msg.data, 'base64');
          } else if (msg.type === 'output_transcript' && msg.text) {
            transcript += msg.text;
          } else if (msg.type === 'turn_complete') {
            ws.send(JSON.stringify({ type: 'stop' }));
          } else if (msg.type === 'stopped') {
            finish(null, {
              audioChunks,
              audioBytes,
              transcript: transcript.trim(),
              firstAudioMs,
              stats: msg.stats,
            });
          } else if (msg.type === 'error') {
            finish(new Error(`Live WS error: ${msg.message}`));
          }
        });

        ws.on('error', (err) => finish(err));
      });

      assert.ok(liveMetrics.audioChunks > 0, 'Expected real audio chunks from Gemini 4 Live');
      metrics.live = liveMetrics;

      // Wait briefly for DB log write
      await new Promise((r) => setTimeout(r, 300));
      const summary = await db.getUsageSummary();
      assert.ok(summary.scanCount >= 4, `Expected >=4 scan logs, got ${summary.scanCount}`);
      assert.ok(summary.cacheHits >= 1, 'Expected at least 1 geo-cache hit');
      assert.ok(summary.liveSessions >= 1, 'Expected at least 1 live session log');

      metrics.summary = summary;
      console.log('INTEGRATION_METRICS_JSON=' + JSON.stringify(metrics, null, 2));
    } finally {
      server.close();
      await db.close();
      if (fs.existsSync(tmpDbPath)) fs.unlinkSync(tmpDbPath);
    }
  }
);
