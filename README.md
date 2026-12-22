# AI Tour Guide PWA — Карманный ИИ-экскурсовод (MVP)

Mobile-first PWA для прогулок по Москве (iOS Safari / Android Chrome) с двумя архитектурами, бесплатным GPS-RAG (Wikipedia + OpenStreetMap), гео-кэшем и встроенным калькулятором юнит-экономики.

## Возможности
- **Режим A — Live (`gemini-4-live`)**: серверный WebSocket-прокси (`/ws/live`), живой голосовой диалог с перебиванием (barge-in), умная отправка кадров (1 кадр / 4.5 с, пауза видео во время речи гида), `contextWindowCompression` + мягкий rollover каждые 6 мин с саммари и авто-подмешиванием ближайших объектов из Wikipedia/OSM по GPS.
- **Режим B — Scan (`gemini-3.5-flash-lite` + `gemini-3.8-flash-lite-tts`)**: ручной скан или авто-гид (6–10 с) → проверка гео-кэша в радиусе 75 м (`$0.00` при попадании) → бесплатные факты Wikipedia GeoSearch + OSM Overpass → рассказ с интригой или в стиле историка → озвучка Gemini TTS с автоматическим fallback на браузерный `speechSynthesis` → уточняющие вопросы без повторной отправки фото.
- **Тестовый режим Москвы**: 5 готовых пресетов с реальными фото и координатами (Кремль / Красная площадь, Храм Василия Блаженного, ВДНХ, Старый Арбат, Большой театр) + загрузка своего фото и ввод координат.
- **Вкладка «Экономика»**: живой лог токенов и стоимости из БД (`PostgreSQL` через `DATABASE_URL` или локальный `SQLite`) + интерактивный калькулятор сравнения 5 архитектур и маржи Trip Pass (`$6.99 / $14.99 / $39.99`).
- **Безопасность**: `GEMINI_API_KEY` хранится только на бэкенде; встроенный sliding-window rate limiter и retry/backoff при `429 / 503`.

## Деплой на Railway за 3 шага
1. Открой [railway.app](https://railway.app) → **New Project → Deploy from GitHub repo** и выбери этот репозиторий.
2. В разделе **Variables** добавь переменную `GEMINI_API_KEY` (свой актуальный ключ Gemini API). Опционально подключи **PostgreSQL** (`+ New → Database → PostgreSQL`) — `DATABASE_URL` подхватится автоматически (без него работает локальный SQLite).
3. В **Settings → Networking** нажми **Generate Domain**, открой полученную `https://` ссылку с телефона в Москве и нажми «Поделиться → На экран "Домой"».

## Локальный запуск
```bash
cp .env.example .env   # впиши GEMINI_API_KEY
npm install
npm start
# http://localhost:3000
```

## Тесты
```bash
npm run check            # проверка синтаксиса
npm test                 # unit-тесты (цены, гео-дистанция, rate limiter, Wikipedia/OSM парсер)
npm run test:integration # реальные интеграционные тесты Gemini API + Live WS (нужен GEMINI_API_KEY)
```

## Архитектура файлов
- `src/server.js` — Express + WebSocket сервер, `/health`, REST API
- `src/db/database.js` — единый адаптер `PostgreSQL` / `node:sqlite`
- `src/services/geoRag.js` — бесплатный RAG (Wikipedia GeoSearch + OSM Overpass)
- `src/services/geminiScan.js` — Scan + TTS + Follow-up + Geo-cache
- `src/services/geminiLiveProxy.js` — WebSocket-прокси к Gemini 4 Live
- `src/services/pricing.js` — тарифы декабря 2026 и калькулятор маржи
- `src/services/rateLimiter.js` — защита от Free Tier лимитов (RPM + exponential backoff)
- `public/` — mobile-first PWA (`RU / EN`)
