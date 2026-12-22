/**
 * December 2026 API tariffs & unit-economics calculator.
 * All prices are in USD and editable in the UI calculator.
 */
export const DEFAULT_TARIFFS = {
  'gemini-4-live': {
    label: 'Gemini 4 Live',
    textInputPer1M: 0.75,
    textOutputPer1M: 4.5,
    audioInputPer1M: 3.0,
    audioOutputPer1M: 12.0,
    videoPerMin1Fps: 0.002,
    audioInPerMin: 0.005,
    audioOutPerMin: 0.018,
    cachedDiscount: 0.9,
  },
  'gemini-live-1': {
    label: 'Gemini Live 1 (legacy ref)',
    textInputPer1M: 0.75,
    textOutputPer1M: 4.5,
    audioInputPer1M: 3.0,
    audioOutputPer1M: 12.0,
    videoPerMin1Fps: 0.015,
    audioInPerMin: 0.005,
    audioOutPerMin: 0.018,
    cachedDiscount: 0.95,
  },
  'gemini-3.5-flash-lite': {
    label: 'Gemini 3.5 Flash-Lite',
    textInputPer1M: 0.3,
    imageInputPer1M: 0.3,
    textOutputPer1M: 2.5,
    cachedDiscount: 0.75,
  },
  'gemini-2.5-flash-lite': {
    label: 'Gemini 2.5 Flash-Lite (ref)',
    textInputPer1M: 0.1,
    imageInputPer1M: 0.1,
    textOutputPer1M: 0.4,
    cachedDiscount: 0.75,
  },
  'gemini-3.8-flash-lite-tts': {
    label: 'Gemini 3.8 Flash-Lite TTS',
    textInputPer1M: 0.3,
    audioOutputPer1M: 10.0,
    audioOutPerMin: 0.006,
  },
  'openai-tts': {
    label: 'OpenAI gpt-4o-mini-tts / tts-1',
    audioOutPerMin: 0.015,
  },
  elevenlabs: {
    label: 'ElevenLabs Flash v2.5 (ref)',
    costPerHour: 2.4,
  },
  'browser-tts': {
    label: 'Browser speechSynthesis',
    audioOutPerMin: 0,
  },
};

export const TRIP_PASS_TIERS = [
  { id: 'day', label: 'Day Pass (1 day / 60 min)', priceUsd: 6.99, fairUseMin: 60 },
  { id: 'trip', label: 'Trip Pass (7 days / 180 min)', priceUsd: 14.99, fairUseMin: 180 },
  { id: 'year', label: 'Year Pass (1 year / 900 min)', priceUsd: 39.99, fairUseMin: 900 },
];

/**
 * Extracts modality-separated token counts from a Gemini Interactions API `usage` object
 * or Live API `usageMetadata` object.
 */
