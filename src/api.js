const GEOCODE_URL = 'https://geocoding-api.open-meteo.com/v1/search'
const REVERSE_URL = 'https://geocoding-api.open-meteo.com/v1/reverse'
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast'
const RAINVIEWER_URL = 'https://api.rainviewer.com/public/weather-maps.json'
// Same-origin: meteoalarm.php (PHP in production, a dev-server middleware in `npm run dev`,
// see vite.config.js) proxies MeteoAlarm's feed, which has no CORS headers of its own.
const OFFICIAL_WARNINGS_URL = 'meteoalarm.php'

export async function searchCity(query) {
  const url = `${GEOCODE_URL}?name=${encodeURIComponent(query)}&count=6&language=bg&format=json`
  const res = await fetch(url)
  if (!res.ok) throw new Error('Грешка при търсене на населено място')
  const data = await res.json()
  return data.results ?? []
}

export async function reverseGeocode(lat, lon) {
  try {
    const url = `${REVERSE_URL}?latitude=${lat}&longitude=${lon}&language=bg&format=json`
    const res = await fetch(url)
    if (!res.ok) return null
    const data = await res.json()
    return data.results?.[0] ?? null
  } catch {
    return null
  }
}

const HOURLY_VARS = [
  'temperature_2m',
  'precipitation_probability',
  'precipitation',
  'weathercode',
  'windspeed_10m',
  'winddirection_10m',
  'windgusts_10m',
  'cape',
].join(',')

const DAILY_VARS = [
  'weathercode',
  'temperature_2m_max',
  'temperature_2m_min',
  'precipitation_sum',
  'precipitation_probability_max',
  'windspeed_10m_max',
  'windgusts_10m_max',
  'winddirection_10m_dominant',
  'sunrise',
  'sunset',
].join(',')

const CURRENT_VARS = [
  'temperature_2m',
  'precipitation',
  'weathercode',
  'windspeed_10m',
  'winddirection_10m',
  'is_day',
].join(',')

export async function fetchForecast(lat, lon) {
  const url = `${FORECAST_URL}?latitude=${lat}&longitude=${lon}` +
    `&hourly=${HOURLY_VARS}&daily=${DAILY_VARS}&current=${CURRENT_VARS}` +
    `&timezone=auto&forecast_days=3&windspeed_unit=kmh`
  const res = await fetch(url)
  if (!res.ok) throw new Error('Грешка при зареждане на прогнозата')
  return res.json()
}

export async function fetchRadarFrames() {
  const res = await fetch(RAINVIEWER_URL)
  if (!res.ok) throw new Error('Грешка при зареждане на радарните данни')
  const data = await res.json()
  const past = data.radar?.past ?? []
  const nowcast = data.radar?.nowcast ?? []
  return { host: data.host, frames: [...past, ...nowcast], nowcastStartIndex: past.length }
}

// Wind at ~850hPa (~1.5km altitude) steers cloud/precipitation movement and is far
// smoother across nearby points than gusty, terrain-driven 10m surface wind — using it
// instead of windspeed_10m/winddirection_10m avoids a chaotic-looking arrow field.
export async function fetchWindGrid(points) {
  const lats = points.map((p) => p.lat.toFixed(3)).join(',')
  const lons = points.map((p) => p.lon.toFixed(3)).join(',')
  const url = `${FORECAST_URL}?latitude=${lats}&longitude=${lons}&hourly=windspeed_850hPa,winddirection_850hPa&windspeed_unit=kmh&forecast_days=1`
  const res = await fetch(url)
  if (!res.ok) throw new Error('Грешка при зареждане на посоките на вятъра')
  const data = await res.json()
  const list = Array.isArray(data) ? data : [data]
  const hourIndex = new Date().getUTCHours()
  return list.map((entry, i) => ({
    lat: points[i].lat,
    lon: points[i].lon,
    speed: entry.hourly?.windspeed_850hPa?.[hourIndex],
    dir: entry.hourly?.winddirection_850hPa?.[hourIndex],
  }))
}

export async function fetchOfficialWarnings() {
  const res = await fetch(OFFICIAL_WARNINGS_URL)
  if (!res.ok) throw new Error('Грешка при зареждане на официалните предупреждения')
  const data = await res.json()
  if (data.error) throw new Error(data.error)
  return pickOneWarningPerRegion(data.warnings ?? [])
}

const SEVERITY_RANK = { red: 3, orange: 2, yellow: 1 }

// The feed often carries several bulletins per region at once — the same one
// republished under a different id, consecutive ones for adjacent time windows
// (e.g. "heavy rainfall" 19:00-21:00 followed by "thunderstorm" 21:00-tomorrow),
// or a stale one from days ago it never dropped. Showing all of them reads as
// noisy duplication, so keep only the single most relevant one per region:
// prefer non-expired bulletins, then highest severity, then soonest to apply.
function pickOneWarningPerRegion(warnings) {
  const now = Date.now()
  const byRegion = new Map()
  for (const w of warnings) {
    if (!byRegion.has(w.region)) byRegion.set(w.region, [])
    byRegion.get(w.region).push(w)
  }
  const result = []
  for (const group of byRegion.values()) {
    const nonExpired = group.filter((w) => !w.expires || new Date(w.expires) >= now)
    const pool = nonExpired.length ? nonExpired : group
    result.push(pool.reduce((best, w) => (isMoreRelevant(w, best, now) ? w : best)))
  }
  return result
}

function isMoreRelevant(a, b, now) {
  const rankDiff = (SEVERITY_RANK[a.color] ?? 0) - (SEVERITY_RANK[b.color] ?? 0)
  if (rankDiff !== 0) return rankDiff > 0
  const aActive = new Date(a.onset) <= now && now <= new Date(a.expires)
  const bActive = new Date(b.onset) <= now && now <= new Date(b.expires)
  if (aActive !== bActive) return aActive
  return new Date(a.onset) < new Date(b.onset)
}

export function getBrowserLocation() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Геолокацията не се поддържа от браузъра'))
      return
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
      (err) => reject(err),
      { timeout: 8000 }
    )
  })
}
