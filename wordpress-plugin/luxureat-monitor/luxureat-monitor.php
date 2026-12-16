<?php
/**
 * Plugin Name: LuxurEat Italian Monitor Connector
 * Description: Collega il monitor italiano alle statistiche SEO合集, con geolocalizzazione locale e accesso amministratore.
 * Version: 1.5.0
 * Requires PHP: 8.0
 */
if (!defined('ABSPATH')) exit;
require_once __DIR__ . '/includes/class-report.php';
require_once __DIR__ . '/includes/test-browser.php';

const LUXUREAT_MONITOR_ORIGIN = 'https://errpenk.github.io';
const LUXUREAT_MONITOR_URL = 'https://errpenk.github.io/luxureat-italian-monitor/';

add_action('admin_menu', static function () {
    add_management_page('Monitor SEO · Italiano', 'Monitor SEO · Italiano', 'manage_options', 'luxureat-monitor', 'luxureat_monitor_page');
});

// Never accept a client-supplied forwarding header as the administrator's address.
function luxureat_monitor_current_ip(): ?string {
    $ip = $_SERVER['REMOTE_ADDR'] ?? '';
    if (!filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE)) return null;
    return inet_ntop(inet_pton($ip));
}

function luxureat_monitor_page() {
    if (!current_user_can('manage_options')) wp_die('Accesso non autorizzato');
    echo '<div class="wrap"><h1>Monitor SEO · Italiano</h1><p>Apri il monitor e invia il link della pagina SEO合集. Con i report aggregati abilitati il monitor si aggiorna automaticamente, senza mantenere aperto WordPress.</p><p><a class="button button-primary" href="' . esc_url(LUXUREAT_MONITOR_URL) . '" target="_blank" rel="noopener">Apri il monitor italiano</a></p>';
    echo '<h2>Escludi gli IP interni</h2><p>Una voce per riga. Il filtro si applica ai grafici del monitor italiano e non modifica i dati originali.</p><form method="post" action="' . esc_url(admin_url('admin-post.php')) . '"><input type="hidden" name="action" value="luxureat_monitor_settings">';
    wp_nonce_field('luxureat_monitor_settings');
    echo '<textarea name="excluded_ips" rows="8" cols="50" aria-label="IP interni esclusi">' . esc_textarea(implode("\n", get_option('luxureat_monitor_excluded_ips', []))) . '</textarea>';
    $current = luxureat_monitor_current_ip();
    if ($current) {
        if (in_array($current, get_option('luxureat_monitor_excluded_ips', []), true)) {
            echo '<p>La connessione attuale è già esclusa.</p>';
        } else {
            echo '<p><label><input type="checkbox" name="exclude_current" value="1"> Escludi anche la connessione attuale (' . esc_html($current) . ')</label></p>';
            echo '<p>Il filtro include le visite precedenti e tutti i dispositivi che condividono questo indirizzo. Se cambia, aggiungi il nuovo indirizzo.</p>';
            wp_nonce_field('luxureat_monitor_current_' . $current, 'current_nonce', false);
        }
    }
    echo '<p><label><input type="checkbox" name="public_reporting" value="1" ' . checked((bool)get_option('luxureat_monitor_public_reporting'), true, false) . '> Consenti la lettura pubblica dei soli report aggregati (PV, UV, IP totali, Paesi e pagine pubbliche). Nessun IP o identificatore individuale viene esportato.</label></p>';
    submit_button('Salva esclusioni');
    echo '</form><p>Geolocalizzazione per Paese: <a href="https://db-ip.com" target="_blank" rel="noopener">DB-IP Lite</a> (CC BY 4.0). La posizione IP è una stima e non identifica la posizione fisica del visitatore.</p></div>';
    luxureat_test_browser_form();
    echo '<div class="wrap"><h2>Stato della connessione</h2><button class="button" id="monitor-check">Verifica statistiche</button><pre id="monitor-check-result" role="status" style="white-space:pre-wrap"></pre></div>';
    wp_enqueue_script('luxureat-monitor-check', plugins_url('assets/check.js', __FILE__), [], '1.5.0', true);
    wp_add_inline_script('luxureat-monitor-check', 'window.LuxureatMonitorCheck=' . wp_json_encode(['url' => admin_url('admin-ajax.php'), 'nonce' => wp_create_nonce('luxureat_monitor_snapshot')]) . ';', 'before');
}

