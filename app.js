import { DEFAULT_MONITOR_LINK, resolveMonitorLink, snapshotUrl, validateSnapshot, cachedSnapshot, recentSummary } from './sync-client.mjs?v=20261217-refresh1';
import { renderGeo, visitPercentage, formatVisitShare } from './geo.js?v=20261217-geo4';

const PASSWORD_SHA256 = 'f16ba757861b8f2bf1a99438dcf7a080869ef9a4ab9f52517e4f890c1892794d';
const $ = (id) => document.getElementById(id);
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

async function sha256(value) {
  const bytes = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function setMetric(id, value) { $(id).textContent = value ?? '—'; }
function renderRanked(id, rows) {
  const list = $(id);
  list.replaceChildren(...(rows?.length ? rows : [{label: 'Nessun dato disponibile.', value: ''}]).map((row) => {
    const item = document.createElement('li');
    item.textContent = row.value !== '' && row.value != null
      ? `${row.label} — ${row.value} PV${Number.isFinite(row.sharePct) ? ` (${row.sharePct.toFixed(2)}%)` : ''}`
      : row.label;
    return item;
  }));
}
function renderMetrics(data) {
  setMetric('today-pv', data.summary?.todayPv);
  setMetric('yesterday-pv', data.summary?.yesterdayPv);
  setMetric('week-pv', data.summary?.weekPv);
  const monthPv = data.summary?.monthPv;
  setMetric('month-pv', monthPv == null ? null : `${data.summary?.monthPvEstimated ? '≈ ' : ''}${Number(monthPv).toLocaleString('it-IT')}`);
  $('month-pv').title = data.summary?.monthPvEstimateNote || '';
  const {totalPv, totalFrom} = data.summary;
  setMetric('total-pv', totalPv.toLocaleString('it-IT'));
  const from = totalFrom?.slice(0,10).split('-').reverse().join('/');
  $('total-label').textContent = from ? `Pageviews totali dal ${from}` : 'Pageviews totali';
  for (const period of ['week','month','total']) {
    const id = period + '-china';
    const visits = data.summary[period + 'Visits'];
    const china = data.summary[period + 'ChinaVisits'];
    $(id).textContent = visits ? `cina: ${formatVisitShare(visitPercentage(china, visits))}` : 'cina: —';
    $(id).hidden = period !== 'total';
  }
  $('data-updated').textContent = `Aggiornato: ${new Date(data.updatedAt).toLocaleString('it-IT')} · Dati in ora di Pechino (UTC+8)`;
  $('data-updated').hidden = false;
}

function render(data) {
  renderMetrics(data);
  renderRanked('pages', data.pages.slice(0, 5));
  renderLineChart('daily-chart', data.dailySeries, '24 ore');
  renderLineChart('weekly-chart', data.weeklySeries, '7 giorni');
}

function renderLineChart(id, series, label) {
  const chart = $(id);
  const width = 1000;
  const height = 330;
  const pad = {left: 52, right: 24, top: 42, bottom: 44};
  const points = series?.[0]?.values?.length || 1;
  const max = Math.max(...(series || []).flatMap((item) => item.values), 1);
  const x = (index) => pad.left + (index * (width - pad.left - pad.right)) / Math.max(points - 1, 1);
  const y = (value) => height - pad.bottom - (value * (height - pad.top - pad.bottom)) / max;
  const linePath = (values) => values.map((value, index) => {
    const currentX = x(index), currentY = y(value);
    if (!index) return `M ${currentX} ${currentY}`;
    const previousX = x(index - 1), previousY = y(values[index - 1]);
    const control = (currentX - previousX) / 2;
    return `C ${previousX + control} ${previousY}, ${currentX - control} ${currentY}, ${currentX} ${currentY}`;
  }).join(' ');
  const grid = [0, .25, .5, .75, 1].map((ratio) => `<line x1="${pad.left}" x2="${width - pad.right}" y1="${y(max * ratio)}" y2="${y(max * ratio)}" class="chart-grid"/><text x="${pad.left - 10}" y="${y(max * ratio) + 5}" text-anchor="end" class="chart-axis">${Math.round(max * ratio)}</text>`).join('');
  const paths = (series || []).map((item) => `<path d="${linePath(item.values)}" class="chart-line" style="--series-color:${item.color}"/>`).join('');
  const dots = (series || []).flatMap((item) => item.values.map((value, index) => `<circle cx="${x(index)}" cy="${y(value)}" r="5" class="chart-dot" style="--series-color:${item.color}" data-label="${escapeHtml(item.label)}" data-index="${index}" data-value="${value}"/>`)).join('');
  const labels = (series?.[0]?.labels || []).map((item, index) => `<text x="${x(index)}" y="${height - 14}" text-anchor="middle" class="chart-axis">${escapeHtml(item)}</text>`).join('');
  const legend = (series || []).map((item) => `<span><i style="background:${item.color}"></i>${escapeHtml(item.label)}</span>`).join('');
  const summary = (series || []).map((item) => `<span><i style="border-color:${item.color}"></i>${escapeHtml(item.label)} PV ${(item.total ?? item.values.reduce((total, value) => total + Number(value || 0), 0))}</span>`).join('');
  chart.innerHTML = `<div class="chart-caption"><strong>${label}</strong><span>${legend}</span></div><div class="chart-canvas"><svg viewBox="0 0 ${width} ${height}" role="img"><rect class="chart-hit-area" x="${pad.left}" y="${pad.top}" width="${width - pad.left - pad.right}" height="${height - pad.top - pad.bottom}"/>${grid}<line class="chart-hover-line" x1="0" x2="0" y1="${pad.top}" y2="${height - pad.bottom}" hidden/>${paths}${dots}${labels}</svg><div class="chart-tooltip" hidden></div></div><div class="chart-summary">${summary}</div>`;
  const tooltip = chart.querySelector('.chart-tooltip');
  const hoverLine = chart.querySelector('.chart-hover-line');
  const svg = chart.querySelector('svg');
  const show = (event) => {
    const rect = svg.getBoundingClientRect();
    const position = (event.clientX - rect.left) * width / rect.width;
    const index = Math.max(0, Math.min(points - 1, Math.round((position-pad.left)/(width-pad.left-pad.right) * (points - 1))));
    const values = (series || []).map((item) => `<div><i style="background:${item.color}"></i>${escapeHtml(item.label)}: ${item.values[index] ?? 0} PV</div>`).join('');
    tooltip.innerHTML = `<strong>${escapeHtml(series?.[0]?.labels?.[index] || '')}</strong>${values}`;
    tooltip.hidden = false;
    tooltip.style.left = `${Math.max(14, Math.min(86, (x(index) / width) * 100))}%`;
    tooltip.style.top = '4%';
    hoverLine.setAttribute('x1', x(index)); hoverLine.setAttribute('x2', x(index)); hoverLine.hidden = false;
  };
  svg.addEventListener('mousemove', show);
  svg.addEventListener('mouseleave', () => { tooltip.hidden = true; hoverLine.hidden = true; });
}

function showStatus(message, failed = false) {
  $('sync-status').textContent = message;
  $('sync-status').hidden = false;
  $('sync-status').classList.toggle('error', failed);
}
const pollMs = 60_000;
const retryMs = [3_000, 10_000, 30_000];
const snapshotKey = 'luxureat-monitor-snapshot-v1';
let refreshTimer;
let nextRefresh = 0;
const summaryKey = 'luxureat-monitor-summary-v6';
let lastUpdated = 0;
let fetching = false;
let monitorLink = DEFAULT_MONITOR_LINK;
let latestSnapshot;
let geoController;
let geoScope = 'total';
const scopeButtons = {total: $('geo-total'), month: $('geo-month')};

function drawGeography() {
  geoController?.abort();
  geoController = new AbortController();
  const {signal} = geoController;
  for (const [scope, button] of Object.entries(scopeButtons)) {
    button.disabled = false;
    button.setAttribute('aria-pressed', String(scope === geoScope));
  }
  const {geo, geoMeta, totalGeo, totalGeoMeta} = latestSnapshot;
  const [rows, meta] = geoScope === 'month' ? [geo, geoMeta] : [totalGeo, totalGeoMeta];
  $('geo-error').hidden = true;
  renderGeo(rows, meta, signal).catch(error => {
    if (signal.aborted) return;
    $('geo-error').textContent = error.message;
    $('geo-error').hidden = false;
  });
}
for (const [scope, button] of Object.entries(scopeButtons)) {
  button.addEventListener('click', () => {
    if (!latestSnapshot || scope === geoScope) return;
    geoScope = scope;
    drawGeography();
  });
}

function displaySnapshot(data) {
  lastUpdated = Date.parse(data.updatedAt);
  latestSnapshot = data;
  render(data);
  drawGeography();
}

// A single timer owns both polling and retries. Manual refresh replaces only
// the pending timer, never a request already in progress.
function schedule(delay, attempt = 0, checkingCache = false) {
  nextRefresh = Date.now() + delay;
  refreshTimer = setTimeout(() => refreshMonitor(attempt, checkingCache), delay);
}

async function refreshMonitor(attempt = 0, checkingCache = false) {
  if (fetching || $('dashboard').hidden) return;
  clearTimeout(refreshTimer);
  fetching = true;
  $('sync-submit').disabled = true;
  showStatus(lastUpdated ? 'Aggiornamento in corso… Dati in cache visibili.' : 'Aggiornamento delle statistiche in corso…');
  const started = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  let denied = false;
  try {
    const response = await fetch(snapshotUrl(monitorLink), {
      cache: 'no-store', credentials: 'omit', signal: controller.signal
    });
    denied = response.status === 401 || response.status === 403;
    if (denied) {
      try {
        sessionStorage.removeItem(snapshotKey);
        sessionStorage.removeItem(summaryKey);
      } catch { /* Storage is optional. */ }
      throw new Error('Verifica che i report aggregati siano abilitati in WordPress.');
    }
    if (!response.ok) throw new Error(`WordPress non disponibile (HTTP ${response.status}).`);
    const data = validateSnapshot(await response.json());
    const time = Date.parse(data.updatedAt);
    const unchanged = time <= lastUpdated;
    if (!unchanged || (!latestSnapshot && time === lastUpdated)) {
      displaySnapshot(data);
      try {
        sessionStorage.setItem(snapshotKey, JSON.stringify(data));
        sessionStorage.removeItem(summaryKey);
      } catch { /* Keep the in-memory report if storage is unavailable. */ }
    }
    // WordPress timestamps have second precision. Its 60 s cache starts
    // after generation, so check again just past expiry on a cache hit.
    const cached = unchanged || time < Math.floor(started / 1000) * 1000;
    const regular = Math.max(0, started + pollMs - Date.now());
    const expiry = Math.max(3000, time + pollMs + 3000 - Date.now());
    if (cached && !checkingCache && expiry < regular) {
      showStatus(`Dati in cache. Nuovo controllo tra ${Math.ceil(expiry / 1000)} secondi.`);
      schedule(expiry, 0, true);
    } else {
      showStatus(cached ? 'Dati in cache. Controllo automatico ogni 60 secondi.'
        : 'Dati aggiornati. Controllo automatico ogni 60 secondi.');
      schedule(regular);
    }
  } catch (error) {
    const reason = controller.signal.aborted ? 'Tempo di attesa esaurito.'
      : error instanceof TypeError ? 'Connessione a WordPress non riuscita.' : error.message;
    const retry = !denied && attempt < retryMs.length;
    const delay = retry ? retryMs[attempt] : pollMs;
    const previous = lastUpdated ? ' Restano visibili gli ultimi dati disponibili.' : '';
    showStatus(`${reason}${previous} Nuovo tentativo tra ${delay/1000} secondi.`, true);
    schedule(delay, retry ? attempt + 1 : 0);
  } finally {
    clearTimeout(timeout);
    fetching = false;
    $('sync-submit').disabled = false;
  }
}

function openDashboard() {
  $('login').hidden = true;
  $('dashboard').hidden = false;
  try {
    const cached = cachedSnapshot(JSON.parse(sessionStorage.getItem(snapshotKey)));
    if (cached) displaySnapshot(cached);
    else {
      // Migrate the previous version's summary on the first reload.
      const summary = recentSummary(JSON.parse(sessionStorage.getItem(summaryKey)));
      if (summary) {
        lastUpdated = Date.parse(summary.updatedAt);
        renderMetrics(summary);
      }
    }
  } catch { /* Ignore unavailable or invalid session data. */ }
  refreshMonitor();
}
$('login-form').addEventListener('submit',async event => {
  event.preventDefault();
  if ((await sha256($('password').value.toLowerCase())) !== PASSWORD_SHA256) { $('login-error').hidden = false; return; }
  try { sessionStorage.setItem('luxureat-monitor-auth','1'); } catch { /* Login still works without browser storage. */ }
  openDashboard();
});
$('sync-form').addEventListener('submit',event => {
  event.preventDefault();
  if (fetching) return;
  const link=$('monitor-link').value.trim();
  try { snapshotUrl(link); } catch (error) { showStatus(error.message,true); return; }
  monitorLink = link;
  try { localStorage.setItem('luxureat-monitor-link',link); } catch { /* Remembering the source is optional. */ }
  refreshMonitor();
});
let savedLink;
try { savedLink = localStorage.getItem('luxureat-monitor-link'); } catch { /* Use the configured source. */ }
if (!savedLink) {
  try { savedLink = sessionStorage.getItem('luxureat-monitor-link'); } catch { /* Use the configured source. */ }
}
monitorLink = resolveMonitorLink(savedLink);
$('monitor-link').value = monitorLink;
let authenticated = false;
try { authenticated = sessionStorage.getItem('luxureat-monitor-auth') === '1'; } catch { /* Show the login form. */ }
if (authenticated) openDashboard();
// Catch up once when a suspended tab wakes or connectivity returns.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && Date.now() >= nextRefresh) refreshMonitor();
});
window.addEventListener('online', () => refreshMonitor());
