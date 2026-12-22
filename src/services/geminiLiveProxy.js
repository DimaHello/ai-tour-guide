import { WebSocketServer } from 'ws';
import { GoogleGenAI } from '@google/genai';
import { MODELS } from '../config.js';
import { haversineMeters, isValidCoords } from './geo.js';
import { fetchNearbyFacts, formatRagContextForPrompt } from './geoRag.js';
import { calculateUsageCost, extractUsageTokens } from './pricing.js';

function safeSend(ws, payload) {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function buildLiveSystemInstruction({ lang, ragContext, recap = '' }) {
  const isEn = lang === 'en';
  const base = isEn
    ? `You are a charismatic, concise AI tour guide walking beside a tourist in Moscow (or wherever their camera points).
- Keep answers short, vivid, and conversational (2-4 sentences) so the tourist can interrupt anytime.
- Lead with a hook or surprising story, never dry encyclopedia text.
- Combine what you see in camera frames with the GPS facts provided below.
Nearby landmarks from Wikipedia / OpenStreetMap:
${ragContext}`
    : `Ты — харизматичный, живой ИИ-экскурсовод, который идёт рядом с туристом и говорит прямо в наушники.
- Отвечай коротко и увлекательно (2–4 предложения), как в живом диалоге, чтобы тебя легко можно было перебить.
- Начинай с интриги или яркой детали, без скучной энциклопедии.
- Совмещай то, что видишь на кадрах с камеры, с GPS-фактами ниже.
Ближайшие объекты из Wikipedia / OpenStreetMap:
${ragContext}`;

  if (!recap) return base;
  return isEn
    ? `${base}\n\nPrevious walk summary (continue seamlessly without repeating):\n${recap}`
    : `${base}\n\nКраткое саммари предыдущей части прогулки (продолжай без повторов):\n${recap}`;
}

function estimateAudioTokensFromBytes(bytes, sampleRate = 16000) {
  // 16-bit mono PCM: 2 bytes/sample; Gemini audio is ~32 tokens/sec
  const seconds = bytes / (sampleRate * 2);
  return { seconds, tokens: Math.round(seconds * 32) };
}

/**
 * Attaches a WebSocket proxy on /ws/live bridging browser clients to Gemini 4 Live API.
 * Keeps GEMINI_API_KEY strictly on the server, tracks tokens & costs, pauses idle streams,
 * injects GPS/RAG context on movement (>100m), and rolls over sessions every 5-7 min.
 */
export function attachLiveProxy(server, { db, config }) {
  const wss = new WebSocketServer({ server, path: '/ws/live' });

  wss.on('connection', (clientWs) => {
    let liveSession = null;
    let isClosing = false;
    let isRollingOver = false;
    let rolloverTimer = null;
    let statsTimer = null;
    let sessionLogged = false;

    const state = {
      startedAt: 0,
      lang: 'ru',
      lat: null,
      lon: null,
      lastRagLat: null,
      lastRagLon: null,
      ragContext: '',
      voiceName: 'Kore',
      transcriptLog: [],
      framesSent: 0,
      audioInBytes: 0,
      audioOutBytes: 0,
      reportedUsage: {
        inputTextTokens: 0,
        inputImageTokens: 0,
        inputAudioTokens: 0,
        outputTextTokens: 0,
        outputAudioTokens: 0,
        cachedTokens: 0,
      },
      hasServerUsage: false,
      resumptionHandle: null,
    };

    function currentUsageSnapshot() {
      const durationSec = state.startedAt
        ? Math.max(0.1, (Date.now() - state.startedAt) / 1000)
        : 0;

      const tokens = state.hasServerUsage
        ? { ...state.reportedUsage }
        : {
            inputTextTokens: Math.round(state.ragContext.length / 4),
            inputImageTokens: state.framesSent * 258,
            inputAudioTokens: estimateAudioTokensFromBytes(state.audioInBytes, 16000).tokens,
            outputTextTokens: 0,
            outputAudioTokens: estimateAudioTokensFromBytes(state.audioOutBytes, 24000).tokens,
            cachedTokens: 0,
          };

      const cost = calculateUsageCost(tokens, MODELS.LIVE, config.usdToRub);
      return { durationSec, tokens, costUsd: cost.costUsd, costRub: cost.costRub };
    }

    async function persistSessionLog(reason = 'stopped') {
      if (sessionLogged || !state.startedAt || !db) return;
      sessionLogged = true;
      const snap = currentUsageSnapshot();
      try {
        await db.insertUsageLog({
          mode: 'live',
          model: MODELS.LIVE,
          lang: state.lang,
          locationName: state.transcriptLog[0]?.slice(0, 60) || 'Live Session',
          lat: state.lat,
          lon: state.lon,
          inputTextTokens: snap.tokens.inputTextTokens,
          inputImageTokens: snap.tokens.inputImageTokens,
          inputAudioTokens: snap.tokens.inputAudioTokens,
          outputTextTokens: snap.tokens.outputTextTokens,
          outputAudioTokens: snap.tokens.outputAudioTokens,
          cachedTokens: snap.tokens.cachedTokens,
          durationSec: Number(snap.durationSec.toFixed(1)),
          cacheHit: false,
          latencyMs: 0,
          costUsd: snap.costUsd,
          costRub: snap.costRub,
          metadata: {
            reason,
            framesSent: state.framesSent,
            audioInBytes: state.audioInBytes,
            audioOutBytes: state.audioOutBytes,
            hasServerUsage: state.hasServerUsage,
          },
        });
      } catch (err) {
        if (!isClosing) {
          console.error('[live] Failed to save usage log:', err.message);
        }
      }
    }

    function clearTimers() {
      if (rolloverTimer) {
        clearTimeout(rolloverTimer);
        rolloverTimer = null;
      }
      if (statsTimer) {
        clearInterval(statsTimer);
        statsTimer = null;
      }
    }

    function closeUpstream() {
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // ignore close errors
        }
        liveSession = null;
      }
    }

    async function openUpstreamSession({ recap = '' } = {}) {
      if (!config.geminiApiKey) {
        safeSend(clientWs, {
          type: 'error',
          message: 'GEMINI_API_KEY is not configured on the server.',
        });
        return false;
      }

      const ai = new GoogleGenAI({
        apiKey: config.geminiApiKey,
        httpOptions: { apiVersion: 'v1beta' },
      });

      const systemInstructionText = buildLiveSystemInstruction({
        lang: state.lang,
        ragContext: state.ragContext,
        recap,
      });

      const liveConfig = {
        responseModalities: ['AUDIO'],
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        contextWindowCompression: { slidingWindow: {} },
        sessionResumption: {},
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: state.voiceName || 'Kore' },
          },
        },
        systemInstruction: {
          parts: [{ text: systemInstructionText }],
        },
      };

      const session = await ai.live.connect({
        model: MODELS.LIVE,
        config: liveConfig,
        callbacks: {
          onopen: () => {
            // Do NOT send `ready` here: `onopen` fires before `ai.live.connect()`
            // resolves and assigns `liveSession`, which would race with client frames.
          },
          onmessage: (msg) => {
            if (isClosing) return;

            if (msg?.sessionResumptionUpdate?.newHandle) {
              state.resumptionHandle = msg.sessionResumptionUpdate.newHandle;
            }

      if (msg?.usageMetadata) {
        const t = extractUsageTokens(msg.usageMetadata);
        state.hasServerUsage = true;
        state.reportedUsage = {
          inputTextTokens: state.reportedUsage.inputTextTokens + t.inputTextTokens,
          inputImageTokens: state.reportedUsage.inputImageTokens + t.inputImageTokens,
          inputAudioTokens: state.reportedUsage.inputAudioTokens + t.inputAudioTokens,
          outputTextTokens: state.reportedUsage.outputTextTokens + t.outputTextTokens,
          outputAudioTokens: state.reportedUsage.outputAudioTokens + t.outputAudioTokens,
          cachedTokens: state.reportedUsage.cachedTokens + t.cachedTokens,
        };
      }

            const content = msg?.serverContent;
            if (content) {
              if (content.modelTurn?.parts) {
                for (const part of content.modelTurn.parts) {
                  if (part?.inlineData?.data) {
                    const mime = part.inlineData.mimeType || 'audio/pcm;rate=24000';
                    const byteLen = Buffer.byteLength(part.inlineData.data, 'base64');
                    state.audioOutBytes += byteLen;
                    safeSend(clientWs, {
                      type: 'audio',
                      data: part.inlineData.data,
                      mimeType: mime,
                    });
                  }
                }
              }

              if (content.inputTranscription?.text) {
                const txt = content.inputTranscription.text;
                state.transcriptLog.push(`U: ${txt}`);
                if (state.transcriptLog.length > 30) state.transcriptLog.shift();
                safeSend(clientWs, { type: 'input_transcript', text: txt });
              }

              if (content.outputTranscription?.text) {
                const txt = content.outputTranscription.text;
                state.transcriptLog.push(`G: ${txt}`);
                if (state.transcriptLog.length > 30) state.transcriptLog.shift();
                safeSend(clientWs, { type: 'output_transcript', text: txt });
              }

              if (content.interrupted) {
                safeSend(clientWs, { type: 'interrupted' });
              }

              if (content.turnComplete) {
                const snap = currentUsageSnapshot();
                safeSend(clientWs, {
                  type: 'turn_complete',
                  stats: {
                    durationSec: Number(snap.durationSec.toFixed(1)),
                    framesSent: state.framesSent,
                    costUsd: snap.costUsd,
                    costRub: snap.costRub,
                    tokens: snap.tokens,
                  },
                });
              }
            }

            if (msg?.goAway) {
              void performRollover('go_away');
            }
          },
          onerror: (err) => {
            if (!isClosing) {
              safeSend(clientWs, {
                type: 'error',
                message: err?.message || 'Gemini Live connection error',
              });
            }
          },
          onclose: (evt) => {
            if (!isClosing && !isRollingOver) {
              safeSend(clientWs, {
                type: 'closed',
                code: evt?.code || 1000,
                reason: evt?.reason || 'upstream closed',
              });
            }
          },
        },
      });

      liveSession = session;
      if (!isClosing) {
        safeSend(clientWs, {
          type: 'ready',
          model: MODELS.LIVE,
          rolledOver: Boolean(recap),
          frameIntervalMs: config.liveFrameIntervalMs,
          rolloverMs: config.liveRolloverMs,
        });
      }
      return true;
    }

    async function performRollover(reason = 'scheduled') {
      if (isClosing || isRollingOver || !liveSession) return;
      isRollingOver = true;
      const oldSession = liveSession;
      const recap = state.transcriptLog.slice(-12).join('\n');

      try {
        safeSend(clientWs, { type: 'session_rolling_over', reason });
        await openUpstreamSession({ recap });
        try {
          oldSession.close();
        } catch {
          // ignore
        }
        safeSend(clientWs, { type: 'session_rolled_over', reason });
      } catch (err) {
        safeSend(clientWs, {
          type: 'error',
          message: `Rollover failed: ${err.message}`,
        });
      } finally {
        isRollingOver = false;
        if (!isClosing) {
          rolloverTimer = setTimeout(
            () => void performRollover('scheduled'),
            config.liveRolloverMs
          );
        }
      }
    }

    async function refreshRag(lat, lon, injectMidSession = false) {
      if (!isValidCoords(lat, lon)) return;
      const rag = await fetchNearbyFacts({
        lat: Number(lat),
        lon: Number(lon),
        lang: state.lang,
        db,
        ragCacheTtlMs: config.ragCacheTtlMs,
      });
      state.ragContext = formatRagContextForPrompt(rag.landmarks, state.lang);
      state.lastRagLat = Number(lat);
      state.lastRagLon = Number(lon);
      safeSend(clientWs, { type: 'rag_context', landmarks: rag.landmarks, sources: rag.sourcesUsed });

      if (injectMidSession && liveSession && rag.landmarks.length > 0) {
        const note =
          state.lang === 'en'
            ? `[GPS update: tourist moved to ${Number(lat).toFixed(5)}, ${Number(lon).toFixed(5)}. Nearby landmarks:\n${state.ragContext}]`
            : `[Обновление GPS: турист переместился к ${Number(lat).toFixed(5)}, ${Number(lon).toFixed(5)}. Рядом:\n${state.ragContext}]`;
        try {
          liveSession.sendClientContent({
            turns: [{ role: 'user', parts: [{ text: note }] }],
            turnComplete: false,
          });
        } catch {
          // ignore if session rotating
        }
      }
    }

    clientWs.on('message', async (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }

      try {
        if (msg.type === 'start') {
          state.lang = msg.lang === 'en' ? 'en' : 'ru';
          state.voiceName = msg.voiceName || 'Kore';
          state.lat = isValidCoords(msg.lat, msg.lon) ? Number(msg.lat) : null;
          state.lon = isValidCoords(msg.lat, msg.lon) ? Number(msg.lon) : null;
          state.startedAt = Date.now();
          sessionLogged = false;

          if (state.lat !== null && state.lon !== null) {
            await refreshRag(state.lat, state.lon, false);
          } else {
            state.ragContext =
              state.lang === 'en'
                ? 'GPS unavailable. Guide based on camera frames.'
                : 'GPS недоступен. Опирайся на кадры камеры.';
          }

          await openUpstreamSession();

          clearTimers();
          rolloverTimer = setTimeout(
            () => void performRollover('scheduled'),
            config.liveRolloverMs
          );
          statsTimer = setInterval(() => {
            if (isClosing || !state.startedAt) return;
            const snap = currentUsageSnapshot();
            safeSend(clientWs, {
              type: 'stats',
              durationSec: Number(snap.durationSec.toFixed(1)),
              framesSent: state.framesSent,
              costUsd: snap.costUsd,
              costRub: snap.costRub,
              tokens: snap.tokens,
            });
          }, 2500);
          return;
        }

        if (!liveSession) return;

        if (msg.type === 'audio' && msg.data) {
          state.audioInBytes += Buffer.byteLength(msg.data, 'base64');
          liveSession.sendRealtimeInput({
            audio: {
              data: msg.data,
              mimeType: msg.mimeType || 'audio/pcm;rate=16000',
            },
          });
        } else if (msg.type === 'video' && msg.data) {
          state.framesSent += 1;
          liveSession.sendRealtimeInput({
            video: {
              data: msg.data,
              mimeType: msg.mimeType || 'image/jpeg',
            },
          });
        } else if (msg.type === 'text' && msg.text) {
          state.transcriptLog.push(`U: ${msg.text}`);
          liveSession.sendRealtimeInput({ text: String(msg.text) });
        } else if (msg.type === 'gps_update' && isValidCoords(msg.lat, msg.lon)) {
          state.lat = Number(msg.lat);
          state.lon = Number(msg.lon);
          const movedM =
            state.lastRagLat !== null
              ? haversineMeters(state.lastRagLat, state.lastRagLon, state.lat, state.lon)
              : Infinity;
          if (movedM > 100) {
            await refreshRag(state.lat, state.lon, true);
          }
        } else if (msg.type === 'interrupt') {
          liveSession.sendClientContent({
            turns: [],
            turnComplete: true,
          });
        } else if (msg.type === 'stop') {
          clearTimers();
          closeUpstream();
          await persistSessionLog('client_stop');
          const snap = currentUsageSnapshot();
          safeSend(clientWs, {
            type: 'stopped',
            stats: {
              durationSec: Number(snap.durationSec.toFixed(1)),
              framesSent: state.framesSent,
              costUsd: snap.costUsd,
              costRub: snap.costRub,
              tokens: snap.tokens,
            },
          });
        }
      } catch (err) {
        safeSend(clientWs, {
          type: 'error',
          message: err?.message || 'Live proxy error',
        });
      }
    });

    clientWs.on('close', () => {
      isClosing = true;
      clearTimers();
      closeUpstream();
      void persistSessionLog('disconnect');
    });
  });

  return wss;
}
