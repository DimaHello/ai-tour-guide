const I18N = {
  ru: {
    testModeShort: 'Москва',
    uploadPhoto: 'Своё фото + точка',
    coordsBtn: 'Координаты',
    apply: 'ОК',
    styleIntrigue: 'С интригой',
    styleHistorian: 'Историк',
    autoGuide: 'Авто-гид',
    whatIsThis: 'Что передо мной?',
    scanning: 'Распознаю...',
    lookHere: 'Посмотри сюда',
    interrupt: 'Перебить',
    startLive: 'Начать Live-гид',
    stopLive: 'Остановить Live',
    navGuide: 'Гид',
    navEcon: 'Экономика',
    ready: 'Готов',
    speaking: 'Гид говорит',
    listening: 'Слушаю',
    connecting: 'Подключаюсь...',
    cacheHit: 'Из гео-кэша · $0',
    followupPlaceholder: 'Уточнить про это место...',
    liveTextPlaceholder: 'Спросить текстом в Live...',
    econTitle: 'Экономика и логи',
    refresh: 'Обновить',
    kpiToday: 'Сегодня потрачено',
    kpiLiveMin: '1 мин Live (сред.)',
    kpiScanAvg: '1 скан (сред.)',
    kpiCacheHit: 'Гео-кэш Hit',
    calcTitle: 'Калькулятор юнит-экономики',
    slDuration: 'Прогулка',
    slFrame: 'Интервал кадра Live',
    slScans: 'Сканов / час',
    slCache: 'Гео-кэш',
    slUtil: 'Утилизация пакета',
    editTariffs: 'Тарифы API (декабрь 2026)',
    colArch: 'Архитектура',
    colUser: '$/юзер',
    colProfit: 'Прибыль',
    colMargin: 'Маржа',
    logsTitle: 'Журнал запросов (БД)',
    noLogs: 'Пока нет запросов. Сделай скан или запусти Live.',
    ttsFallbackMsg: 'Озвучка переключена на браузерный голос (TTS fallback).',
  },
  en: {
    testModeShort: 'Moscow',
    uploadPhoto: 'Own photo + GPS',
    coordsBtn: 'Coords',
    apply: 'OK',
    styleIntrigue: 'Intriguing',
    styleHistorian: 'Historian',
    autoGuide: 'Auto-guide',
    whatIsThis: 'What is in front of me?',
    scanning: 'Scanning...',
    lookHere: 'Look here',
    interrupt: 'Interrupt',
    startLive: 'Start Live Guide',
    stopLive: 'Stop Live',
    navGuide: 'Guide',
    navEcon: 'Economics',
    ready: 'Ready',
    speaking: 'Guide speaking',
    listening: 'Listening',
    connecting: 'Connecting...',
    cacheHit: 'Geo-cache hit · $0',
    followupPlaceholder: 'Ask about this place...',
    liveTextPlaceholder: 'Ask by text in Live...',
    econTitle: 'Economics & Logs',
    refresh: 'Refresh',
    kpiToday: 'Spent today',
    kpiLiveMin: '1 min Live (avg)',
    kpiScanAvg: '1 scan (avg)',
    kpiCacheHit: 'Geo-cache Hit',
    calcTitle: 'Unit Economics Calculator',
    slDuration: 'Walk',
    slFrame: 'Live frame interval',
    slScans: 'Scans / hour',
    slCache: 'Geo-cache',
    slUtil: 'Pass utilization',
    editTariffs: 'API Tariffs (Dec 2026)',
    colArch: 'Architecture',
    colUser: '$/user',
    colProfit: 'Profit',
    colMargin: 'Margin',
    logsTitle: 'Request Logs (DB)',
    noLogs: 'No requests yet. Run a scan or start Live.',
    ttsFallbackMsg: 'Voice switched to browser TTS fallback.',
  },
};

const MOSCOW_BOUNDS = {
  minLat: 55.72,
  maxLat: 55.85,
  minLon: 37.54,
  maxLon: 37.68,
};

const state = {
  lang: 'ru',
  mode: 'scan',
  testMode: true,
  style: 'intrigue',
  config: null,
  presets: [],
  selectedPresetId: 'kremlin',
  lat: 55.7539,
  lon: 37.6208,
  customImageDataUrl: null,
  cameraStream: null,
  autoTimer: null,
  lastScan: null,
  currentAudio: null,
  usdToRub: 95,
  passPriceUsd: 14.99,
  fairUseMin: 180,
  paymentFeePct: 15,
  // Live state
  ws: null,
  liveRunning: false,
  liveMuted: false,
  liveSpeaking: false,
  liveFrameTimer: null,
  audioCtx: null,
  micStream: null,
  micProcessor: null,
  nextPlayTime: 0,
  activeSources: [],
  prevDiffPixels: null,
  guideTxEl: null,
  userTxEl: null,
};

