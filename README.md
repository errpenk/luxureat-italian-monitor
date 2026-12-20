# LuxurEat Italian Monitor

## About

LuxurEat Italian Monitor is an Italian-language dashboard for [LuxurEat](https://luxureat.cn/). It shows how traffic changes over time, which pages attract the most views, and where visits come from. GitHub Pages hosts the dashboard. A WordPress connector reads the site's SEO plugin records and sends aggregate reports to the dashboard.

[Open the dashboard](https://errpenk.github.io/luxureat-italian-monitor/)

## Reading the dashboard

The five cards show pageviews for today, yesterday, this week, this month, and the full reporting period. Dates follow Beijing time (UTC+8). Weeks start on Monday at midnight. The all-time card shows the earliest verified record date.

The geographic analysis opens on **Totale** (all time). Select **Questo mese** (this month) to update the table, bar chart, and map together. Automatic refreshes preserve your selection. Reloading the page restores the all-time view.

**Quota visite** measures each country or region's share of visits. A single visit can include several pageviews. The **cina** percentage on the all-time card uses the same calculation as the **Cina** row in the all-time table.

- The numerator counts visits assigned to mainland China (`CHN`). Hong Kong, Macao, and Taiwan appear separately.
- The denominator includes all visits with `status = 1` after exclusions, including visits with an unknown location.
- The dashboard also calculates weekly and monthly shares but hides them on the cards.

## Report freshness

After sign-in, the dashboard checks WordPress every minute. When you reload the same tab, it can show the last validated report from the current Beijing day while it checks for updates. WordPress caches reports for up to a minute. Check the report timestamp when you see **Dati in cache**.

Requests time out after 20 seconds. After a temporary failure, the dashboard retries after 3, 10, and 30 seconds, then resumes its regular schedule. Permission errors follow the regular schedule. Wait for **SUBMIT** to become available before submitting another request. The geographic charts load Plotly as they approach the viewport.

## Build and install the WordPress connector

Use Node.js, npm, PHP, and Composer. The PHP tests require PDO SQLite.

```sh
npm ci
composer install --no-dev --working-dir=wordpress-plugin/luxureat-monitor
npm test
npm run build:plugin
```

1. Upload `dist/luxureat-monitor.zip` in WordPress and activate the plugin.
2. Open **Tools → Monitor SEO · Italiano** and enable public access to aggregate reports. The reports omit individual IP addresses and visitor identifiers.
3. Save your settings and clear the site’s page cache after installing or updating the connector.

### Exclude test traffic

- **Browser exclusion.** Select **Escludi questo browser** to skip new visits from the current browser, even after signing out or switching networks. The cookie lasts a year and renews during testing. Repeat this step after clearing cookies or changing browsers. Select **Includi di nuovo questo browser** to resume tracking. IP exclusions still apply.
- **IP exclusion.** Add an address or select the current connection and save. This filters every device sharing that public address across reports, charts, and page rankings. Update the list when the public address changes. The original visitor records remain intact.

## How WordPress processes traffic

### Visitor addresses

For each tracking request, the connector uses the server's `REMOTE_ADDR` before the SEO plugin writes the daily visitor record. This applies to signed-in and anonymous visitors. Newly cached pages omit visitor IPs, and the connector ignores addresses embedded in older pages. Historical records remain unchanged.

Behind a reverse proxy, configure the server to restore the client address from trusted proxies. The connector ignores forwarding headers supplied by clients. Visits without a valid public address have an unknown location.

### Geographic lookup

WordPress compares [DB-IP Lite](https://db-ip.com/) and [User Country](https://github.com/sapics/ip-location-db) locally. If they disagree, it checks IPtoASN Country and uses the majority result. If all three disagree, DB-IP takes precedence. If DB-IP has no entry, the connector uses User Country or records an unknown location when neither has an entry.

IP geolocation estimates the location of a network connection. It cannot establish a visitor's nationality or exact location.

The connector bundles all three databases. WP-Cron checks User Country and IPtoASN Country daily and DB-IP monthly. It verifies checksums and file formats for User Country and IPtoASN Country before replacing existing files. Failed updates leave the existing databases in place.

### Historical totals

Keep WP-Cron enabled and retain detailed visitor records for longer than a full calendar month. At the start of each month, the first report request or the daily scheduled task archives the previous period's dates, pageviews, visits, and regional totals, including visits from mainland China.

Archives contain aggregate counts without IP addresses. Once detailed records expire, the dashboard displays **—** for all-time unique IPs because it can no longer deduplicate addresses across months. New IP exclusions can only be applied retroactively where complete records remain available.

After a database update, the connector recalculates a period's regional distribution only if the detailed records reproduce the archived pageviews, visit count, and first timestamp. Otherwise it keeps the existing archive.

## Data credits

[DB-IP Lite](https://db-ip.com/) is available under the [Creative Commons Attribution license](https://creativecommons.org/licenses/by/4.0/). [IP Location DB](https://github.com/sapics/ip-location-db) supplies the User Country and IPtoASN Country databases.
