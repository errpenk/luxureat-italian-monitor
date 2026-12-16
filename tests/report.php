<?php
define('ARRAY_A', 'ARRAY_A');
require __DIR__ . '/../wordpress-plugin/luxureat-monitor/includes/class-report.php';
require __DIR__ . '/../wordpress-plugin/luxureat-monitor/includes/class-country-resolver.php';
use LuxureatMonitor\CountryResolver;
function check($condition, $message) { if (!$condition) throw new RuntimeException($message); }
check(CountryResolver::choose('US','CN','CN')==='CN', 'two matching alternatives');
check(CountryResolver::choose('CN','US','US')==='US', 'no regional preference');
check(CountryResolver::choose('HK','SG','CN')==='HK', 'no majority retains original');
check(CountryResolver::choose('IT','IT',null)==='IT', 'two primary sources agree');
check(CountryResolver::choose('IT','CN',null)==='IT', 'missing third source');
check(CountryResolver::choose(null,'SG','US')==='SG', 'missing primary');
check(CountryResolver::choose(null,null,'US')===null, 'network alone cannot locate a visitor');
final class FakeDatabase {
    public $prefix = 'wp_';
    public $last_error = '';
    public $queries = [];
    private $args = [];
    public function prepare($sql, $args) { $this->args = $args; return $sql; }
    public function get_results($sql, $format) {
        $this->queries[] = [$sql, $this->args];
        if (str_contains($sql, 'AS ips')) return [['pv'=>6,'uv'=>3,'ips'=>2,'visits'=>3]];
        if (str_contains($sql, 'AS bucket')) {
            return str_contains($sql, 'THEN') ? [['bucket'=>count($this->args)>100 ? 48 : 19,'pv'=>6]] : [];
        }
        if (str_contains($sql, 'GROUP BY url')) return [
            ['label'=>'https://example.test/a?token=secret','value'=>2],
            ['label'=>'https://example.test/a?different=1','value'=>4]];
        return [
            ['currentMonth'=>1,'ip'=>'8.8.8.8','records'=>2,'pageviews'=>5,'newVisitors'=>1,'firstTime'=>'2026-12-01 03:00:00','lastTime'=>'2026-12-12 03:00:00'],
            ['currentMonth'=>1,'ip'=>'','records'=>1,'pageviews'=>1,'newVisitors'=>1,'firstTime'=>'2026-12-02 03:00:00','lastTime'=>'2026-12-02 03:00:00'],
        ];
    }
}
$db = new FakeDatabase();
$report = new LuxureatMonitor\Report($db,new DateTimeZone('Asia/Kolkata'),['2001:4860:4860::8888'],static fn($ip)=>$ip==='8.8.8.8'?['region'=>'United States','iso3'=>'USA']:null);
$data=$report->snapshot(new DateTimeImmutable('2026-12-12T00:30:00+08:00'));
check($data['updatedAt']==='2026-12-11T16:30:00Z','timestamp must describe the actual UTC instant');
check($data['summary']['monthPv']===6 && !$data['summary']['monthPvEstimated'],'month must be measured');
check($data['geoMeta']['records']===3 && $data['geoMeta']['pageviews']===6 && $data['geoMeta']['uniqueIps']===1,'geographic metrics must remain distinct');
check($data['pages'][0]['label']==='example.test/a' && $data['pages'][0]['value']===6,'query strings must be removed and duplicate page paths merged');
check(!str_contains(json_encode($data),'8.8.8.8') && !str_contains(json_encode($data),'secret'),'raw IPs and query tokens must not leave the report');
check(count($data['dailySeries'][0]['values'])===24 && count($data['weeklySeries'][0]['values'])===7,'complete chart buckets required');
check($db->queries[0][1][0]==='2026-12-11 21:30:00','Beijing day must be converted to the configured storage timezone');
check(!str_contains($db->queries[0][0],'INET6_ATON') && in_array('2001:4860:4860::8888',$db->queries[0][1],true),'exclusions must bind parameters without requiring unavailable MySQL IP functions');
check(str_contains($db->queries[4][0],'CASE WHEN time < %s'),'hourly boundaries must not round half-hour timezones');
check($db->queries[4][1][0]==='2026-12-09 22:30:00','first bucket boundary must preserve the half-hour offset');
$db->last_error='table unavailable';
try { $report->snapshot(); throw new RuntimeException('query failures must not return zero traffic'); }
catch (RuntimeException $error) { check(str_contains($error->getMessage(),'Impossibile leggere'),'database failure must be explicit'); }

