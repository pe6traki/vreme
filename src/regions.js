// Bulgaria's 28 oblasti, with every identifier the app's data sources use for them:
// - `name`: the English region name MeteoAlarm uses in `areaDesc`
// - `nuts3`: the NUTS3 code MeteoAlarm carries in <cap:geocode> (more stable than the name)
// - `iso`: the ISO 3166-2 code OpenStreetMap/Nominatim returns for reverse-geocoded GPS points
// - `geonamesId`: the `admin1_id` Open-Meteo's geocoder returns for search results
// Matching a place by its actual administrative membership is exact; the oblast center
// coordinates are only a last-resort fallback when no source could tell us the oblast.
export const OBLASTS = [
  { name: 'Blagoevgrad', bg: 'Благоевград', nuts3: 'BG413', iso: 'BG-01', geonamesId: 733192, lat: 42.0167, lon: 23.1 },
  { name: 'Burgas', bg: 'Бургас', nuts3: 'BG341', iso: 'BG-02', geonamesId: 732771, lat: 42.5048, lon: 27.4626 },
  { name: 'Varna', bg: 'Варна', nuts3: 'BG331', iso: 'BG-03', geonamesId: 726051, lat: 43.2141, lon: 27.9147 },
  { name: 'Veliko Tarnovo', bg: 'Велико Търново', nuts3: 'BG321', iso: 'BG-04', geonamesId: 864561, lat: 43.0757, lon: 25.6172 },
  { name: 'Vidin', bg: 'Видин', nuts3: 'BG311', iso: 'BG-05', geonamesId: 864562, lat: 43.991, lon: 22.8763 },
  { name: 'Vratsa', bg: 'Враца', nuts3: 'BG313', iso: 'BG-06', geonamesId: 725713, lat: 43.2083, lon: 23.5556 },
  { name: 'Gabrovo', bg: 'Габрово', nuts3: 'BG322', iso: 'BG-07', geonamesId: 864552, lat: 42.8747, lon: 25.3188 },
  { name: 'Dobrich', bg: 'Добрич', nuts3: 'BG332', iso: 'BG-08', geonamesId: 726419, lat: 43.5667, lon: 27.8333 },
  { name: 'Kardzhali', bg: 'Кърджали', nuts3: 'BG425', iso: 'BG-09', geonamesId: 864553, lat: 41.65, lon: 25.3833 },
  { name: 'Kyustendil', bg: 'Кюстендил', nuts3: 'BG415', iso: 'BG-10', geonamesId: 864554, lat: 42.2833, lon: 22.69 },
  { name: 'Lovech', bg: 'Ловеч', nuts3: 'BG315', iso: 'BG-11', geonamesId: 729560, lat: 43.1367, lon: 24.7167 },
  { name: 'Montana', bg: 'Монтана', nuts3: 'BG312', iso: 'BG-12', geonamesId: 453753, lat: 43.4125, lon: 23.225 },
  { name: 'Pazardzhik', bg: 'Пазарджик', nuts3: 'BG423', iso: 'BG-13', geonamesId: 728379, lat: 42.1928, lon: 24.3339 },
  { name: 'Pernik', bg: 'Перник', nuts3: 'BG414', iso: 'BG-14', geonamesId: 728331, lat: 42.6053, lon: 23.0375 },
  { name: 'Pleven', bg: 'Плевен', nuts3: 'BG314', iso: 'BG-15', geonamesId: 728204, lat: 43.417, lon: 24.6067 },
  { name: 'Plovdiv', bg: 'Пловдив', nuts3: 'BG421', iso: 'BG-16', geonamesId: 728194, lat: 42.1354, lon: 24.7453 },
  { name: 'Razgrad', bg: 'Разград', nuts3: 'BG324', iso: 'BG-17', geonamesId: 453751, lat: 43.5333, lon: 26.5167 },
  { name: 'Ruse', bg: 'Русе', nuts3: 'BG323', iso: 'BG-18', geonamesId: 727524, lat: 43.8564, lon: 25.9704 },
  { name: 'Silistra', bg: 'Силистра', nuts3: 'BG325', iso: 'BG-19', geonamesId: 864556, lat: 44.1167, lon: 27.2667 },
  { name: 'Sliven', bg: 'Сливен', nuts3: 'BG342', iso: 'BG-20', geonamesId: 864557, lat: 42.6667, lon: 26.3167 },
  { name: 'Smolyan', bg: 'Смолян', nuts3: 'BG424', iso: 'BG-21', geonamesId: 864558, lat: 41.5767, lon: 24.7139 },
  { name: 'Sofia-city', bg: 'София-град', nuts3: 'BG411', iso: 'BG-22', geonamesId: 731061, lat: 42.6977, lon: 23.3219 },
  { name: 'Sofia-region', bg: 'Софийска област', nuts3: 'BG412', iso: 'BG-23', geonamesId: 727012, lat: 42.9048, lon: 23.7887 },
  { name: 'Stara Zagora', bg: 'Стара Загора', nuts3: 'BG344', iso: 'BG-24', geonamesId: 864559, lat: 42.4258, lon: 25.6345 },
  { name: 'Targovishte', bg: 'Търговище', nuts3: 'BG334', iso: 'BG-25', geonamesId: 864560, lat: 43.25, lon: 26.5667 },
  { name: 'Haskovo', bg: 'Хасково', nuts3: 'BG422', iso: 'BG-26', geonamesId: 730436, lat: 41.9344, lon: 25.5551 },
  { name: 'Shumen', bg: 'Шумен', nuts3: 'BG333', iso: 'BG-27', geonamesId: 864555, lat: 43.2712, lon: 26.9223 },
  { name: 'Yambol', bg: 'Ямбол', nuts3: 'BG343', iso: 'BG-28', geonamesId: 864563, lat: 42.4833, lon: 26.5 },
]

