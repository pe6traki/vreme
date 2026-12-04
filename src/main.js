import './style.css'
import {
  searchCity,
  reverseGeocode,
  fetchForecast,
  fetchPrecipEnsemble,
  getBrowserLocation,
  fetchOfficialWarnings,
} from './api.js'
import { weatherInfo, degToCompass } from './weatherCodes.js'
import {
  oblastByName,
  oblastByNuts3,
  oblastByIso,
  oblastByGeonamesId,
  oblastByBulgarianName,
  nearestOblast,
  warningOblastsFor,
} from './regions.js'
import { stormLevel, peakStormHour, STORM_LEVEL_LABEL, THUNDER_CODES } from './storm.js'
import { createTimeFormat, daysBetween } from './time.js'
import { WeatherMap } from './map.js'

const STORAGE_KEY = 'vreme.location'
const DISPLAY_DAYS = 3
const HOUR_SEC = 3600
const GENERIC_PLACE_NAME = 'Моето местоположение'
const DEFAULT_LOCATION = { lat: 42.6977, lon: 23.3219, name: 'София, България', countryCode: 'BG', oblast: 'Sofia-city' }

const el = {
  searchInput: document.getElementById('search-input'),
  searchResults: document.getElementById('search-results'),
  geoBtn: document.getElementById('geo-btn'),
  alertBanner: document.getElementById('alert-banner'),
  currentCard: document.getElementById('current-card'),
  dayTabs: document.getElementById('day-tabs'),
  hourlyTimeline: document.getElementById('hourly-timeline'),
  dailySummary: document.getElementById('daily-summary'),
  radarPlay: document.getElementById('radar-play'),
  radarTime: document.getElementById('radar-time'),
  windToggle: document.getElementById('wind-toggle'),
  refreshBtn: document.getElementById('refresh-btn'),
  officialWarnings: document.getElementById('official-warnings'),
}

const state = {
  location: null, // { lat, lon, name, countryCode, oblast } — oblast is MeteoAlarm's region name
  forecast: null,
  ensemble: null, // { time, members } — hourly precipitation of every ensemble member
  selectedDay: 0,
}

const AUTO_REFRESH_INTERVAL_MS = 10 * 60 * 1000 // 10 min
let warningsData = { warnings: [], updated: null, stale: false }
let warningsLoaded = false
let warningsExpanded = false
let lastFetchAt = 0
let refreshInFlight = false

// Every async flow that ends in showing data checks it's still the latest of its kind,
// so a slow, older response can never overwrite a newer one (e.g. the forecast of the
// previous place showing up under the name of the place the user just picked).
let forecastRequestId = 0
let searchRequestId = 0
let navigationId = 0 // bumped whenever the user picks a location

const map = new WeatherMap('map')
map.onFrameChange = ({ time, isForecast }) => {
  const d = new Date(time * 1000)
  const hhmm = d.toLocaleTimeString('bg-BG', { hour: '2-digit', minute: '2-digit' })
  el.radarTime.textContent = `${isForecast ? 'Прогноза' : 'Наблюдение'} · ${hhmm}`
}
map.onPlayStateChange = (playing) => {
  el.radarPlay.textContent = playing ? '⏸️ Пауза' : '▶️ Анимация'
}
map.loadRadar()
loadOfficialWarnings()

init()

async function init() {
  const saved = readSavedLocation()
  if (saved) {
    await setLocation(saved)
    return
  }
  // Show Sofia immediately so there's never a blank screen, then quietly try to
  // detect the real location in the background and swap to it if it's granted.
  const startNavigation = navigationId
  await setLocation(DEFAULT_LOCATION)
  try {
    const { lat, lon } = await getBrowserLocation()
    if (navigationId !== startNavigation) return // the user picked a place meanwhile — keep it
    const loc = await locationFromCoords(lat, lon)
    if (navigationId !== startNavigation) return
    await setLocation(loc)
  } catch {
    // Permission denied, unavailable, or timed out — stay on the Sofia default.
  }
}