const $ = (id) => document.getElementById(id);

function t(key) {
  return I18N[state.lang]?.[key] || I18N.ru[key] || key;
}

function showAlert(msg, ms = 5000) {
  const el = $('alertBanner');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(showAlert._timer);
  showAlert._timer = setTimeout(() => { el.hidden = true; }, ms);
}

function setStatus(label, kind = 'idle') {
  const badge = $('statusBadge');
  badge.className = `badge badge-${kind} ${kind}`;
  $('statusText').textContent = label;
}

function updateGpsBadge() {
  $('gpsBadge').textContent = `${state.lat.toFixed(4)}, ${state.lon.toFixed(4)}`;
  $('customLat').value = state.lat.toFixed(4);
  $('customLon').value = state.lon.toFixed(4);
  const xPct = ((state.lon - MOSCOW_BOUNDS.minLon) / (MOSCOW_BOUNDS.maxLon - MOSCOW_BOUNDS.minLon)) * 100;
  const yPct = (1 - (state.lat - MOSCOW_BOUNDS.minLat) / (MOSCOW_BOUNDS.maxLat - MOSCOW_BOUNDS.minLat)) * 100;
  const pin = $('miniMapPin');
  pin.style.left = `${Math.max(4, Math.min(96, xPct))}%`;
  pin.style.top = `${Math.max(8, Math.min(92, yPct))}%`;
}

function applyI18n() {
  document.documentElement.lang = state.lang;
  $('langToggle').textContent = state.lang.toUpperCase();
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    el.textContent = t(key);
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    const key = el.getAttribute('data-i18n-placeholder');
    el.placeholder = t(key);
  });
  $('liveToggleText').textContent = state.liveRunning ? t('stopLive') : t('startLive');
  setStatus(state.liveRunning ? t('listening') : t('ready'), state.liveRunning ? 'busy' : 'idle');
  renderPresets();
  recalculateEconomics();
}

function renderPresets() {
  const row = $('presetRow');
  row.innerHTML = '';
  for (const p of state.presets) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `preset-chip ${state.selectedPresetId === p.id && !state.customImageDataUrl ? 'active' : ''}`;
    btn.textContent = p.shortName?.[state.lang] || p.name?.[state.lang] || p.id;
    btn.addEventListener('click', () => {
      state.selectedPresetId = p.id;
      state.customImageDataUrl = null;
      state.lat = p.lat;
      state.lon = p.lon;
      $('presetPreview').src = p.image;
      $('ragPreviewBox').hidden = true;
      updateGpsBadge();
      renderPresets();
      if (state.ws && state.ws.readyState === WebSocket.OPEN) {
        state.ws.send(JSON.stringify({ type: 'gps_update', lat: state.lat, lon: state.lon }));
      }
    });
    row.appendChild(btn);
  }
}

async function initConfig() {
  const resp = await fetch('/api/config');
  state.config = await resp.json();
  state.presets = state.config.presets || [];
  state.usdToRub = state.config.usdToRub || 95;
  $('slFx').value = state.usdToRub;
  $('valFx').textContent = state.usdToRub;
  $('openaiOption').disabled = !state.config.hasOpenAiKey;
  if (state.presets.length > 0) {
    const first = state.presets[0];
    state.selectedPresetId = first.id;
    state.lat = first.lat;
    state.lon = first.lon;
    $('presetPreview').src = first.image;
  }
  const intervalSec = (state.config.liveFrameIntervalMs || 4500) / 1000;
  $('liveThrottleTag').textContent =
    state.lang === 'en' ? `1 frame / ${intervalSec}s` : `1 кадр / ${intervalSec}с`;
  updateGpsBadge();
  renderPresets();
}

async function startRealCamera() {
  try {
    if (!state.cameraStream) {
      state.cameraStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      $('cameraVideo').srcObject = state.cameraStream;
    }
    $('viewfinder').classList.add('live-camera');
    $('testStrip').hidden = true;
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          state.lat = pos.coords.latitude;
          state.lon = pos.coords.longitude;
          updateGpsBadge();
        },
        () => {},
        { enableHighAccuracy: true, timeout: 5000 }
      );
    }
  } catch (err) {
    showAlert(`Camera unavailable: ${err.message}`);
    state.testMode = true;
    $('testModeToggle').classList.add('active');
    $('viewfinder').classList.remove('live-camera');
    $('testStrip').hidden = false;
  }
}

function stopRealCamera() {
  if (state.cameraStream) {
    state.cameraStream.getTracks().forEach((tr) => tr.stop());
    state.cameraStream = null;
  }
  $('viewfinder').classList.remove('live-camera');
  $('testStrip').hidden = false;
}

