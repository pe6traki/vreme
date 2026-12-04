// Thunderstorm risk for one forecast hour, as a level 0–3 (none / low / moderate / high).
//
// CAPE (J/kg) is the energy available to a rising air parcel — the "fuel" for a thunderstorm.
// Below ~100 J/kg deep convection is practically impossible; the usual forecasting bands are
// 100–500 marginal, 500–1500 moderate and above 1500 strong instability.
// Instability alone doesn't make a storm: something has to trigger it, and the model's own
// precipitation chance is the best proxy for that here. When the model itself forecasts a
// thunderstorm (WMO codes 95–99), that counts as high risk regardless.

export const THUNDER_CODES = new Set([95, 96, 99])

export const STORM_LEVEL_LABEL = ['Няма', 'Нисък', 'Умерен', 'Висок']

const MIN_PRECIP_PROB = 15 // below this, nothing is expected to trigger convection
const CONFIDENT_PRECIP_PROB = 40 // below this, the CAPE-based level is lowered by one

function capeLevel(cape) {
  if (cape == null || cape < 100) return 0
  if (cape < 500) return 1
  if (cape < 1500) return 2
  return 3
}

export function stormLevel(hour) {
  if (THUNDER_CODES.has(hour.code)) return 3
  const precipProb = hour.precipProb ?? 0
  if (precipProb < MIN_PRECIP_PROB) return 0
  const level = capeLevel(hour.cape)
  return precipProb < CONFIDENT_PRECIP_PROB ? Math.max(0, level - 1) : level
}

// The hour with the highest storm level (ties broken by higher CAPE), or null if none has any risk.
export function peakStormHour(hours) {
  let peak = null
  let peakLevel = 0
  for (const h of hours) {
    const level = stormLevel(h)
    if (level > peakLevel || (level > 0 && level === peakLevel && (h.cape ?? 0) > (peak.cape ?? 0))) {
      peak = h
      peakLevel = level
    }
  }
  return peak ? { hour: peak, level: peakLevel } : null
}