function readSavedLocation() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const loc = raw ? JSON.parse(raw) : null
    return loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lon) ? loc : null
  } catch {
    return null
  }
}

function saveLocation(loc) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(loc))
  } catch {
    /* ignore */
  }
}

function formatPlaceName(place) {
  if (!place?.name) return null
  return [place.name, place.admin1, place.country].filter(Boolean).join(', ')
}

function locationFromSearchResult(r) {
  const countryCode = r.country_code ? r.country_code.toUpperCase() : null
  const oblast =
    countryCode === 'BG'
      ? (oblastByGeonamesId(r.admin1_id) ?? oblastByBulgarianName(r.admin1) ?? nearestOblast(r.latitude, r.longitude))
      : null
  return {
    lat: r.latitude,
    lon: r.longitude,
    name: formatPlaceName(r) ?? r.name,
    countryCode,
    oblast: oblast?.name ?? null,
  }
}

async function locationFromCoords(lat, lon) {
  const place = await reverseGeocode(lat, lon)
  if (!place) {
    // Lookup failed: we don't know the country, so fall back to the nearest oblast
    // (which is only returned for points inside Bulgaria).
    return { lat, lon, name: GENERIC_PLACE_NAME, countryCode: null, oblast: nearestOblast(lat, lon)?.name ?? null }
  }
  const oblast =
    place.countryCode === 'BG'
      ? (oblastByIso(place.iso) ?? oblastByBulgarianName(place.admin1) ?? nearestOblast(lat, lon))
      : null
  return {
    lat,
    lon,
    name: formatPlaceName(place) ?? GENERIC_PLACE_NAME,
    countryCode: place.countryCode,
    oblast: oblast?.name ?? null,
  }
}

async function setLocation(loc) {
  const location = {
    lat: loc.lat,
    lon: loc.lon,
    name: loc.name || GENERIC_PLACE_NAME,
    countryCode: loc.countryCode ?? null,
    oblast: loc.oblast !== undefined ? loc.oblast : (nearestOblast(loc.lat, loc.lon)?.name ?? null),
  }
  state.location = location
  state.forecast = null
  state.ensemble = null
  state.selectedDay = 0
  warningsExpanded = false
  saveLocation(location)
  map.setLocation(location.lat, location.lon, location.name)
  clearForecastSections()
  renderOfficialWarnings()
  // Locations saved by older versions of the app carry no country/oblast — look them up.
  if (loc.countryCode === undefined) upgradeSavedLocation(location)
  await refreshForecast()
}

async function upgradeSavedLocation(location) {
  const resolved = await locationFromCoords(location.lat, location.lon)
  if (state.location !== location || resolved.countryCode == null) return
  const upgraded = {
    ...location,
    countryCode: resolved.countryCode,
    oblast: resolved.oblast,
    name: location.name === GENERIC_PLACE_NAME ? resolved.name : location.name,
  }
  state.location = upgraded
  saveLocation(upgraded)
  renderOfficialWarnings()
  if (state.forecast) renderAll()
}

async function refreshForecast({ silent = false } = {}) {
  const location = state.location
  if (!location) return
  const requestId = ++forecastRequestId
  if (!silent || !state.forecast) el.currentCard.innerHTML = '<p class="loading">Зареждане на прогнозата…</p>'
  const ensemblePromise = fetchPrecipEnsemble(location.lat, location.lon).catch(() => null)
  try {
    const forecast = await fetchForecast(location.lat, location.lon)
    if (requestId !== forecastRequestId) return
    state.forecast = forecast
    lastFetchAt = Date.now()
    renderAll()
  } catch (err) {
    if (requestId !== forecastRequestId) return
    if (!silent || !state.forecast) {
      clearForecastSections()
      el.currentCard.innerHTML = `<p class="error">Неуспешно зареждане: ${escapeHtml(err.message)}</p>`
    }
    return
  }
  // The ensemble range is extra information: render the forecast first, add the range when it arrives.
  const ensemble = await ensemblePromise
  if (requestId !== forecastRequestId || !ensemble) return
  state.ensemble = ensemble
  renderAll()
}