function captureCurrentFrameJpeg(maxWidth = 640, quality = 0.68) {
  const canvas = $('captureCanvas');
  const ctx = canvas.getContext('2d');
  let srcEl = $('presetPreview');
  let srcW = srcEl.naturalWidth || 640;
  let srcH = srcEl.naturalHeight || 480;

  if (!state.testMode && $('cameraVideo').videoWidth > 0) {
    srcEl = $('cameraVideo');
    srcW = srcEl.videoWidth;
    srcH = srcEl.videoHeight;
  }

  const scale = Math.min(1, maxWidth / Math.max(1, srcW));
  canvas.width = Math.max(1, Math.round(srcW * scale));
  canvas.height = Math.max(1, Math.round(srcH * scale));
  ctx.drawImage(srcEl, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', quality);
}

function hasSignificantSceneChange() {
  if (state.testMode) return true;
  const video = $('cameraVideo');
  if (!video.videoWidth) return false;
  const dc = $('diffCanvas');
  const dctx = dc.getContext('2d', { willReadFrequently: true });
  dctx.drawImage(video, 0, 0, 32, 24);
  const pixels = dctx.getImageData(0, 0, 32, 24).data;
  if (!state.prevDiffPixels) {
    state.prevDiffPixels = new Uint8ClampedArray(pixels);
    return true;
  }
  let diffSum = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    diffSum +=
      Math.abs(pixels[i] - state.prevDiffPixels[i]) +
      Math.abs(pixels[i + 1] - state.prevDiffPixels[i + 1]) +
      Math.abs(pixels[i + 2] - state.prevDiffPixels[i + 2]);
  }
  state.prevDiffPixels.set(pixels);
  const avgDiff = diffSum / (32 * 24 * 3);
  return avgDiff > 14;
}

function stopPlayback() {
  if (state.currentAudio) {
    state.currentAudio.pause();
    state.currentAudio = null;
  }
  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  $('playAudioBtn').textContent = '🔊';
}

function speakWithBrowser(text) {
  if (!('speechSynthesis' in window) || !text) return;
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = state.lang === 'en' ? 'en-US' : 'ru-RU';
  utter.rate = 1.03;
  utter.onstart = () => {
    setStatus(t('speaking'), 'speaking');
    $('playAudioBtn').textContent = '⏹';
  };
  utter.onend = () => {
    setStatus(t('ready'), 'idle');
    $('playAudioBtn').textContent = '🔊';
  };
  window.speechSynthesis.speak(utter);
}

function playStoryAudio(base64, mimeType, fallbackText) {
  stopPlayback();
  if (base64) {
    const audio = new Audio(`data:${mimeType || 'audio/wav'};base64,${base64}`);
    state.currentAudio = audio;
    audio.onplay = () => {
      setStatus(t('speaking'), 'speaking');
      $('playAudioBtn').textContent = '⏹';
    };
    audio.onended = () => {
      state.currentAudio = null;
      setStatus(t('ready'), 'idle');
      $('playAudioBtn').textContent = '🔊';
    };
    audio.onerror = () => {
      state.currentAudio = null;
      speakWithBrowser(fallbackText);
    };
    audio.play().catch(() => speakWithBrowser(fallbackText));
  } else {
    speakWithBrowser(fallbackText);
  }
}

function formatUsd(val) {
  const n = Number(val || 0);
  if (n === 0) return '$0.00';
  if (n < 0.01) return `$${n.toFixed(5)}`;
  return `$${n.toFixed(4)}`;
}

