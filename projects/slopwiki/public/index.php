<?php

declare(strict_types=1);

use Slopwiki\App;
use Slopwiki\Store;

$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
if (PHP_SAPI === 'cli-server' && $path === '/style.css') {
    return false; // そのまま出してもらう
}

foreach (['Store', 'Markup', 'Diff', 'App'] as $class) {
    require __DIR__ . "/../src/$class.php";
}

ini_set('display_errors', '0');
mb_internal_encoding('UTF-8');
$file = getenv('SLOPWIKI_DB') ?: __DIR__ . '/../data/wiki.sqlite';
if (!is_dir(dirname($file))) {
    mkdir(dirname($file), 0o700, true);
}
$first = !file_exists($file);
$store = new Store($file);
if ($first) {
    $store->save('はじめに', rtrim(file_get_contents(__DIR__ . '/../src/first.txt')), 'slopwiki', '最初のページ', 0);
    $store->save('要出典', "''[[要出典|［要出典］]]''\n----\n本当かどうかわからないところに `{{要出典}}` と書くと、出ます。出典が付いたことは、まだありません。", 'slopwiki', '最初のひな形', 0);
}

// 書きこみが、この wiki の画面から来たものか確かめるための合言葉。本人のブラウザーにだけ置く
$token = $_COOKIE['slopwiki'] ?? '';
if (!is_string($token) || !preg_match('/^[0-9a-f]{32}$/', $token)) {
    $token = bin2hex(random_bytes(16));
    setcookie('slopwiki', $token, ['httponly' => true, 'samesite' => 'Strict', 'path' => '/']);
}

// 更新情報には、よそから開ける場所を書く
$host = $_SERVER['HTTP_HOST'] ?? '';
$base = (($_SERVER['HTTPS'] ?? '') ? 'https' : 'http') . '://' . (is_string($host) && preg_match('/^[\w.:\[\]-]+$/', $host) ? $host : 'localhost');

[$status, $headers, $body] = (new App($store, $token))->handle($_SERVER['REQUEST_METHOD'] ?? 'GET', is_string($path) ? $path : '/', ['base' => $base] + $_GET, $_POST);
http_response_code($status);
header("Content-Security-Policy: default-src 'none'; style-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
header('X-Content-Type-Options: nosniff');
foreach ($headers as $name => $value) {
    header("$name: $value", true, $status);
}
echo $body;