async function refreshEverything({ silent = false } = {}) {
  if (refreshInFlight) return
  refreshInFlight = true
  try {
    await Promise.all([refreshForecast({ silent }), map.loadRadar(), loadOfficialWarnings()])
  } finally {
    refreshInFlight = false
  }
}

async function loadOfficialWarnings() {
  try {
    warningsData = await fetchOfficialWarnings()
    warningsLoaded = true
    renderOfficialWarnings()
  } catch {
    // After a successful load, keep showing that data — its "данните са от" line shows its age.
    if (!warningsLoaded) {
      el.officialWarnings.innerHTML = '<p class="error">Неуспешно зареждане на предупрежденията.</p>'
    }
  }
}

// iOS "Add to Home Screen" apps stay frozen in the background with no browser
// chrome to pull-to-refresh, so re-fetch whenever the app comes back to the foreground —
// and, while it stays open, every 10 minutes (radar frames and model runs update that often).
function refreshIfStale() {
  if (document.visibilityState === 'visible' && lastFetchAt && Date.now() - lastFetchAt > AUTO_REFRESH_INTERVAL_MS) {
    refreshEverything({ silent: true })
  }
}
document.addEventListener('visibilitychange', refreshIfStale)
setInterval(refreshIfStale, 60 * 1000)

window.addEventListener('pageshow', (e) => {
  if (e.persisted) refreshEverything({ silent: true })
})

el.refreshBtn.addEventListener('click', async () => {
  el.refreshBtn.disabled = true
  el.refreshBtn.classList.add('spinning')
  await refreshEverything()
  el.refreshBtn.classList.remove('spinning')
  el.refreshBtn.disabled = false
})

// ---------- Search ----------
let searchTimer = null
el.searchInput.addEventListener('input', () => {
  const q = el.searchInput.value.trim()
  clearTimeout(searchTimer)
  if (q.length < 2) {
    searchRequestId++ // drop any response still in flight
    hideResults()
    return
  }
  searchTimer = setTimeout(async () => {
    const requestId = ++searchRequestId
    try {
      const results = await searchCity(q)
      if (requestId === searchRequestId) renderSearchResults(results)
    } catch {
      if (requestId === searchRequestId) hideResults()
    }
  }, 300)
})

document.addEventListener('click', (e) => {
  if (!e.target.closest('.search-box')) hideResults()
})

function renderSearchResults(results) {
  if (!results.length) {
    hideResults()
    return
  }
  el.searchResults.innerHTML = results
    .map(
      (r, i) =>
        `<li data-index="${i}"><strong>${escapeHtml(r.name)}</strong><span>${escapeHtml([r.admin1, r.country].filter(Boolean).join(', '))}</span></li>`
    )
    .join('')
  el.searchResults.classList.remove('hidden')
  el.searchResults.querySelectorAll('li').forEach((li) => {
    li.addEventListener('click', () => {
      const r = results[Number(li.dataset.index)]
      el.searchInput.value = ''
      hideResults()
      navigationId++
      setLocation(locationFromSearchResult(r))
    })
  })
}

function hideResults() {
  el.searchResults.classList.add('hidden')
  el.searchResults.innerHTML = ''
}

el.geoBtn.addEventListener('click', async () => {
  el.geoBtn.disabled = true
  const myNavigation = ++navigationId
  try {
    const { lat, lon } = await getBrowserLocation()
    const loc = await locationFromCoords(lat, lon)
    if (navigationId === myNavigation) await setLocation(loc)
  } catch (err) {
    alert('Неуспешно определяне на местоположението: ' + err.message)
  } finally {
    el.geoBtn.disabled = false
  }
})

// ---------- Radar controls ----------
el.radarPlay.addEventListener('click', () => {
  map.toggle() // the button text follows map.onPlayStateChange
})