add_action('admin_post_luxureat_monitor_settings', static function () {
    if (!current_user_can('manage_options')) wp_die('Accesso non autorizzato');
    check_admin_referer('luxureat_monitor_settings');
    $ips = preg_split('/[\s,;]+/', trim(wp_unslash($_POST['excluded_ips'] ?? '')), -1, PREG_SPLIT_NO_EMPTY);
    if (!empty($_POST['exclude_current'])) {
        $current = luxureat_monitor_current_ip();
        if (!$current) wp_die('Indirizzo pubblico non disponibile.');
        check_admin_referer('luxureat_monitor_current_' . $current, 'current_nonce');
        $ips[] = $current;
    }
    if (count($ips) > 1000) wp_die('Massimo 1000 IP');
    foreach ($ips as &$ip) {
        if (!filter_var($ip, FILTER_VALIDATE_IP)) wp_die('Indirizzo IP non valido. Nessuna modifica salvata.');
        $ip = inet_ntop(inet_pton($ip));
    }
    unset($ip);
    if (update_option('luxureat_monitor_excluded_ips', array_values(array_unique($ips)), false)) {
        $archive = get_option('luxureat_monitor_closed_months', []);
        $archive['refresh'] = true;
        update_option('luxureat_monitor_closed_months', $archive, false);
    }
    update_option('luxureat_monitor_public_reporting', isset($_POST['public_reporting']) && $_POST['public_reporting'] === '1', false);
    delete_transient('luxureat_monitor_snapshot');
    wp_safe_redirect(admin_url('tools.php?page=luxureat-monitor&saved=1'));
    exit;
});

function luxureat_monitor_db_path() {
    $upload = wp_upload_dir();
    $updated = $upload['basedir'] . '/luxureat-monitor/country.mmdb';
    return is_readable($updated) ? $updated : __DIR__ . '/data/country.mmdb';
}

function luxureat_monitor_snapshot() {
    $cached = get_transient('luxureat_monitor_snapshot');
    if (isset($cached['totalGeo'], $cached['monthlyGeo'], $cached['summary']['totalPv'], $cached['updatedAt']) &&
        gmdate('Y-m-d', strtotime($cached['updatedAt']) + 8 * HOUR_IN_SECONDS) === gmdate('Y-m-d', time() + 8 * HOUR_IN_SECONDS)) return $cached;
    $reader = null;
    try {
        require_once __DIR__ . '/vendor/autoload.php';
        $countries = require __DIR__ . '/includes/countries.php';
        $reader = new \MaxMind\Db\Reader(luxureat_monitor_db_path());
        $locate = static function ($ip) use ($reader, $countries) {
            if (!filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE)) return null;
            $result = $reader->get($ip);
            return $countries[$result['country']['iso_code'] ?? ''] ?? null;
        };
        global $wpdb;
        // Keep summary, series and geography within a single consistent DB snapshot.
        if ($wpdb->query('START TRANSACTION WITH CONSISTENT SNAPSHOT') === false) throw new \RuntimeException('Statistiche temporaneamente non disponibili');
        try {
            $page_allowed = static function ($label) {
                $url = 'https://' . $label;
                if (strtolower((string)wp_parse_url($url, PHP_URL_HOST)) !== strtolower((string)wp_parse_url(home_url(), PHP_URL_HOST))) return false;
                $path = wp_parse_url($url, PHP_URL_PATH);
                if ($path === '/' || $path === '') return true;
                $post_id = url_to_postid($url);
                $post = $post_id ? get_post($post_id) : null;
                return $post && empty($post->post_password) && is_post_publicly_viewable($post);
            };
            $report = new \LuxureatMonitor\Report($wpdb, wp_timezone(), get_option('luxureat_monitor_excluded_ips', []), $locate, $page_allowed);
            $previous = get_option('luxureat_monitor_closed_months', []);
            $archive = $previous;
            $snapshot = $report->snapshot(null, $archive);
        } finally {
            $wpdb->query('ROLLBACK');
        }
        if ($archive !== $previous) update_option('luxureat_monitor_closed_months', $archive, false);
        $snapshot['geoMeta']['databaseBuild'] = gmdate('Y-m-d', $reader->metadata()->buildEpoch);
        $snapshot['geoMeta']['provider'] = 'DB-IP Lite';
        $reader->close();
        $reader = null;
        set_transient('luxureat_monitor_snapshot', $snapshot, 60);
        return $snapshot;
    } catch (\Throwable $error) {
        if ($reader) $reader->close();
        set_transient('luxureat_monitor_last_error', get_class($error) . ': ' . $error->getMessage(), 600);
        throw new \RuntimeException('Sincronizzazione non riuscita. Verifica SEO合集 e il database geografico, poi riprova.');
    }
}
add_action('wp_ajax_luxureat_monitor_snapshot', static function () {
    if (!current_user_can('manage_options')) wp_send_json_error(['message' => 'Sessione WordPress scaduta. Accedi nuovamente.'], 403);
    check_ajax_referer('luxureat_monitor_snapshot', 'nonce');
    nocache_headers();
    try { wp_send_json_success(luxureat_monitor_snapshot()); }
    catch (\Throwable $error) { wp_send_json_error(['message' => $error->getMessage() . ' ' . get_transient('luxureat_monitor_last_error')], 503); }
});