export function extractUsageTokens(usage = {}) {
  if (!usage || typeof usage !== 'object') {
    return {
      inputTextTokens: 0,
      inputImageTokens: 0,
      inputAudioTokens: 0,
      outputTextTokens: 0,
      outputAudioTokens: 0,
      cachedTokens: 0,
    };
  }

  let inputTextTokens = Number(usage.inputTextTokens || 0);
  let inputImageTokens = Number(usage.inputImageTokens || 0);
  let inputAudioTokens = Number(usage.inputAudioTokens || 0);
  let outputTextTokens = Number(usage.outputTextTokens || 0);
  let outputAudioTokens = Number(usage.outputAudioTokens || 0);
  const cachedTokens = Number(
    usage.cachedTokens ??
      usage.total_cached_tokens ??
      usage.cachedContentTokenCount ??
      0
  );

  // Interactions API format: input_tokens_by_modality / output_tokens_by_modality
  if (Array.isArray(usage.input_tokens_by_modality)) {
    for (const item of usage.input_tokens_by_modality) {
      const mod = String(item.modality || '').toLowerCase();
      const t = Number(item.tokens || 0);
      if (mod === 'text') inputTextTokens += t;
      else if (mod === 'image' || mod === 'video') inputImageTokens += t;
      else if (mod === 'audio') inputAudioTokens += t;
    }
  } else if (Array.isArray(usage.promptTokensDetails)) {
    for (const item of usage.promptTokensDetails) {
      const mod = String(item.modality || '').toLowerCase();
      const t = Number(item.tokenCount || 0);
      if (mod === 'text') inputTextTokens += t;
      else if (mod === 'image' || mod === 'video') inputImageTokens += t;
      else if (mod === 'audio') inputAudioTokens += t;
    }
  }

  if (Array.isArray(usage.output_tokens_by_modality)) {
    for (const item of usage.output_tokens_by_modality) {
      const mod = String(item.modality || '').toLowerCase();
      const t = Number(item.tokens || 0);
      if (mod === 'text') outputTextTokens += t;
      else if (mod === 'audio') outputAudioTokens += t;
    }
  } else if (Array.isArray(usage.responseTokensDetails)) {
    for (const item of usage.responseTokensDetails) {
      const mod = String(item.modality || '').toLowerCase();
      const t = Number(item.tokenCount || 0);
      if (mod === 'text') outputTextTokens += t;
      else if (mod === 'audio') outputAudioTokens += t;
    }
  }

  // Fallback when modality breakdown is omitted
  const totalIn = Number(
    usage.total_input_tokens ?? usage.promptTokenCount ?? 0
  );
  const sumIn = inputTextTokens + inputImageTokens + inputAudioTokens;
  if (sumIn === 0 && totalIn > 0) {
    inputTextTokens = totalIn;
  }

  const totalOut = Number(
    usage.total_output_tokens ?? usage.candidatesTokenCount ?? 0
  );
  const sumOut = outputTextTokens + outputAudioTokens;
  if (sumOut === 0 && totalOut > 0) {
    outputTextTokens = totalOut;
  }

  return {
    inputTextTokens,
    inputImageTokens,
    inputAudioTokens,
    outputTextTokens,
    outputAudioTokens,
    cachedTokens,
  };
}

/**
 * Calculates USD & RUB cost for a single API call or session.
 */
export function calculateUsageCost(
  rawUsage = {},
  model = 'gemini-3.5-flash-lite',
  usdToRub = 95,
  customTariffs = DEFAULT_TARIFFS
) {
  const tariff = customTariffs[model] || DEFAULT_TARIFFS['gemini-3.5-flash-lite'];
  const tokens =
    rawUsage.inputTextTokens !== undefined ||
    rawUsage.outputAudioTokens !== undefined
      ? {
          inputTextTokens: Number(rawUsage.inputTextTokens || 0),
          inputImageTokens: Number(rawUsage.inputImageTokens || 0),
          inputAudioTokens: Number(rawUsage.inputAudioTokens || 0),
          outputTextTokens: Number(rawUsage.outputTextTokens || 0),
          outputAudioTokens: Number(rawUsage.outputAudioTokens || 0),
          cachedTokens: Number(rawUsage.cachedTokens || 0),
        }
      : extractUsageTokens(rawUsage);

  if (model === 'browser-tts') {
    return {
      costUsd: 0,
      costRub: 0,
      tokens,
      breakdown: { textIn: 0, imageIn: 0, audioIn: 0, textOut: 0, audioOut: 0, cachedSavings: 0 },
    };
  }

  const textInRate = tariff.textInputPer1M ?? 0;
  const imageInRate = tariff.imageInputPer1M ?? textInRate;
  const audioInRate = tariff.audioInputPer1M ?? textInRate;
  const textOutRate = tariff.textOutputPer1M ?? 0;
  const audioOutRate = tariff.audioOutputPer1M ?? textOutRate;
  const cachedDiscount = tariff.cachedDiscount ?? 0;

  let textIn = (tokens.inputTextTokens / 1_000_000) * textInRate;
  const imageIn = (tokens.inputImageTokens / 1_000_000) * imageInRate;
  const audioIn = (tokens.inputAudioTokens / 1_000_000) * audioInRate;
  const textOut = (tokens.outputTextTokens / 1_000_000) * textOutRate;
  let audioOut = (tokens.outputAudioTokens / 1_000_000) * audioOutRate;

  // Apply cached input token discount safely (cannot exceed total text input)
  const cachedSavings =
    Math.min(tokens.cachedTokens, tokens.inputTextTokens) /
    1_000_000 *
    textInRate *
    cachedDiscount;
  textIn = Math.max(0, textIn - cachedSavings);

  // Minute-based fallback for audio-only TTS when token counts aren't reported
  if (rawUsage.audioDurationSec && tokens.outputAudioTokens === 0 && tariff.audioOutPerMin) {
    audioOut = (Number(rawUsage.audioDurationSec) / 60) * tariff.audioOutPerMin;
  }

  // Video frames fallback for Live API when modality details aren't returned
  const videoCost =
    rawUsage.videoFrames && tokens.inputImageTokens === 0 && tariff.videoPerMin1Fps
      ? (Number(rawUsage.videoFrames) / 60) * tariff.videoPerMin1Fps
      : 0;

  const costUsd = Number(
    (textIn + imageIn + audioIn + textOut + audioOut + videoCost).toFixed(8)
  );
  const costRub = Number((costUsd * Number(usdToRub || 95)).toFixed(6));

  return {
    costUsd,
    costRub,
    tokens,
    breakdown: {
      textIn: Number(textIn.toFixed(8)),
      imageIn: Number((imageIn + videoCost).toFixed(8)),
      audioIn: Number(audioIn.toFixed(8)),
      textOut: Number(textOut.toFixed(8)),
      audioOut: Number(audioOut.toFixed(8)),
      cachedSavings: Number(cachedSavings.toFixed(8)),
    },
  };
}