el.windToggle.addEventListener('click', async () => {
  el.windToggle.disabled = true
  const enabled = await map.toggleWind()
  el.windToggle.textContent = enabled ? '💨 Скрий посоката' : '💨 Посока на облаците'
  el.windToggle.classList.toggle('active', enabled)
  el.windToggle.disabled = false
})

// ---------- Formatting helpers ----------
function escapeHtml(text) {
  return String(text ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  )
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v)
const fmtRound = (v) => (isNum(v) ? String(Math.round(v)) : '—')
const fmtFixed = (v, digits = 1) => (isNum(v) ? v.toFixed(digits) : '—')
const fmtPercent = (v) => (isNum(v) ? `${Math.round(v)}%` : '—')

function fmtVisibility(meters) {
  if (!isNum(meters)) return '—'
  if (meters < 1000) return `${Math.round(meters / 10) * 10} m`
  if (meters >= 20000) return 'над 20 km'
  return `${Math.round(meters / 1000)} km`
}

// ---------- Forecast model ----------
// One entry per hour *block*: the hour that starts at `start` (unix seconds).
// Open-Meteo reports precipitation, its probability, snowfall and gusts for the hour
// *ending* at a timestamp, so the block starting at t[i] takes those from t[i + 1];
// temperature, wind, CAPE and the weather code are instantaneous values at t[i].
function buildHours(hourly) {
  const t = hourly.time ?? []
  const at = (name, i) => hourly[name]?.[i] ?? null
  const hours = []
  for (let i = 0; i < t.length - 1; i++) {
    hours.push({
      start: t[i],
      temp: at('temperature_2m', i),
      windSpeed: at('wind_speed_10m', i),
      windDir: at('wind_direction_10m', i),
      cape: at('cape', i),
      code: at('weather_code', i),
      isDay: at('is_day', i),
      precip: at('precipitation', i + 1),
      precipProb: at('precipitation_probability', i + 1),
      snow: at('snowfall', i + 1),
      gust: at('wind_gusts_10m', i + 1),
    })
  }
  return hours
}

// Days are matched by calendar date in the location's time zone, so the list is right even
// when the data is a few hours old (after midnight "Днес" really is today) or crosses a DST switch.
function buildDays(forecast, fmt) {
  const daily = forecast.daily ?? {}
  const nowSec = Date.now() / 1000
  const todayKey = fmt.dayKey(nowSec)
  const hours = buildHours(forecast.hourly ?? {})
  const days = []
  ;(daily.time ?? []).forEach((t, i) => {
    // Noon instead of midnight: immune to the ±1h of Open-Meteo's fixed offset around DST switches.
    const midday = t + 12 * HOUR_SEC
    const key = fmt.dayKey(midday)
    const offset = daysBetween(todayKey, key)
    if (offset < 0 || days.length >= DISPLAY_DAYS) return
    const dayHours = hours.filter((h) => fmt.dayKey(h.start) === key)
    days.push({
      key,
      offset,
      midday,
      code: daily.weather_code?.[i] ?? null,
      tMax: daily.temperature_2m_max?.[i] ?? null,
      tMin: daily.temperature_2m_min?.[i] ?? null,
      sunrise: daily.sunrise?.[i] ?? null,
      sunset: daily.sunset?.[i] ?? null,
      // Today only lists the hours that haven't ended yet.
      hours: offset === 0 ? dayHours.filter((h) => h.start + HOUR_SEC > nowSec) : dayHours,
    })
  })
  return days
}

function dayLabel(day, fmt) {
  if (day.offset === 0) return 'Днес'
  if (day.offset === 1) return 'Утре'
  return fmt.weekday(day.midday)
}

// 10th–90th percentile of the ensemble members' precipitation over the given hours:
// "80% of the model's plausible outcomes fall in this range".
function ensemblePrecipRange(hours) {
  const ens = state.ensemble
  if (!ens?.members?.length || !hours.length) return null
  const index = new Map(ens.time.map((t, i) => [t, i]))
  const sums = []
  for (const member of ens.members) {
    let sum = 0
    let complete = true
    for (const h of hours) {
      const i = index.get(h.start + HOUR_SEC) // value for the hour ending at the block's end
      const v = i == null ? null : member[i]
      if (!isNum(v)) {
        complete = false
        break
      }
      sum += v
    }
    if (complete) sums.push(sum)
  }
  if (sums.length < 10) return null
  sums.sort((a, b) => a - b)
  return { low: quantile(sums, 0.1), high: quantile(sums, 0.9) }
}