async function performScan({ skipCache = false } = {}) {
  const btn = $('scanBtn');
  if (btn.disabled) return;
  btn.disabled = true;
  setStatus(t('scanning'), 'busy');

  try {
    const dataUrl = state.customImageDataUrl || captureCurrentFrameJpeg(640, 0.68);
    const resp = await fetch('/api/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: dataUrl,
        mimeType: 'image/jpeg',
        lat: state.lat,
        lon: state.lon,
        lang: state.lang,
        style: state.style,
        presetId: state.testMode && !state.customImageDataUrl ? state.selectedPresetId : null,
        skipCache,
        ttsProvider: $('ttsSelect').value,
      }),
    });

    const data = await resp.json();
    if (!resp.ok) {
      if (resp.status === 429) {
        showAlert(`429 Rate limit — подожди ${Math.ceil((data.retryAfterMs || 15000) / 1000)}с`);
      } else {
        showAlert(data.error || `HTTP ${resp.status}`);
      }
      setStatus(t('ready'), 'error');
      return;
    }

    state.lastScan = data;
    $('storyCard').hidden = false;
    $('storyTitle').textContent = data.title || '—';
    $('storyText').textContent = data.story || '';
    $('storySource').textContent = data.sourceTag || 'Vision';
    $('storyCost').textContent = data.cacheHit
      ? t('cacheHit')
      : `${formatUsd(data.costUsd)} · ${Number(data.costRub || 0).toFixed(3)} ₽`;
    $('storyLatency').textContent = `${data.latencyMs || 0} ms`;

    if (data.funFact) {
      $('storyFact').textContent = `💡 ${data.funFact}`;
      $('storyFact').hidden = false;
    } else {
      $('storyFact').hidden = true;
    }

    if (data.ttsFallback) {
      $('ttsNote').textContent = t('ttsFallbackMsg');
      $('ttsNote').hidden = false;
    } else {
      $('ttsNote').hidden = true;
    }

    const chips = $('questionChips');
    chips.innerHTML = '';
    for (const q of data.suggestedQuestions || []) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'q-chip';
      chip.textContent = q;
      chip.addEventListener('click', () => askFollowUp(q));
      chips.appendChild(chip);
    }

    setStatus(t('ready'), 'idle');
    playStoryAudio(data.audioBase64, data.audioMimeType, data.story);
  } catch (err) {
    showAlert(err.message);
    setStatus(t('ready'), 'error');
  } finally {
    btn.disabled = false;
  }
}

async function askFollowUp(questionText) {
  const q = String(questionText || '').trim();
  if (!q || !state.lastScan) return;
  setStatus(t('scanning'), 'busy');
  $('followupInput').value = '';
  try {
    const resp = await fetch('/api/followup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        previousInteractionId: state.lastScan.interactionId,
        title: state.lastScan.title,
        storyContext: state.lastScan.story,
        question: q,
        lang: state.lang,
        ttsProvider: $('ttsSelect').value,
        lat: state.lat,
        lon: state.lon,
      }),
    });
    const data = await resp.json();
    if (!resp.ok) {
      showAlert(data.error || `HTTP ${resp.status}`);
      setStatus(t('ready'), 'error');
      return;
    }
    state.lastScan.interactionId = data.interactionId;
    state.lastScan.story = `${state.lastScan.story}\n\n• ${q}\n${data.answer}`;
    state.lastScan.audioBase64 = data.audioBase64;
    state.lastScan.audioMimeType = data.audioMimeType;
    $('storyText').textContent = state.lastScan.story;
    $('storyCost').textContent = `${formatUsd(data.costUsd)} · +${Number(data.costRub || 0).toFixed(3)} ₽`;
    setStatus(t('ready'), 'idle');
    playStoryAudio(data.audioBase64, data.audioMimeType, data.answer);
  } catch (err) {
    showAlert(err.message);
    setStatus(t('ready'), 'error');
  }
}

/* ==================== LIVE MODE (WebSocket Proxy) ==================== */
function ensureAudioContext() {
  if (!state.audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    state.audioCtx = new AC();
  }
  if (state.audioCtx.state === 'suspended') {
    state.audioCtx.resume().catch(() => {});
  }
}

function clearLiveAudioQueue() {
  for (const src of state.activeSources) {
    try { src.stop(); } catch {}
  }
  state.activeSources = [];
  if (state.audioCtx) {
    state.nextPlayTime = state.audioCtx.currentTime;
  }
  state.liveSpeaking = false;
}

function schedulePcm24k(base64Data) {
  if (!state.audioCtx) return;
  const bin = atob(base64Data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const int16 = new Int16Array(bytes.buffer);
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) float32[i] = int16[i] / 32768;

  const buffer = state.audioCtx.createBuffer(1, float32.length, 24000);
  buffer.getChannelData(0).set(float32);
  const source = state.audioCtx.createBufferSource();
  source.buffer = buffer;
  source.connect(state.audioCtx.destination);

  const now = state.audioCtx.currentTime;
  if (state.nextPlayTime < now) state.nextPlayTime = now + 0.04;
  source.start(state.nextPlayTime);
  state.nextPlayTime += buffer.duration;
  state.liveSpeaking = true;
  setStatus(t('speaking'), 'speaking');

  state.activeSources.push(source);
  source.onended = () => {
    state.activeSources = state.activeSources.filter((s) => s !== source);
    if (state.activeSources.length === 0) {
      state.liveSpeaking = false;
      if (state.liveRunning) setStatus(t('listening'), 'busy');
    }
  };
}

