<?php

$configPath = __DIR__ . '/config.php';
$config = is_file($configPath) ? require $configPath : [];
$apiKey = $config['api_key'] ?? '';
$baseUrl = rtrim($config['base_url'] ?? 'https://api-connect.eos.com', '/');
$timeoutSeconds = (int)($config['timeout_seconds'] ?? 45);

header('Content-Type: application/json; charset=utf-8');

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
    http_response_code(204);
    exit;
}

$requestMethod = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$requestPath = get_request_path();
$rawBody = file_get_contents('php://input');

if ($requestPath === '/health' && $requestMethod === 'GET') {
    respond_json(200, ['ok' => true, 'runtime' => 'php', 'api_key_configured' => $apiKey !== '']);
}

if ($apiKey === '') {
    respond_json(500, ['error' => 'EOSDA API key ausente em api/config.php']);
}

if ($requestMethod === 'GET' && preg_match('#^/terrain/([^/]+)/([^/]+)$#', $requestPath, $matches)) {
    $targetUrl = $baseUrl . '/api/render/terrain/point/' . rawurlencode($matches[1]) . '/' . rawurlencode($matches[2]) . '?api_key=' . rawurlencode($apiKey);
    proxy_and_respond($targetUrl, 'GET', [
        'x-api-key: ' . $apiKey,
    ]);
}

if ($requestPath === '/search/sentinel2' && $requestMethod === 'POST') {
    $targetUrl = $baseUrl . '/api/lms/search/v2/sentinel2';
    proxy_and_respond($targetUrl, 'POST', [
        'Content-Type: text/plain',
        'x-api-key: ' . $apiKey,
    ], $rawBody);
}

if ($requestPath === '/statistics' && $requestMethod === 'POST') {
    $targetUrl = $baseUrl . '/api/gdw/api?api_key=' . rawurlencode($apiKey);
    proxy_and_respond($targetUrl, 'POST', [
        'Content-Type: application/json',
        'x-api-key: ' . $apiKey,
    ], $rawBody);
}

if ($requestMethod === 'GET' && preg_match('#^/poll/([^/]+)$#', $requestPath, $matches)) {
    $targetUrl = $baseUrl . '/api/gdw/api/' . rawurlencode($matches[1]) . '?api_key=' . rawurlencode($apiKey);
    proxy_and_respond($targetUrl, 'GET', [
        'x-api-key: ' . $apiKey,
    ]);
}

if ($requestPath === '/field' && $requestMethod === 'POST') {
    $targetUrl = $baseUrl . '/field-management?api_key=' . rawurlencode($apiKey);
    proxy_and_respond($targetUrl, 'POST', [
        'Content-Type: application/json',
        'x-api-key: ' . $apiKey,
    ], $rawBody);
}

respond_json(404, ['error' => 'Rota nao encontrada', 'path' => $requestPath, 'method' => $requestMethod]);

function get_request_path()
{
    $uriPath = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
    $basePath = rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/api/index.php')), '/');

    if ($basePath !== '' && $basePath !== '/' && strpos($uriPath, $basePath) === 0) {
        $uriPath = substr($uriPath, strlen($basePath));
    }

    if ($uriPath === '' || $uriPath === false) {
        return '/';
    }

    return '/' . ltrim($uriPath, '/');
}

function proxy_and_respond($targetUrl, $method, $headers = [], $body = null)
{
    global $timeoutSeconds;

    $ch = curl_init($targetUrl);
    curl_setopt_array($ch, [
        CURLOPT_CUSTOMREQUEST => $method,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HEADER => true,
        CURLOPT_TIMEOUT => $timeoutSeconds,
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_HTTPHEADER => $headers,
    ]);

    if ($body !== null && $body !== '') {
        curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
    }

    $response = curl_exec($ch);

    if ($response === false) {
        $error = curl_error($ch);
        curl_close($ch);
        respond_json(500, ['error' => $error !== '' ? $error : 'Falha na requisicao cURL']);
    }

    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $headerSize = (int) curl_getinfo($ch, CURLINFO_HEADER_SIZE);
    $rawHeaders = substr($response, 0, $headerSize);
    $responseBody = substr($response, $headerSize);
    curl_close($ch);

    $contentType = extract_content_type($rawHeaders);
    if ($contentType !== '') {
        header('Content-Type: ' . $contentType);
    }

    http_response_code($status > 0 ? $status : 200);
    echo $responseBody;
    exit;
}

function extract_content_type($rawHeaders)
{
    $lines = preg_split("/\r\n|\n|\r/", $rawHeaders);
    foreach ($lines as $line) {
        if (stripos($line, 'Content-Type:') === 0) {
            return trim(substr($line, strlen('Content-Type:')));
        }
    }

    return '';
}

function respond_json($status, $payload)
{
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}
