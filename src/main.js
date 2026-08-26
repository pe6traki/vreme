import './style.css'
import { searchCity, reverseGeocode, fetchForecast, getBrowserLocation, fetchOfficialWarnings } from './api.js'
import { weatherInfo, degToCompass } from './weatherCodes.js'
import { regionsForCoords } from './regions.js'
import { WeatherMap } from './map.js'

const STORAGE_KEY = 'vreme.location'
const THUNDER_CODES = new Set([95, 96, 99])
const DEFAULT_LOCATION = { lat: 42.6977, lon: 23.3219, name: 'София, България' }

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
  location: null, // { lat, lon, name }
  forecast: null,
  selectedDay: 0,
}

const AUTO_REFRESH_INTERVAL_MS = 10 * 60 * 1000 // 10 min
let lastWarnings = []
let warningsExpanded = false
let lastFetchAt = 0

const map = new WeatherMap('map')
map.onFrameChange = ({ time, isForecast }) => {
  const d = new Date(time * 1000)
  const hhmm = d.toLocaleTimeString('bg-BG', { hour: '2-digit', minute: '2-digit' })
  el.radarTime.textContent = `${isForecast ? 'Прогноза' : 'Наблюдение'} · ${hhmm}`
}
map.loadRadar()
loadOfficialWarnings()

init()

async function init() {
  const saved = readSavedLocation()
  if (saved) {
    await setLocation(saved.lat, saved.lon, saved.name)
    return
  }
  // Show Sofia immediately so there's never a blank screen, then quietly try to
  // detect the real location in the background and swap to it if it's granted.
  await setLocation(DEFAULT_LOCATION.lat, DEFAULT_LOCATION.lon, DEFAULT_LOCATION.name)
  try {
    const { lat, lon } = await getBrowserLocation()
    const place = await reverseGeocode(lat, lon)
    await setLocation(lat, lon, formatPlaceName(place) ?? 'Моето местоположение')
  } catch {
    // Permission denied, unavailable, or timed out — stay on the Sofia default.
  }
}

function readSavedLocation() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? JSON.parse(raw) : null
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
  if (!place) return null
  return [place.name, place.admin1, place.country].filter(Boolean).join(', ')
}

async function setLocation(lat, lon, name) {
  state.location = { lat, lon, name }
  state.selectedDay = 0
  warningsExpanded = false
  saveLocation(state.location)
  map.setLocation(lat, lon, name)
  renderOfficialWarnings(lastWarnings)
  await refreshForecast()
}

async function refreshForecast({ silent = false } = {}) {
  if (!state.location) return
  if (!silent) el.currentCard.innerHTML = '<p class="loading">Зареждане на прогнозата…</p>'
  try {
    state.forecast = await fetchForecast(state.location.lat, state.location.lon)
    lastFetchAt = Date.now()
    renderAll()
  } catch (err) {
    if (!silent) el.currentCard.innerHTML = `<p class="error">Неуспешно зареждане: ${err.message}</p>`
  }
}

async function refreshEverything({ silent = false } = {}) {
  await Promise.all([refreshForecast({ silent }), map.loadRadar(), loadOfficialWarnings()])
}

async function loadOfficialWarnings() {
  try {
    lastWarnings = await fetchOfficialWarnings()
    renderOfficialWarnings(lastWarnings)
  } catch {
    el.officialWarnings.innerHTML = '<p class="error">Неуспешно зареждане на предупрежденията.</p>'
  }
}

