import { GoogleGenAI } from '@google/genai';
import { MODELS } from '../config.js';
import { fetchNearbyFacts, formatRagContextForPrompt } from './geoRag.js';
import { calculateUsageCost, extractUsageTokens } from './pricing.js';

function createClient(apiKey) {
  return new GoogleGenAI({
    apiKey,
    httpOptions: { apiVersion: 'v1beta', timeout: 45_000 },
  });
}

function safeParseGuideJson(rawText, fallbackTitle = 'Объект') {
  const text = String(rawText || '').trim();
  const stripped = text
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    const parsed = JSON.parse(stripped);
    if (parsed && typeof parsed === 'object' && parsed.story) {
      return {
        title: String(parsed.title || fallbackTitle).trim(),
        story: String(parsed.story).trim(),
        sourceTag: String(parsed.sourceTag || 'Vision').trim(),
        funFact: parsed.funFact ? String(parsed.funFact).trim() : '',
        suggestedQuestions: Array.isArray(parsed.suggestedQuestions)
          ? parsed.suggestedQuestions.map((q) => String(q).trim()).filter(Boolean).slice(0, 3)
          : [],
      };
    }
  } catch {
    // Fallback if model returned plain prose
  }

  return {
    title: fallbackTitle,
    story: text || (fallbackTitle || 'Не удалось распознать объект.'),
    sourceTag: 'Vision',
    funFact: '',
    suggestedQuestions: [],
  };
}

function normalizeImageInput(imageBase64, mimeType = 'image/jpeg') {
  let cleanBase64 = String(imageBase64 || '').trim();
  let detectedMime = mimeType;
  const dataUrlMatch = cleanBase64.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (dataUrlMatch) {
    detectedMime = dataUrlMatch[1];
    cleanBase64 = dataUrlMatch[2];
  }
  return { data: cleanBase64, mimeType: detectedMime || 'image/jpeg' };
}

function buildScanPrompt({ lang, style, ragContext, customPrompt }) {
  const isEn = lang === 'en';
  const styleDesc =
    style === 'historian'
      ? isEn
        ? 'Speak like an engaging museum historian: 4-5 concise sentences with exact dates, architectural details, and one memorable fact.'
        : 'Говори как увлечённый историк-архитектор: 4–5 лаконичных предложений с датами, деталями стиля и одной запоминающейся подробностью.'
      : isEn
        ? 'Hook the listener in the first 3 seconds! 3 vivid, intriguing sentences with zero boring Wikipedia dryness.'
        : 'Зацепи слушателя с первых 3 секунд! 3 живых, интригующих предложения без скучной википедийной воды.';

  const customLine = customPrompt
    ? isEn
      ? `\nTourist note/question: ${customPrompt}`
      : `\nЗаметка/вопрос туриста: ${customPrompt}`
    : '';

  if (isEn) {
    return `You are a charismatic pocket AI tour guide speaking into a tourist's headphones.
Identify what is shown in the camera photo using BOTH the image AND the nearby GPS facts below.
${styleDesc}
Nearby facts from Wikipedia / OpenStreetMap:
${ragContext}${customLine}

Return strictly valid JSON (no markdown fences) with keys:
{
  "title": "Short landmark name (2-5 words)",
  "story": "Spoken audio-guide text ready to be read aloud naturally",
  "sourceTag": "Wikipedia" | "OSM" | "Wikipedia+Vision" | "Vision",
  "funFact": "One crisp surprising fact in 1 sentence",
  "suggestedQuestions": ["Short follow-up question 1", "Short follow-up question 2"]
}`;
  }

  return `Ты — харизматичный карманный ИИ-экскурсовод, говоришь туристу прямо в наушники.
Определи, что на фото с камеры, опираясь на изображение И ближайшие факты по GPS ниже.
${styleDesc}
Ближайшие факты из Wikipedia / OpenStreetMap:
${ragContext}${customLine}

Верни строго валидный JSON (без markdown-обёртки) с ключами:
{
  "title": "Короткое название объекта (2–5 слов)",
  "story": "Живой текст аудиогида для естественной озвучки вслух",
  "sourceTag": "Wikipedia" | "OSM" | "Wikipedia+Vision" | "Vision",
  "funFact": "Один яркий неожиданный факт в 1 предложении",
  "suggestedQuestions": ["Короткий уточняющий вопрос 1", "Короткий уточняющий вопрос 2"]
}`;
}

