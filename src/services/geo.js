const EARTH_RADIUS_M = 6371000;

function toRad(deg) {
  return (deg * Math.PI) / 180;
}

/**
 * Great-circle distance between two GPS points in meters.
 */
export function haversineMeters(lat1, lon1, lat2, lon2) {
  const nLat1 = Number(lat1);
  const nLon1 = Number(lon1);
  const nLat2 = Number(lat2);
  const nLon2 = Number(lon2);
  if (
    !Number.isFinite(nLat1) ||
    !Number.isFinite(nLon1) ||
    !Number.isFinite(nLat2) ||
    !Number.isFinite(nLon2)
  ) {
    return Infinity;
  }

  const dLat = toRad(nLat2 - nLat1);
  const dLon = toRad(nLon2 - nLon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(nLat1)) *
      Math.cos(toRad(nLat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_M * c;
}

/**
 * Rounds coordinates into a ~50m grid bucket for RAG caching.
 * At Moscow latitude (~55.75°), 0.0005° lat ≈ 55m, 0.0008° lon ≈ 50m.
 */
export function gridCacheKey(lat, lon, lang = 'ru', stepDeg = 0.0005) {
  const latBucket = Math.round(Number(lat) / stepDeg) * stepDeg;
  const lonBucket = Math.round(Number(lon) / (stepDeg * 1.5)) * (stepDeg * 1.5);
  return `${lang}:${latBucket.toFixed(4)}:${lonBucket.toFixed(4)}`;
}

export function isValidCoords(lat, lon) {
  const nLat = Number(lat);
  const nLon = Number(lon);
  return (
    Number.isFinite(nLat) &&
    Number.isFinite(nLon) &&
    nLat >= -90 &&
    nLat <= 90 &&
    nLon >= -180 &&
    nLon <= 180
  );
}