function quantile(sorted, q) {
  const pos = (sorted.length - 1) * q
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}

// ---------- Rendering ----------
function clearForecastSections() {
  el.alertBanner.classList.add('hidden')
  el.alertBanner.innerHTML = ''
  el.dayTabs.innerHTML = ''
  el.hourlyTimeline.innerHTML = ''
  el.dailySummary.innerHTML = ''
}

function renderAll() {
  const forecast = state.forecast
  if (!forecast) return
  const fmt = createTimeFormat(forecast.timezone)
  const days = buildDays(forecast, fmt)
  if (!days.length) {
    clearForecastSections()
    el.currentCard.innerHTML = '<p class="error">Няма данни за прогнозата.</p>'
    return
  }
  if (state.selectedDay >= days.length) state.selectedDay = 0
  const day = days[state.selectedDay]

  renderAlertBanner(days, fmt)
  renderCurrentCard(forecast, fmt)
  renderDayTabs(days, fmt)
  renderHourlyTimeline(day.hours, fmt)
  renderDailySummary(day, fmt)
}

function renderAlertBanner(days, fmt) {
  let first = null
  for (const day of days) {
    const hour = day.hours.find((h) => stormLevel(h) === 3)
    if (hour) {
      first = { hour, day }
      break
    }
  }

  if (!first) {
    el.alertBanner.classList.add('hidden')
    el.alertBanner.innerHTML = ''
    return
  }
  const { hour, day } = first
  const dayText = day.offset === 0 ? 'днес' : day.offset === 1 ? 'утре' : fmt.weekday(day.midday)
  const what = THUNDER_CODES.has(hour.code)
    ? 'Очаква се <strong>гръмотевична буря</strong>'
    : 'Възможни са <strong>гръмотевични бури</strong>'
  const details = [`вероятност за валеж ${fmtPercent(hour.precipProb)}`]
  if (isNum(hour.cape) && hour.cape >= 100) details.push(`CAPE ${Math.round(hour.cape)} J/kg`)
  el.alertBanner.innerHTML = `⚡ ${what} ${dayText} около ${fmt.time(hour.start)} (${details.join(', ')})`
  el.alertBanner.classList.remove('hidden')
}

function renderCurrentCard(forecast, fmt) {
  const c = forecast.current ?? {}
  const info = weatherInfo(c.weather_code, c.is_day)
  const snowingNow = isNum(c.snowfall) && c.snowfall > 0
  const details = [
    ['🌡️ Усеща се', `${fmtRound(c.apparent_temperature)}°`],
    ['💨 Вятър', `${fmtRound(c.wind_speed_10m)} km/h ${degToCompass(c.wind_direction_10m)}`],
    ['🌬️ Пориви', `${fmtRound(c.wind_gusts_10m)} km/h`],
    ['💧 Влажност', fmtPercent(c.relative_humidity_2m)],
    // Open-Meteo's "current" precipitation is the sum over the preceding 15 minutes.
    snowingNow ? ['❄️ Сняг за 15 мин', `${fmtFixed(c.snowfall)} cm`] : ['🌧️ Валеж за 15 мин', `${fmtFixed(c.precipitation ?? 0)} mm`],
  ]
  if (isNum(c.visibility)) details.push(['👁️ Видимост', fmtVisibility(c.visibility)])

  const updated = lastFetchAt
    ? new Date(lastFetchAt).toLocaleTimeString('bg-BG', { hour: '2-digit', minute: '2-digit' })
    : null
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const otherZone = forecast.timezone && forecast.timezone !== deviceZone && forecast.timezone !== 'GMT'
  const metaParts = []
  if (updated) metaParts.push(`Обновено в ${updated}`)
  if (otherZone) metaParts.push(`часовете са по местно време там (${escapeHtml(forecast.timezone)})`)

  el.currentCard.innerHTML = `
    <div class="current-main">
      <div class="current-icon">${info.icon}</div>
      <div>
        <div class="current-location">${escapeHtml(state.location.name)}</div>
        <div class="current-temp">${fmtRound(c.temperature_2m)}°C</div>
        <div class="current-desc">${info.desc}</div>
      </div>
    </div>
    <div class="current-details">
      ${details.map(([label, value]) => `<div class="detail"><span>${label}</span><strong>${value}</strong></div>`).join('')}
    </div>
    ${metaParts.length ? `<div class="current-updated">${metaParts.join(' · ')}</div>` : ''}
  `
}