export async function synthesizeGeminiTts({
  text,
  lang = 'ru',
  apiKey,
  rateLimiter,
  voice = 'Kore',
}) {
  const ai = createClient(apiKey);
  const styleHint =
    lang === 'en'
      ? 'warm, lively, engaging tour guide voice, natural pacing'
      : 'живой, тёплый, увлечённый голос экскурсовода, естественный темп';

  const interaction = await rateLimiter.withRetry(
    () =>
      ai.interactions.create({
        model: MODELS.TTS,
        input: [
          {
            type: 'user_input',
            content: [
              {
                type: 'text',
                text,
                annotations: [
                  {
                    type: 'speech_metadata',
                    style: styleHint,
                  },
                ],
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [{ voice }],
        },
      }),
    { maxRetries: 1, baseDelayMs: 600 }
  );

  const audio = interaction?.output_audio;
  if (!audio?.data) {
    throw new Error('Gemini TTS returned no audio data');
  }

  return {
    audioBase64: audio.data,
    audioMimeType: audio.mime_type || 'audio/wav',
    usage: interaction?.usage || {},
    model: MODELS.TTS,
  };
}

export async function synthesizeOpenAiTts({ text, apiKey }) {
  if (!apiKey) throw new Error('OPENAI_API_KEY is not configured');
  const resp = await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: 'gpt-4o-mini-tts',
      voice: 'coral',
      input: text,
      response_format: 'mp3',
    }),
  });
  if (!resp.ok) {
    throw new Error(`OpenAI TTS HTTP ${resp.status}`);
  }
  const buf = Buffer.from(await resp.arrayBuffer());
  // Rough speech duration estimate (~14 chars/sec)
  const estDurationSec = Math.max(2, text.length / 14);
  return {
    audioBase64: buf.toString('base64'),
    audioMimeType: 'audio/mpeg',
    usage: { audioDurationSec: estDurationSec },
    model: 'openai-tts',
  };
}

async function resolveAudio({
  text,
  lang,
  ttsProvider,
  geminiApiKey,
  openaiApiKey,
  rateLimiter,
  usdToRub,
}) {
  if (!text || ttsProvider === 'browser') {
    return {
      audioBase64: null,
      audioMimeType: null,
      ttsUsed: 'browser',
      ttsFallback: false,
      ttsError: null,
      ttsCostUsd: 0,
      ttsTokens: extractUsageTokens({}),
    };
  }

  try {
    const result =
      ttsProvider === 'openai' && openaiApiKey
        ? await synthesizeOpenAiTts({ text, apiKey: openaiApiKey })
        : await synthesizeGeminiTts({
            text,
            lang,
            apiKey: geminiApiKey,
            rateLimiter,
          });

    const estSec = Math.max(2, text.length / 14);
    const ttsUsage = result.usage?.audioDurationSec
      ? result.usage
      : { ...result.usage, audioDurationSec: estSec };
    const cost = calculateUsageCost(ttsUsage, result.model, usdToRub);

    return {
      audioBase64: result.audioBase64,
      audioMimeType: result.audioMimeType,
      ttsUsed: result.model,
      ttsFallback: false,
      ttsError: null,
      ttsCostUsd: cost.costUsd,
      ttsTokens: cost.tokens,
    };
  } catch (err) {
    return {
      audioBase64: null,
      audioMimeType: null,
      ttsUsed: 'browser',
      ttsFallback: true,
      ttsError: err?.message || 'TTS unavailable',
      ttsCostUsd: 0,
      ttsTokens: extractUsageTokens({}),
    };
  }
}

