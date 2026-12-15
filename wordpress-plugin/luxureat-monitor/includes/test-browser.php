<?php
if (!defined('ABSPATH')) exit;

// An opt-in marker for this browser only. It grants no permissions and carries
// no user, network or device identifier. No new IP is added when networks change.
const LUXUREAT_TEST_COOKIE = '__Host-luxureat-test';

function luxureat_test_marker(int $lastSeen): string {
    return $lastSeen . '.' . hash_hmac('sha256', 'luxureat-test:' . $lastSeen, wp_salt('nonce'));
}

function luxureat_test_browser(): ?int {
    $value = $_COOKIE[LUXUREAT_TEST_COOKIE] ?? null;
    if (!is_string($value) || !preg_match('/^([0-9]{1,10})\.[a-f0-9]{64}$/D', $value, $parts)) return null;
    $lastSeen = (int)$parts[1];
    return hash_equals(luxureat_test_marker($lastSeen), $value) ? $lastSeen : null;
}

function luxureat_set_test_browser(?int $lastSeen): void {
    setcookie(LUXUREAT_TEST_COOKIE, $lastSeen === null ? '' : luxureat_test_marker($lastSeen), [
        'expires' => $lastSeen === null ? time() - HOUR_IN_SECONDS : time() + YEAR_IN_SECONDS,
        'secure' => true, 'httponly' => true, 'samesite' => 'Lax', 'path' => '/',
    ]);
}

function luxureat_test_browser_form(): void {
    $lastSeen = luxureat_test_browser();
    echo '<div class="wrap"><h2>Browser di prova</h2>';
    if ($lastSeen !== null) {
        echo '<p>Questo browser è escluso anche se cambia rete.</p>';
        if ($lastSeen) echo '<p>Ultima verifica del filtro: ' . esc_html(wp_date('Y-m-d H:i:s', $lastSeen)) . '</p>';
    }
    echo '<p>SEO合集 ignora le nuove visite di prova in questo browser. Se cancelli i cookie, riattiva il filtro.</p>';
    echo '<form method="post" action="' . esc_url(admin_url('admin-post.php')) . '">';
    wp_nonce_field('luxureat_test_browser');
    echo '<input type="hidden" name="action" value="luxureat_test_browser">';
    echo '<input type="hidden" name="exclude" value="' . ($lastSeen === null ? '1' : '0') . '">';
    submit_button($lastSeen === null ? 'Escludi questo browser' : 'Includi di nuovo questo browser', 'secondary');
    echo '</form></div>';
}

add_action('admin_post_luxureat_test_browser', static function () {
    if (!current_user_can('manage_options')) wp_die('Accesso non autorizzato');
    check_admin_referer('luxureat_test_browser');
    luxureat_set_test_browser(($_POST['exclude'] ?? '') === '1' ? 0 : null);
    wp_safe_redirect(admin_url('tools.php?page=luxureat-monitor'));
    exit;
});

// Only intercept the SEO合集 pageview event. Its JavaScript posts to this
// same-origin endpoint on page load and periodically, including on cached pages.
function luxureat_skip_test_pageview(): void {
    $lastSeen = luxureat_test_browser();
    if ($lastSeen === null) return;
    if (time() - $lastSeen >= HOUR_IN_SECONDS) luxureat_set_test_browser(time());
    wp_die('0', '', ['response' => 200]);
}

add_action('wp_ajax_baiduseo_liuliang_log', 'luxureat_skip_test_pageview', 1);
add_action('wp_ajax_nopriv_baiduseo_liuliang_log', 'luxureat_skip_test_pageview', 1);
