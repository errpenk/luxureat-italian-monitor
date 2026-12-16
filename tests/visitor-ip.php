<?php
define('ABSPATH', __DIR__);
define('HOUR_IN_SECONDS', 3600);
function add_action($name, $callback, $priority = 10) { $GLOBALS['hooks'][$name][$priority][] = $callback; }
function run_hooks($name) {
    $callbacks = $GLOBALS['hooks'][$name];
    ksort($callbacks);
    foreach ($callbacks as $group) foreach ($group as $callback) $callback();
}
function wp_die($message, $title, $args) { throw new RuntimeException('skipped', $args['response']); }
function wp_salt($scheme) { return 'local-test'; }
function check_ip($ok, $message) { if (!$ok) throw new Exception($message); }
require __DIR__ . '/../wordpress-plugin/luxureat-monitor/includes/test-browser.php';
require __DIR__ . '/../wordpress-plugin/luxureat-monitor/includes/visitor-ip.php';
foreach (['wp_ajax_', 'wp_ajax_nopriv_'] as $prefix) {
    $action = $prefix . 'baiduseo_liuliang_log';
    $logged = [];
    add_action($action, static function () use (&$logged) { $logged[] = $_POST; });
    $_SERVER['HTTP_X_FORWARDED_FOR'] = '8.8.4.4';
    foreach ([
        ['1.1.1.1', '1.1.1.1'], ['::ffff:8.8.8.8', '8.8.8.8'],
        ['2001:4860:4860:0:0:0:0:8888','2001:4860:4860::8888'],
        ['10.0.0.1',''], ['::ffff:192.168.1.1',''], ['::1',''], ['invalid',''], [null,''],
    ] as [$remote, $expected]) {
        $_SERVER['REMOTE_ADDR'] = $remote;
        $event = ['ip'=>'9.9.9.9', 'nonce'=>'fixture', 'currentUrl'=>'https://example.test/a', 'session'=>'same'];
        $_POST = $event;
        run_hooks($action);
        $event['ip'] = $expected;
        check_ip(array_pop($logged) === $event, 'Only IP must change before the visitor row is built');
    }
    $_COOKIE[LUXUREAT_TEST_COOKIE] = luxureat_test_marker(time());
    try { run_hooks($action); throw new Exception('Test browser was logged'); }
    catch (RuntimeException $e) { check_ip($e->getCode() === 200 && !$logged, 'Test browser must exit first'); }
    unset($_COOKIE[LUXUREAT_TEST_COOKIE]);
}
$fixture = '<script>var baiduseo_ip = "9.9.9.9"; var action = "baiduseo_liuliang_log";</script>';
add_action('wp_footer', static function () use ($fixture) { echo $fixture; });
ob_start();
run_hooks('wp_footer');
$result = ob_get_clean();
check_ip($result === str_replace('9.9.9.9', '', $fixture), 'Footer must not cache an address');
check_ip(luxureat_monitor_clean_footer('other footer') === 'other footer', 'Unrelated output must not change');
echo "Daily log IP, footer cache and opt-out checks passed.\n";