export async function runScan({
  imageBase64,
  mimeType = 'image/jpeg',
  lat,
  lon,
  lang = 'ru',
  style = 'intrigue',
  customPrompt = '',
  presetId = null,
  skipCache = false,
  ttsProvider = 'gemini',
  db,
  rateLimiter,
  config,
}) {
  const startedAt = Date.now();
  const normalizedLang = lang === 'en' ? 'en' : 'ru';
  const normalizedStyle = style === 'historian' ? 'historian' : 'intrigue';
  const hasCoords = Number.isFinite(Number(lat)) && Number.isFinite(Number(lon));

  // 1. Geo-cache check (radius 50-100m, $0 cost hit)
  if (!skipCache && !customPrompt && hasCoords && db) {
    const hit = await db.findGeoCache({
      lat: Number(lat),
      lon: Number(lon),
      lang: normalizedLang,
      style: normalizedStyle,
      presetId,
      radiusMeters: config.geoCacheRadiusM,
      maxAgeMs: config.geoCacheTtlMs,
    });
    if (hit) {
      const latencyMs = Date.now() - startedAt;
      await db.insertUsageLog({
        mode: 'scan',
        model: 'geo-cache',
        lang: normalizedLang,
        locationName: hit.title,
        lat: Number(lat),
        lon: Number(lon),
        cacheHit: true,
        latencyMs,
        costUsd: 0,
        costRub: 0,
        metadata: { distanceM: hit.distanceM, cacheId: hit.id, presetId },
      });

      return {
        title: hit.title,
        story: hit.story,
        sourceTag: 'Cache',
        originalSourceTag: hit.sourceTag,
        funFact: hit.funFact || '',
        suggestedQuestions: hit.suggestedQuestions || [],
        ragSources: hit.ragSources || [],
        audioBase64: hit.audioBase64,
        audioMimeType: hit.audioMimeType,
        ttsUsed: hit.audioBase64 ? 'cache' : 'browser',
        ttsFallback: !hit.audioBase64,
        cacheHit: true,
        cacheDistanceM: hit.distanceM,
        interactionId: null,
        model: 'geo-cache',
        latencyMs,
        costUsd: 0,
        costRub: 0,
        tokens: extractUsageTokens({}),
      };
    }
  }

  if (!config.geminiApiKey) {
    const err = new Error('GEMINI_API_KEY is not configured on the server.');
    err.status = 503;
    throw err;
  }

  const { data: imgData, mimeType: imgMime } = normalizeImageInput(imageBase64, mimeType);
  if (!imgData) {
    const err = new Error('Image data is required for scanning.');
    err.status = 400;
    throw err;
  }

  // 2. Free RAG (Wikipedia GeoSearch + OpenStreetMap Overpass)
  const ragResult = hasCoords
    ? await fetchNearbyFacts({
        lat: Number(lat),
        lon: Number(lon),
        lang: normalizedLang,
        db,
        ragCacheTtlMs: config.ragCacheTtlMs,
      })
    : { landmarks: [], sourcesUsed: [], cacheHit: false };

  const ragContext = formatRagContextForPrompt(ragResult.landmarks, normalizedLang);
  const prompt = buildScanPrompt({
    lang: normalizedLang,
    style: normalizedStyle,
    ragContext,
    customPrompt,
  });

  // 3. Call Gemini 3.5 Flash-Lite via Interactions API
  const ai = createClient(config.geminiApiKey);
  const interaction = await rateLimiter.withRetry(() =>
    ai.interactions.create({
      model: MODELS.VLM,
      input: [
        { type: 'text', text: prompt },
        { type: 'image', data: imgData, mime_type: imgMime },
      ],
      generation_config: {
        thinking_level: 'minimal',
      },
    })
  );

  const fallbackTitle =
    ragResult.landmarks[0]?.name ||
    (normalizedLang === 'en' ? 'Detected Landmark' : 'Распознанный объект');
  const parsed = safeParseGuideJson(interaction.output_text, fallbackTitle);

  const vlmCost = calculateUsageCost(
    interaction.usage || {},
    MODELS.VLM,
    config.usdToRub
  );

  // 4. Audio synthesis (Gemini TTS with immediate browser fallback)
  const audioResult = await resolveAudio({
    text: parsed.story,
    lang: normalizedLang,
    ttsProvider,
    geminiApiKey: config.geminiApiKey,
    openaiApiKey: config.openaiApiKey,
    rateLimiter,
    usdToRub: config.usdToRub,
  });

  const totalCostUsd = Number((vlmCost.costUsd + audioResult.ttsCostUsd).toFixed(8));
  const totalCostRub = Number((totalCostUsd * config.usdToRub).toFixed(6));
  const latencyMs = Date.now() - startedAt;

  // Normalize sourceTag to clearly show grounding source
  let sourceTag = parsed.sourceTag || 'Vision';
  if (ragResult.sourcesUsed.length > 0 && sourceTag === 'Vision') {
    sourceTag = `${ragResult.sourcesUsed[0]}+Vision`;
  }

  // 5. Log usage & persist to geo-cache
  if (db) {
    await db.insertUsageLog({
      mode: 'scan',
      model: MODELS.VLM,
      lang: normalizedLang,
      locationName: parsed.title,
      lat: hasCoords ? Number(lat) : null,
      lon: hasCoords ? Number(lon) : null,
      inputTextTokens: vlmCost.tokens.inputTextTokens + audioResult.ttsTokens.inputTextTokens,
      inputImageTokens: vlmCost.tokens.inputImageTokens,
      inputAudioTokens: 0,
      outputTextTokens: vlmCost.tokens.outputTextTokens,
      outputAudioTokens: audioResult.ttsTokens.outputAudioTokens,
      cachedTokens: vlmCost.tokens.cachedTokens,
      cacheHit: false,
      latencyMs,
      costUsd: totalCostUsd,
      costRub: totalCostRub,
      metadata: {
        ttsUsed: audioResult.ttsUsed,
        ttsFallback: audioResult.ttsFallback,
        ragSources: ragResult.sourcesUsed,
        style: normalizedStyle,
        presetId,
        vlmCostUsd: vlmCost.costUsd,
        ttsCostUsd: audioResult.ttsCostUsd,
      },
    });

    if (hasCoords && !customPrompt) {
      await db.saveGeoCache({
        lat: Number(lat),
        lon: Number(lon),
        lang: normalizedLang,
        style: normalizedStyle,
        presetId,
        title: parsed.title,
        story: parsed.story,
        sourceTag,
        funFact: parsed.funFact,
        suggestedQuestions: parsed.suggestedQuestions,
        audioBase64: audioResult.audioBase64,
        audioMimeType: audioResult.audioMimeType,
        ragSources: ragResult.landmarks,
      });
    }
  }

  return {
    title: parsed.title,
    story: parsed.story,
    sourceTag,
    funFact: parsed.funFact,
    suggestedQuestions: parsed.suggestedQuestions,
    ragSources: ragResult.landmarks,
    audioBase64: audioResult.audioBase64,
    audioMimeType: audioResult.audioMimeType,
    ttsUsed: audioResult.ttsUsed,
    ttsFallback: audioResult.ttsFallback,
    ttsError: audioResult.ttsError,
    cacheHit: false,
    interactionId: interaction.id || null,
    model: MODELS.VLM,
    latencyMs,
    costUsd: totalCostUsd,
    costRub: totalCostRub,
    vlmCostUsd: vlmCost.costUsd,
    ttsCostUsd: audioResult.ttsCostUsd,
    tokens: {
      ...vlmCost.tokens,
      outputAudioTokens: audioResult.ttsTokens.outputAudioTokens,
    },
  };
}

