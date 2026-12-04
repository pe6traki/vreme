// Date/time formatting in the *forecast location's* time zone.
//
// The forecast is requested with timeformat=unixtime, so every timestamp is an exact instant.
// Formatting those instants with Intl in the location's IANA time zone gives the right local
// clock time even when the device is in another zone, and across a daylight-saving switch
// (Open-Meteo's ISO strings use one fixed UTC offset for the whole response, which is an hour
// off for every timestamp after the switch).

function safeFormatter(locale, timeZone, options) {
  try {
    return new Intl.DateTimeFormat(locale, { timeZone, ...options })
  } catch {
    // Unknown zone name — fall back to the device's zone rather than failing to render.
    return new Intl.DateTimeFormat(locale, options)
  }
}

export function createTimeFormat(timeZone) {
  const time = safeFormatter('bg-BG', timeZone, { hour: '2-digit', minute: '2-digit' })
  const weekday = safeFormatter('bg-BG', timeZone, { weekday: 'long' })
  const dayMonth = safeFormatter('bg-BG', timeZone, { day: '2-digit', month: '2-digit' })
  // en-CA formats as YYYY-MM-DD, which makes a sortable, comparable calendar-day key.
  const key = safeFormatter('en-CA', timeZone, { year: 'numeric', month: '2-digit', day: '2-digit' })

  return {
    time: (unixSec) => time.format(unixSec * 1000),
    weekday: (unixSec) => weekday.format(unixSec * 1000),
    dayMonth: (unixSec) => dayMonth.format(unixSec * 1000),
    dayKey: (unixSec) => key.format(unixSec * 1000),
  }
}

// Whole calendar days from day key `a` to day key `b` (both YYYY-MM-DD).
export function daysBetween(a, b) {
  const toUtc = (k) => {
    const [y, m, d] = k.split('-').map(Number)
    return Date.UTC(y, m - 1, d)
  }
  return Math.round((toUtc(b) - toUtc(a)) / 86400000)
}