function downsampleTo16kPcmBase64(inputFloat32, inputSampleRate) {
  const ratio = inputSampleRate / 16000;
  const newLen = Math.floor(inputFloat32.length / ratio);
  const out = new Int16Array(newLen);
  for (let i = 0; i < newLen; i++) {
    const idx = Math.floor(i * ratio);
    const s = Math.max(-1, Math.min(1, inputFloat32[idx]));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(out.buffer);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function appendTranscript(kind, text, append = false) {
  const box = $('liveTranscript');
  if (kind === 'sys') {
    const div = document.createElement('div');
    div.className = 'tx-sys';
    div.textContent = text;
    box.appendChild(div);
    state.guideTxEl = null;
    state.userTxEl = null;
  } else if (kind === 'user') {
    if (!append || !state.userTxEl) {
      state.userTxEl = document.createElement('div');
      state.userTxEl.className = 'tx-user';
      state.userTxEl.textContent = `Вы: ${text}`;
      box.appendChild(state.userTxEl);
    } else {
      state.userTxEl.textContent += text;
    }
    state.guideTxEl = null;
  } else {
    if (!append || !state.guideTxEl) {
      state.guideTxEl = document.createElement('div');
      state.guideTxEl.className = 'tx-guide';
      state.guideTxEl.textContent = `Гид: ${text}`;
      box.appendChild(state.guideTxEl);
    } else {
      state.guideTxEl.textContent += text;
    }
    state.userTxEl = null;
  }
  box.scrollTop = box.scrollHeight;
}

function sendLiveFrame(force = false) {
  if (!state.ws || state.ws.readyState !== WebSocket.OPEN) return;
  // Cost optimization: pause video frames while guide is actively speaking
  if (!force && state.liveSpeaking) return;
  if (!force && !hasSignificantSceneChange()) return;
  const dataUrl = state.customImageDataUrl || captureCurrentFrameJpeg(640, 0.62);
  const base64 = dataUrl.split(',')[1];
  if (base64) {
    state.ws.send(JSON.stringify({ type: 'video', data: base64, mimeType: 'image/jpeg' }));
  }
}

function updateLiveButtons(enabled) {
  $('liveLookBtn').disabled = !enabled;
  $('liveInterruptBtn').disabled = !enabled;
  $('liveMuteBtn').disabled = !enabled;
  $('liveTextSend').disabled = !enabled;
  $('liveToggleBtn').classList.toggle('running', enabled);
  $('liveToggleText').textContent = enabled ? t('stopLive') : t('startLive');
}

async function startLiveSession() {
  ensureAudioContext(); // MUST run synchronously on user tap for iOS Safari
  stopPlayback();
  setStatus(t('connecting'), 'busy');
  $('liveTranscript').innerHTML = '';
  appendTranscript('sys', state.lang === 'en' ? 'Connecting to Gemini 4 Live...' : 'Подключаюсь к Gemini 4 Live...');

  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${proto}//${location.host}/ws/live`);
  state.ws = ws;

  ws.onopen = async () => {
    state.liveRunning = true;
    updateLiveButtons(true);
    ws.send(JSON.stringify({
      type: 'start',
      lang: state.lang,
      lat: state.lat,
      lon: state.lon,
    }));
  };

  ws.onmessage = (evt) => {
    const msg = JSON.parse(evt.data);
    if (msg.type === 'ready') {
      setStatus(t('listening'), 'busy');
      if (!msg.rolledOver) {
        appendTranscript('sys', state.lang === 'en' ? 'Live guide ready. Point camera & speak!' : 'Live-гид готов. Говори или нажми «Посмотри сюда»!');
        sendLiveFrame(true);
      }
      clearInterval(state.liveFrameTimer);
      state.liveFrameTimer = setInterval(
        () => sendLiveFrame(false),
        msg.frameIntervalMs || 4500
      );
      startMicCapture().catch(() => {
        appendTranscript('sys', state.lang === 'en' ? 'Mic unavailable — text mode active.' : 'Микрофон недоступен — можно писать текстом.');
      });
    } else if (msg.type === 'audio' && msg.data) {
      schedulePcm24k(msg.data);
    } else if (msg.type === 'input_transcript' && msg.text) {
      appendTranscript('user', msg.text, true);
    } else if (msg.type === 'output_transcript' && msg.text) {
      appendTranscript('guide', msg.text, true);
    } else if (msg.type === 'interrupted') {
      clearLiveAudioQueue();
    } else if (msg.type === 'session_rolled_over') {
      appendTranscript('sys', state.lang === 'en' ? 'Context refreshed (cost optimization).' : 'Контекст обновлён для экономии токенов.');
    } else if (msg.type === 'stats' || msg.type === 'turn_complete' || msg.type === 'stopped') {
      const s = msg.stats || msg;
      const secs = Math.floor(s.durationSec || 0);
      const mm = String(Math.floor(secs / 60)).padStart(2, '0');
      const ss = String(secs % 60).padStart(2, '0');
      $('liveTimer').textContent = `${mm}:${ss}`;
      $('liveFrames').textContent = `${s.framesSent || 0} ${state.lang === 'en' ? 'frames' : 'кадров'}`;
      $('liveCost').textContent = `${formatUsd(s.costUsd)}`;
    } else if (msg.type === 'error') {
      showAlert(msg.message);
      appendTranscript('sys', `⚠ ${msg.message}`);
    }
  };

  ws.onclose = () => {
    stopLiveSession(false);
  };
}

async function startMicCapture() {
  if (state.micStream || !navigator.mediaDevices?.getUserMedia) return;
  state.micStream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
  });
  const source = state.audioCtx.createMediaStreamSource(state.micStream);
  const processor = state.audioCtx.createScriptProcessor(4096, 1, 1);
  state.micProcessor = processor;
  processor.onaudioprocess = (e) => {
    if (!state.liveRunning || state.liveMuted || !state.ws || state.ws.readyState !== WebSocket.OPEN) return;
    const pcmB64 = downsampleTo16kPcmBase64(e.inputBuffer.getChannelData(0), state.audioCtx.sampleRate);
    state.ws.send(JSON.stringify({ type: 'audio', data: pcmB64, mimeType: 'audio/pcm;rate=16000' }));
  };
  source.connect(processor);
  processor.connect(state.audioCtx.destination);
}

