const GEOCODE_URL = 'https://geocoding-api.open-meteo.com/v1/search'
// Open-Meteo has no reverse geocoding (its /v1/reverse returns 404). Nominatim (OpenStreetMap)
// does, and it also returns the ISO 3166-2 code of the oblast, which is what we need to pick
// the right official warnings. Its usage policy allows up to 1 request/second, which a
// user-triggered "my location" lookup never approaches.
const REVERSE_URL = 'https://nominatim.openstreetmap.org/reverse'
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast'
const ENSEMBLE_URL = 'https://ensemble-api.open-meteo.com/v1/ensemble'
const RAINVIEWER_URL = 'https://api.rainviewer.com/public/weather-maps.json'
// Same-origin: meteoalarm.php (PHP in production, a dev-server middleware in `npm run dev`,
// see vite.config.js) proxies MeteoAlarm's feed, which has no CORS headers of its own.
const OFFICIAL_WARNINGS_URL = 'meteoalarm.php'

// The app shows 3 days, but one extra day is requested: Open-Meteo reports precipitation for
// the hour *ending* at each timestamp, so the last displayed hour (23:00–24:00 on day 3)
// needs the 00:00 value of day 4.
const FORECAST_DAYS = 4

export async function searchCity(query) {
  const url = `${GEOCODE_URL}?name=${encodeURIComponent(query)}&count=6&language=bg&format=json`
  const res = await fetch(url)
  if (!res.ok) throw new Error('Грешка при търсене на населено място')
  const data = await res.json()
  return data.results ?? []
}

function formatAdminArea(state, countryCode) {
  if (!state) return null
  if (countryCode !== 'BG' || /област/i.test(state)) return state
  return /ска$/i.test(state) ? `${state} област` : `област ${state}`
}

// Returns { name, admin1, country, countryCode, iso } or null if the lookup failed.
export async function reverseGeocode(lat, lon) {
  try {
    const url = `${REVERSE_URL}?format=jsonv2&lat=${lat}&lon=${lon}&zoom=14&addressdetails=1&accept-language=bg`
    const res = await fetch(url)
    if (!res.ok) return null
    const data = await res.json()
    const a = data.address
    if (!a) return null
    const countryCode = a.country_code ? a.country_code.toUpperCase() : null
    return {
      name: a.city ?? a.town ?? a.village ?? a.hamlet ?? a.suburb ?? a.municipality ?? data.name ?? null,
      admin1: formatAdminArea(a.state, countryCode),
      country: a.country ?? null,
      countryCode,
      iso: a['ISO3166-2-lvl4'] ?? a['ISO3166-2-lvl6'] ?? null,
    }
  } catch {
    return null
  }
}

const HOURLY_VARS = [
  'temperature_2m',
  'precipitation_probability',
  'precipitation',
  'snowfall',
  'weather_code',
  'wind_speed_10m',
  'wind_direction_10m',
  'wind_gusts_10m',
  'cape',
  'is_day',
].join(',')

const DAILY_VARS = ['weather_code', 'temperature_2m_max', 'temperature_2m_min', 'sunrise', 'sunset'].join(',')

const CURRENT_VARS = [
  'temperature_2m',
  'apparent_temperature',
  'relative_humidity_2m',
  'precipitation',
  'snowfall',
  'weather_code',
  'wind_speed_10m',
  'wind_direction_10m',
  'wind_gusts_10m',
  'visibility',
  'is_day',
].join(',')

export async function fetchForecast(lat, lon) {
  const url =
    `${FORECAST_URL}?latitude=${lat}&longitude=${lon}` +
    `&hourly=${HOURLY_VARS}&daily=${DAILY_VARS}&current=${CURRENT_VARS}` +
    `&timezone=auto&timeformat=unixtime&forecast_days=${FORECAST_DAYS}&wind_speed_unit=kmh`
  const res = await fetch(url)
  if (!res.ok) throw new Error('Грешка при зареждане на прогнозата')
  return res.json()
}

