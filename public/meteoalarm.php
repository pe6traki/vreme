<?php
// Proxies MeteoAlarm's free, no-key CAP/Atom feed for Bulgaria (feeds.meteoalarm.org has
// no CORS headers, so the browser can't fetch it directly) and reduces it to the fields
// the app needs: region (+ its NUTS3 code), hazard, severity color, and the valid time window.
header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');

const FEED_URL = 'https://feeds.meteoalarm.org/feeds/meteoalarm-legacy-atom-bulgaria';
const CACHE_FILE = __DIR__ . '/.meteoalarm-cache.json';
const CACHE_TTL_SECONDS = 600;
const ATOM_NS = 'http://www.w3.org/2005/Atom';
const CAP_NS = 'urn:oasis:names:tc:emergency:cap:1.2';
// MeteoAlarm awareness levels: Minor = green (no warning), Moderate = yellow,
// Severe = orange, Extreme = red.
const SEVERITY_COLOR = ['Moderate' => 'yellow', 'Severe' => 'orange', 'Extreme' => 'red'];

// Serves the last good result when MeteoAlarm can't be reached, flagged as stale so the
// app can tell the user the data may be out of date.
function respond_from_cache_or_fail(int $httpCode, string $message): void
{
    $cached = file_exists(CACHE_FILE) ? json_decode((string) file_get_contents(CACHE_FILE), true) : null;
    if (is_array($cached)) {
        $cached['stale'] = true;
        echo json_encode($cached, JSON_UNESCAPED_UNICODE);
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
    $context = stream_context_create(['http' => [
        'timeout' => 10,
        'user_agent' => 'vreme-app/1.0',
        'ignore_errors' => true, // return the body on 4xx/5xx too, so the status can be checked below
    ]]);
    $body = @file_get_contents($url, false, $context);
    if ($body === false) {
        return false;
    }
    $headers = function_exists('http_get_last_response_headers')
        ? (http_get_last_response_headers() ?? [])
        : ($http_response_header ?? []);
    $status = isset($headers[0]) && preg_match('#^HTTP/\S+\s+(\d{3})#', $headers[0], $m) ? (int) $m[1] : 0;
    return $status === 200 ? $body : false;
}

// Write to a temp file and rename: a request reading the cache never sees a half-written file.
function write_cache(string $json): void
{
    $tmp = CACHE_FILE . '.' . getmypid() . '.tmp';
    if (@file_put_contents($tmp, $json) !== false) {
        @rename($tmp, CACHE_FILE);
    }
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

$now = time();
$warnings = [];
foreach ($feed->entry as $entry) {
    $cap = $entry->children(CAP_NS);

    // Skip test/exercise messages and cancellations — a cancelled warning must not show as active.
    $status = (string) $cap->status;
    if ($status !== '' && $status !== 'Actual') {
        continue;
    }
    $messageType = (string) ($cap->message_type ?? '') ?: (string) ($cap->msgType ?? '');
    if (strcasecmp($messageType, 'Cancel') === 0) {
        continue;
    }

    $severity = (string) $cap->severity;
    if ($severity === 'Minor') {
        continue; // green: no warning in effect
    }

    // The feed keeps bulletins around after they expire.
    $expires = (string) $cap->expires;
    $expiresTs = $expires !== '' ? strtotime($expires) : false;
    if ($expiresTs !== false && $expiresTs < $now) {
        continue;
    }

    $nuts3 = '';
    foreach ($cap->geocode as $geocode) {
        $parts = $geocode->children(ATOM_NS);
        if ((string) $parts->valueName === 'NUTS3') {
            $nuts3 = (string) $parts->value;
            break;
        }
    }

    $warnings[] = [
        'region' => (string) $cap->areaDesc,
        'nuts3' => $nuts3,
        'event' => (string) $cap->event,
        'title' => (string) $entry->title,
        'severity' => $severity,
        // An unknown severity still shows (as yellow) rather than silently hiding a warning.
        'color' => SEVERITY_COLOR[$severity] ?? 'yellow',
        'onset' => (string) $cap->onset,
        'expires' => $expires,
    ];
}

$rank = ['red' => 3, 'orange' => 2, 'yellow' => 1];
usort($warnings, function ($a, $b) use ($rank) {
    $byRank = ($rank[$b['color']] ?? 0) <=> ($rank[$a['color']] ?? 0);
    return $byRank !== 0 ? $byRank : strcmp($a['onset'], $b['onset']);
});

$output = json_encode(['warnings' => $warnings, 'updated' => gmdate('c'), 'stale' => false], JSON_UNESCAPED_UNICODE);
write_cache($output);
echo $output;