function renderDayTabs(days, fmt) {
  el.dayTabs.innerHTML = days
    .map((day, i) => {
      const info = weatherInfo(day.code)
      const active = i === state.selectedDay ? 'active' : ''
      return `<button class="day-tab ${active}" data-index="${i}">
        <span class="day-tab-label">${dayLabel(day, fmt)}</span>
        <span class="day-tab-date">${fmt.dayMonth(day.midday)}</span>
        <span class="day-tab-icon">${info.icon}</span>
        <span class="day-tab-temps">${fmtRound(day.tMax)}° / ${fmtRound(day.tMin)}°</span>
      </button>`
    })
    .join('')
  el.dayTabs.querySelectorAll('.day-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedDay = Number(btn.dataset.index)
      renderAll()
    })
  })
}

function hourAmountText(h) {
  if (isNum(h.snow) && h.snow > 0) return `${h.snow.toFixed(1)} cm ❄`
  if (isNum(h.precip) && h.precip > 0) return `${h.precip.toFixed(1)} mm`
  return '—'
}

function renderHourlyTimeline(hours, fmt) {
  el.hourlyTimeline.innerHTML = hours
    .map((h) => {
      const info = weatherInfo(h.code, h.isDay)
      const stormy = stormLevel(h) === 3
      const thunderBadge = stormy ? '<span class="badge-thunder">⚡</span>' : ''
      const period = `${fmt.time(h.start)}–${fmt.time(h.start + HOUR_SEC)}`
      return `<div class="hour-card ${stormy ? 'hour-card-thunder' : ''}">
        <div class="hour-time">${fmt.time(h.start)}</div>
        <div class="hour-icon">${info.icon}${thunderBadge}</div>
        <div class="hour-temp">${fmtRound(h.temp)}°</div>
        <div class="hour-precip" title="Валеж между ${period}">
          <span class="precip-prob">${fmtPercent(h.precipProb)}</span>
          <span class="precip-amount">${hourAmountText(h)}</span>
        </div>
        <div class="hour-wind">
          <span class="wind-arrow" style="transform: rotate(${(h.windDir ?? 0) + 180}deg)">↑</span>
          <span>${fmtRound(h.windSpeed)} km/h ${degToCompass(h.windDir)}</span>
        </div>
      </div>`
    })
    .join('')
}

