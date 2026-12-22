import { gridCacheKey, haversineMeters, isValidCoords } from './geo.js';

const USER_AGENT = 'AITourGuideMVP/1.0 (https://github.com/DimaHello/ai-tour-guide)';

async function fetchWithTimeout(url, options = {}, timeoutMs = 2500, fetchImpl = fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, {
      ...options,
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        ...(options.headers || {}),
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

export function parseWikipediaGeoSearch(geoData, extractData = null) {
  const hits = geoData?.query?.geosearch || [];
  const extractByPageId = new Map();
  if (extractData?.query?.pages) {
    for (const page of Object.values(extractData.query.pages)) {
      if (page?.pageid && page?.extract) {
        extractByPageId.set(page.pageid, String(page.extract).replace(/\s+/g, ' ').trim());
      }
    }
  }

  return hits.map((h) => ({
    name: h.title,
    source: 'Wikipedia',
    distanceM: Math.round(Number(h.dist || 0)),
    lat: Number(h.lat),
    lon: Number(h.lon),
    summary: extractByPageId.get(h.pageid) || '',
    pageId: h.pageid,
  }));
}

export function parseOverpassElements(overpassData, originLat, originLon) {
  const elements = overpassData?.elements || [];
  const results = [];

  for (const el of elements) {
    const tags = el.tags || {};
    const name = tags['name:ru'] || tags.name || tags['name:en'];
    if (!name) continue;
    const lat = Number(el.lat ?? el.center?.lat);
    const lon = Number(el.lon ?? el.center?.lon);
    if (!isValidCoords(lat, lon)) continue;

    const category = tags.tourism || tags.historic || tags.amenity || tags.building || 'place';
    const parts = [];
    if (tags.historic) parts.push(`historic: ${tags.historic}`);
    if (tags.tourism) parts.push(`tourism: ${tags.tourism}`);
    if (tags.amenity) parts.push(`amenity: ${tags.amenity}`);
    if (tags.start_date) parts.push(`built: ${tags.start_date}`);
    if (tags.architect) parts.push(`architect: ${tags.architect}`);
    if (tags.description) parts.push(tags.description);

    results.push({
      name: String(name).trim(),
      source: 'OSM',
      category,
      distanceM: Math.round(haversineMeters(originLat, originLon, lat, lon)),
      lat,
      lon,
      summary: parts.join(', '),
    });
  }

  return results.sort((a, b) => a.distanceM - b.distanceM);
}

/**
 * Fetches free grounding facts from Wikipedia GeoSearch API + OpenStreetMap Overpass API.
 * Never throws on upstream timeout or rate limit; returns merged deduplicated landmarks.
 */
export async function fetchNearbyFacts({
  lat,
  lon,
  lang = 'ru',
  db = null,
  ragCacheTtlMs = 24 * 60 * 60 * 1000,
  fetchImpl = fetch,
  timeoutMs = 2800,
} = {}) {
  if (!isValidCoords(lat, lon)) {
    return { landmarks: [], sourcesUsed: [], cacheHit: false };
  }

  const normalizedLang = lang === 'en' ? 'en' : 'ru';
  const cacheKey = gridCacheKey(lat, lon, normalizedLang);

  if (db) {
    try {
      const cached = await db.getRagCache(cacheKey, ragCacheTtlMs);
      if (cached) {
        return { ...cached, cacheHit: true };
      }
    } catch {
      // ignore cache read failures
    }
  }

  const wikiTask = (async () => {
    const geoParams = new URLSearchParams({
      action: 'query',
      list: 'geosearch',
      gscoord: `${lat}|${lon}`,
      gsradius: '350',
      gslimit: '5',
      format: 'json',
    });
    const geoResp = await fetchWithTimeout(
      `https://${normalizedLang}.wikipedia.org/w/api.php?${geoParams}`,
      {},
      timeoutMs,
      fetchImpl
    );
    if (!geoResp.ok) return [];
    const geoJson = await geoResp.json();
    const topIds = (geoJson?.query?.geosearch || []).slice(0, 3).map((x) => x.pageid);

    let extractJson = null;
    if (topIds.length > 0) {
      const exParams = new URLSearchParams({
        action: 'query',
        pageids: topIds.join('|'),
        prop: 'extracts',
        exintro: '1',
        explaintext: '1',
        exchars: '420',
        format: 'json',
      });
      const exResp = await fetchWithTimeout(
        `https://${normalizedLang}.wikipedia.org/w/api.php?${exParams}`,
        {},
        timeoutMs,
        fetchImpl
      );
      if (exResp.ok) extractJson = await exResp.json();
    }
    return parseWikipediaGeoSearch(geoJson, extractJson);
  })();

  const osmTask = (async () => {
    const query = `[out:json][timeout:2];(node["tourism"]["name"](around:120,${lat},${lon});node["historic"]["name"](around:120,${lat},${lon});way["tourism"]["name"](around:120,${lat},${lon});way["historic"]["name"](around:120,${lat},${lon});way["amenity"~"theatre|museum|arts_centre"]["name"](around:120,${lat},${lon}););out center 8;`;
    const resp = await fetchWithTimeout(
      'https://overpass-api.de/api/interpreter',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ data: query }).toString(),
      },
      timeoutMs,
      fetchImpl
    );
    if (!resp.ok) return [];
    const json = await resp.json();
    return parseOverpassElements(json, lat, lon);
  })();

  const [wikiSettled, osmSettled] = await Promise.allSettled([wikiTask, osmTask]);
  const wikiItems = wikiSettled.status === 'fulfilled' ? wikiSettled.value : [];
  const osmItems = osmSettled.status === 'fulfilled' ? osmSettled.value : [];

  const seen = new Set();
  const merged = [];
  for (const item of [...wikiItems, ...osmItems]) {
    const key = item.name.toLowerCase().trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
    if (merged.length >= 6) break;
  }

  const sourcesUsed = [];
  if (wikiItems.length > 0) sourcesUsed.push('Wikipedia');
  if (osmItems.length > 0) sourcesUsed.push('OSM');

  const payload = { landmarks: merged, sourcesUsed };
  if (db && merged.length > 0) {
    try {
      await db.setRagCache(cacheKey, payload);
    } catch {
      // ignore cache write failures
    }
  }

  return { ...payload, cacheHit: false };
}

export function formatRagContextForPrompt(landmarks = [], lang = 'ru') {
  if (!landmarks || landmarks.length === 0) {
    return lang === 'ru'
      ? 'Ближайшие факты Wikipedia/OSM не найдены. Опирайся на визуальное распознавание фото.'
      : 'No nearby Wikipedia/OSM facts found. Rely on visual recognition of the photo.';
  }
  const lines = landmarks.slice(0, 5).map((l, idx) => {
    const dist = Number.isFinite(l.distanceM) ? ` (~${l.distanceM} м)` : '';
    const sum = l.summary ? ` — ${l.summary}` : '';
    return `${idx + 1}. [${l.source}] ${l.name}${dist}${sum}`;
  });
  return lines.join('\n');
}
