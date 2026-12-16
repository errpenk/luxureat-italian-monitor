<?php
if (!defined('ABSPATH')) exit;

// Use the same server-resolved peer for the daily visitor log and the
// administrator's IP exclusion. Never trust a cached page or forwarding header.
function luxureat_monitor_current_ip(): ?string {
    $ip = $_SERVER['REMOTE_ADDR'] ?? '';
    if (!is_string($ip) || !filter_var($ip, FILTER_VALIDATE_IP)) return null;
    $bytes = inet_pton($ip);
    // Canonicalize IPv4-mapped IPv6 before checking the range and exclusions.
    if (strlen($bytes) === 16 && substr($bytes, 0, 12) === str_repeat("\0", 10) . "\xff\xff") {
        $bytes = substr($bytes, 12);
    }
    $ip = inet_ntop($bytes);
    return filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) ?: null;
}

function luxureat_monitor_set_visitor_ip(): void {
    // SEO合集 reads this field before it computes the visitor and session
    // hashes. Its nonce, bot checks, visit grouping and writes stay intact.
    $_POST['ip'] = luxureat_monitor_current_ip() ?? '';
}

// The test-browser opt-out runs at 1. SEO合集 records the pageview at 10.
add_action('wp_ajax_baiduseo_liuliang_log', 'luxureat_monitor_set_visitor_ip', 2);
add_action('wp_ajax_nopriv_baiduseo_liuliang_log', 'luxureat_monitor_set_visitor_ip', 2);

// SEO合集 emits the tracking script at wp_footer priority 10. Only buffer
// this portion of the footer, leaving the full-page cache and other scripts alone.
function luxureat_monitor_clean_footer(string $html): string {
    if (!str_contains($html, 'baiduseo_liuliang_log')) return $html;
    return preg_replace('/\bvar\s+baiduseo_ip\s*=\s*"(?:[^"\\\\]|\\\\.)*"\s*;/', 'var baiduseo_ip = "";', $html) ?? $html;
}
add_action('wp_footer', static function () {
    ob_start('luxureat_monitor_clean_footer');
}, 9);
add_action('wp_footer', static function () {
    if ((ob_get_status()['name'] ?? '') === 'luxureat_monitor_clean_footer') ob_end_flush();
}, 11);