// Hourly precipitation from every member of the ICON ensemble (40 slightly perturbed model
// runs). The spread between members is the forecast's own uncertainty, which lets the app
// show a likely range instead of a single, falsely precise number.
export async function fetchPrecipEnsemble(lat, lon) {
  const url =
    `${ENSEMBLE_URL}?latitude=${lat}&longitude=${lon}&hourly=precipitation&models=icon_seamless` +
    `&timezone=auto&timeformat=unixtime&forecast_days=${FORECAST_DAYS}`
  const res = await fetch(url)
  if (!res.ok) throw new Error('Грешка при зареждане на ансамбловата прогноза')
  const data = await res.json()
  const hourly = data.hourly ?? {}
  const members = Object.keys(hourly)
    .filter((k) => k === 'precipitation' || k.startsWith('precipitation_member'))
    .map((k) => hourly[k])
  return { time: hourly.time ?? [], members }
}

export async function fetchRadarFrames() {
  const res = await fetch(RAINVIEWER_URL)
  if (!res.ok) throw new Error('Грешка при зареждане на радарните данни')
  const data = await res.json()
  const past = data.radar?.past ?? []
  // RainViewer stopped publishing nowcast frames (the list is always empty now); kept so
  // the "Прогноза" frames come back automatically if they ever return.
  const nowcast = data.radar?.nowcast ?? []
  return { host: data.host, frames: [...past, ...nowcast], nowcastStartIndex: past.length }
}

// Wind at 700hPa (~3km altitude) is the usual "steering" level for rain areas and
// thunderstorm cells, so it shows where the precipitation on the radar is heading better
// than gusty, terrain-driven 10m surface wind (or 850hPa, which follows only low cloud).
export async function fetchWindGrid(points) {
  const lats = points.map((p) => p.lat.toFixed(3)).join(',')
  const lons = points.map((p) => p.lon.toFixed(3)).join(',')
  const url = `${FORECAST_URL}?latitude=${lats}&longitude=${lons}&current=wind_speed_700hPa,wind_direction_700hPa&wind_speed_unit=kmh`
  const res = await fetch(url)
  if (!res.ok) throw new Error('Грешка при зареждане на посоките на вятъра')
  const data = await res.json()
  const list = Array.isArray(data) ? data : [data]
  return list.map((entry, i) => ({
    lat: points[i].lat,
    lon: points[i].lon,
    speed: entry.current?.wind_speed_700hPa,
    dir: entry.current?.wind_direction_700hPa,
  }))
}

// Returns { warnings, updated, stale }. All distinct warnings are kept — a region can have
// several hazards at once (e.g. wind and thunderstorms), and dropping all but one hides
// real information. Only exact republications of the same bulletin are merged.
export async function fetchOfficialWarnings() {
  const res = await fetch(OFFICIAL_WARNINGS_URL)
  if (!res.ok) throw new Error('Грешка при зареждане на официалните предупреждения')
  const data = await res.json()
  if (data.error) throw new Error(data.error)
  return {
    warnings: dedupeAndSortWarnings(data.warnings ?? []),
    updated: data.updated ?? null,
    stale: Boolean(data.stale),
  }
}

const SEVERITY_RANK = { red: 3, orange: 2, yellow: 1 }

function dedupeAndSortWarnings(warnings) {
  const seen = new Map()
  for (const w of warnings) {
    const key = [w.nuts3 || w.region, w.color, w.event, w.onset, w.expires].join('|')
    if (!seen.has(key)) seen.set(key, w)
  }
  return [...seen.values()].sort((a, b) => {
    const bySeverity = (SEVERITY_RANK[b.color] ?? 0) - (SEVERITY_RANK[a.color] ?? 0)
    if (bySeverity !== 0) return bySeverity
    return new Date(a.onset) - new Date(b.onset)
  })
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
