<?php
// Proxies MeteoAlarm's free, no-key CAP/Atom feed for Bulgaria (feeds.meteoalarm.org has
// no CORS headers, so the browser can't fetch it directly) and reduces it to the fields
// the app needs: region, hazard, severity color, and the valid time window.
header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');

const FEED_URL = 'https://feeds.meteoalarm.org/feeds/meteoalarm-legacy-atom-bulgaria';
const CACHE_FILE = __DIR__ . '/.meteoalarm-cache.json';
const CACHE_TTL_SECONDS = 600;
const SEVERITY_COLOR = ['Moderate' => 'yellow', 'Severe' => 'orange', 'Extreme' => 'red'];

function respond_from_cache_or_fail(int $httpCode, string $message): void
{
    if (file_exists(CACHE_FILE)) {
        readfile(CACHE_FILE);
        exit;
    }
    http_response_code($httpCode);
    echo json_encode(['error' => $message], JSON_UNESCAPED_UNICODE);
    exit;
}

function fetch_feed(string $url): string|false
{
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 10,
            CURLOPT_USERAGENT => 'vreme-app/1.0',
        ]);
        $result = curl_exec($ch);
        $ok = $result !== false && curl_getinfo($ch, CURLINFO_HTTP_CODE) === 200;
        curl_close($ch);
        return $ok ? $result : false;
    }
    return @file_get_contents($url);
}

if (file_exists(CACHE_FILE) && (time() - filemtime(CACHE_FILE)) < CACHE_TTL_SECONDS) {
    readfile(CACHE_FILE);
    exit;
}

$xml = fetch_feed(FEED_URL);
if ($xml === false) {
    respond_from_cache_or_fail(502, 'Неуспешно зареждане на предупрежденията');
}

$feed = @simplexml_load_string($xml, 'SimpleXMLElement', LIBXML_NOCDATA);
if ($feed === false) {
    respond_from_cache_or_fail(502, 'Неуспешен разбор на данните');
}

$warnings = [];
foreach ($feed->entry as $entry) {
    $cap = $entry->children('urn:oasis:names:tc:emergency:cap:1.2');
    $severity = (string) $cap->severity;
    $warnings[] = [
        'region' => (string) $cap->areaDesc,
        'event' => (string) $cap->event,
        'severity' => $severity,
        'color' => SEVERITY_COLOR[$severity] ?? 'yellow',
        'onset' => (string) $cap->onset,
        'expires' => (string) $cap->expires,
    ];
}

$rank = ['red' => 3, 'orange' => 2, 'yellow' => 1];
usort($warnings, function ($a, $b) use ($rank) {
    $byRank = ($rank[$b['color']] ?? 0) <=> ($rank[$a['color']] ?? 0);
    return $byRank !== 0 ? $byRank : strcmp($a['onset'], $b['onset']);
});

$output = json_encode(['warnings' => $warnings, 'updated' => gmdate('c')], JSON_UNESCAPED_UNICODE);
file_put_contents(CACHE_FILE, $output);
echo $output;
