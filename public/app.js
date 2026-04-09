// ============================================================
// EOSDA Terrain Analyzer — Frontend Orchestration
// ============================================================

const API_KEY = 'apk.87e8b9f68c5712aa13e6264fa2476e2c3e6c6dae2b13410c9ef222e20cce8f51';
const BASE_URL_DIRECT = 'https://api-connect.eos.com';

// Polygon vertices
const VERTICES = [
  { id: 'P1', lat: -28.515979, lon: -48.990591, refAlt: 19 },
  { id: 'P2', lat: -28.517864, lon: -48.993337, refAlt: 16 },
  { id: 'P3', lat: -28.518787, lon: -48.988187, refAlt: 80 },
  { id: 'P4', lat: -28.520220, lon: -48.991213, refAlt: 117 },
];

const POLYGON = {
  type: 'Polygon',
  coordinates: [[
    [-48.990591, -28.515979],
    [-48.993337, -28.517864],
    [-48.988187, -28.518787],
    [-48.991213, -28.520220],
    [-48.990591, -28.515979],
  ]],
};

// State
const state = {
  fieldId: null,
  elevations: [],
  scenes: [],
  taskNdvi: null,
  taskMulti: null,
  taskSoil: null,
  resultNdvi: null,
  resultMulti: null,
  resultSoil: null,
};

// ============================================================
// Utilities
// ============================================================