// Sofia-city (the capital) and Sofia-region (the surrounding oblast) are administratively
// separate, but weather systems don't respect that line — showing one without the other
// would hide a relevant warning just because it landed on the "wrong" side of the city limit.
const RELATED_REGIONS = {
  'Sofia-city': ['Sofia-city', 'Sofia-region'],
  'Sofia-region': ['Sofia-region', 'Sofia-city'],
}

const BY_NAME = new Map(OBLASTS.map((o) => [o.name.toLowerCase(), o]))

export function oblastByName(name) {
  return name ? (BY_NAME.get(String(name).toLowerCase()) ?? null) : null
}

export function oblastByNuts3(code) {
  return code ? (OBLASTS.find((o) => o.nuts3 === code) ?? null) : null
}

export function oblastByIso(code) {
  return code ? (OBLASTS.find((o) => o.iso === code) ?? null) : null
}

export function oblastByGeonamesId(id) {
  return id != null ? (OBLASTS.find((o) => o.geonamesId === Number(id)) ?? null) : null
}

// Matches the Bulgarian admin1 text the geocoders return ("Област Пловдив", "Пловдив",
// "Софийска област", "София-град", "Област София град") to an oblast.
export function oblastByBulgarianName(text) {
  if (!text) return null
  const t = String(text).toLowerCase().replace(/област/g, '').replace(/[-\s]+/g, ' ').trim()
  if (t === 'софийска') return oblastByName('Sofia-region')
  if (t === 'софия град' || t === 'столична') return oblastByName('Sofia-city')
  return OBLASTS.find((o) => o.bg.toLowerCase() === t) ?? null
}

// Rough bounding box of Bulgaria — only used to decide whether the nearest-center
// fallback is meaningful at all (it must never assign a Bulgarian oblast to London).
function isInsideBulgariaBox(lat, lon) {
  return lat >= 41.23 && lat <= 44.22 && lon >= 22.35 && lon <= 28.62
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

// Last resort when no geocoder told us the oblast: nearest oblast center. This is wrong
// near oblast borders (e.g. Лом is closer to Видин than to Монтана), so it's only used
// when nothing better is available, and never outside Bulgaria.
export function nearestOblast(lat, lon) {
  if (lat == null || lon == null || !isInsideBulgariaBox(lat, lon)) return null
  let nearest = null
  let nearestDist = Infinity
  for (const o of OBLASTS) {
    const dist = haversineKm(lat, lon, o.lat, o.lon)
    if (dist < nearestDist) {
      nearestDist = dist
      nearest = o
    }
  }
  return nearest
}

// The oblasti whose MeteoAlarm warnings apply to a location in the given oblast.
export function warningOblastsFor(oblastName) {
  const own = oblastByName(oblastName)
  if (!own) return []
  return (RELATED_REGIONS[own.name] ?? [own.name]).map(oblastByName).filter(Boolean)
}