// iOS "Add to Home Screen" apps stay frozen in the background with no browser
// chrome to pull-to-refresh, so re-fetch whenever the app comes back to the foreground.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && Date.now() - lastFetchAt > AUTO_REFRESH_INTERVAL_MS) {
    refreshEverything({ silent: true })
  }
})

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
    hideResults()
    return
  }
  searchTimer = setTimeout(async () => {
    try {
      const results = await searchCity(q)
      renderSearchResults(results)
    } catch {
      hideResults()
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
        `<li data-index="${i}"><strong>${r.name}</strong><span>${[r.admin1, r.country].filter(Boolean).join(', ')}</span></li>`
    )
    .join('')
  el.searchResults.classList.remove('hidden')
  el.searchResults.querySelectorAll('li').forEach((li) => {
    li.addEventListener('click', () => {
      const r = results[Number(li.dataset.index)]
      el.searchInput.value = ''
      hideResults()
      setLocation(r.latitude, r.longitude, formatPlaceName(r) ?? r.name)
    })
  })
}

function hideResults() {
  el.searchResults.classList.add('hidden')
  el.searchResults.innerHTML = ''
}

el.geoBtn.addEventListener('click', async () => {
  el.geoBtn.disabled = true
  try {
    const { lat, lon } = await getBrowserLocation()
    const place = await reverseGeocode(lat, lon)
    await setLocation(lat, lon, formatPlaceName(place) ?? 'Моето местоположение')
  } catch (err) {
    alert('Неуспешно определяне на местоположението: ' + err.message)
  } finally {
    el.geoBtn.disabled = false
  }
})

// ---------- Radar controls ----------
el.radarPlay.addEventListener('click', () => {
  const playing = map.toggle()
  el.radarPlay.textContent = playing ? '⏸️ Пауза' : '▶️ Анимация'
})

el.windToggle.addEventListener('click', async () => {
  el.windToggle.disabled = true
  const enabled = await map.toggleWind()
  el.windToggle.textContent = enabled ? '💨 Скрий посоката' : '💨 Посока на облаците'
  el.windToggle.classList.toggle('active', enabled)
  el.windToggle.disabled = false
})

// ---------- Rendering ----------
function groupHourlyByDay(hourly, dayCount) {
  const days = Array.from({ length: dayCount }, () => [])
  hourly.time.forEach((t, i) => {
    const dayIndex = Math.floor(i / 24)
    if (dayIndex < dayCount) {
      days[dayIndex].push({
        time: t,
        temp: hourly.temperature_2m[i],
        precipProb: hourly.precipitation_probability[i],
        precip: hourly.precipitation[i],
        code: hourly.weathercode[i],
        windSpeed: hourly.windspeed_10m[i],
        windDir: hourly.winddirection_10m[i],
        windGust: hourly.windgusts_10m[i],
        cape: hourly.cape[i],
      })
    }
  })
  return days
}

function formatTime(dateStr) {
  return new Date(dateStr).toLocaleTimeString('bg-BG', { hour: '2-digit', minute: '2-digit' })
}

function dayLabel(dateStr, index) {
  if (index === 0) return 'Днес'
  if (index === 1) return 'Утре'
  const d = new Date(dateStr)
  return d.toLocaleDateString('bg-BG', { weekday: 'long' })
}

function dayDate(dateStr) {
  return new Date(dateStr).toLocaleDateString('bg-BG', { day: '2-digit', month: '2-digit' })
}

function remainingHours(hours, dayIdx) {
  if (dayIdx !== 0) return hours
  const now = new Date()
  return hours.filter((h) => new Date(h.time) >= now - 30 * 60 * 1000)
}

function renderAll() {
  const { current, hourly, daily } = state.forecast
  const days = groupHourlyByDay(hourly, daily.time.length)

  renderAlertBanner(days, daily)
  renderCurrentCard(current)
  renderDayTabs(daily)
  renderHourlyTimeline(remainingHours(days[state.selectedDay], state.selectedDay))
  renderDailySummary(daily, remainingHours(days[state.selectedDay], state.selectedDay), state.selectedDay)
}

function renderAlertBanner(days, daily) {
  const now = new Date()
  let firstThunder = null
  days.forEach((hours, dayIdx) => {
    hours.forEach((h) => {
      if (!firstThunder && THUNDER_CODES.has(h.code) && new Date(h.time) >= now) {
        firstThunder = { hour: h, dayIdx }
      }
    })
  })

  if (!firstThunder) {
    el.alertBanner.classList.add('hidden')
    el.alertBanner.innerHTML = ''
    return
  }
  const { hour, dayIdx } = firstThunder
  const time = new Date(hour.time)
  const dayText = dayIdx === 0 ? 'днес' : dayIdx === 1 ? 'утре' : time.toLocaleDateString('bg-BG', { weekday: 'long' })
  const hhmm = time.toLocaleTimeString('bg-BG', { hour: '2-digit', minute: '2-digit' })
  el.alertBanner.innerHTML = `⚡ Очаква се <strong>гръмотевична буря</strong> ${dayText} около ${hhmm} (вероятност за валеж ${hour.precipProb}%)`
  el.alertBanner.classList.remove('hidden')
}

function renderCurrentCard(current) {
  const info = weatherInfo(current.weathercode)
  el.currentCard.innerHTML = `
    <div class="current-main">
      <div class="current-icon">${info.icon}</div>
      <div>
        <div class="current-location">${state.location.name}</div>
        <div class="current-temp">${Math.round(current.temperature_2m)}°C</div>
        <div class="current-desc">${info.desc}</div>
      </div>
    </div>
    <div class="current-details">
      <div class="detail"><span>💨 Вятър</span><strong>${Math.round(current.windspeed_10m)} km/h ${degToCompass(current.winddirection_10m)}</strong></div>
      <div class="detail"><span>🌧️ Валеж сега</span><strong>${current.precipitation ?? 0} mm</strong></div>
    </div>
  `
}

function renderDayTabs(daily) {
  el.dayTabs.innerHTML = daily.time
    .map((t, i) => {
      const info = weatherInfo(daily.weathercode[i])
      const active = i === state.selectedDay ? 'active' : ''
      return `<button class="day-tab ${active}" data-index="${i}">
        <span class="day-tab-label">${dayLabel(t, i)}</span>
        <span class="day-tab-date">${dayDate(t)}</span>
        <span class="day-tab-icon">${info.icon}</span>
        <span class="day-tab-temps">${Math.round(daily.temperature_2m_max[i])}° / ${Math.round(daily.temperature_2m_min[i])}°</span>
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

function renderHourlyTimeline(hours) {
  el.hourlyTimeline.innerHTML = hours
    .map((h) => {
      const info = weatherInfo(h.code)
      const time = new Date(h.time)
      const hhmm = time.toLocaleTimeString('bg-BG', { hour: '2-digit', minute: '2-digit' })
      const thunderBadge = THUNDER_CODES.has(h.code) ? '<span class="badge-thunder">⚡</span>' : ''
      return `<div class="hour-card ${THUNDER_CODES.has(h.code) ? 'hour-card-thunder' : ''}">
        <div class="hour-time">${hhmm}</div>
        <div class="hour-icon">${info.icon}${thunderBadge}</div>
        <div class="hour-temp">${Math.round(h.temp)}°</div>
        <div class="hour-precip">
          <span class="precip-prob">${h.precipProb}%</span>
          <span class="precip-amount">${h.precip > 0 ? h.precip.toFixed(1) + ' mm' : '—'}</span>
        </div>
        <div class="hour-wind">
          <span class="wind-arrow" style="transform: rotate(${(h.windDir ?? 0) + 180}deg)">↑</span>
          <span>${Math.round(h.windSpeed)} km/h ${degToCompass(h.windDir)}</span>
        </div>
      </div>`
    })
    .join('')
}

function renderDailySummary(daily, hours, dayIdx) {
  // High CAPE alone just means the atmosphere *could* support a storm — without a
  // triggering mechanism it may never actually rain. Only treat it as a real risk
  // when the model's own precipitation chance backs it up, so this badge doesn't
  // contradict the 0%/clear-sky hour cards right next to it.
  const MIN_CORROBORATING_PRECIP_PROB = 15
  let peakHour = null
  hours
    .filter((h) => (h.precipProb ?? 0) >= MIN_CORROBORATING_PRECIP_PROB)
    .forEach((h) => {
      if ((h.cape ?? 0) > (peakHour?.cape ?? -1)) peakHour = h
    })
  let maxGustHour = null
  hours.forEach((h) => {
    if ((h.windGust ?? 0) > (maxGustHour?.windGust ?? -1)) maxGustHour = h
  })
  const maxPrecipProb = Math.max(0, ...hours.map((h) => h.precipProb ?? 0))

  const isToday = dayIdx === 0
  // The percentage shown is the model's own precipitation chance for the peak-instability
  // hour, not a fabricated "storm probability" — CAPE has no defined probability mapping.
  const stormChance = peakHour?.precipProb ?? 0
  const riskLevel = stormChance >= 50 ? 3 : stormChance >= 30 ? 2 : stormChance >= MIN_CORROBORATING_PRECIP_PROB ? 1 : 0
  const peakTimeLabel = peakHour ? formatTime(peakHour.time) : null
  const riskTiming = !hours.length
    ? 'денят приключи'
    : peakTimeLabel
      ? `около ${peakTimeLabel}${isToday ? '' : ' ' + dayLabel(daily.time[dayIdx], dayIdx).toLowerCase()}`
      : null

  el.dailySummary.innerHTML = `
    <div class="summary-item"><span>🌡️ Мин / Макс</span><strong>${Math.round(daily.temperature_2m_min[dayIdx])}° / ${Math.round(daily.temperature_2m_max[dayIdx])}°</strong></div>
    <div class="summary-item"><span>🌧️ Общо валеж</span><strong>${daily.precipitation_sum[dayIdx].toFixed(1)} mm</strong></div>
    <div class="summary-item"><span>☔ Вер. за валеж</span><strong>${maxPrecipProb}%</strong></div>
    <div class="summary-item">
      <span>💨 Пориви</span>
      <strong>${Math.round(maxGustHour?.windGust ?? 0)} km/h ${degToCompass(maxGustHour?.windDir)}</strong>
      ${maxGustHour ? `<small>около ${formatTime(maxGustHour.time)}</small>` : ''}
    </div>
    <div class="summary-item"><span>☀️ Изгрев / Залез</span><strong>${formatTime(daily.sunrise[dayIdx])} / ${formatTime(daily.sunset[dayIdx])}</strong></div>
    <div class="summary-item summary-risk risk-${riskLevel}">
      <span>⚡ Риск от буря</span>
      <strong>${stormChance}%</strong>
      ${riskTiming ? `<small>${riskTiming}</small>` : ''}
    </div>
  `
}

const SEVERITY_LABEL = { yellow: 'Жълто предупреждение', orange: 'Оранжево предупреждение', red: 'Червено предупреждение' }

function formatDateRange(onsetIso, expiresIso) {
  const opts = { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }
  const onset = onsetIso ? new Date(onsetIso).toLocaleString('bg-BG', opts) : '?'
  const expires = expiresIso ? new Date(expiresIso).toLocaleString('bg-BG', opts) : '?'
  return `${onset} – ${expires}`
}

function hazardIcon(eventText) {
  const t = (eventText ?? '').toLowerCase()
  if (t.includes('thunderstorm')) return '⛈️'
  if (t.includes('flood') || t.includes('rain')) return '🌧️'
  if (t.includes('wind')) return '💨'
  if (t.includes('snow') || t.includes('ice')) return '❄️'
  if (t.includes('fog')) return '🌫️'
  if (t.includes('heat') || t.includes('fire')) return '🔥'
  if (t.includes('cold')) return '🥶'
  if (t.includes('avalanche')) return '🏔️'
  if (t.includes('drought')) return '🌵'
  return '⚠️'
}

function escapeHtml(text) {
  const div = document.createElement('div')
  div.textContent = text ?? ''
  return div.innerHTML
}

function warningCardHtml(w) {
  return `<div class="warning-card warning-${w.color}">
    <div class="warning-icon">${hazardIcon(w.event)}</div>
    <div class="warning-body">
      <div class="warning-title">${SEVERITY_LABEL[w.color] ?? 'Предупреждение'} — ${escapeHtml(w.region)}</div>
      <div class="warning-event">${escapeHtml(w.event)}</div>
      <div class="warning-period">${formatDateRange(w.onset, w.expires)}</div>
    </div>
  </div>`
}

function renderOfficialWarnings(warnings) {
  const now = new Date()
  const active = warnings.filter((w) => !w.expires || new Date(w.expires) >= now)
  const myRegions = regionsForCoords(state.location?.lat, state.location?.lon).map((r) => r.toLowerCase())
  const local = myRegions.length ? active.filter((w) => myRegions.includes(w.region.toLowerCase())) : []
  const others = myRegions.length ? active.filter((w) => !myRegions.includes(w.region.toLowerCase())) : active

  if (!active.length) {
    el.officialWarnings.innerHTML = '<p class="no-warnings">Няма активни официални предупреждения в момента.</p>'
    return
  }

  const shown = warningsExpanded ? active : local
  const cardsHtml = shown.length
    ? shown.map(warningCardHtml).join('')
    : `<p class="no-warnings">Няма активни предупреждения за ${escapeHtml(state.location?.name ?? 'твоя регион')} в момента.</p>`

  const toggleHtml = others.length
    ? `<button id="warnings-toggle" class="warnings-toggle">${warningsExpanded ? '⌃ Скрий останалите' : `⌄ Виж всички за България (${active.length})`}</button>`
    : ''

  el.officialWarnings.innerHTML = cardsHtml + toggleHtml

  const toggleBtn = document.getElementById('warnings-toggle')
  if (toggleBtn) {
    toggleBtn.addEventListener('click', () => {
      warningsExpanded = !warningsExpanded
      renderOfficialWarnings(lastWarnings)
    })
  }
}

window.addEventListener('resize', () => map.invalidateSize())
