export function visitPercentage(visits, total) {
  return total ? visits / total * 100 : 0;
}

export function formatVisitShare(percentage) {
  return `${percentage.toFixed(1)}%`;
}

export function groupGeography(rows, total) {
  const detailed = rows.map(row => ({...row,percentage:visitPercentage(row.records, total)})).sort((a,b)=>b.records-a.records);
  const minor = detailed.filter(row => row.region !== 'Unknown' && row.percentage < 1);
  const visible = detailed.filter(row => row.region === 'Unknown' || row.percentage >= 1);
  if (minor.length) visible.push({region:'Other',records:minor.reduce((s,r)=>s+r.records,0),
    pageviews:minor.reduce((s,r)=>s+r.pageviews,0),uniqueIps:minor.some(r=>r.uniqueIps === null) ? null : minor.reduce((s,r)=>s+r.uniqueIps,0),
    percentage:minor.reduce((s,r)=>s+r.percentage,0)});
  return {detailed, minor, visible};
}

let plotlyLoading;
function loadPlotly() {
  if (window.Plotly) return Promise.resolve();
  if (!plotlyLoading) {
    plotlyLoading = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.plot.ly/plotly-3.3.0.min.js';
      script.onload = resolve;
      script.onerror = () => {
        plotlyLoading = null;
        reject(new Error('Grafici geografici non disponibili. I totali e la tabella sono aggiornati.'));
      };
      document.head.append(script);
    });
  }
  return plotlyLoading;
}

function nearCharts(signal) {
  if (!window.IntersectionObserver || window.Plotly || signal.aborted) return;
  return new Promise(resolve => {
    const done = () => {
      observer.disconnect();
      signal.removeEventListener('abort', done);
      resolve();
    };
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) done();
    }, {rootMargin:'650px 0px'});
    signal.addEventListener('abort', done, {once:true});
    observer.observe(document.getElementById('geo-bar'));
    observer.observe(document.getElementById('geo-map'));
  });
}

