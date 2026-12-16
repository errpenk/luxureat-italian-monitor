import { DEFAULT_MONITOR_LINK, resolveMonitorLink, snapshotUrl, validateSnapshot, recentSummary } from './sync-client.mjs?v=20261216-geo3';
import { renderGeo, visitPercentage, formatVisitShare } from './geo.js?v=20261216-geo3';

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
    $(id).hidden = false;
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
let controller;
let refreshTimer;
const summaryKey = 'luxureat-monitor-summary-v6';
let lastUpdated = 0;
let fetching = false;
let monitorLink = DEFAULT_MONITOR_LINK;
let latestSnapshot;
let geoController;
let geoScope = 'month';
const scopeButtons = {month: $('geo-month'), total: $('geo-total')};
try {
  if (localStorage.getItem('luxureat-geo-period') === 'total') geoScope = 'total';
} catch { /* Optional preference. */ }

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
  renderGeo(rows, meta, signal).catch(error => {
    if (!signal.aborted) showStatus(error.message, true);
  });
}
for (const [scope, button] of Object.entries(scopeButtons)) {
  button.addEventListener('click', () => {
    if (!latestSnapshot || scope === geoScope) return;
    geoScope = scope;
    try { localStorage.setItem('luxureat-geo-period', scope); } catch { /* Optional. */ }
    drawGeography();
  });
}

async function refreshMonitor() {
  let url;
  try { url = snapshotUrl(monitorLink); }
  catch (error) { showStatus(error.message,true); return; }
  controller?.abort();
  const active = new AbortController();
  controller = active;
  fetching = true;
  showStatus('Aggiornamento delle statistiche in corso…');
  let data;
  try {
    const response = await fetch(url,{cache:'no-store',credentials:'omit',signal:AbortSignal.any([active.signal,AbortSignal.timeout(90000)])});
    if (active.signal.aborted) return;
    if (response.status === 401 || response.status === 403) {
      try { sessionStorage.removeItem(summaryKey); } catch { /* Storage is optional. */ }
      if (!lastUpdated) {
        for (const prefix of ['today','yesterday','week','month','total']) {
          setMetric(prefix + '-pv', null);
        }
        $('week-china').hidden = $('month-china').hidden = $('total-china').hidden = $('data-updated').hidden = true;
      }
      throw new Error('Abilita i report aggregati in WordPress → Strumenti → Monitor SEO · Italiano.');
    }
    if (!response.ok) throw new Error(`WordPress non disponibile (HTTP ${response.status}).`);
    data = validateSnapshot(await response.json());
    if (active.signal.aborted) return;
  } catch (error) {
    if (active.signal.aborted) return;
    showStatus(`${error.name === 'TimeoutError' ? 'Tempo di attesa esaurito.' : error.message} I dati eventualmente visibili non sono stati aggiornati. Nuovo tentativo automatico tra 5 minuti.`,true);
    return;
  } finally {
    if (controller === active) fetching = false;
  }
  lastUpdated = Date.parse(data.updatedAt);
  render(data);
  try { sessionStorage.setItem(summaryKey, JSON.stringify({summary:data.summary, updatedAt:data.updatedAt})); }
  catch { /* Storage is optional. */ }
  showStatus('Sincronizzato. Aggiornamento automatico ogni 5 minuti.');
  latestSnapshot = data;
  drawGeography();
}
function startMonitor() {
  clearInterval(refreshTimer);
  refreshMonitor();
  refreshTimer = setInterval(refreshMonitor,300000);
}
function openDashboard() {
  $('login').hidden = true;
  $('dashboard').hidden = false;
  try {
    const cached = recentSummary(JSON.parse(sessionStorage.getItem(summaryKey)));
    if (cached) renderMetrics(cached);
  } catch { /* Ignore unavailable or invalid session data. */ }
  startMonitor();
}
$('login-form').addEventListener('submit',async event => {
  event.preventDefault();
  if ((await sha256($('password').value)) !== PASSWORD_SHA256) { $('login-error').hidden = false; return; }
  try { sessionStorage.setItem('luxureat-monitor-auth','1'); } catch { /* Login still works without browser storage. */ }
  openDashboard();
});
$('sync-form').addEventListener('submit',event => {
  event.preventDefault();
  const link=$('monitor-link').value.trim();
  try { snapshotUrl(link); } catch (error) { showStatus(error.message,true); return; }
  monitorLink = link;
  try { localStorage.setItem('luxureat-monitor-link',link); } catch { /* Remembering the source is optional. */ }
  startMonitor();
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
// Catch up when a sleeping/background tab becomes visible again.
document.addEventListener('visibilitychange',() => {
  if (!document.hidden && !$('dashboard').hidden && !fetching && Date.now()-lastUpdated>300000) refreshMonitor();
});