check($data['summary']['monthChina'] === ['pv'=>0,'uv'=>0,'ips'=>0,'visits'=>0], 'no Chinese IPs must give zero counts');

// Exercise the actual SQL, including Beijing midnight, repeat visits across IPs,
// an excluded IP, an unknown address, and traffic retained from last month.
final class TrafficDatabase {
    public $prefix = 'wp_';
    public $last_error = '';
    public PDO $db;
    private array $args = [];
    public function __construct() {
        $this->db = new PDO('sqlite::memory:');
        $this->db->exec("CREATE TABLE wp_baiduseo_liuliang (time TEXT, ip TEXT, shibie TEXT, url TEXT DEFAULT '/', status INTEGER DEFAULT 1, is_new INTEGER DEFAULT 0)");
    }
    public function prepare($sql, $args) {
        $this->args = $args;
        return str_replace(['%s','%d'], '?', $sql);
    }
    public function get_results($sql, $format) {
        $statement = $this->db->prepare($sql);
        $statement->execute($this->args);
        return $statement->fetchAll(PDO::FETCH_ASSOC);
    }
}
$traffic = new TrafficDatabase();
$traffic->db->exec("INSERT INTO wp_baiduseo_liuliang(time,ip,shibie) VALUES
    ('2026-11-30 15:59:59','192.0.2.1','previous'),
    ('2026-11-30 16:00:00','192.0.2.1','repeat'),
    ('2026-12-01 01:00:00','192.0.2.2','repeat'),
    ('2026-12-02 01:00:00','192.0.2.2','second'),
    ('2026-12-02 02:00:00','192.0.2.2',''),
    ('2026-12-02 03:00:00','192.0.2.3','excluded'),
    ('2026-12-02 04:00:00','198.51.100.1','third'),
    ('2026-12-02 05:00:00','','fourth')");
$report = new LuxureatMonitor\Report($traffic, new DateTimeZone('UTC'), ['192.0.2.3'],
    static fn($ip) => str_starts_with($ip, '192.0.2.') ? ['region'=>'China','iso3'=>'CHN'] : null);
$data = $report->snapshot(new DateTimeImmutable('2026-12-12T00:30:00+08:00'));
check($data['summary']['monthChina'] === ['pv'=>4,'uv'=>2,'ips'=>2,'visits'=>4], 'China must count monthly distinct visitors and IPs');
check($data['summary']['monthPv']===6 && $data['summary']['monthUv']===4 && $data['summary']['monthIps']===3, 'month denominators must include unknown geography');
check($data['geoMeta']['pageviews']===7, 'retained geography must not be narrowed to the month');
check(!str_contains(json_encode($data),'192.0.2.') && !str_contains(json_encode($data),'repeat'), 'only aggregated statistics may leave WordPress');
$traffic->db->exec("UPDATE wp_baiduseo_liuliang SET status=0 WHERE shibie='second'");
$data=$report->snapshot(new DateTimeImmutable('2026-12-02T18:00:00+08:00'));
check($data['summary']['todayChina'] === ['pv'=>2,'uv'=>1,'ips'=>1,'visits'=>1], 'daily visits are distinct from pageviews');
check($data['summary']['yesterdayChina'] === ['pv'=>2,'uv'=>1,'ips'=>2,'visits'=>2], 'yesterday respects Beijing midnight');
check($data['summary']['weekChina'] === ['pv'=>5,'uv'=>3,'ips'=>2,'visits'=>4], 'week can start before this month');
check($data['summary']['weekVisits']===6 && $data['summary']['monthVisits']===5, 'visit denominators exclude internal IPs');
check($data['dailySeries'][0]['total']===4 && $data['weeklySeries'][0]['total']===7, 'charts exclude the same traffic as cards');
$archive=[];
$dec = new DateTimeImmutable('2026-12-02T18:00:00+08:00');
$data=$report->snapshot($dec,$archive);
check($data['summary']['totalPv']===7 && $data['summary']['totalVisits']===6 && $data['summary']['totalChinaVisits']===4, 'cumulative counts exclude tests and count visits separately');
check($data['summary']['totalFrom']==='2026-11-30 23:59:59', 'first available record in Beijing time');
check(array_sum(array_column($data['monthlyGeo'],'pageviews'))===6 && array_sum(array_column($data['monthlyGeo'],'records'))===5,'geography only includes current month');
$china = array_values(array_filter($data['monthlyGeo'], static fn($r) => $r['iso3']==='CHN'))[0];
check($china['uniqueIps']===2 && $china['records']===3, 'cross-month IP contributes only current month visits');
$counters = $archive;
unset($counters['regions']);
check($report->snapshot($dec,$counters)['totalGeo']===$data['totalGeo'], 'migrate counters from 1.4 without double counting');
check(!str_contains(json_encode($archive),'192.0.2.') && !str_contains(json_encode($archive),'uniqueIps'), 'only save region aggregates');
check($archive['regions']['CHN']['pageviews']===1 && array_sum(array_column($data['totalGeo'],'pageviews'))===7,'archive and live month combined');
unset($counters['regions']);
check($counters===['pv'=>1,'visits'=>1,'chinaVisits'=>1,'from'=>'2026-11-30 23:59:59','until'=>'2026-12-01'], 'closed periods contain aggregate counts only');
$newReport = new LuxureatMonitor\Report($traffic, new DateTimeZone('UTC'), ['192.0.2.3'],
    static fn($ip) => ['region'=>'Italy','iso3'=>'ITA']);
$updated=$newReport->reclassifyArchive($archive,['country'=>'new']);
check($updated['chinaVisits']===0 && $updated['regions']['ITA']['records']===1 && $updated['pv']===$archive['pv'], 'refresh complete history only');
$traffic->db->exec("DELETE FROM wp_baiduseo_liuliang WHERE shibie='previous'");
check($newReport->reclassifyArchive($archive,['country'=>'new'])===$archive,'never replace incomplete history');
check($report->snapshot($dec,$archive)['summary']['totalPv']===7,'expired traffic survives without double counting');
$jan = new DateTimeImmutable('2027-01-01T00:01:00+08:00');
$data=$report->snapshot($jan,$archive);
check($data['summary']['totalPv']===7 && $data['summary']['monthPv']===0 && !$data['monthlyGeo'], 'new year rolls over exactly once');
$traffic->db->exec("INSERT INTO wp_baiduseo_liuliang(time,ip,shibie) VALUES ('2026-12-31 16:00:00','192.0.2.1','new-year')");
$data=$report->snapshot($jan,$archive);
check(array_sum(array_column($data['totalGeo'],'pageviews'))===8 && array_sum(array_column($data['totalGeo'],'records'))===7, 'cumulative table survives retention');
check($data['totalGeo'][0]['uniqueIps']===null,'expired details must not cause misleading cumulative IPs');
check($data['summary']['totalPv']===8 && $data['summary']['monthPv']===1 && $data['summary']['totalChinaVisits']===5, 'first new month visitor is counted exactly once');
echo "Report aggregation, privacy, time boundaries, and failure handling passed.\n";
