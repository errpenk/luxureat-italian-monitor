const count = (value) => Number.isSafeInteger(value) && value >= 0;
const text = (value, max = 120) => typeof value === 'string' && value.length <= max;
export const DEFAULT_MONITOR_LINK = 'https://luxureat.cn/wp-admin/admin.php?page=baiduseo#/monitor';

export function snapshotUrl(input) {
  const url = new URL(input);
  if (url.origin !== 'https://luxureat.cn' || url.username || url.password ||
      url.pathname !== '/wp-admin/admin.php' || url.searchParams.get('page') !== 'baiduseo') {
    throw new Error('Inserisci il link del monitor SEO合集 di luxureat.cn.');
  }
  return new URL('/wp-json/luxureat-monitor/v1/snapshot',url.origin).href;
}

export function resolveMonitorLink(savedLink) {
  try { snapshotUrl(savedLink); return savedLink; }
  catch { return DEFAULT_MONITOR_LINK; }
}

export function validateSnapshot(input) {
  if (!input || input.schemaVersion !== 1 || input.timezone !== 'Asia/Shanghai' ||
      !text(input.updatedAt, 30) || !Number.isFinite(Date.parse(input.updatedAt))) throw new Error('Formato delle statistiche non valido.');
  const summary = validateSummary(input.summary);
  function series(rows, size) {
    if (!Array.isArray(rows) || rows.length !== 3) throw new Error('Serie temporale incompleta.');
    return rows.map((row, i) => {
      if (!text(row.label, 50) || !Array.isArray(row.values) || row.values.length !== size || !row.values.every(count) ||
          !Array.isArray(row.labels) || row.labels.length !== size || !row.labels.every(v => text(v, 20)) ||
          !count(row.total) || row.total !== row.values.reduce((a,b) => a+b, 0)) throw new Error('Serie temporale non valida.');
      return {label: row.label, labels: [...row.labels], values: [...row.values], total: row.total, color: ['#7c301e','#b68b65','#929d8d'][i]};
    });
  }
  if (!Array.isArray(input.pages) || input.pages.length > 10 || !Array.isArray(input.geo) || input.geo.length > 260) throw new Error('Distribuzioni non valide.');
  const pages = input.pages.map(row => {
    if (!text(row.label, 600) || !count(row.value)) throw new Error('Pagina non valida.');
    return {label: row.label, value: row.value, sharePct: summary.monthPv ? 100*row.value/summary.monthPv : 0};
  });
  const geo = input.geo.map(row => {
    if (!text(row.region, 100) || !(row.iso3 === null || /^[A-Z]{3}$/.test(row.iso3)) ||
        !['records','pageviews','newVisitors','uniqueIps'].every(key => count(row[key])) || row.records > row.pageviews || row.newVisitors > row.records) throw new Error('Dati geografici non validi.');
    return {region: row.region, iso3: row.iso3, records: row.records, pageviews: row.pageviews, newVisitors: row.newVisitors, uniqueIps: row.uniqueIps};
  });
  const m = input.geoMeta;
  if (!m || m.scope !== 'retained' || !['records','pageviews','uniqueIps','excludedIpCount'].every(key => count(m[key])) ||
      ![m.from,m.to].every(v => v === null || (text(v, 30) && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(v)))) throw new Error('Periodo geografico non valido.');
  for (const key of ['records','pageviews','uniqueIps']) {
    if (m[key] !== geo.reduce((sum,row) => sum + row[key],0)) throw new Error('Totali geografici incoerenti.');
  }
  // The card mirrors the retained Quota visite table, independently of monthly PV.
  summary.retainedVisits = m.records;
  summary.chinaVisits = geo.find(row => row.iso3 === 'CHN')?.records ?? 0;
  const dailySeries = series(input.dailySeries,24);
  const weeklySeries = series(input.weeklySeries,7);
  if (dailySeries[0].total !== summary.todayPv || dailySeries[1].total !== summary.yesterdayPv || weeklySeries[0].total !== summary.weekPv) throw new Error('Grafici e totali del traffico non corrispondono.');
  return {schemaVersion: 1, updatedAt: input.updatedAt, timezone: input.timezone, summary, pages, geo,
    dailySeries, weeklySeries,
    geoMeta: {from:m.from,to:m.to,scope:m.scope,records:m.records,pageviews:m.pageviews,uniqueIps:m.uniqueIps,
      excludedIpCount:m.excludedIpCount,databaseBuild: text(m.databaseBuild,20) ? m.databaseBuild : null,provider:'DB-IP Lite'}};
}

export function validateSummary(input) {
  const summary = {};
  for (const period of ['today','yesterday','week','month']) {
    for (const suffix of ['Pv','Uv','Ips']) {
      const key = period + suffix;
      if (!count(input?.[key])) throw new Error('Totali del traffico non validi.');
      summary[key] = input[key];
    }
  }
  if (input.monthPvEstimated !== false) throw new Error('Il totale mensile deve essere misurato.');
  summary.monthPvEstimated = false;
  return summary;
}

export function recentSummary(cached, now = Date.now()) {
  const time = Date.parse(cached?.updatedAt);
  const beijingDay = ms => Math.floor((ms + 8 * 3600000) / 86400000);
  if (!Number.isFinite(time) || time > now || now - time >= 300000 || beijingDay(time) !== beijingDay(now)) return null;
  const summary = validateSummary(cached.summary);
  const {chinaVisits, retainedVisits} = cached.summary;
  if (!count(chinaVisits) || !count(retainedVisits) || chinaVisits > retainedVisits) return null;
  return {updatedAt:cached.updatedAt, summary:{...summary, chinaVisits, retainedVisits}};
}