export async function renderGeo(rows, meta, signal) {
  const names = {CHN:'Cina', HKG:'Hong Kong (Cina)', MAC:'Macao (Cina)', TWN:'Taiwan（Cina）'};
  const regions = rows.map(row => ({...row, region: names[row.iso3] ?? row.region}));
  const {detailed, minor, visible} = groupGeography(regions, meta.records);
  const otherWasOpen = document.getElementById('geo-other-toggle')?.getAttribute('aria-expanded') === 'true';
  const period = meta.scope === 'month' ? 'Mese in corso' : 'Totale';
  const ipLabel = meta.uniqueIps === null ? '' : ` · ${meta.uniqueIps} IP`;
  document.getElementById('geo-period').textContent = meta.from
    ? `${period} · ${meta.from.slice(0,10)} – ${meta.to.slice(0,10)} · ${meta.records} visite${ipLabel} · ${meta.pageviews} PV`
    : 'Nessuna visita registrata nel periodo disponibile.';
  document.getElementById('geo-attribution').textContent = `Geolocalizzazione per Paese o regione · ${meta.provider || 'DB-IP Lite'}`;
  const table = document.createElement('table');
  table.className = 'geo-table';
  const head = table.createTHead().insertRow();
  for (const label of ['Paese o regione','Quota visite','IP unici','Pageviews']) {
    const th = document.createElement('th'); th.textContent = label; head.append(th);
  }
  const body = table.createTBody();
  let otherRow;
  for (const row of visible) {
    const tr = body.insertRow();
    for (const value of [row.region,formatVisitShare(row.percentage),row.uniqueIps ?? '—',row.pageviews]) tr.insertCell().textContent = value;
    if (row.region === 'Other') otherRow = tr;
  }
  if (otherRow) {
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.id = 'geo-other-toggle';
    toggle.className = 'geo-other-toggle';
    const label = document.createElement('span');
    label.className = 'geo-other-label';
    label.textContent = 'Other';
    toggle.append(label);
    toggle.setAttribute('aria-controls', 'geo-other-details');
    otherRow.cells[0].replaceChildren(toggle);
    const detailRow = body.insertRow();
    detailRow.id = 'geo-other-details';
    detailRow.className = 'geo-other-details';
    const cell = detailRow.insertCell();
    cell.colSpan = 4;
    const detailTable = document.createElement('table');
    detailTable.className = 'geo-table geo-other-table';
    detailTable.setAttribute('aria-label', 'Paesi e regioni in Other');
    const detailHead = detailTable.createTHead().insertRow();
    for (const label of ['Paese o regione', 'IP unici', 'Pageviews']) {
      const th = document.createElement('th');
      th.scope = 'col';
      th.textContent = label;
      detailHead.append(th);
    }
    const detailBody = detailTable.createTBody();
    for (const row of minor) {
      const tr = detailBody.insertRow();
      for (const value of [row.region, row.uniqueIps ?? '—', row.pageviews]) tr.insertCell().textContent = value;
    }
    const scroll = document.createElement('div');
    scroll.className = 'geo-other-scroll';
    scroll.tabIndex = 0;
    scroll.setAttribute('role', 'region');
    scroll.setAttribute('aria-label', 'Dettagli di Other');
    scroll.append(detailTable);
    cell.append(scroll);
    const setExpanded = expanded => {
      toggle.setAttribute('aria-expanded', String(expanded));
      toggle.setAttribute('aria-label', `${expanded ? 'Nascondi' : 'Mostra'} dettagli di Other`);
      detailRow.hidden = !expanded;
    };
    setExpanded(otherWasOpen);
    toggle.addEventListener('click', () => {
      // Only the table opens. The distribution chart always keeps its Other bucket.
      setExpanded(toggle.getAttribute('aria-expanded') !== 'true');
    });
  }
  if (!rows.length) { const cell = body.insertRow().insertCell(); cell.colSpan=4; cell.textContent='Nessun dato disponibile.'; }
  document.getElementById('geo-table').replaceChildren(table);
  await nearCharts(signal);
  if (signal.aborted) return;
  await loadPlotly();
  if (signal.aborted) return;
  if (!window.Plotly) throw new Error('Impossibile caricare i grafici geografici. I totali e la tabella sono aggiornati.');
  const layout = {margin:{t:45,b:80,l:50,r:20},height:430,paper_bgcolor:'#fff',plot_bgcolor:'#fff',font:{family:'Times New Roman'},
    dragmode:false, hovermode:'closest',
    xaxis:{title:{text:'Paese o regione'}},yaxis:{title:{text:'Quota visite (%)'},rangemode:'tozero'}};
  await Plotly.react('geo-bar',[{type:'bar',x:visible.map(r=>r.region),y:visible.map(r=>r.percentage),
    text:visible.map(r=>formatVisitShare(r.percentage)),textposition:'outside',marker:{color:visible.map(r=>r.percentage),colorscale:'YlOrRd',showscale:false},
    customdata:visible.map(r=>r.pageviews),hovertemplate:'<b>%{x}</b><br>Quota visite: %{y:.1f}%<br>Pageviews: %{customdata}<extra></extra>'}],layout,{
      responsive:true,displaylogo:false,displayModeBar:true,
      scrollZoom:false,doubleClick:false,showAxisDragHandles:false,showAxisRangeEntryBoxes:false,
      modeBarButtons:[['zoomIn2d','zoomOut2d','resetScale2d','autoScale2d']]
    });
  if (signal.aborted) return;
  const mapped = detailed.filter(r=>r.iso3);
  await Plotly.react('geo-map',[{type:'choropleth',locationmode:'ISO-3',locations:mapped.map(r=>r.iso3),z:mapped.map(r=>r.percentage),
    text:mapped.map(r=>r.region),customdata:mapped.map(r=>r.pageviews),colorscale:'YlOrRd',colorbar:{title:{text:'%'}},
    hovertemplate:'<b>%{text}</b><br>Quota visite: %{z:.1f}%<br>Pageviews: %{customdata}<extra></extra>'}],
    {margin:{t:10,b:10,l:0,r:0},height:520,font:{family:'Times New Roman'},geo:{showframe:false,showcoastlines:true,projection:{type:'natural earth'}}},
    {responsive:true,displaylogo:false});
}