function stopLiveSession(sendStop = true) {
  clearInterval(state.liveFrameTimer);
  state.liveFrameTimer = null;
  clearLiveAudioQueue();
  if (state.micProcessor) {
    try { state.micProcessor.disconnect(); } catch {}
    state.micProcessor = null;
  }
  if (state.micStream) {
    state.micStream.getTracks().forEach((tr) => tr.stop());
    state.micStream = null;
  }
  if (state.ws) {
    if (sendStop && state.ws.readyState === WebSocket.OPEN) {
      state.ws.send(JSON.stringify({ type: 'stop' }));
    }
    try { state.ws.close(); } catch {}
    state.ws = null;
  }
  state.liveRunning = false;
  state.liveMuted = false;
  $('liveMuteBtn').classList.remove('muted');
  updateLiveButtons(false);
  setStatus(t('ready'), 'idle');
}

/* ==================== ECONOMICS TAB ==================== */
async function loadAnalytics() {
  try {
    const [sumRes, logsRes] = await Promise.all([
      fetch('/api/analytics/summary'),
      fetch('/api/analytics/logs?limit=40'),
    ]);
    const sum = await sumRes.json();
    const { logs } = await logsRes.json();

    $('kpiTodayUsd').textContent = formatUsd(sum.todayUsd);
    $('kpiTodayRub').textContent = `${Number(sum.todayRub || 0).toFixed(2)} ₽`;
    $('kpiLiveMin').textContent = formatUsd(sum.avgLivePerMinUsd);
    $('kpiLiveCount').textContent = `${sum.liveSessions || 0} ${state.lang === 'en' ? 'sessions' : 'сессий'}`;
    $('kpiScanAvg').textContent = formatUsd(sum.avgScanUsd);
    $('kpiScanCount').textContent = `${sum.scanCount || 0} ${state.lang === 'en' ? 'scans' : 'сканов'}`;
    $('kpiCachePct').textContent = `${sum.cacheHitPct || 0}%`;
    $('kpiDbDriver').textContent = sum.driver === 'postgres' ? 'PostgreSQL' : 'SQLite';

    $('logsCount').textContent = String((logs || []).length);
    const list = $('logsList');
    if (!logs || logs.length === 0) {
      list.innerHTML = `<div class="log-sub">${t('noLogs')}</div>`;
      return;
    }
    list.innerHTML = logs
      .map((l) => {
        const modeTag = l.cacheHit ? 'CACHE' : l.mode.toUpperCase();
        const toksIn = l.inputTextTokens + l.inputImageTokens + l.inputAudioTokens;
        const toksOut = l.outputTextTokens + l.outputAudioTokens;
        const time = String(l.createdAt || '').slice(11, 19);
        return `
          <div class="log-item">
            <div class="log-top">
              <span>[${modeTag}] ${l.locationName || l.model}</span>
              <span>${formatUsd(l.costUsd)} · ${Number(l.costRub || 0).toFixed(3)} ₽</span>
            </div>
            <div class="log-sub">
              <span>${time}</span>
              <span>${l.model}</span>
              <span>tok ${toksIn}→${toksOut}</span>
              ${l.latencyMs ? `<span>${l.latencyMs}ms</span>` : ''}
              ${l.durationSec ? `<span>${l.durationSec}s</span>` : ''}
            </div>
          </div>`;
      })
      .join('');
  } catch (err) {
    console.error('Analytics load error:', err);
  }
}