export async function runFollowUp({
  previousInteractionId = null,
  title = '',
  storyContext = '',
  question = '',
  lang = 'ru',
  ttsProvider = 'gemini',
  lat = null,
  lon = null,
  db,
  rateLimiter,
  config,
}) {
  const startedAt = Date.now();
  const normalizedLang = lang === 'en' ? 'en' : 'ru';
  if (!question.trim()) {
    const err = new Error('Question text is required.');
    err.status = 400;
    throw err;
  }
  if (!config.geminiApiKey) {
    const err = new Error('GEMINI_API_KEY is not configured on the server.');
    err.status = 503;
    throw err;
  }

  const ai = createClient(config.geminiApiKey);
  const prompt = previousInteractionId
    ? normalizedLang === 'en'
      ? `The tourist asks a follow-up question about "${title}": "${question}". Answer in plain spoken text (2-3 engaging sentences, NO JSON, NO markdown) without repeating the previous story.`
      : `Турист задаёт уточняющий вопрос про «${title}»: «${question}». Ответь обычным текстом для озвучки вслух (2–3 живых предложения, БЕЗ JSON и БЕЗ markdown), без повторов предыдущего рассказа.`
    : normalizedLang === 'en'
      ? `You are a pocket tour guide. Previous context about "${title}": ${storyContext}\nQuestion: "${question}"\nAnswer in plain spoken text (2-3 engaging sentences, NO JSON).`
      : `Ты — карманный экскурсовод. Предыдущий рассказ про «${title}»: ${storyContext}\nВопрос туриста: «${question}»\nОтветь обычным текстом для озвучки вслух (2–3 живых предложения, БЕЗ JSON).`;

  const req = {
    model: MODELS.VLM,
    input: prompt,
    generation_config: { thinking_level: 'minimal' },
  };
  if (previousInteractionId) {
    req.previous_interaction_id = previousInteractionId;
  }

  const interaction = await rateLimiter.withRetry(() => ai.interactions.create(req));
  let answer = String(interaction.output_text || '').trim();
  // Defensive unwrap if stateful turn inherited JSON format from scan prompt
  const stripped = answer.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/i, '').trim();
  if (stripped.startsWith('{')) {
    try {
      const obj = JSON.parse(stripped);
      if (obj && typeof obj === 'object') {
        answer = String(obj.answer || obj.story || obj.response || obj.text || answer).trim();
      }
    } catch {
      // keep raw text
    }
  }
  const vlmCost = calculateUsageCost(interaction.usage || {}, MODELS.VLM, config.usdToRub);

  const audioResult = await resolveAudio({
    text: answer,
    lang: normalizedLang,
    ttsProvider,
    geminiApiKey: config.geminiApiKey,
    openaiApiKey: config.openaiApiKey,
    rateLimiter,
    usdToRub: config.usdToRub,
  });

  const totalCostUsd = Number((vlmCost.costUsd + audioResult.ttsCostUsd).toFixed(8));
  const totalCostRub = Number((totalCostUsd * config.usdToRub).toFixed(6));
  const latencyMs = Date.now() - startedAt;

  if (db) {
    await db.insertUsageLog({
      mode: 'scan',
      model: MODELS.VLM,
      lang: normalizedLang,
      locationName: title ? `Q: ${title}` : 'Follow-up',
      lat: Number.isFinite(Number(lat)) ? Number(lat) : null,
      lon: Number.isFinite(Number(lon)) ? Number(lon) : null,
      inputTextTokens: vlmCost.tokens.inputTextTokens + audioResult.ttsTokens.inputTextTokens,
      outputTextTokens: vlmCost.tokens.outputTextTokens,
      outputAudioTokens: audioResult.ttsTokens.outputAudioTokens,
      cachedTokens: vlmCost.tokens.cachedTokens,
      cacheHit: false,
      latencyMs,
      costUsd: totalCostUsd,
      costRub: totalCostRub,
      metadata: {
        kind: 'followup',
        ttsUsed: audioResult.ttsUsed,
        ttsFallback: audioResult.ttsFallback,
      },
    });
  }

  return {
    answer,
    interactionId: interaction.id || previousInteractionId,
    audioBase64: audioResult.audioBase64,
    audioMimeType: audioResult.audioMimeType,
    ttsUsed: audioResult.ttsUsed,
    ttsFallback: audioResult.ttsFallback,
    latencyMs,
    costUsd: totalCostUsd,
    costRub: totalCostRub,
  };
}
