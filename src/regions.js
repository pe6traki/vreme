// Matches a lat/lon to the nearest Bulgarian oblast, keyed to the English region name
// MeteoAlarm's CAP feed uses in `areaDesc`. Coordinates are the oblast's administrative
// center — good enough for "which region's warnings are relevant here", and unlike
// geocoding's `admin1` text field (which Open-Meteo's reverse-geocode often fails to
// return at all), lat/lon is always available since it's the app's core input.
const OBLAST_CENTERS = [
  { areaDesc: 'Sofia-city', lat: 42.6977, lon: 23.3219 },
  { areaDesc: 'Sofia-region', lat: 42.9048, lon: 23.7887 },
  { areaDesc: 'Plovdiv', lat: 42.1354, lon: 24.7453 },
  { areaDesc: 'Varna', lat: 43.2141, lon: 27.9147 },
  { areaDesc: 'Burgas', lat: 42.5048, lon: 27.4626 },
  { areaDesc: 'Ruse', lat: 43.8564, lon: 25.9704 },
  { areaDesc: 'Smolyan', lat: 41.5767, lon: 24.7139 },
  { areaDesc: 'Pernik', lat: 42.6053, lon: 23.0375 },
  { areaDesc: 'Pazardzhik', lat: 42.1928, lon: 24.3339 },
  { areaDesc: 'Kyustendil', lat: 42.2833, lon: 22.69 },
  { areaDesc: 'Blagoevgrad', lat: 42.0167, lon: 23.1 },
  { areaDesc: 'Vidin', lat: 43.991, lon: 22.8763 },
  { areaDesc: 'Montana', lat: 43.4125, lon: 23.225 },
  { areaDesc: 'Vratsa', lat: 43.2083, lon: 23.5556 },
  { areaDesc: 'Pleven', lat: 43.417, lon: 24.6067 },
  { areaDesc: 'Lovech', lat: 43.1367, lon: 24.7167 },
  { areaDesc: 'Veliko Tarnovo', lat: 43.0757, lon: 25.6172 },
  { areaDesc: 'Gabrovo', lat: 42.8747, lon: 25.3188 },
  { areaDesc: 'Razgrad', lat: 43.5333, lon: 26.5167 },
  { areaDesc: 'Silistra', lat: 44.1167, lon: 27.2667 },
  { areaDesc: 'Dobrich', lat: 43.5667, lon: 27.8333 },
  { areaDesc: 'Shumen', lat: 43.2712, lon: 26.9223 },
  { areaDesc: 'Targovishte', lat: 43.25, lon: 26.5667 },
  { areaDesc: 'Sliven', lat: 42.6667, lon: 26.3167 },
  { areaDesc: 'Yambol', lat: 42.4833, lon: 26.5 },
  { areaDesc: 'Stara Zagora', lat: 42.4258, lon: 25.6345 },
  { areaDesc: 'Haskovo', lat: 41.9344, lon: 25.5551 },
  { areaDesc: 'Kardzhali', lat: 41.65, lon: 25.3833 },
]

// Sofia-city (the capital) and Sofia-region (the surrounding oblast) are administratively
// separate, but weather systems don't respect that line — showing one without the other
// would hide a relevant warning just because it landed on the "wrong" side of the city limit.
const RELATED_REGIONS = {
  'Sofia-city': ['Sofia-city', 'Sofia-region'],
  'Sofia-region': ['Sofia-region', 'Sofia-city'],
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371
  const dLat = ((lat2 - lat1) * Math.PI) / 180
  const dLon = ((lon2 - lon1) * Math.PI) / 180
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(a))
}

export function regionsForCoords(lat, lon) {
  if (lat == null || lon == null) return []
  let nearest = null
  let nearestDist = Infinity
  for (const center of OBLAST_CENTERS) {
    const dist = haversineKm(lat, lon, center.lat, center.lon)
    if (dist < nearestDist) {
      nearestDist = dist
      nearest = center
    }
  }
  return nearest ? (RELATED_REGIONS[nearest.areaDesc] ?? [nearest.areaDesc]) : []
}