async function recalculateEconomics() {
  const durationMin = Number($('slDuration').value);
  const frameIntervalSec = Number($('slFrame').value);
  const scansPerHour = Number($('slScans').value);
  const cacheHitPct = Number($('slCache').value);
  const utilizationPct = Number($('slUtil').value);
  const usdToRub = Number($('slFx').value);

  $('valDuration').textContent = durationMin;
  $('valFrame').textContent = frameIntervalSec;
  $('valScans').textContent = scansPerHour;
  $('valCache').textContent = cacheHitPct;
  $('valUtil').textContent = utilizationPct;
  $('valFx').textContent = usdToRub;

  const resp = await fetch('/api/analytics/calculate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      durationMin,
      frameIntervalSec,
      scansPerHour,
      cacheHitPct,
      utilizationPct,
      usdToRub,
      passPriceUsd: state.passPriceUsd,
      fairUseMin: state.fairUseMin,
      paymentFeePct: state.paymentFeePct,
      tariffs: {
        liveAudioInPerMin: Number($('tLiveAudioIn').value),
        liveAudioOutPerMin: Number($('tLiveAudioOut').value),
        liveVideoPerMin1Fps: Number($('tLiveVideo').value),
        scanVlmPerScanUsd: Number($('tScanVlm').value),
        geminiTtsPerMin: Number($('tGeminiTts').value),
        openaiTtsPerMin: Number($('tOpenAiTts').value),
      },
    }),
  });
  const data = await resp.json();
  const tbody = $('econTableBody');
  tbody.innerHTML = (data.rows || [])
    .map((r) => {
      const mClass = r.marginPct >= 80 ? 'margin-high' : r.marginPct >= 50 ? 'margin-mid' : 'margin-low';
      return `
        <tr>
          <td>${r.name}</td>
          <td>$${r.costPerHourUsd.toFixed(2)}</td>
          <td>$${r.costPerUserUsd.toFixed(2)}</td>
          <td>$${r.grossProfitUsd.toFixed(2)}</td>
          <td><span class="margin-badge ${mClass}">${r.marginPct.toFixed(1)}%</span></td>
        </tr>`;
    })
    .join('');
}