/**
 * Computes the 5-architecture comparison table & Trip Pass margins for the Economics tab.
 */
export function calculateUnitEconomics(params = {}) {
  const durationMin = Math.max(5, Number(params.durationMin ?? 60));
  const frameIntervalSec = Math.max(1, Number(params.frameIntervalSec ?? 4.5));
  const scansPerHour = Math.max(1, Number(params.scansPerHour ?? 28));
  const cacheHitPct = Math.min(95, Math.max(0, Number(params.cacheHitPct ?? 35)));
  const passPriceUsd = Math.max(0.99, Number(params.passPriceUsd ?? 14.99));
  const utilizationPct = Math.min(100, Math.max(5, Number(params.utilizationPct ?? 33)));
  const paymentFeePct = Math.min(50, Math.max(0, Number(params.paymentFeePct ?? 15)));
  const usdToRub = Math.max(1, Number(params.usdToRub ?? 95));
  const fairUseMin = Math.max(
    10,
    Number(
      params.fairUseMin ??
        (passPriceUsd <= 8 ? 60 : passPriceUsd <= 20 ? 180 : 900)
    )
  );

  const tariffs = {
    liveAudioInPerMin: Number(params.tariffs?.liveAudioInPerMin ?? 0.005),
    liveAudioOutPerMin: Number(params.tariffs?.liveAudioOutPerMin ?? 0.018),
    liveVideoPerMin1Fps: Number(params.tariffs?.liveVideoPerMin1Fps ?? 0.002),
    liveLegacyVideoPerMin1Fps: Number(params.tariffs?.liveLegacyVideoPerMin1Fps ?? 0.015),
    scanVlmPerScanUsd: Number(params.tariffs?.scanVlmPerScanUsd ?? 0.0012),
    geminiTtsPerMin: Number(params.tariffs?.geminiTtsPerMin ?? 0.006),
    openaiTtsPerMin: Number(params.tariffs?.openaiTtsPerMin ?? 0.015),
    elevenLabsPerHour: Number(params.tariffs?.elevenLabsPerHour ?? 2.4),
  };

  // Average minutes actually used by a Trip Pass buyer
  const avgUserMinutes = (fairUseMin * utilizationPct) / 100;
  const netRevenueUsd = passPriceUsd * (1 - paymentFeePct / 100);
  const cacheMultiplier = 1 - cacheHitPct / 100;

  // TTS speaking time per hour of walking (~28 scans × ~1.1 min story ≈ 31 min, capped at 50 min)
  const ttsMinutesPerHour = Math.min(50, scansPerHour * 0.95);

  // 1. Live naive (1 FPS continuous + context re-read bloat -> ~$4.50-$8.00/hr)
  const liveNaiveBasePerMin =
    tariffs.liveAudioInPerMin +
    tariffs.liveAudioOutPerMin +
    tariffs.liveLegacyVideoPerMin1Fps;
  // Context accumulation factor scales with session duration (no compression)
  const bloatFactor = 2.0 + Math.min(2.0, durationMin / 45);
  const liveNaivePerHour = liveNaiveBasePerMin * 60 * bloatFactor;

  // 2. Live optimized (4-5s frame throttle, pause video while speaking, compression/rollover)
  const frameDutyCycle = (1 / frameIntervalSec) * 0.65; // paused ~35% while guide speaks
  const liveOptPerMin =
    tariffs.liveAudioInPerMin * 0.85 +
    tariffs.liveAudioOutPerMin * 0.9 +
    tariffs.liveVideoPerMin1Fps * frameDutyCycle +
    0.008; // compact rolling context overhead
  const liveOptPerHour = liveOptPerMin * 60;

  // 3. Scan + Flash-Lite + Gemini TTS (with geo-cache)
  const scanGeminiTtsPerHour =
    (scansPerHour * tariffs.scanVlmPerScanUsd +
      ttsMinutesPerHour * tariffs.geminiTtsPerMin) *
    cacheMultiplier;

  // 4. Scan + Flash-Lite + OpenAI TTS (with geo-cache)
  const scanOpenAiTtsPerHour =
    (scansPerHour * tariffs.scanVlmPerScanUsd +
      ttsMinutesPerHour * tariffs.openaiTtsPerMin) *
    cacheMultiplier;

  // 5. Hybrid (80% Scan + Geo-cache + 20% Live for follow-up questions)
  const hybridPerHour = scanGeminiTtsPerHour * 0.8 + liveOptPerHour * 0.2;

  const makeRow = (id, name, badge, costPerHourUsd, note) => {
    const costPerMinUsd = costPerHourUsd / 60;
    const costForSessionUsd = costPerMinUsd * durationMin;
    const costPerUserUsd = costPerMinUsd * avgUserMinutes;
    const grossProfitUsd = netRevenueUsd - costPerUserUsd;
    const marginPct = netRevenueUsd > 0 ? (grossProfitUsd / netRevenueUsd) * 100 : 0;

    return {
      id,
      name,
      badge,
      note,
      costPerHourUsd: Number(costPerHourUsd.toFixed(4)),
      costPerHourRub: Number((costPerHourUsd * usdToRub).toFixed(2)),
      costPerMinUsd: Number(costPerMinUsd.toFixed(5)),
      costForSessionUsd: Number(costForSessionUsd.toFixed(4)),
      costPerUserUsd: Number(costPerUserUsd.toFixed(4)),
      costPerUserRub: Number((costPerUserUsd * usdToRub).toFixed(2)),
      netRevenueUsd: Number(netRevenueUsd.toFixed(2)),
      grossProfitUsd: Number(grossProfitUsd.toFixed(2)),
      grossProfitRub: Number((grossProfitUsd * usdToRub).toFixed(0)),
      marginPct: Number(marginPct.toFixed(1)),
    };
  };

  return {
    inputs: {
      durationMin,
      frameIntervalSec,
      scansPerHour,
      cacheHitPct,
      passPriceUsd,
      fairUseMin,
      utilizationPct,
      avgUserMinutes: Number(avgUserMinutes.toFixed(1)),
      paymentFeePct,
      usdToRub,
      netRevenueUsd: Number(netRevenueUsd.toFixed(2)),
      netRevenueRub: Number((netRevenueUsd * usdToRub).toFixed(0)),
    },
    referenceTts: {
      elevenLabsPerHourUsd: tariffs.elevenLabsPerHour,
      browserTtsPerHourUsd: 0,
    },
    rows: [
      makeRow(
        'live_naive',
        'Gemini Live «в лоб» (1 FPS)',
        'expensive',
        liveNaivePerHour,
        'Без сжатия контекста и без паузы видеопотока'
      ),
      makeRow(
        'live_opt',
        'Gemini Live оптимизированный',
        'balanced',
        liveOptPerHour,
        `Кадр раз в ${frameIntervalSec}с + пауза при речи + compression`
      ),
      makeRow(
        'scan_gemini_tts',
        'Scan + Flash-Lite + Gemini TTS',
        'best',
        scanGeminiTtsPerHour,
        `Гео-кэш ${cacheHitPct}% + Wikipedia/OSM RAG за $0`
      ),
      makeRow(
        'scan_openai_tts',
        'Scan + Flash-Lite + OpenAI TTS',
        'good',
        scanOpenAiTtsPerHour,
        'Опция сравнения качества озвучки'
      ),
      makeRow(
        'hybrid',
        'Гибрид (Scan + Live вопросы + Кэш)',
        'recommended',
        hybridPerHour,
        '80% Scan с кэшем + 20% Live для живого диалога'
      ),
    ],
  };
}