// Every value here is computed from the same hours the timeline above shows — for today
// that's the rest of the day, for other days the whole day — so the numbers never mix scopes.
function renderDailySummary(day, fmt) {
  const hours = day.hours
  const isToday = day.offset === 0
  const caption = isToday
    ? hours.length
      ? `Обобщение за остатъка от деня (от ${fmt.time(hours[0].start)})`
      : 'Денят приключи'
    : 'Обобщение за целия ден'

  const values = (key) => hours.map((h) => h[key]).filter(isNum)
  const temps = values('temp')
  const precips = values('precip')
  const probs = values('precipProb')
  const snowSum = values('snow').reduce((a, b) => a + b, 0)
  const precipSum = precips.length ? precips.reduce((a, b) => a + b, 0) : null
  const maxProb = probs.length ? Math.max(...probs) : null
  let gustHour = null
  for (const h of hours) {
    if (isNum(h.gust) && (!gustHour || h.gust > gustHour.gust)) gustHour = h
  }

  const range = ensemblePrecipRange(hours)
  let rangeText = ''
  if (range && range.high >= 0.1) {
    const low = range.low.toFixed(1)
    const high = range.high.toFixed(1)
    rangeText = low === high ? `вероятно около ${low} mm` : `вероятно ${low}–${high} mm`
  }

  const storm = peakStormHour(hours)
  const riskLevel = storm?.level ?? 0
  const riskDetails = storm
    ? [`около ${fmt.time(storm.hour.start)}`, isNum(storm.hour.cape) && storm.hour.cape >= 100 ? `CAPE ${Math.round(storm.hour.cape)} J/kg` : null]
        .filter(Boolean)
        .join(' · ')
    : ''

  el.dailySummary.innerHTML = `
    <div class="summary-caption">${caption}</div>
    <div class="summary-item"><span>🌡️ Мин / Макс</span><strong>${temps.length ? `${fmtRound(Math.min(...temps))}° / ${fmtRound(Math.max(...temps))}°` : '—'}</strong></div>
    <div class="summary-item">
      <span>🌧️ Общо валеж</span>
      <strong>${fmtFixed(precipSum)} mm</strong>
      ${rangeText ? `<small title="Диапазон от 40-те варианта на ансамбловата прогноза (10-и до 90-и персентил)">${rangeText}</small>` : ''}
    </div>
    ${snowSum > 0 ? `<div class="summary-item"><span>❄️ Сняг</span><strong>${snowSum.toFixed(1)} cm</strong></div>` : ''}
    <div class="summary-item"><span>☔ Вер. за валеж</span><strong>${fmtPercent(maxProb)}</strong></div>
    <div class="summary-item">
      <span>💨 Пориви</span>
      <strong>${fmtRound(gustHour?.gust)} km/h ${degToCompass(gustHour?.windDir)}</strong>
      ${gustHour ? `<small>${fmt.time(gustHour.start)}–${fmt.time(gustHour.start + HOUR_SEC)}</small>` : ''}
    </div>
    <div class="summary-item"><span>☀️ Изгрев / Залез</span><strong>${isNum(day.sunrise) ? fmt.time(day.sunrise) : '—'} / ${isNum(day.sunset) ? fmt.time(day.sunset) : '—'}</strong></div>
    <div class="summary-item summary-risk risk-${riskLevel}">
      <span>⚡ Риск от буря</span>
      <strong>${STORM_LEVEL_LABEL[riskLevel]}</strong>
      ${riskDetails ? `<small>${riskDetails}</small>` : ''}
    </div>
  `
}

// ---------- Official warnings ----------
const SEVERITY_LABEL = { yellow: 'Жълто предупреждение', orange: 'Оранжево предупреждение', red: 'Червено предупреждение' }

// MeteoAlarm's Bulgarian feed only has short English event names ("Strong wind!", "Cold!").
const HAZARDS = [
  { match: /thunder/, label: 'Гръмотевични бури', icon: '⛈️' },
  { match: /snow|ice/, label: 'Сняг / поледица', icon: '❄️' },
  { match: /flood/, label: 'Наводнения', icon: '🌊' },
  { match: /rain/, label: 'Интензивни валежи', icon: '🌧️' },
  { match: /wind/, label: 'Силен вятър', icon: '💨' },
  { match: /fog/, label: 'Мъгла', icon: '🌫️' },
  { match: /low.?temperature|cold/, label: 'Ниски температури', icon: '🥶' },
  { match: /high.?temperature|heat/, label: 'Високи температури', icon: '🌡️' },
  { match: /fire/, label: 'Опасност от горски пожари', icon: '🔥' },
  { match: /coastal/, label: 'Опасни явления по крайбрежието', icon: '🌊' },
  { match: /avalanche/, label: 'Лавини', icon: '🏔️' },
  { match: /drought/, label: 'Засушаване', icon: '🌵' },
]