/* ==================== EVENT WIRING ==================== */
function wireEvents() {
  // Bottom nav tabs
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-tab');
      document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === target));
      if (target === 'tabEconomics') {
        loadAnalytics();
        recalculateEconomics();
      }
    });
  });

  // Mode switch (Scan / Live)
  document.querySelectorAll('.mode-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.getAttribute('data-mode');
      if (mode === state.mode) return;
      state.mode = mode;
      document.querySelectorAll('.mode-pill').forEach((b) => b.classList.toggle('active', b === btn));
      const isLive = mode === 'live';
      $('scanControls').hidden = isLive;
      $('liveControls').hidden = !isLive;
      $('liveOverlay').hidden = !isLive;
      if (isLive) {
        $('storyCard').hidden = true;
        stopPlayback();
        clearInterval(state.autoTimer);
        $('autoScanToggle').checked = false;
      } else {
        stopLiveSession();
      }
    });
  });

  // Language switch RU/EN
  $('langToggle').addEventListener('click', () => {
    state.lang = state.lang === 'ru' ? 'en' : 'ru';
    applyI18n();
  });

  // Test Mode (Moscow) toggle
  $('testModeToggle').addEventListener('click', () => {
    state.testMode = !state.testMode;
    $('testModeToggle').classList.toggle('active', state.testMode);
    if (state.testMode) stopRealCamera();
    else startRealCamera();
  });

  // Custom photo + coordinates
  $('customPhotoBtn').addEventListener('click', () => $('photoFileInput').click());
  $('photoFileInput').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      state.customImageDataUrl = reader.result;
      $('presetPreview').src = reader.result;
      renderPresets();
    };
    reader.readAsDataURL(file);
  });

  $('toggleMapBtn').addEventListener('click', () => {
    $('coordsDrawer').hidden = !$('coordsDrawer').hidden;
  });

  $('applyCoordsBtn').addEventListener('click', () => {
    const lat = Number($('customLat').value);
    const lon = Number($('customLon').value);
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      state.lat = lat;
      state.lon = lon;
      updateGpsBadge();
      if (state.ws?.readyState === WebSocket.OPEN) {
        state.ws.send(JSON.stringify({ type: 'gps_update', lat, lon }));
      }
    }
  });

  $('miniMap').addEventListener('click', (e) => {
    const rect = $('miniMap').getBoundingClientRect();
    const rx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ry = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    state.lon = MOSCOW_BOUNDS.minLon + rx * (MOSCOW_BOUNDS.maxLon - MOSCOW_BOUNDS.minLon);
    state.lat = MOSCOW_BOUNDS.minLat + (1 - ry) * (MOSCOW_BOUNDS.maxLat - MOSCOW_BOUNDS.minLat);
    updateGpsBadge();
  });

  $('previewRagBtn').addEventListener('click', async () => {
    const box = $('ragPreviewBox');
    if (!box.hidden) { box.hidden = true; return; }
    box.hidden = false;
    box.textContent = '...';
    const resp = await fetch(`/api/rag/preview?lat=${state.lat}&lon=${state.lon}&lang=${state.lang}`);
    const data = await resp.json();
    if (!data.landmarks?.length) {
      box.textContent = state.lang === 'en' ? 'No nearby landmarks found' : 'Рядом ничего не найдено';
      return;
    }
    box.innerHTML = data.landmarks
      .map((l) => `<div><b>[${l.source}]</b> ${l.name} (${l.distanceM}м)</div>`)
      .join('');
  });

  // Scan controls
  document.querySelectorAll('.style-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.style = btn.getAttribute('data-style');
      document.querySelectorAll('.style-pill').forEach((b) => b.classList.toggle('active', b === btn));
    });
  });

  $('autoIntervalSlider').addEventListener('input', (e) => {
    $('autoIntervalVal').textContent = e.target.value;
    if ($('autoScanToggle').checked) {
      clearInterval(state.autoTimer);
      state.autoTimer = setInterval(() => performScan(), Number(e.target.value) * 1000);
    }
  });

  $('autoScanToggle').addEventListener('change', (e) => {
    clearInterval(state.autoTimer);
    if (e.target.checked) {
      const sec = Number($('autoIntervalSlider').value);
      state.autoTimer = setInterval(() => performScan(), sec * 1000);
    }
  });

  $('scanBtn').addEventListener('click', () => performScan());

  $('playAudioBtn').addEventListener('click', () => {
    if (state.currentAudio || (window.speechSynthesis && window.speechSynthesis.speaking)) {
      stopPlayback();
    } else if (state.lastScan) {
      playStoryAudio(state.lastScan.audioBase64, state.lastScan.audioMimeType, state.lastScan.story);
    }
  });

  $('followupForm').addEventListener('submit', (e) => {
    e.preventDefault();
    askFollowUp($('followupInput').value);
  });

  $('voiceAskBtn').addEventListener('click', () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { showAlert('SpeechRecognition unavailable in this browser'); return; }
    const rec = new SR();
    rec.lang = state.lang === 'en' ? 'en-US' : 'ru-RU';
    rec.onresult = (ev) => {
      const text = ev.results?.[0]?.[0]?.transcript || '';
      if (text) askFollowUp(text);
    };
    rec.start();
  });

  // Live controls
  $('liveToggleBtn').addEventListener('click', () => {
    if (state.liveRunning) stopLiveSession(true);
    else startLiveSession();
  });

  $('liveLookBtn').addEventListener('click', () => sendLiveFrame(true));
  $('liveInterruptBtn').addEventListener('click', () => {
    clearLiveAudioQueue();
    if (state.ws?.readyState === WebSocket.OPEN) {
      state.ws.send(JSON.stringify({ type: 'interrupt' }));
    }
  });

  $('liveMuteBtn').addEventListener('click', () => {
    state.liveMuted = !state.liveMuted;
    $('liveMuteBtn').classList.toggle('muted', state.liveMuted);
  });

  $('liveTextForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('liveTextInput').value.trim();
    if (!text || !state.ws || state.ws.readyState !== WebSocket.OPEN) return;
    appendTranscript('user', text, false);
    state.ws.send(JSON.stringify({ type: 'text', text }));
    $('liveTextInput').value = '';
  });

  // Economics controls
  $('refreshEconBtn').addEventListener('click', loadAnalytics);
  document.querySelectorAll('.tier-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.passPriceUsd = Number(btn.getAttribute('data-price'));
      state.fairUseMin = Number(btn.getAttribute('data-fair'));
      document.querySelectorAll('.tier-btn').forEach((b) => b.classList.toggle('active', b === btn));
      recalculateEconomics();
    });
  });
  document.querySelectorAll('.fee-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.paymentFeePct = Number(btn.getAttribute('data-fee'));
      document.querySelectorAll('.fee-btn').forEach((b) => b.classList.toggle('active', b === btn));
      recalculateEconomics();
    });
  });
  document.querySelectorAll('#tabEconomics input').forEach((inp) => {
    inp.addEventListener('input', recalculateEconomics);
  });
}

// Bootstrap
wireEvents();
await initConfig();
applyI18n();
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}
