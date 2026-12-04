import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png'
import markerIcon from 'leaflet/dist/images/marker-icon.png'
import markerShadow from 'leaflet/dist/images/marker-shadow.png'
import { fetchRadarFrames, fetchWindGrid } from './api.js'

L.Icon.Default.mergeOptions({
  iconRetinaUrl: markerIcon2x,
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
})

const RADAR_COLOR_SCHEME = 4 // "Original" color scheme
const RADAR_OPTIONS = '1_1' // smooth_snow
const WIND_GRID_SIZE = 3 // 3x3 points across the visible map area — a coarser grid reads as a coherent flow, not noise
const WIND_RELOAD_DEBOUNCE_MS = 700

// Leaflet lets the map scroll past the antimeridian, so visible longitudes can fall outside
// ±180° (and latitudes near the poles beyond what the forecast API accepts) — normalize both.
function wrapLon(lon) {
  return ((((lon + 180) % 360) + 360) % 360) - 180
}

function clampLat(lat) {
  return Math.max(-85, Math.min(85, lat))
}

function buildWindGrid(bounds, size) {
  const sw = bounds.getSouthWest()
  const ne = bounds.getNorthEast()
  const latStep = (ne.lat - sw.lat) / (size + 1)
  const lonStep = (ne.lng - sw.lng) / (size + 1)
  const points = []
  for (let i = 1; i <= size; i++) {
    for (let j = 1; j <= size; j++) {
      const lat = sw.lat + latStep * i
      const lon = sw.lng + lonStep * j
      // `mapLat/mapLon` place the arrow where it is on screen; `lat/lon` is what gets requested.
      points.push({ lat: clampLat(lat), lon: wrapLon(lon), mapLat: lat, mapLon: lon })
    }
  }
  return points
}

// Thresholds tuned for ~700hPa wind speeds, which run well above surface (10m) wind.
function windLevel(speed) {
  if (speed < 30) return 'weak'
  if (speed < 60) return 'medium'
  return 'strong'
}

function windIcon(speed, dir) {
  const rotate = (dir ?? 0) + 180
  const html = `<svg class="wind-arrow-svg wind-${windLevel(speed)}" width="22" height="22" viewBox="0 0 24 24" style="transform: rotate(${rotate}deg)"><path d="M12 2 L18 17 L12 13 L6 17 Z" /></svg>`
  return L.divIcon({ html, className: 'wind-marker-icon', iconSize: [22, 22], iconAnchor: [11, 11] })
}

export class WeatherMap {
  constructor(elementId) {
    this.map = L.map(elementId, { zoomControl: true }).setView([42.6977, 23.3219], 7)
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap сътрудници',
      maxZoom: 19,
    }).addTo(this.map)

    this.marker = null
    this.radarLayers = []
    this.frames = []
    this.nowcastStartIndex = 0
    this.currentFrameIndex = 0
    this.playing = false
    this.timer = null

    this.onFrameChange = null
    this.onPlayStateChange = null

    this.windLayer = L.layerGroup().addTo(this.map)
    this.windEnabled = true
    this.windReloadTimer = null
    this.windRequestId = 0
    this.map.on('moveend zoomend', () => {
      if (this.windEnabled) this.scheduleWindReload()
    })
  }

  setLocation(lat, lon, label) {
    // setView fires moveend, which already (re)loads the wind field through scheduleWindReload.
    this.map.setView([lat, lon], 9)
    if (this.marker) this.marker.remove()
    this.marker = L.marker([lat, lon]).addTo(this.map)
    if (label) {
      // Pass a DOM node, not a string: Leaflet inserts string popups as HTML.
      const content = document.createElement('div')
      content.textContent = label
      this.marker.bindPopup(content).openPopup()
    }
  }

  async loadRadar() {
    this.stop()
    this.clearRadarLayers()
    try {
      const { host, frames, nowcastStartIndex } = await fetchRadarFrames()
      this.host = host
      this.frames = frames
      this.nowcastStartIndex = nowcastStartIndex
      this.currentFrameIndex = Math.max(0, nowcastStartIndex - 1) // latest observed frame
      this.frames.forEach(() => this.radarLayers.push(null))
      this.showFrame(this.currentFrameIndex)
      return { count: this.frames.length, nowcastStartIndex }
    } catch (err) {
      console.error(err)
      return { count: 0, nowcastStartIndex: 0, error: err }
    }
  }

  clearRadarLayers() {
    this.radarLayers.forEach((layer) => layer && this.map.removeLayer(layer))
    this.radarLayers = []
    this.frames = []
  }

  tileUrlFor(frame) {
    return `${this.host}${frame.path}/256/{z}/{x}/{y}/${RADAR_COLOR_SCHEME}/${RADAR_OPTIONS}.png`
  }

  showFrame(index) {
    if (!this.frames.length) return
    this.currentFrameIndex = ((index % this.frames.length) + this.frames.length) % this.frames.length
    this.radarLayers.forEach((layer, i) => {
      if (layer) layer.setOpacity(i === this.currentFrameIndex ? 0.7 : 0)
    })
    const layer = this.radarLayers[this.currentFrameIndex]
    if (!layer) {
      const frame = this.frames[this.currentFrameIndex]
      const newLayer = L.tileLayer(this.tileUrlFor(frame), { opacity: 0.7, zIndex: 5, maxNativeZoom: 7 })
      newLayer.addTo(this.map)
      this.radarLayers[this.currentFrameIndex] = newLayer
    }
    if (this.onFrameChange) {
      const frame = this.frames[this.currentFrameIndex]
      this.onFrameChange({
        index: this.currentFrameIndex,
        time: frame.time,
        isForecast: this.currentFrameIndex >= this.nowcastStartIndex,
        total: this.frames.length,
      })
    }
  }

  next() {
    this.showFrame(this.currentFrameIndex + 1)
  }

  play() {
    if (this.playing || !this.frames.length) return
    this.playing = true
    this.timer = setInterval(() => this.next(), 600)
    this.onPlayStateChange?.(true)
  }

  stop() {
    const wasPlaying = this.playing
    this.playing = false
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    // Also fires when a refresh stops the animation, so the button never says "Пауза" while stopped.
    if (wasPlaying) this.onPlayStateChange?.(false)
  }

  toggle() {
    if (this.playing) this.stop()
    else this.play()
    return this.playing
  }

  invalidateSize() {
    this.map.invalidateSize()
  }

  scheduleWindReload() {
    clearTimeout(this.windReloadTimer)
    this.windReloadTimer = setTimeout(() => this.loadWindField(), WIND_RELOAD_DEBOUNCE_MS)
  }

  async loadWindField() {
    const requestId = ++this.windRequestId
    const points = buildWindGrid(this.map.getBounds(), WIND_GRID_SIZE)
    try {
      const data = await fetchWindGrid(points)
      // A newer request (the map moved again meanwhile) owns the layer now.
      if (requestId !== this.windRequestId) return
      this.windLayer.clearLayers()
      data.forEach((p, i) => {
        if (p.speed == null || p.dir == null) return
        L.marker([points[i].mapLat, points[i].mapLon], { icon: windIcon(p.speed, p.dir), interactive: false }).addTo(
          this.windLayer
        )
      })
    } catch (err) {
      if (requestId === this.windRequestId) this.windLayer.clearLayers() // don't leave stale arrows
      console.error(err)
    }
  }

  async toggleWind() {
    this.windEnabled = !this.windEnabled
    if (this.windEnabled) {
      this.windLayer.addTo(this.map)
      await this.loadWindField()
    } else {
      this.map.removeLayer(this.windLayer)
    }
    return this.windEnabled
  }
}
