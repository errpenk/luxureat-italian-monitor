<?php
define('ABSPATH', __DIR__);
define('HOUR_IN_SECONDS', 3600);
define('YEAR_IN_SECONDS', 31536000);
function wp_salt($scheme) { return 'only-a-test'; }
function add_action($name, $callback, $priority=10) { $GLOBALS['hooks'][$name] = [$callback,$priority]; }
function wp_die($message, $title, $args) { throw new RuntimeException($message, $args['response']); }
function check($ok) { if (!$ok) throw new Exception('Unexpected test browser behavior'); }
require __DIR__ . '/../wordpress-plugin/luxureat-monitor/includes/test-browser.php';
foreach (['wp_ajax_', 'wp_ajax_nopriv_'] as $prefix) {
    [$callback, $priority] = $hooks[$prefix . 'baiduseo_liuliang_log'];
    check($priority < 10);
    foreach ([null, '1', ['invalid'], '1.' . str_repeat('a',64)] as $invalid) {
        $_COOKIE[LUXUREAT_TEST_COOKIE] = $invalid;
        check(luxureat_test_browser() === null);
        $callback();
    }
    $_COOKIE[LUXUREAT_TEST_COOKIE] = luxureat_test_marker(0);
    foreach (['192.0.2.1', '2001:db8::1'] as $network) {
        $_SERVER['REMOTE_ADDR'] = $network;
        try { $callback(); throw new Exception('A test pageview was allowed'); }
        catch (RuntimeException $error) { check($error->getCode() === 200); }
    }
    unset($_COOKIE[LUXUREAT_TEST_COOKIE]);
    $callback();
}
echo "Test browser filtering passed.\n";
