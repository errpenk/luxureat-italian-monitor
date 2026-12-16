<?php
namespace LuxureatMonitor;

use DateTimeImmutable;
use DateTimeZone;
use RuntimeException;

/** Read the SEO合集 tables without changing traffic records or plugin settings. */
final class Report {
    private $db;
    private string $table;
    private DateTimeZone $storage;
    private DateTimeZone $display;
    private array $excluded;
    private $locate;
    private $pageAllowed;

    public function __construct($db, DateTimeZone $storage, array $excluded, callable $locate, ?callable $pageAllowed = null) {
        $this->db = $db;
        $this->table = $db->prefix . 'baiduseo_liuliang';
        if (!preg_match('/^[A-Za-z0-9_]+$/D', $this->table)) throw new RuntimeException('Invalid table name');
        $this->storage = $storage;
        // Match SEO合集's Beijing-time reporting, including boundaries in a different WP timezone.
        $this->display = new DateTimeZone('Asia/Shanghai');
        $this->excluded = $excluded;
        $this->locate = $locate;
        $this->pageAllowed = $pageAllowed ?? static fn($url) => true;
    }

    private function query(string $sql, array $args = []): array {
        $result = $this->db->get_results($args ? $this->db->prepare($sql, $args) : $sql, ARRAY_A);
        if ($this->db->last_error !== '' || !is_array($result)) {
            throw new RuntimeException('Impossibile leggere le statistiche SEO. ' . $this->db->last_error);
        }
        return $result;
    }

    private function where(?DateTimeImmutable $start = null, ?DateTimeImmutable $end = null): array {
        $clauses = ['1=1'];
        $args = [];
        foreach (['>=' => $start, '<' => $end] as $operator => $date) {
            if ($date) {
                $clauses[] = "time {$operator} %s";
                $args[] = $date->setTimezone($this->storage)->format('Y-m-d H:i:s');
            }
        }
        $ips = array_values(array_filter(array_map(static function ($ip) {
            $binary = @inet_pton($ip);
            return $binary === false ? null : inet_ntop($binary);
        }, $this->excluded)));
        if ($ips) {
            $placeholders = implode(',', array_fill(0, count($ips), '%s'));
            $clauses[] = "(ip IS NULL OR ip NOT IN ({$placeholders}))";
            array_push($args, ...$ips);
        }
        return [' WHERE ' . implode(' AND ', $clauses), $args];
    }

