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
  if (!Array.isArray(input.pages) || input.pages.length > 10 || !Array.isArray(input.monthlyGeo) || input.monthlyGeo.length > 260) throw new Error('Distribuzioni non valide.');
  const pages = input.pages.map(row => {
    if (!text(row.label, 600) || !count(row.value)) throw new Error('Pagina non valida.');
    return {label: row.label, value: row.value, sharePct: summary.monthPv ? 100*row.value/summary.monthPv : 0};
  });
  function distribution(rows, withIps = true) {
    if (!Array.isArray(rows) || rows.length > 260) throw new Error('Distribuzione geografica non valida.');
    const seen = new Set();
    return rows.map(row => {
      if (!text(row.region, 100) || !(row.iso3 === null || /^[A-Z]{3}$/.test(row.iso3)) || seen.has(row.iso3) ||
          !['records','pageviews','newVisitors'].every(key => count(row[key])) || row.records > row.pageviews ||
          row.newVisitors > row.records || (withIps && !count(row.uniqueIps))) throw new Error('Dati geografici non validi.');
      seen.add(row.iso3);
      return {region: row.region, iso3: row.iso3, records: row.records, pageviews: row.pageviews,
        newVisitors: row.newVisitors, uniqueIps: withIps ? row.uniqueIps : null};
    });
  }
  const geo = distribution(input.monthlyGeo);
  const m = input.geoMeta;
  const sum = key => geo.reduce((total,row) => total + row[key],0);
  if (!count(m?.excludedIpCount) || sum('pageviews') !== summary.monthPv || sum('records') !== summary.monthVisits ||
      (geo.find(row => row.iso3 === 'CHN')?.records ?? 0) !== summary.monthChinaVisits) {
    throw new Error('Totali geografici mensili incoerenti.');
  }
  const beijing = new Date(Date.parse(input.updatedAt) + 8 * 3600000).toISOString().slice(0,10);
  const completeIps = m.pageviews === summary.totalPv && m.records === summary.totalVisits;
  const totalGeo = distribution(input.totalGeo ?? input.geo, completeIps);
  const cumulative = key => totalGeo.reduce((total,row) => total + row[key],0);
  if (cumulative('pageviews') !== summary.totalPv || cumulative('records') !== summary.totalVisits ||
      (totalGeo.find(row => row.iso3 === 'CHN')?.records ?? 0) !== summary.totalChinaVisits) {
    throw new Error('Totali geografici cumulativi incoerenti.');
  }
  const provider = text(m.provider, 80) && m.provider ? m.provider : 'DB-IP Lite';
  const totalGeoMeta = {from:summary.totalFrom, to:beijing, scope:'total', records:summary.totalVisits,
    pageviews:summary.totalPv, uniqueIps:completeIps ? cumulative('uniqueIps') : null,
    databaseBuild:text(m.databaseBuild,20) ? m.databaseBuild : null, provider};
  const dailySeries = series(input.dailySeries,24);
  const weeklySeries = series(input.weeklySeries,7);
  if (dailySeries[0].total !== summary.todayPv || dailySeries[1].total !== summary.yesterdayPv || weeklySeries[0].total !== summary.weekPv) throw new Error('Grafici e totali del traffico non corrispondono.');
  return {schemaVersion: 1, updatedAt: input.updatedAt, timezone: input.timezone, summary, pages, geo,
    dailySeries, weeklySeries, totalGeo, totalGeoMeta,
    geoMeta: {from:beijing.slice(0,8)+'01',to:beijing,scope:'month',records:summary.monthVisits,pageviews:summary.monthPv,uniqueIps:sum('uniqueIps'),
      excludedIpCount:m.excludedIpCount,databaseBuild: text(m.databaseBuild,20) ? m.databaseBuild : null,provider}};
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
  const weekVisits = input.weekVisits;
  const weekChinaVisits = input.weekChina?.visits ?? input.weekChinaVisits;
  if (!count(weekVisits) || !count(weekChinaVisits) || weekChinaVisits > weekVisits || weekVisits > summary.weekPv) {
    throw new Error('Visite settimanali non valide.');
  }
  const {monthVisits, totalVisits, totalChinaVisits, totalPv, totalFrom} = input;
  const monthChinaVisits = input.monthChina?.visits ?? input.monthChinaVisits;
  if (![monthVisits, monthChinaVisits, totalVisits, totalChinaVisits, totalPv].every(count) ||
      monthChinaVisits > monthVisits || monthVisits > summary.monthPv || totalChinaVisits > totalVisits ||
      totalVisits > totalPv || totalPv < summary.monthPv || totalVisits < monthVisits ||
      totalChinaVisits < monthChinaVisits || totalChinaVisits - monthChinaVisits > totalVisits - monthVisits ||
      (totalFrom !== null && !(text(totalFrom, 19) && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(totalFrom))) ||
      (totalPv > 0 && !totalFrom)) throw new Error('Totali cumulativi non validi.');
  Object.assign(summary, {weekVisits, weekChinaVisits, monthVisits, monthChinaVisits, totalPv, totalFrom, totalVisits, totalChinaVisits});
  summary.monthPvEstimated = false;
  return summary;
}

const beijingDay = ms => Math.floor((ms + 8 * 3600000) / 86400000);

export function cachedSnapshot(cached, now = Date.now()) {
  const time = Date.parse(cached?.updatedAt);
  if (!Number.isFinite(time) || time > now || beijingDay(time) !== beijingDay(now)) return null;
  try {
    // Restore only the validated fields. The server uses geoMeta for retained
    // history, whereas the dashboard stores separate monthly and total scopes.
    const total = cached.totalGeoMeta;
    return validateSnapshot({
      ...cached, monthlyGeo: cached.geo,
      geoMeta: {...cached.geoMeta, records: total.uniqueIps === null ? null : total.records, pageviews: total.pageviews}
    });
  } catch { return null; }
}

export function recentSummary(cached, now = Date.now()) {
  const time = Date.parse(cached?.updatedAt);
  if (!Number.isFinite(time) || time > now || now - time >= 300000 || beijingDay(time) !== beijingDay(now)) return null;
  try { return {updatedAt:cached.updatedAt, summary:validateSummary(cached.summary)}; }
  catch { return null; }
}
