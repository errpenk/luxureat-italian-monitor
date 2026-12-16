<?php
if (!defined('ABSPATH')) exit;

// Download public datasets only. A failed refresh leaves the previous database in use.
function luxureat_monitor_refresh_country(string $name, string $dir): void {
    $base = 'https://github.com/sapics/ip-location-db/releases/download/';
    $checksum = wp_safe_remote_get($base . 'checksum/' . $name . '.mmdb.sha256',
        ['timeout'=>15, 'limit_response_size'=>512]);
    if (is_wp_error($checksum) || wp_remote_retrieve_response_code($checksum) !== 200 ||
        !preg_match('/^([a-f0-9]{64})\b/', trim(wp_remote_retrieve_body($checksum)), $match)) return;
    $path = $dir . '/' . $name . '.mmdb';
    $current = is_readable($path) ? $path : __DIR__ . '/../data/' . $name . '.mmdb';
    if (hash_file('sha256', $current) === $match[1]) return;
    $tmp = tempnam($dir, 'country-');
    if (!$tmp) return;
    try {
        $response = wp_safe_remote_get($base . 'latest/' . $name . '.mmdb',
            ['timeout'=>60, 'stream'=>true, 'filename'=>$tmp, 'limit_response_size'=>32 * MB_IN_BYTES]);
        if (is_wp_error($response) || wp_remote_retrieve_response_code($response) !== 200 ||
            hash_file('sha256', $tmp) !== $match[1]) return;
        $reader = new \MaxMind\Db\Reader($tmp);
        $metadata = $reader->metadata();
        $reader->close();
        if ($metadata->nodeCount < 1000 || !str_contains($metadata->databaseType, 'Country')) return;
        $old = new \MaxMind\Db\Reader($current);
        $epoch = $old->metadata()->buildEpoch;
        $old->close();
        if ($metadata->buildEpoch < $epoch) return;
        if (rename($tmp, $path)) delete_transient('luxureat_monitor_snapshot');
    } finally {
        if (is_file($tmp)) unlink($tmp);
    }
}

add_action('luxureat_monitor_update_database', static function () {
    require_once __DIR__ . '/../vendor/autoload.php';
    $upload = wp_upload_dir();
    $dir = $upload['basedir'] . '/luxureat-monitor';
    if (!empty($upload['error']) || !wp_mkdir_p($dir)) return;
    foreach (['user-country', 'iptoasn-country'] as $name) {
        try { luxureat_monitor_refresh_country($name, $dir); }
        catch (\Throwable $e) { /* Retry on the next scheduled update. */ }
    }
}, 20);
