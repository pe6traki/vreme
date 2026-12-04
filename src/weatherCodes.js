// WMO weather interpretation codes: https://open-meteo.com/en/docs
export const WEATHER_CODES = {
  0: { desc: 'Ясно небе', icon: '☀️' },
  1: { desc: 'Предимно ясно', icon: '🌤️' },
  2: { desc: 'Частично облачно', icon: '⛅' },
  3: { desc: 'Облачно', icon: '☁️' },
  45: { desc: 'Мъгла', icon: '🌫️' },
  48: { desc: 'Заскрежаваща мъгла', icon: '🌫️' },
  51: { desc: 'Слаб ръмеж', icon: '🌦️', rain: true },
  53: { desc: 'Умерен ръмеж', icon: '🌦️', rain: true },
  55: { desc: 'Силен ръмеж', icon: '🌧️', rain: true },
  56: { desc: 'Мразовит ръмеж', icon: '🌧️', rain: true },
  57: { desc: 'Силен мразовит ръмеж', icon: '🌧️', rain: true },
  61: { desc: 'Слаб дъжд', icon: '🌦️', rain: true },
  63: { desc: 'Умерен дъжд', icon: '🌧️', rain: true },
  65: { desc: 'Силен дъжд', icon: '🌧️', rain: true },
  66: { desc: 'Мразовит дъжд', icon: '🌧️', rain: true },
  67: { desc: 'Силен мразовит дъжд', icon: '🌧️', rain: true },
  71: { desc: 'Слаб снеговалеж', icon: '🌨️', snow: true },
  73: { desc: 'Умерен снеговалеж', icon: '🌨️', snow: true },
  75: { desc: 'Силен снеговалеж', icon: '❄️', snow: true },
  77: { desc: 'Снежни зърна', icon: '❄️', snow: true },
  80: { desc: 'Слаби превалявания', icon: '🌦️', rain: true },
  81: { desc: 'Умерени превалявания', icon: '🌧️', rain: true },
  82: { desc: 'Силни превалявания', icon: '⛈️', rain: true },
  85: { desc: 'Снежни превалявания', icon: '🌨️', snow: true },
  86: { desc: 'Силни снежни превалявания', icon: '❄️', snow: true },
  95: { desc: 'Гръмотевична буря', icon: '⛈️', thunder: true, rain: true },
  96: { desc: 'Гръмотевична буря с градушка', icon: '⛈️', thunder: true, rain: true },
  99: { desc: 'Силна гръмотевична буря с градушка', icon: '⛈️', thunder: true, rain: true },
}

// Icons that show a sun get a night variant, so a clear evening isn't shown as ☀️.
const NIGHT_ICONS = {
  0: '🌙',
  1: '🌙',
  2: '☁️',
  51: '🌧️',
  53: '🌧️',
  61: '🌧️',
  80: '🌧️',
}

// `isDay` is Open-Meteo's is_day flag (1 = day, 0 = night); omit it to get the day icon.
export function weatherInfo(code, isDay = 1) {
  const info = WEATHER_CODES[code] ?? { desc: 'Няма данни', icon: '❓' }
  if (isDay === 0 && NIGHT_ICONS[code]) return { ...info, icon: NIGHT_ICONS[code] }
  return info
}

const DIRECTIONS = ['С', 'ССИ', 'СИ', 'ИСИ', 'И', 'ИЮИ', 'ЮИ', 'ЮЮИ', 'Ю', 'ЮЮЗ', 'ЮЗ', 'ЗЮЗ', 'З', 'ЗСЗ', 'СЗ', 'ССЗ']

export function degToCompass(deg) {
  if (deg == null) return '—'
  const idx = Math.round(deg / 22.5) % 16
  return DIRECTIONS[idx]
}
