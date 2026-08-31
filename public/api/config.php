<?php

$envKey = getenv('EOSDA_API_KEY');
$apiKey = (is_string($envKey) && trim($envKey) !== '') ? trim($envKey) : '';

if ($apiKey === '') {
    $docRoot = $_SERVER['DOCUMENT_ROOT'] ?? '';
    if (is_string($docRoot) && $docRoot !== '') {
        // Hostinger Shared costuma ter diferentes layouts:
        // - /home/uXXXX/domains/exemplo.com/public_html
        // - /home/uXXXX/public_html
        // O arquivo pode estar na pasta do domínio (um nível acima do public_html)
        // ou no diretório HOME do usuário. Para tornar o deploy resiliente, procura
        // "eosda_api_key.txt" subindo alguns níveis a partir do DOCUMENT_ROOT.
        $cursor = rtrim(dirname($docRoot), "/\\");
        for ($i = 0; $i < 5 && is_string($cursor) && $cursor !== ''; $i++) {
            $secretPath = $cursor . DIRECTORY_SEPARATOR . 'eosda_api_key.txt';
            if (is_file($secretPath)) {
                $apiKey = trim((string) file_get_contents($secretPath));
                break;
            }

            $parent = dirname($cursor);
            if (!is_string($parent) || $parent === $cursor) break;
            $cursor = rtrim($parent, "/\\");
        }
    }
}

return [
    'api_key' => $apiKey,
    'base_url' => 'https://api-connect.eos.com',
    'timeout_seconds' => 45,
];