    private function totals(DateTimeImmutable $start, DateTimeImmutable $end, ?array $ips = null): array {
        if ($ips === []) return ['pv' => 0, 'uv' => 0, 'ips' => 0, 'visits' => 0];
        [$where, $args] = $this->where($start, $end);
        if ($ips !== null) {
            $where .= ' AND ip IN (' . implode(',', array_fill(0, count($ips), '%s')) . ')';
            array_push($args, ...$ips);
        }
        $rows = $this->query("SELECT COUNT(*) AS pv, COUNT(DISTINCT NULLIF(shibie,'')) AS uv,
            COUNT(DISTINCT NULLIF(ip,'')) AS ips, COUNT(CASE WHEN status=1 THEN 1 END) AS visits
            FROM {$this->table}{$where}", $args);
        return array_map('intval', $rows[0]);
    }

    private function buckets(DateTimeImmutable $start, string $step, int $size, string $format): array {
        $date = $start;
        $cases = [];
        $args = [];
        $keys = [];
        for ($i = 0; $i < $size; $i++) {
            $keys[] = $date->format($format);
            $date = $date->modify($step);
            $cases[] = 'WHEN time < %s THEN %d';
            $args[] = $date->setTimezone($this->storage)->format('Y-m-d H:i:s');
            $args[] = $i;
        }
        [$where, $bounds] = $this->where($start, $date);
        $rows = $this->query('SELECT CASE ' . implode(' ', $cases) . " END AS bucket, COUNT(*) AS pv FROM {$this->table}{$where} GROUP BY bucket", array_merge($args, $bounds));
        $counts = array_fill_keys($keys, 0);
        foreach ($rows as $row) {
            $index = (int)$row['bucket'];
            if ($row['bucket'] !== null && isset($keys[$index])) $counts[$keys[$index]] = (int)$row['pv'];
        }
        return $counts;
    }

    private function addLocation(array &$rows, array &$seen, array $row, array $location): void {
        $code = $location['iso3'] ?? 'Unknown';
        $rows[$code] ??= ['region' => $location['region'] ?? 'Unknown', 'iso3' => $location['iso3'] ?? null,
            'records' => 0, 'pageviews' => 0, 'newVisitors' => 0, 'uniqueIps' => 0];
        foreach (['records', 'pageviews', 'newVisitors'] as $field) $rows[$code][$field] += (int)$row[$field];
        if (filter_var($row['ip'], FILTER_VALIDATE_IP)) {
            $canonical = inet_ntop(inet_pton($row['ip']));
            if (!isset($seen[$code][$canonical])) {
                $rows[$code]['uniqueIps']++;
                $seen[$code][$canonical] = true;
            }
        }
    }

    // Reclassify only when every underlying visit is still available.
    // Never trade the historic counters for a partial rolling window.
    public function reclassifyArchive(array $archive, array $builds): array {
        if (!isset($archive['until']) || !empty($archive['refresh']) || ($archive['builds'] ?? []) === $builds) return $archive;
        $rebuilt = $this->closeMonths(new DateTimeImmutable($archive['until'], $this->display), []);
        foreach (['pv','visits','from'] as $field) {
            if ($rebuilt[$field] !== $archive[$field]) return $archive;
        }
        return $rebuilt;
    }

    // Only closed periods are added. Persist no IPs, URLs, or visitor identifiers.
    public function closeMonths(DateTimeImmutable $now, array $archive): array {
        $end = $now->setTimezone($this->display)->modify('first day of this month')->setTime(0, 0);
        // Upgrade the pre-geography archive only when its entire interval
        // is still available. Keep the original counters if rows have expired.
        if (isset($archive['until']) && !isset($archive['regions'])) {
            $restored = $this->closeMonths(new DateTimeImmutable($archive['until'], $this->display), []);
            if ($restored['pv'] === $archive['pv'] && $restored['visits'] === $archive['visits']
                && $restored['chinaVisits'] === $archive['chinaVisits']) {
                $archive = $restored;
            } else {
                $archive['regions'] = [];
                $archive['incomplete'] = true;
            }
        }
        $start = isset($archive['until']) ? new DateTimeImmutable($archive['until'], $this->display) : null;
        if ($start && $start >= $end) return $archive;
        $archive += ['pv' => 0, 'visits' => 0, 'chinaVisits' => 0, 'from' => null, 'regions' => []];
        [$where, $args] = $this->where($start, $end);
        $rows = $this->query("SELECT ip, COUNT(*) AS pageviews, MIN(time) AS firstTime,
            SUM(CASE WHEN status=1 THEN 1 ELSE 0 END) AS records,
            SUM(CASE WHEN status=1 AND is_new=0 THEN 1 ELSE 0 END) AS newVisitors
            FROM {$this->table}{$where} GROUP BY ip", $args);
        $first = null;
        foreach ($rows as $row) {
            $archive['pv'] += (int)$row['pageviews'];
            $archive['visits'] += (int)$row['records'];
            $location = ($this->locate)((string)$row['ip']);
            $code = $location['iso3'] ?? 'Unknown';
            $archive['regions'][$code] ??= ['region' => $location['region'] ?? 'Unknown',
                'iso3' => $location['iso3'] ?? null, 'pageviews' => 0, 'records' => 0, 'newVisitors' => 0];
            foreach (['pageviews', 'records', 'newVisitors'] as $key) {
                $archive['regions'][$code][$key] += (int)$row[$key];
            }
            if ($code === 'CHN') {
                $archive['chinaVisits'] += (int)$row['records'];
            }
            if ($first === null || $row['firstTime'] < $first) $first = $row['firstTime'];
        }
        if ($first && !$archive['from']) {
            $archive['from'] = (new DateTimeImmutable($first, $this->storage))->setTimezone($this->display)->format('Y-m-d H:i:s');
        }
        $archive['until'] = $end->format('Y-m-d');
        return $archive;
    }

    public function snapshot(?DateTimeImmutable $now = null, array &$archive = []): array {
        $now = ($now ?? new DateTimeImmutable('now', $this->display))->setTimezone($this->display);
        $today = $now->setTime(0, 0);
        $week = $today->modify('monday this week');
        $month = $today->modify('first day of this month');
        $periods = [
            'today' => [$today, $today->modify('+1 day')],
            'yesterday' => [$today->modify('-1 day'), $today],
            'week' => [$week, $week->modify('+1 week')],
            'month' => [$month, $month->modify('+1 month')],
        ];
        $summary = [];
        foreach ($periods as $name => [$start, $end]) {
            $counts = $this->totals($start, $end);
            foreach ($counts as $key => $value) $summary[$name . ucfirst($key)] = $value;
        }
        $summary['monthPvEstimated'] = false;

        $hourCounts = $this->buckets($today->modify('-2 days'), '+1 hour', 72, 'Y-m-d H');
        $dayCounts = $this->buckets($week->modify('-2 weeks'), '+1 day', 21, 'Y-m-d');
        $series = function ($start, $size, $step, $counts, $key, $labels, $names) {
            $result = [];
            foreach ($names as $index => $name) {
                $date = $start->modify('-' . $index . ($size === 24 ? ' days' : ' weeks'));
                $values = [];
                for ($i = 0; $i < $size; $i++) {
                    // Future buckets have no collected data; never extrapolate a month from a week.
                    $values[] = $counts[$date->format($key)] ?? 0;
                    $date = $date->modify($step);
                }
                $result[] = ['label' => $name, 'labels' => $labels, 'values' => $values,
                    'total' => array_sum($values), 'color' => ['#7c301e','#b68b65','#929d8d'][$index]];
            }
            return $result;
        };

        [$where, $args] = $this->where($month, $month->modify('+1 month'));
        $pages = $this->query("SELECT url AS label, COUNT(*) AS value FROM {$this->table}{$where} GROUP BY url", $args);
        $cleanPages = [];
        foreach ($pages as $page) {
            $parts = parse_url((string)$page['label']);
            $label = is_array($parts) ? ($parts['host'] ?? '') . ($parts['path'] ?? '/') : '/';
            $cleanPages[$label] = ($cleanPages[$label] ?? 0) + (int)$page['value'];
        }
        arsort($cleanPages, SORT_NUMERIC);
        $pages = [];
        foreach ($cleanPages as $label => $value) {
            if (!(($this->pageAllowed)((string)$label))) continue;
            $pages[] = ['label' => (string)$label, 'value' => $value,
                'sharePct' => $summary['monthPv'] ? 100 * $value / $summary['monthPv'] : 0];
            if (count($pages) === 10) break;
        }

        // A separate group for this Beijing month prevents cross-month IPs
        // from contributing older visits to the monthly table.
        $monthStart = $month->setTimezone($this->storage)->format('Y-m-d H:i:s');
        [$where, $args] = $this->where(null, $today->modify('+1 day'));
        $grouped = $this->query("SELECT ip, CASE WHEN time >= %s THEN 1 ELSE 0 END AS currentMonth,
            COUNT(*) AS pageviews, SUM(CASE WHEN status=1 THEN 1 ELSE 0 END) AS records,
            SUM(CASE WHEN status=1 AND is_new=0 THEN 1 ELSE 0 END) AS newVisitors,
            MIN(time) AS firstTime, MAX(time) AS lastTime
            FROM {$this->table}{$where} GROUP BY ip, currentMonth", array_merge([$monthStart], $args));
        $geo = $monthly = $locations = $uniqueIps = $monthIps = [];
        $chinaIps = $starts = [];
        foreach ($periods as $name => [$start]) {
            $starts[$name] = $start->setTimezone($this->storage)->format('Y-m-d H:i:s');
            $chinaIps[$name] = [];
        }
        $first = null;
        $last = null;
        foreach ($grouped as $row) {
            $ip = (string)$row['ip'];
            $location = $locations[$ip] ??= (($this->locate)($ip) ?? []);
            $code = $location['iso3'] ?? 'Unknown';
            if ($code === 'CHN') {
                foreach ($starts as $name => $start) {
                    if ($row['lastTime'] >= $start) $chinaIps[$name][$ip] = $ip;
                }
            }
            $this->addLocation($geo, $uniqueIps, $row, $location);
            if ($row['currentMonth']) $this->addLocation($monthly, $monthIps, $row, $location);
            if ($first === null || $row['firstTime'] < $first) $first = $row['firstTime'];
            if ($last === null || $row['lastTime'] > $last) $last = $row['lastTime'];
        }
        // Reuse IP lookups, but deduplicate visitors separately within each period.
        foreach ($periods as $name => [$start, $end]) {
            $summary[$name . 'China'] = $this->totals($start, $end, array_values($chinaIps[$name]));
        }
        $retainedByCode = $geo;
        $geo = array_values($geo);
        usort($geo, static fn($a, $b) => $b['records'] <=> $a['records']);
        $format = fn($value) => $value ? (new DateTimeImmutable($value, $this->storage))->setTimezone($this->display)->format('Y-m-d H:i:s') : null;
        // Reapply the current IP filter to history as long as all of it is still available.
        if (!empty($archive['refresh'])) {
            unset($archive['refresh']);
            $earliest = $this->query("SELECT MIN(time) AS oldest FROM {$this->table}")[0]['oldest'] ?? null;
            if ($earliest && (!isset($archive['from']) || $format($earliest) <= $archive['from'])) {
                $archive = [];
            }
        }
        $archive = $this->closeMonths($now, $archive);
        $summary['totalPv'] = ($archive['pv'] ?? 0) + $summary['monthPv'];
        $summary['totalVisits'] = ($archive['visits'] ?? 0) + $summary['monthVisits'];
        $summary['totalChinaVisits'] = ($archive['chinaVisits'] ?? 0) + $summary['monthChina']['visits'];
        $summary['totalFrom'] = $archive['from'] ?? $format($first);
        $totalGeo = $archive['regions'];
        foreach ($monthly as $code => $row) {
            if (!isset($totalGeo[$code])) {
                $totalGeo[$code] = $row;
            } else {
                foreach (['pageviews', 'records', 'newVisitors'] as $key) $totalGeo[$code][$key] += $row[$key];
            }
        }
        // Monthly IP counts cannot be added: the same address may recur.
        $complete = array_sum(array_column($geo, 'pageviews')) === $summary['totalPv'];
        foreach ($totalGeo as $code => $row) {
            $totalGeo[$code]['uniqueIps'] = $complete ? ($retainedByCode[$code]['uniqueIps'] ?? 0) : null;
        }
        return [
            'totalGeo' => empty($archive['incomplete']) ? array_values($totalGeo) : null,
            'monthlyGeo' => array_values($monthly),
            'schemaVersion' => 1, 'updatedAt' => $now->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d\TH:i:s\Z'),
            'timezone' => 'Asia/Shanghai', 'summary' => $summary, 'pages' => $pages,
            'dailySeries' => $series($today, 24, '+1 hour', $hourCounts, 'Y-m-d H', array_map(static fn($v) => sprintf('%02d', $v), range(0,23)), ['Oggi','Ieri','L’altro ieri']),
            'weeklySeries' => $series($week, 7, '+1 day', $dayCounts, 'Y-m-d', ['Lun','Mar','Mer','Gio','Ven','Sab','Dom'], ['Questa settimana','Settimana scorsa','Due settimane fa']),
            'geo' => $geo,
            'geoMeta' => ['from' => $format($first), 'to' => $format($last), 'scope' => 'retained',
                'records' => array_sum(array_column($geo,'records')), 'pageviews' => array_sum(array_column($geo,'pageviews')),
                'uniqueIps' => array_sum(array_column($geo,'uniqueIps')), 'excludedIpCount' => count($this->excluded)],
        ];
    }
}
