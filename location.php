<?php
header('Content-Type: application/json');
header('Cache-Control: private, no-store');
header('X-Content-Type-Options: nosniff');

// Behind a proxy, configure trusted client-IP restoration on the web server.
$ip = filter_var($_SERVER['REMOTE_ADDR'] ?? '', FILTER_VALIDATE_IP, FILTER_FLAG_GLOBAL_RANGE);
if ($ip === false) {
    http_response_code(503);
    echo '{"status":"unavailable"}';
    return;
}

$context = stream_context_create(['http' => ['timeout' => 3, 'follow_location' => 0]]);
$body = @file_get_contents('https://ipwho.is/' . rawurlencode($ip), false, $context);
$place = json_decode($body === false ? '' : $body, true);
if (($place['success'] ?? false) !== true || !is_numeric($place['latitude'] ?? null) || !is_numeric($place['longitude'] ?? null)) {
    http_response_code(502);
    echo '{"status":"unavailable"}';
    return;
}

echo json_encode([
    'lat' => (float) $place['latitude'], 'lon' => (float) $place['longitude'],
    'city' => $place['city'] ?? '', 'regionName' => $place['region'] ?? '', 'country' => $place['country'] ?? '',
]);