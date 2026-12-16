document.getElementById('monitor-check').addEventListener('click',async () => {
  const result = document.getElementById('monitor-check-result');
  result.textContent = 'Analisi in corso…';
  try {
    const config = window.LuxureatMonitorCheck;
    const response = await fetch(config.url,{method:'POST',credentials:'same-origin',
      body:new URLSearchParams({action:'luxureat_monitor_snapshot',nonce:config.nonce}),signal:AbortSignal.timeout(90000)});
    const body = await response.json();
    if (!response.ok || !body.success) throw new Error(body.data?.message || 'Statistiche non disponibili');
    const data = body.data;
    result.textContent = `Aggiornato: ${data.updatedAt}\nPV oggi: ${data.summary.todayPv}\nPV ieri: ${data.summary.yesterdayPv}\nPV settimana: ${data.summary.weekPv}\nPV mese: ${data.summary.monthPv}\nPV totali: ${data.summary.totalPv}\nVisite conservate: ${data.geoMeta.records}\nIP unici: ${data.geoMeta.uniqueIps}\nPV conservati: ${data.geoMeta.pageviews}\nPaesi e regioni: ${data.geo.length}\nDatabase: ${data.geoMeta.databaseBuild}\nIP interni esclusi: ${data.geoMeta.excludedIpCount}`;
  } catch (error) { result.textContent = error.message; }
});
