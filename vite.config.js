import { defineConfig } from 'vite'

// Приложението ще виси в поддиректория (напр. https://твоя-домейн.com/vreme/).
// Ако смениш поддиректорията, промени стойността по-долу да съвпада точно (с водещо и завършващо "/").
const BASE = '/vreme/'

const METEOALARM_FEED_URL = 'https://feeds.meteoalarm.org/feeds/meteoalarm-legacy-atom-bulgaria'
const SEVERITY_COLOR = { Moderate: 'yellow', Severe: 'orange', Extreme: 'red' }

// The MeteoAlarm feed has no CORS headers, so the browser can't fetch it directly.
// In production, meteoalarm.php (in public/) does this same fetch+parse server-side.
// This dev-only middleware mirrors that exact behavior so `npm run dev` can preview
// the warnings feed locally without needing PHP installed.
function meteoalarmDevProxy() {
  return {
    name: 'meteoalarm-dev-proxy',
    configureServer(server) {
      server.middlewares.use(`${BASE}meteoalarm.php`, async (req, res) => {
        try {
          const xml = await fetch(METEOALARM_FEED_URL).then((r) => r.text())
          const now = Date.now()
          const warnings = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)]
            .map(([, block]) => {
              const get = (tag) => block.match(new RegExp(`<cap:${tag}>([\\s\\S]*?)</cap:${tag}>`))?.[1]?.trim() ?? ''
              const nuts3 = block.match(/<valueName>NUTS3<\/valueName>\s*<value>([^<]*)<\/value>/)?.[1]?.trim() ?? ''
              const severity = get('severity')
              return {
                status: get('status'),
                messageType: get('message_type') || get('msgType'),
                region: get('areaDesc'),
                nuts3,
                event: get('event'),
                title: block.match(/<title>([\s\S]*?)<\/title>/)?.[1]?.trim() ?? '',
                severity,
                color: SEVERITY_COLOR[severity] ?? 'yellow',
                onset: get('onset'),
                expires: get('expires'),
              }
            })
            // Same filtering as meteoalarm.php: no test messages, cancellations, green levels or expired bulletins.
            .filter((w) => (!w.status || w.status === 'Actual') && w.messageType.toLowerCase() !== 'cancel')
            .filter((w) => w.severity !== 'Minor' && !(w.expires && new Date(w.expires).getTime() < now))
            .map(({ status, messageType, ...w }) => w)
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.end(JSON.stringify({ warnings, updated: new Date().toISOString(), stale: false }))
        } catch {
          res.statusCode = 502
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.end(JSON.stringify({ error: 'dev-proxy-failed' }))
        }
      })
    },
  }
}

export default defineConfig({
  base: BASE,
  plugins: [meteoalarmDevProxy()],
})