function log(msg, level = 'info') {
  const el = document.getElementById('log-output');
  const time = new Date().toLocaleTimeString();
  const entry = document.createElement('div');
  entry.className = `log-entry log-${level}`;
  entry.innerHTML = `<span class="log-time">[${time}]</span> <span class="log-msg">${escapeHtml(msg)}</span>`;
  el.appendChild(entry);
  el.scrollTop = el.scrollHeight;
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function setStepStatus(step, status) {
  const el = document.querySelector(`.step[data-step="${step}"]`);
  if (!el) return;
  el.className = `step ${status}`;
  const icons = { pending: '\u25CB', running: '\u25D4', done: '\u2713', error: '\u2717' };
  el.querySelector('.step-icon').textContent = icons[status] || '\u25CF';
}

function show(id) {
  document.getElementById(id).classList.remove('hidden');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchJSON(url, options = {}) {
  const res = await fetch(url, options);
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return { _raw: text, _status: res.status };
  }
}

function buildCurlBox(containerId, curlCmd) {
  const container = document.getElementById(containerId);
  container.innerHTML = `
    <div class="curl-header">
      <span>cURL</span>
      <button class="btn-copy" onclick="copyCurl(this)">Copiar</button>
    </div>
    <pre>${escapeHtml(curlCmd)}</pre>
  `;
}

function copyCurl(btn) {
  const pre = btn.closest('.curl-box').querySelector('pre');
  navigator.clipboard.writeText(pre.textContent).then(() => {
    btn.textContent = 'Copiado!';
    setTimeout(() => { btn.textContent = 'Copiar'; }, 1500);
  });
}

function formatJSON(obj) {
  return JSON.stringify(obj, null, 2);
}

// ============================================================
// Pipeline Steps
// ============================================================

// STEP 1: Register Field
async function step1_registerField() {
  setStepStatus(1, 'running');
  log('Etapa 1: Registrando campo via Field Management...');

  const body = {
    type: 'Feature',
    properties: {
      name: 'Terreno SC \u2014 OnSpace.AI',
      group: 'OnSpace.AI',
      years_data: [{ crop_type: 'Unknown', year: 2025, sowing_date: '2025-01-01' }],
    },
    geometry: POLYGON,
  };

  try {
    const data = await fetchJSON('/api/field', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    document.getElementById('field-raw').textContent = formatJSON(data);

    if (data.id || data._id) {
      state.fieldId = data.id || data._id;
      log(`Campo registrado com ID: ${state.fieldId}`, 'success');
      document.getElementById('field-results').innerHTML =
        `<p>Campo registrado com sucesso. <strong>Field ID:</strong> ${state.fieldId}</p>`;
    } else {
      state.fieldId = data.feature_id || (data.properties && data.properties.id) || 'N/A';
      log(`Resposta do Field Management recebida. ID: ${state.fieldId}`, 'success');
      document.getElementById('field-results').innerHTML =
        `<p>Resposta recebida. <strong>Field ID:</strong> ${state.fieldId}</p>`;
    }

    show('field-section');
    setStepStatus(1, 'done');
  } catch (err) {
    log(`Erro na Etapa 1: ${err.message}`, 'error');
    setStepStatus(1, 'error');
    document.getElementById('field-results').innerHTML = `<p style="color:var(--red)">Erro: ${escapeHtml(err.message)}</p>`;
    show('field-section');
  }
}

// STEP 2: Elevation for 4 vertices
async function step2_elevation() {
  setStepStatus(2, 'running');
  log('Etapa 2: Consultando elevacao dos 4 vertices...');

  const results = [];

  for (const v of VERTICES) {
    try {
      log(`  Consultando elevacao de ${v.id} (${v.lat}, ${v.lon})...`);
      const data = await fetchJSON(`/api/terrain/${v.lat}/${v.lon}`);
      const elevation = typeof data === 'number' ? data : (data.elevation || data.alt || data.value || data);
      results.push({ ...v, apiAlt: elevation });
      log(`  ${v.id}: ${elevation}m`, 'success');
    } catch (err) {
      results.push({ ...v, apiAlt: 'Erro' });
      log(`  Erro ao consultar ${v.id}: ${err.message}`, 'error');
    }
    // small delay to respect rate limits
    await sleep(500);
  }

  state.elevations = results;
  document.getElementById('elevation-raw').textContent = formatJSON(results);

  // Build elevation table
  const tbody = document.querySelector('#elevation-table tbody');
  tbody.innerHTML = '';
  const validAlts = results.filter(r => typeof r.apiAlt === 'number').map(r => r.apiAlt);
  const maxAlt = validAlts.length > 0 ? Math.max(...validAlts) : 150;

  results.forEach(r => {
    const tr = document.createElement('tr');
    const altNum = typeof r.apiAlt === 'number' ? r.apiAlt : 0;
    const barWidth = maxAlt > 0 ? Math.max(4, (altNum / maxAlt) * 200) : 4;
    let barColor = 'var(--green)';
    if (altNum >= 80) barColor = 'var(--red)';
    else if (altNum >= 30) barColor = 'var(--yellow)';

    tr.innerHTML = `
      <td><strong>${r.id}</strong></td>
      <td>${r.lat}</td>
      <td>${r.lon}</td>
      <td>${r.refAlt}m</td>
      <td>${typeof r.apiAlt === 'number' ? r.apiAlt + 'm' : r.apiAlt}</td>
      <td><span class="elev-bar" style="width:${barWidth}px;background:${barColor}"></span></td>
    `;
    tbody.appendChild(tr);
  });

  show('elevation-section');
  setStepStatus(2, 'done');
  log('Etapa 2 concluida.', 'success');
}

// STEP 3: Search Sentinel-2
async function step3_searchScenes() {
  setStepStatus(3, 'running');
  log('Etapa 3: Buscando cenas Sentinel-2...');

  const searchBody = {
    fields: ['sunElevation', 'cloudCoverage', 'sceneID', 'date', 'dataCoveragePercentage'],
    limit: 10,
    page: 1,
    search: {
      date: { from: '2026-01-08', to: '2026-04-08' },
      cloudCoverage: { from: 0, to: 30 },
      shape: POLYGON,
    },
    sort: { date: 'desc' },
  };

  try {
    const data = await fetchJSON('/api/search/sentinel2', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify(searchBody),
    });

    document.getElementById('scenes-raw').textContent = formatJSON(data);

    const results = data.results || data.features || [];
    state.scenes = results;

    const tbody = document.querySelector('#scenes-table tbody');
    tbody.innerHTML = '';

    // Find best scene (most recent with lowest clouds)
    let bestIdx = -1;
    let bestScore = Infinity;
    results.forEach((s, i) => {
      const cloud = s.cloudCoverage != null ? s.cloudCoverage : 100;
      if (cloud < bestScore) { bestScore = cloud; bestIdx = i; }
    });

    results.forEach((s, i) => {
      const tr = document.createElement('tr');
      if (i === bestIdx) tr.className = 'highlight-row';
      tr.innerHTML = `
        <td>${s.date || '--'}</td>
        <td style="font-size:0.75rem">${s.sceneID || '--'}</td>
        <td>${s.cloudCoverage != null ? s.cloudCoverage.toFixed(1) : '--'}</td>
        <td>${s.dataCoveragePercentage != null ? s.dataCoveragePercentage.toFixed(1) : '--'}</td>
        <td>${s.sunElevation != null ? s.sunElevation.toFixed(1) : '--'}</td>
      `;
      tbody.appendChild(tr);
    });

    if (bestIdx >= 0) {
      const best = results[bestIdx];
      document.getElementById('best-scene').innerHTML =
        `<strong>Melhor cena:</strong> ${best.date} &mdash; ${best.sceneID} &mdash; Nuvens: ${bestScore.toFixed(1)}%`;
    }

    const found = (data.meta && data.meta.found) || results.length;
    log(`Etapa 3: ${found} cenas encontradas.`, 'success');
    show('scenes-section');
    setStepStatus(3, 'done');
  } catch (err) {
    log(`Erro na Etapa 3: ${err.message}`, 'error');
    setStepStatus(3, 'error');
  }
}

// STEP 4: NDVI Statistics
async function step4_ndvi() {
  setStepStatus(4, 'running');
  log('Etapa 4: Submetendo task NDVI...');

  const body = {
    type: 'mt_stats',
    params: {
      bm_type: ['NDVI'],
      date_start: '2025-10-08',
      date_end: '2026-04-08',
      geometry: POLYGON,
      reference: 'ref_ndvi_onspace',
      sensors: ['sentinel2'],
    },
  };

  try {
    const data = await fetchJSON('/api/statistics', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    state.taskNdvi = data;
    updateTaskStatus('ndvi', data);

    // Build cURL
    const curl = `curl -s "https://api-connect.eos.com/api/gdw/api/${data.task_id || '<task_id>'}?api_key=${API_KEY}" -H "x-api-key: ${API_KEY}"`;
    buildCurlBox('ndvi-curl', curl);

    log(`Etapa 4: Task NDVI criada - ${data.task_id || 'sem task_id'}`, 'success');
    setStepStatus(4, 'done');
  } catch (err) {
    log(`Erro na Etapa 4: ${err.message}`, 'error');
    setStepStatus(4, 'error');
  }
}

// STEP 5: Multi-index
async function step5_multi() {
  setStepStatus(5, 'running');
  log('Etapa 5: Submetendo task multi-indice (NDVI+EVI+MSAVI)...');

  const body = {
    type: 'mt_stats',
    params: {
      bm_type: ['NDVI', 'EVI', 'MSAVI'],
      date_start: '2025-10-08',
      date_end: '2026-04-08',
      geometry: POLYGON,
      reference: 'ref_multi_onspace',
      sensors: ['sentinel2'],
    },
  };

  try {
    const data = await fetchJSON('/api/statistics', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    state.taskMulti = data;
    updateTaskStatus('multi', data);

    const curl = `curl -s "https://api-connect.eos.com/api/gdw/api/${data.task_id || '<task_id>'}?api_key=${API_KEY}" -H "x-api-key: ${API_KEY}"`;
    buildCurlBox('multi-curl', curl);

    log(`Etapa 5: Task multi-indice criada - ${data.task_id || 'sem task_id'}`, 'success');
    setStepStatus(5, 'done');
  } catch (err) {
    log(`Erro na Etapa 5: ${err.message}`, 'error');
    setStepStatus(5, 'error');
  }
}

// STEP 6: Soil Moisture
async function step6_soil() {
  setStepStatus(6, 'running');
  log('Etapa 6: Submetendo task Soil Moisture...');

  const body = {
    type: 'mt_stats',
    params: {
      bm_type: 'soilmoisture',
      date_start: '2026-02-07',
      date_end: '2026-04-08',
      geometry: POLYGON,
      reference: 'ref_soil_onspace',
      sensors: ['soilmoisture'],
      limit: 10,
    },
  };

  try {
    const data = await fetchJSON('/api/statistics', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    state.taskSoil = data;
    updateTaskStatus('soil', data);

    const curl = `curl -s "https://api-connect.eos.com/api/gdw/api/${data.task_id || '<task_id>'}?api_key=${API_KEY}" -H "x-api-key: ${API_KEY}"`;
    buildCurlBox('soil-curl', curl);

    log(`Etapa 6: Task Soil Moisture criada - ${data.task_id || 'sem task_id'}`, 'success');
    setStepStatus(6, 'done');
  } catch (err) {
    log(`Erro na Etapa 6: ${err.message}`, 'error');
    setStepStatus(6, 'error');
  }
}

function updateTaskStatus(prefix, data) {
  const statusEl = document.getElementById(`${prefix}-status`);
  const status = data.status || 'unknown';
  statusEl.className = `task-status status-${status === 'created' ? 'created' : status === 'done' ? 'done' : status === 'failed' ? 'failed' : 'waiting'}`;
  statusEl.textContent = `Task ID: ${data.task_id || 'N/A'} | Status: ${status}`;
  document.getElementById(`${prefix}-raw`).textContent = formatJSON(data);
}

// STEP 7: Polling
async function step7_polling() {
  setStepStatus(7, 'running');
  log('Etapa 7: Iniciando polling das tasks assincronas...');
  show('analysis-section');

  const tasks = [
    { key: 'ndvi', data: state.taskNdvi, label: 'NDVI' },
    { key: 'multi', data: state.taskMulti, label: 'Multi-indice' },
    { key: 'soil', data: state.taskSoil, label: 'Soil Moisture' },
  ];

  for (const task of tasks) {
    if (!task.data || !task.data.task_id) {
      log(`  ${task.label}: sem task_id, pulando polling.`, 'warn');
      continue;
    }

    const taskId = task.data.task_id;
    let done = false;

    for (let attempt = 1; attempt <= 5; attempt++) {
      log(`  Polling ${task.label} (tentativa ${attempt}/5)...`);
      await sleep(8000);

      try {
        const result = await fetchJSON(`/api/poll/${taskId}`);
        const status = result.status || 'unknown';
        log(`  ${task.label}: status = ${status}`);

        updateTaskStatus(task.key, { ...task.data, status, ...(result.result ? { result: result.result } : {}) });

        if (status === 'done') {
          state[`result${task.key.charAt(0).toUpperCase() + task.key.slice(1)}`] = result;
          renderStatsResults(task.key, result);
          document.getElementById(`${task.key}-raw`).textContent = formatJSON(result);
          log(`  ${task.label}: concluido!`, 'success');
          done = true;
          break;
        } else if (status === 'failed') {
          log(`  ${task.label}: task falhou.`, 'error');
          document.getElementById(`${task.key}-raw`).textContent = formatJSON(result);
          done = true;
          break;
        }
      } catch (err) {
        log(`  Erro ao fazer polling de ${task.label}: ${err.message}`, 'error');
      }
    }

    if (!done) {
      log(`  ${task.label}: timeout apos 5 tentativas. Use o cURL para verificar manualmente.`, 'warn');
    }
  }

  setStepStatus(7, 'done');
  log('Etapa 7 concluida.', 'success');
}

function renderStatsResults(prefix, data) {
  const container = document.getElementById(`${prefix}-results`);
  const results = data.result || [];

  if (!Array.isArray(results) || results.length === 0) {
    container.innerHTML = '<p style="color:var(--text-dim)">Sem dados de resultado.</p>';
    return;
  }

  let html = `<table class="stats-table"><thead><tr>
    <th>Data</th><th>Media</th><th>Min</th><th>Max</th><th>Desvio</th><th>Nuvens (%)</th>
  </tr></thead><tbody>`;

  results.forEach(r => {
    html += `<tr>
      <td>${r.date || '--'}</td>
      <td>${r.average != null ? r.average.toFixed(3) : '--'}</td>
      <td>${r.min != null ? r.min.toFixed(3) : '--'}</td>
      <td>${r.max != null ? r.max.toFixed(3) : '--'}</td>
      <td>${r.std != null ? r.std.toFixed(3) : '--'}</td>
      <td>${r.cloud_cover != null ? r.cloud_cover.toFixed(1) : '--'}</td>
    </tr>`;
  });

  html += '</tbody></table>';
  container.innerHTML = html;
}

// STEP 8: Compile report
function step8_compileReport() {
  setStepStatus(8, 'running');
  log('Etapa 8: Compilando relatorio visual...');

  // Summary cards
  const validAlts = state.elevations.filter(e => typeof e.apiAlt === 'number').map(e => e.apiAlt);
  if (validAlts.length > 0) {
    const max = Math.max(...validAlts);
    const min = Math.min(...validAlts);
    const avg = (validAlts.reduce((a, b) => a + b, 0) / validAlts.length);
    document.getElementById('elev-max').textContent = max.toFixed(0);
    document.getElementById('elev-min').textContent = min.toFixed(0);
    document.getElementById('elev-avg').textContent = avg.toFixed(1);
    document.getElementById('elev-diff').textContent = (max - min).toFixed(0);
  } else {
    // Use reference altitudes as fallback
    const refAlts = VERTICES.map(v => v.refAlt);
    const max = Math.max(...refAlts);
    const min = Math.min(...refAlts);
    const avg = (refAlts.reduce((a, b) => a + b, 0) / refAlts.length);
    document.getElementById('elev-max').textContent = max + ' (ref)';
    document.getElementById('elev-min').textContent = min + ' (ref)';
    document.getElementById('elev-avg').textContent = avg.toFixed(1) + ' (ref)';
    document.getElementById('elev-diff').textContent = (max - min) + ' (ref)';
  }

  document.getElementById('scene-count').textContent = state.scenes.length;
  document.getElementById('field-id-display').textContent = state.fieldId || 'N/A';

  show('summary-section');

  // Polygon SVG
  renderPolygonSVG();
  show('polygon-section');

  setStepStatus(8, 'done');
  log('Relatorio compilado com sucesso!', 'success');
}

function renderPolygonSVG() {
  const container = document.getElementById('polygon-container');

  // Convert geo coords to SVG coords
  const lons = VERTICES.map(v => v.lon);
  const lats = VERTICES.map(v => v.lat);
  const minLon = Math.min(...lons);
  const maxLon = Math.max(...lons);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);

  const padding = 60;
  const svgW = 500;
  const svgH = 400;
  const plotW = svgW - 2 * padding;
  const plotH = svgH - 2 * padding;

  const lonRange = maxLon - minLon || 0.001;
  const latRange = maxLat - minLat || 0.001;

  function toSVG(lon, lat) {
    const x = padding + ((lon - minLon) / lonRange) * plotW;
    // Invert Y since lat goes up but SVG Y goes down
    const y = padding + ((maxLat - lat) / latRange) * plotH;
    return { x, y };
  }

  const points = VERTICES.map(v => toSVG(v.lon, v.lat));

  // Polygon path
  const pathD = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ') + ' Z';

  // Build SVG
  let svg = `<svg width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}" xmlns="http://www.w3.org/2000/svg">`;

  // Background
  svg += `<rect width="${svgW}" height="${svgH}" fill="#0a1520" rx="8"/>`;

  // Grid lines
  for (let i = 0; i <= 4; i++) {
    const gx = padding + (i / 4) * plotW;
    const gy = padding + (i / 4) * plotH;
    svg += `<line x1="${gx}" y1="${padding}" x2="${gx}" y2="${padding + plotH}" stroke="#1e2d3d" stroke-width="1"/>`;
    svg += `<line x1="${padding}" y1="${gy}" x2="${padding + plotW}" y2="${gy}" stroke="#1e2d3d" stroke-width="1"/>`;
  }

  // Polygon fill
  svg += `<path d="${pathD}" fill="rgba(0,212,170,0.12)" stroke="#00d4aa" stroke-width="2"/>`;

  // Points and labels
  VERTICES.forEach((v, i) => {
    const p = points[i];
    const alt = (state.elevations[i] && typeof state.elevations[i].apiAlt === 'number')
      ? state.elevations[i].apiAlt : v.refAlt;

    let color = '#00d4aa'; // green < 30
    if (alt >= 80) color = '#ff5566'; // red
    else if (alt >= 30) color = '#ffcc44'; // yellow

    svg += `<circle cx="${p.x}" cy="${p.y}" r="7" fill="${color}" stroke="#fff" stroke-width="1.5"/>`;

    // Label positioning to avoid overlap
    const labelX = p.x + (i % 2 === 0 ? 12 : -12);
    const labelY = p.y + (i < 2 ? -12 : 16);
    const anchor = i % 2 === 0 ? 'start' : 'end';

    svg += `<text x="${labelX}" y="${labelY}" fill="${color}" font-size="11" font-weight="bold" text-anchor="${anchor}" font-family="sans-serif">`;
    svg += `${v.id}: ${alt}m</text>`;
    svg += `<text x="${labelX}" y="${labelY + 13}" fill="#8899aa" font-size="9" text-anchor="${anchor}" font-family="sans-serif">`;
    svg += `${v.lat.toFixed(4)}, ${v.lon.toFixed(4)}</text>`;
  });

  // Legend
  svg += `<text x="${svgW / 2}" y="${svgH - 10}" fill="#8899aa" font-size="10" text-anchor="middle" font-family="sans-serif">`;
  svg += `Verde: &lt;30m | Amarelo: 30-79m | Vermelho: &ge;80m</text>`;

  // Title
  svg += `<text x="${svgW / 2}" y="20" fill="#00d4aa" font-size="13" font-weight="bold" text-anchor="middle" font-family="sans-serif">`;
  svg += `Poligono do Terreno - Santa Catarina</text>`;

  svg += '</svg>';
  container.innerHTML = svg;
}

// ============================================================
// Main Pipeline
// ============================================================

async function startPipeline() {
  const btn = document.getElementById('btn-start');
  btn.disabled = true;
  btn.textContent = 'Executando...';

  // Reset steps
  for (let i = 1; i <= 8; i++) setStepStatus(i, 'pending');

  log('=== EOSDA Terrain Analyzer - Iniciando pipeline ===', 'info');

  // Step 1: Field Management
  await step1_registerField();

  // Step 2: Elevation
  await step2_elevation();

  // Step 3: Sentinel-2 Search
  await step3_searchScenes();

  // Steps 4-6: Submit async tasks (with 6s delay between to respect rate limits)
  await step4_ndvi();
  await sleep(6000);
  await step5_multi();
  await sleep(6000);
  await step6_soil();

  // Step 7: Poll tasks
  await step7_polling();

  // Step 8: Compile report
  step8_compileReport();

  log('=== Pipeline concluido! ===', 'success');
  btn.textContent = 'Analise Concluida';
}
