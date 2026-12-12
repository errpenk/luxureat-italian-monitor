# LuxurEat Italian Monitor

Italian traffic dashboard at https://errpenk.github.io/luxureat-italian-monitor/.

The dashboard reads current, aggregate SEO合集 statistics directly from WordPress as soon as it is unlocked. The configured LuxurEat source is prefilled automatically, including on a new browser without saved settings. Submitting a source remains available for an immediate refresh. The open dashboard refreshes every five minutes. WordPress does not need to remain open or logged in.

## WordPress connector

The connector source is in `wordpress-plugin/luxureat-monitor`. It reads the existing `baiduseo_liuliang` table without changing visits, articles, media, SEO settings, or retention settings.

Build an installable ZIP with Node 22+, PHP 8.0+, Composer, and `zip`:

```sh
npm ci
composer install --no-dev --prefer-dist --no-interaction --working-dir=wordpress-plugin/luxureat-monitor
npm test
npm run build:plugin
```

Install `dist/luxureat-monitor.zip` in WordPress and activate it. Open **Tools → Monitor SEO · Italiano** and explicitly enable aggregate public reporting. It is disabled on installation. The same page allows specific internal IPs to be excluded from this dashboard without deleting or changing the source records. IP exclusion lists remain on WordPress and are never committed to this repository.

The opt-in, read-only endpoint is:

```text
https://luxureat.cn/wp-json/luxureat-monitor/v1/snapshot
```

Only aggregate counts, hourly/daily series, published public page paths without query strings, and country distributions leave WordPress. No raw visitor IPs, cookies, visitor identifiers, individual timestamps, or browsing paths are exported. The endpoint is public when enabled; the existing client-side dashboard password is a convenience gate, not server-side confidentiality. Disable aggregate reporting to revoke anonymous access immediately.

IP addresses are resolved locally using the bundled DB-IP Country Lite database. A daily WordPress cron task checks for a newer monthly database; failed downloads retain the last valid database. No visitor IP is sent to a geolocation service. Database updates depend on the site's WordPress cron being run.

## Metrics and failure behavior

- PV counts pageview rows; UV counts distinct SEO合集 visitor fingerprints; IP counts follow the source plugin's distinct recorded addresses. Calendar boundaries use **Asia/Shanghai**, matching SEO合集, with conversion to the configured WordPress storage timezone. Monthly totals are measured, never extrapolated.
- Daily charts compare today/yesterday/the day before. Weekly charts compare this week/the previous two weeks. Popular public pages cover the current month.
- Geographic analysis covers **all currently retained records**, and displays its actual date range. `records` counts visitor-session rows (`status=1`), `pageviews` counts all pageview rows, and `uniqueIps` counts valid distinct IP addresses. A returning visitor can create multiple records; record share is not unique-IP share. Minor regions are grouped as Other only for display. Unknown regions remain visible and are omitted from the map.
- IP geography estimates a network's country and does not establish a person's physical location. VPNs and proxies can affect it. Internal traffic is excluded only using the administrator's explicit IP list; no whole country is excluded automatically.
- One response contains all charts and geography from a consistent database snapshot, cached on WordPress for at most 60 seconds. Errors are visible; old bundled JSON files are not used as a fallback. A failed refresh leaves any prior successful results visible with an error stating that they were not updated.

`data.json`, `geo.json`, `traffic_report.html`, and the notebook are historical artifacts. The live dashboard does not read or update them. No raw visit exports or current business content should be added to this repository.

## Attribution

[IP Geolocation by DB-IP](https://db-ip.com), Country Lite, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Country codes/names: `i18n-iso-countries` (MIT). MMDB reader: `maxmind-db/reader` (Apache 2.0). Their licenses are included in the generated plugin package.