add_action('rest_api_init', static function () {
    register_rest_route('luxureat-monitor/v1', '/snapshot', [
        'methods' => 'GET',
        // Disabled on installation. An administrator must explicitly enable public aggregates.
        'permission_callback' => static fn() => (bool)get_option('luxureat_monitor_public_reporting', false),
        'callback' => static function () {
            try { return new WP_REST_Response(luxureat_monitor_snapshot(), 200, ['Cache-Control' => 'no-store']); }
            catch (\Throwable $error) { return new WP_Error('monitor_unavailable', $error->getMessage(), ['status' => 503]); }
        },
    ]);
});
add_filter('rest_pre_serve_request', static function ($served, $result, $request) {
    if ($request->get_route() === '/luxureat-monitor/v1/snapshot') {
        header_remove('Access-Control-Allow-Credentials');
        header('Access-Control-Allow-Origin: ' . LUXUREAT_MONITOR_ORIGIN);
        header('Vary: Origin', false);
    }
    return $served;
}, 20, 3);

// Refresh the local, public country database. Visitor IPs are never sent to DB-IP.
register_activation_hook(__FILE__, static function () {
    if (!wp_next_scheduled('luxureat_monitor_update_database')) wp_schedule_event(time() + DAY_IN_SECONDS, 'daily', 'luxureat_monitor_update_database');
});
register_deactivation_hook(__FILE__, static function () {
    wp_clear_scheduled_hook('luxureat_monitor_update_database');
    wp_clear_scheduled_hook('luxureat_monitor_close_month');
    delete_transient('luxureat_monitor_snapshot');
});
add_action('luxureat_monitor_update_database', static function () {
    if (!function_exists('wp_tempnam')) require_once ABSPATH . 'wp-admin/includes/file.php';
    $month = gmdate('Y-m');
    if (get_option('luxureat_monitor_database_month') === $month) return;
    if (get_transient('luxureat_monitor_database_lock')) return;
    set_transient('luxureat_monitor_database_lock', 1, 600);
    $temp = wp_tempnam('luxureat-country');
    $output = null;
    try {
        $response = wp_safe_remote_get('https://download.db-ip.com/free/dbip-country-lite-' . $month . '.mmdb.gz',
            ['timeout' => 60, 'stream' => true, 'filename' => $temp, 'limit_response_size' => 16 * MB_IN_BYTES]);
        if (is_wp_error($response) || wp_remote_retrieve_response_code($response) !== 200) return;
        $upload = wp_upload_dir();
        $dir = $upload['basedir'] . '/luxureat-monitor';
        if (!empty($upload['error']) || !wp_mkdir_p($dir)) return;
        $output = tempnam($dir, 'country-');
        $input = gzopen($temp, 'rb');
        $out = fopen($output, 'wb');
        if (!$input || !$out) throw new \RuntimeException('Database non disponibile');
        $size = 0;
        try {
            while (!gzeof($input)) {
                $chunk = gzread($input, 65536);
                if ($chunk === false || ($size += strlen($chunk)) > 32 * MB_IN_BYTES || fwrite($out, $chunk) !== strlen($chunk)) throw new \RuntimeException('Database incompleto');
            }
        } finally {
            gzclose($input);
            fclose($out);
        }
        require_once __DIR__ . '/vendor/autoload.php';
        $check = new \MaxMind\Db\Reader($output);
        $valid = $check->metadata()->databaseType === 'DBIP-Country-Lite' && $check->metadata()->nodeCount > 1000;
        $check->close();
        if ($valid && rename($output, $dir . '/country.mmdb')) {
            $output = null;
            update_option('luxureat_monitor_database_month', $month, false);
            delete_transient('luxureat_monitor_snapshot');
        }
    } catch (\Throwable $error) {
        // Retain the last valid country database on a failed or incomplete download.
    } finally {
        if (is_string($temp) && is_file($temp)) unlink($temp);
        if (is_string($output) && is_file($output)) unlink($output);
        delete_transient('luxureat_monitor_database_lock');
    }
});

// Keep the cumulative counter going even when nobody opens the dashboard.
add_action('init', static function () {
    if (get_option('luxureat_monitor_public_reporting') && !wp_next_scheduled('luxureat_monitor_close_month')) {
        wp_schedule_event(time() + HOUR_IN_SECONDS, 'daily', 'luxureat_monitor_close_month');
    }
});
add_action('luxureat_monitor_close_month', static function () {
    $archive = get_option('luxureat_monitor_closed_months', []);
    if (!get_option('luxureat_monitor_public_reporting') || ($archive['until'] ?? '') === gmdate('Y-m-01', time() + 8 * HOUR_IN_SECONDS)) return;
    try { luxureat_monitor_snapshot(); }
    catch (\Throwable $error) { /* Logged by snapshot. Retry on the next request or daily run. */ }
});
