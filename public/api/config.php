<?php

$envKey = getenv('EOSDA_API_KEY');
$apiKey = (is_string($envKey) && trim($envKey) !== '') ? trim($envKey) : '';

if ($apiKey === '') {
    $docRoot = $_SERVER['DOCUMENT_ROOT'] ?? '';
    if (is_string($docRoot) && $docRoot !== '') {
        $secretPath = rtrim(dirname($docRoot), "/\\") . DIRECTORY_SEPARATOR . 'eosda_api_key.txt';
        if (is_file($secretPath)) {
            $apiKey = trim((string) file_get_contents($secretPath));
        }
    }
}

return [
    'api_key' => $apiKey,
    'base_url' => 'https://api-connect.eos.com',
    'timeout_seconds' => 45,
];