function describeHazard(w) {
  for (const text of [w.event, w.title]) {
    const t = (text ?? '').toLowerCase()
    const hit = t ? HAZARDS.find((h) => h.match.test(t)) : null
    if (hit) return hit
  }
  return { label: w.event || 'Предупреждение', icon: '⚠️' }
}

// Warnings are Bulgarian, so their times are shown in Bulgarian time wherever the device is.
const WARNING_TIME_FORMAT = new Intl.DateTimeFormat('bg-BG', {
  timeZone: 'Europe/Sofia',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})

function formatWarningTime(iso) {
  const d = iso ? new Date(iso) : null
  return d && !Number.isNaN(d.getTime()) ? WARNING_TIME_FORMAT.format(d) : '?'
}

function warningOblast(w) {
  return oblastByNuts3(w.nuts3) ?? oblastByName(w.region)
}

function warningCardHtml(w) {
  const color = SEVERITY_LABEL[w.color] ? w.color : 'yellow'
  const hazard = describeHazard(w)
  const region = warningOblast(w)?.bg ?? w.region
  return `<div class="warning-card warning-${color}">
    <div class="warning-icon">${hazard.icon}</div>
    <div class="warning-body">
      <div class="warning-title">${SEVERITY_LABEL[color]} — ${escapeHtml(region)}</div>
      <div class="warning-event">${escapeHtml(hazard.label)}</div>
      <div class="warning-period">${formatWarningTime(w.onset)} – ${formatWarningTime(w.expires)}</div>
    </div>
  </div>`
}

function warningsMetaHtml() {
  const { updated, stale } = warningsData
  if (!updated) return ''
  const when = new Date(updated).toLocaleString('bg-BG', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
  const staleNote = stale ? ' — няма връзка с MeteoAlarm, възможно е да са остарели' : ''
  return `<p class="warnings-meta">Данните са от ${when}${staleNote}</p>`
}

function renderOfficialWarnings() {
  if (!warningsLoaded) return // keep "Зареждане…" (or the load error) until the first response
  const now = new Date()
  const active = warningsData.warnings.filter((w) => !w.expires || new Date(w.expires) >= now)
  const loc = state.location
  const outsideBulgaria = Boolean(loc?.countryCode) && loc.countryCode !== 'BG'
  const myOblasts = outsideBulgaria ? [] : warningOblastsFor(loc?.oblast)
  const isLocal = (w) => {
    const o = warningOblast(w)
    return Boolean(o) && myOblasts.includes(o)
  }
  const local = active.filter(isLocal)
  const others = active.filter((w) => !isLocal(w))
  const meta = warningsMetaHtml()

  if (!active.length) {
    el.officialWarnings.innerHTML = '<p class="no-warnings">Няма активни официални предупреждения в момента.</p>' + meta
    return
  }

  let emptyText
  if (outsideBulgaria) emptyText = 'Официалните предупреждения на НИМХ се отнасят само за България.'
  else if (!myOblasts.length) emptyText = 'Не е известно в коя област е това място.'
  else emptyText = `Няма активни предупреждения за ${escapeHtml(loc?.name ?? 'твоя регион')} в момента.`

  const shown = warningsExpanded ? [...local, ...others] : local
  const cardsHtml = shown.length ? shown.map(warningCardHtml).join('') : `<p class="no-warnings">${emptyText}</p>`

  const toggleHtml = others.length
    ? `<button id="warnings-toggle" class="warnings-toggle">${warningsExpanded ? '⌃ Скрий останалите' : `⌄ Виж всички за България (${active.length})`}</button>`
    : ''

  el.officialWarnings.innerHTML = cardsHtml + toggleHtml + meta

  const toggleBtn = document.getElementById('warnings-toggle')
  if (toggleBtn) {
    toggleBtn.addEventListener('click', () => {
      warningsExpanded = !warningsExpanded
      renderOfficialWarnings()
    })
  }
}

window.addEventListener('resize', () => map.invalidateSize())
