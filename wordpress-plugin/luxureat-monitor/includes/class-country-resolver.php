<?php
namespace LuxureatMonitor;

use MaxMind\Db\Reader;

/** All lookups are local. Only the aggregate report leaves WordPress. */
final class CountryResolver {
    public const SOURCES = ['country'=>'DB-IP Lite', 'user-country'=>'User Country', 'iptoasn-country'=>'IPtoASN'];
    private array $readers = [];
    private array $countries;
    private array $cache = [];

    public function __construct(array $countries, string $bundle, string $updates) {
        $this->countries = $countries;
        foreach (self::SOURCES as $name => $label) {
            $reader = new Reader("$bundle/$name.mmdb");
            $path = "$updates/$name.mmdb";
            if (is_readable($path)) {
                try {
                    $candidate = new Reader($path);
                    if ($candidate->metadata()->buildEpoch >= $reader->metadata()->buildEpoch) {
                        $reader->close();
                        $reader = $candidate;
                    } else {
                        $candidate->close();
                    }
                } catch (\Throwable $e) {
                    // A broken update never displaces a working bundled file.
                }
            }
            $this->readers[$name] = $reader;
        }
    }

    public function builds(): array {
        return array_map(static fn($reader) => gmdate('Y-m-d', $reader->metadata()->buildEpoch), $this->readers);
    }

    private function code(string $source, string $ip): ?string {
        $code = $this->readers[$source]->get($ip)['country']['iso_code'] ?? '';
        return isset($this->countries[$code]) ? $code : null;
    }

    // An ASN alone does not determine the visitor's location.
    public static function choose(?string $primary, ?string $user, ?string $network): ?string {
        if ($user !== null && $user === $network) return $user;
        return $primary ?? $user;
    }

    public function __invoke(string $ip): ?array {
        if (!filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE)) return null;
        if (!array_key_exists($ip, $this->cache)) {
            $primary = $this->code('country', $ip);
            $user = $this->code('user-country', $ip);
            $network = $primary !== $user ? $this->code('iptoasn-country', $ip) : null;
            $this->cache[$ip] = self::choose($primary, $user, $network);
        }
        return $this->countries[$this->cache[$ip] ?? ''] ?? null;
    }

    public function close(): void {
        foreach ($this->readers as $reader) $reader->close();
    }
}
