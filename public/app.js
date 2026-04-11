// ================================================================
//  EOSDA Terrain Analyzer — Full Orchestration (v2)
// ================================================================

const API_KEY  = '[oculta-no-servidor]';
const BASE_URL = `${window.location.origin}/api`;

const VERTICES = [
  { id:'P1', lat:-28.515979, lon:-48.990591, ref:19  },
  { id:'P2', lat:-28.517864, lon:-48.993337, ref:16  },
  { id:'P3', lat:-28.518787, lon:-48.988187, ref:80  },
  { id:'P4', lat:-28.520220, lon:-48.991213, ref:117 },
];

const POLYGON = {
  type:'Polygon',
  coordinates:[[
    [-48.990591,-28.515979],
    [-48.993337,-28.517864],
    [-48.988187,-28.518787],
    [-48.991213,-28.520220],
    [-48.990591,-28.515979],
  ]]
};

// ---- state ----
const S = {
  fieldId:null, elevations:[], scenes:[],
  taskNdvi:null, taskMulti:null, taskSoil:null,
  resNdvi:null, resMulti:null, resSoil:null,
};

// ================================================================
//  Helpers
// ================================================================
const $ = id => document.getElementById(id);
const show = id => $(id).classList.remove('hidden');
const sleep = ms => new Promise(r => setTimeout(r, ms));

function esc(s){ const d=document.createElement('div'); d.textContent=s; return d.innerHTML; }
function pp(o){ return JSON.stringify(o, null, 2); }

function log(msg, lvl='info'){
  const el = $('log');
  const t = new Date().toLocaleTimeString();
  const d = document.createElement('div');
  d.className = `le l-${lvl}`;
  d.innerHTML = `<span class="lt">[${t}]</span> <span class="lm">${esc(msg)}</span>`;
  el.appendChild(d);
  el.scrollTop = el.scrollHeight;
}

function setStep(n, status){
  const el = document.querySelector(`.step[data-step="${n}"]`);
  if(!el) return;
  el.className = `step ${status}`;
}

function copyBlock(btn){
  const pre = btn.closest('.panel, .panel-head').parentElement.querySelector('pre')
            || btn.closest('.curl-wrap').querySelector('pre');
  if(!pre) return;
  navigator.clipboard.writeText(pre.textContent).then(()=>{
    const orig = btn.textContent;
    btn.textContent = 'Copiado!';
    setTimeout(()=> btn.textContent = orig, 1200);
  });
}

async function api(url, opts={}){
  const res = await fetch(url, opts);
  const txt = await res.text();
  let data;
  try { data = JSON.parse(txt); }
  catch { data = { _raw: txt }; }

  if (!res.ok) {
    const msg = (data && typeof data === 'object' && data.error) ? String(data.error) : `HTTP ${res.status}`;
    const err = new Error(msg);
    err.status = res.status;
    err.data = data;
    throw err;
  }

  if (data && typeof data === 'object' && data.error) {
    const err = new Error(String(data.error));
    err.status = res.status;
    err.data = data;
    throw err;
  }

  return data;
}

function badge(id, status, extra=''){
  const el = $(id);
  const map = {aguardando:'b-wait',created:'b-created',running:'b-running',done:'b-done',failed:'b-failed'};
  el.className = `badge ${map[status]||'b-wait'}`;
  el.textContent = extra ? `${status} | ${extra}` : status;
}

function statsTable(data){
  const rows = data.result || data || [];
  if(!Array.isArray(rows)||!rows.length) return '<p style="color:var(--dim)">Sem dados.</p>';
  let h = `<table class="stbl"><thead><tr><th>Data</th><th>Media</th><th>Min</th><th>Max</th><th>Desvio</th><th>Nuvens%</th></tr></thead><tbody>`;
  rows.forEach(r=>{
    h += `<tr>
      <td>${r.date||'--'}</td>
      <td>${r.average!=null?r.average.toFixed(3):'--'}</td>
      <td>${r.min!=null?r.min.toFixed(3):'--'}</td>
      <td>${r.max!=null?r.max.toFixed(3):'--'}</td>
      <td>${r.std!=null?r.std.toFixed(3):'--'}</td>
      <td>${r.cloud_cover!=null?r.cloud_cover.toFixed(1):'--'}</td>
    </tr>`;
  });
  return h+'</tbody></table>';
}

function pickNumber(v){
  if(typeof v === 'number' && Number.isFinite(v)) return v;
  if(typeof v === 'string'){
    const n = Number(v);
    if(Number.isFinite(n)) return n;
  }
  return null;
}

function extractElevation(payload){
  if(typeof payload === 'number' && Number.isFinite(payload)) return payload;
  if(!payload || typeof payload !== 'object') return null;

  const candidates = [
    payload.elevation,
    payload.altitude,
    payload.alt,
    payload.value,
    payload.data && payload.data.elevation,
    payload.data && payload.data.alt,
    payload.data && payload.data.value,
    payload.result && payload.result.elevation,
  ];

  for(const c of candidates){
    const n = pickNumber(c);
    if(n != null) return n;
  }

  return null;
}

// ================================================================
//  STEP 1 — Field Management
// ================================================================
async function step1(){
  setStep(1,'running');
  log('Etapa 1: Registrando campo via Field Management...');

  const body = {
    type:'Feature',
    properties:{
      name:'Terreno SC \u2014 OnSpace.AI',
      group:'OnSpace.AI',
      years_data:[{crop_type:'Unknown',year:2025,sowing_date:'2025-01-01'}]
    },
    geometry: POLYGON
  };

  const curl = `curl -s -X POST "${BASE_URL}/field" \\\n  -H "Content-Type: application/json" \\\n  -d '${JSON.stringify(body)}'`;
  $('field-curl').textContent = curl;
  $('field-req').textContent = pp(body);

  try {
    const data = await api('/api/field',{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify(body)
    });
    $('field-res').textContent = pp(data);

    S.fieldId = data.id || data._id || data.feature_id
      || (data.properties&&data.properties.id) || JSON.stringify(data).slice(0,60);

    $('field-info').innerHTML = `Campo registrado. <strong>Field ID:</strong> ${esc(String(S.fieldId))}`;
    log(`Campo registrado: ${S.fieldId}`,'success');
    show('sec-field');
    setStep(1,'done');
  } catch(e){
    log(`Erro Etapa 1: ${e.message}`,'error');
    $('field-res').textContent = e.message;
    $('field-info').innerHTML = `<span style="color:var(--red)">Erro: ${esc(e.message)}</span>`;
    show('sec-field');
    setStep(1,'error');
  }
}

// ================================================================
//  STEP 2 — Elevation
// ================================================================
async function step2(){
  setStep(2,'running');
  log('Etapa 2: Consultando elevacao dos 4 vertices...');
  const results = [];

  for(const v of VERTICES){
    try{
      log(`  ${v.id} (${v.lat}, ${v.lon})...`);
      const d = await api(`/api/terrain/${v.lat}/${v.lon}`);
      const alt = extractElevation(d);
      if(alt == null) throw new Error('Resposta de elevacao inesperada');
      results.push({...v, api: alt});
      log(`  ${v.id}: ${alt}m`,'success');
    }catch(e){
      results.push({...v, api:'Erro'});
      log(`  Erro ${v.id}: ${e.message}`,'error');
    }
    await sleep(400);
  }

  S.elevations = results;
  $('elev-raw').textContent = pp(results);

  const tbody = document.querySelector('#tbl-elev tbody');
  tbody.innerHTML = '';
  const nums = results.filter(r=>typeof r.api==='number').map(r=>r.api);
  const mx = nums.length ? Math.max(...nums) : 150;

  results.forEach(r=>{
    const a = typeof r.api==='number' ? r.api : 0;
    const w = mx>0 ? Math.max(4, (a/mx)*180) : 4;
    let c = 'var(--green)';
    if(a>=80) c='var(--red)'; else if(a>=30) c='var(--yellow)';
    const tr = document.createElement('tr');
    tr.innerHTML = `<td><b>${r.id}</b></td><td>${r.lat}</td><td>${r.lon}</td><td>${r.ref}m</td>
      <td>${typeof r.api==='number'?r.api+'m':r.api}</td>
      <td><span class="elev-bar" style="width:${w}px;background:${c}"></span></td>`;
    tbody.appendChild(tr);
  });

  show('sec-elevation');
  setStep(2,'done');
  log('Etapa 2 concluida.','success');
}

// ================================================================
//  STEP 3 — Search Sentinel-2
// ================================================================
async function step3(){
  setStep(3,'running');
  log('Etapa 3: Buscando cenas Sentinel-2...');

  const body = {
    fields:['sunElevation','cloudCoverage','sceneID','date','dataCoveragePercentage'],
    limit:10, page:1,
    search:{
      date:{from:'2026-01-08',to:'2026-04-08'},
      cloudCoverage:{from:0,to:30},
      shape:POLYGON
    },
    sort:{date:'desc'}
  };

  const curl = `curl -s -X POST "${BASE_URL}/search/sentinel2" \\\n  -H "Content-Type: text/plain" \\\n  -d '${JSON.stringify(body)}'`;
  $('scenes-curl').textContent = curl;

  try{
    const data = await api('/api/search/sentinel2',{
      method:'POST',
      headers:{'Content-Type':'text/plain'},
      body:JSON.stringify(body)
    });
    $('scenes-raw').textContent = pp(data);

    const list = data.results || data.features || [];
    S.scenes = list;

    // best scene
    let bi=-1, bs=Infinity;
    list.forEach((s,i)=>{ const cc=s.cloudCoverage??100; if(cc<bs){bs=cc;bi=i;} });

    const tbody = document.querySelector('#tbl-scenes tbody');
    tbody.innerHTML='';
    list.forEach((s,i)=>{
      const tr = document.createElement('tr');
      if(i===bi) tr.className='hl';
      tr.innerHTML = `<td>${s.date||'--'}</td>
        <td style="font-size:.74rem">${s.sceneID||'--'}</td>
        <td>${s.cloudCoverage!=null?s.cloudCoverage.toFixed(1):'--'}</td>
        <td>${s.dataCoveragePercentage!=null?s.dataCoveragePercentage.toFixed(1):'--'}</td>
        <td>${s.sunElevation!=null?s.sunElevation.toFixed(1):'--'}</td>`;
      tbody.appendChild(tr);
    });

    if(bi>=0){
      const b=list[bi];
      $('best-scene-box').innerHTML=`<strong>Melhor cena:</strong> ${b.date} &mdash; ${b.sceneID} &mdash; Nuvens: ${bs.toFixed(1)}%`;
    }

    const found = (data.meta&&data.meta.found)||list.length;
    log(`Etapa 3: ${found} cenas encontradas.`, list.length ? 'success' : 'warn');
    show('sec-scenes');
    setStep(3,'done');
  }catch(e){
    log(`Erro Etapa 3: ${e.message}`,'error');
    setStep(3,'error');
  }
}

// ================================================================
//  STEPS 4-6 — Submit Stats Tasks
// ================================================================
async function submitStats(stepN, key, label, params){
  setStep(stepN,'running');
  log(`Etapa ${stepN}: Submetendo task ${label}...`);
  show('sec-analysis');

  const body = { type:'mt_stats', params };

  const curl = `curl -s -X POST "${BASE_URL}/statistics" \\\n  -H "Content-Type: application/json" \\\n  -d '${JSON.stringify(body)}'`;
  $(`${key}-curl-submit`).textContent = curl;
  badge(`badge-${key}`,'aguardando');

  try{
    const data = await api('/api/statistics',{
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify(body)
    });

    if(!data || !data.task_id) throw new Error('Resposta sem task_id (verifique API key e limites)');
    S[`task${cap(key)}`] = data;
    const tid = data.task_id || 'N/A';
    badge(`badge-${key}`, data.status||'created', `task_id: ${tid}`);

    const pollCurl = `curl -s "${BASE_URL}/poll/${tid}"`;
    $(`${key}-curl-poll`).textContent = pollCurl;
    $(`${key}-raw`).textContent = pp(data);

    log(`Etapa ${stepN}: Task ${label} criada — ${tid}`,'success');
    setStep(stepN,'done');
    return data;
  }catch(e){
    log(`Erro Etapa ${stepN}: ${e.message}`,'error');
    badge(`badge-${key}`,'failed',e.message);
    setStep(stepN,'error');
    return null;
  }
}

function cap(s){ return s.charAt(0).toUpperCase()+s.slice(1); }

async function step4(){
  return submitStats(4,'ndvi','NDVI',{
    bm_type:['NDVI'],
    date_start:'2025-10-08', date_end:'2026-04-08',
    geometry:POLYGON, reference:'ref_ndvi_onspace', sensors:['sentinel2']
  });
}

async function step5(){
  return submitStats(5,'multi','Multi-indice',{
    bm_type:['NDVI','EVI','MSAVI'],
    date_start:'2025-10-08', date_end:'2026-04-08',
    geometry:POLYGON, reference:'ref_multi_onspace', sensors:['sentinel2']
  });
}

async function step6(){
  return submitStats(6,'soil','Soil Moisture',{
    bm_type:'soilmoisture',
    date_start:'2026-02-07', date_end:'2026-04-08',
    geometry:POLYGON, reference:'ref_soil_onspace',
    sensors:['soilmoisture'], limit:10
  });
}

// ================================================================
//  STEP 7 — Polling
// ================================================================
async function step7(){
  setStep(7,'running');
  log('Etapa 7: Polling das tasks assincronas (8s entre tentativas, max 5)...');

  const jobs = [
    {key:'ndvi', task:S.taskNdvi, label:'NDVI'},
    {key:'multi', task:S.taskMulti, label:'Multi-indice'},
    {key:'soil', task:S.taskSoil, label:'Soil Moisture'},
  ];

  for(const j of jobs){
    if(!j.task||!j.task.task_id){
      log(`  ${j.label}: sem task_id — pulando.`,'warn');
      continue;
    }
    const tid = j.task.task_id;
    let finished = false;

    for(let att=1; att<=5; att++){
      log(`  Polling ${j.label} (${att}/5)...`);
      await sleep(8000);

      try{
        const r = await api(`/api/poll/${tid}`);
        const st = r.status || 'unknown';
        log(`  ${j.label}: ${st}`);
        badge(`badge-${j.key}`, st, `task_id: ${tid}`);

        if(st==='done'){
          S[`res${cap(j.key)}`] = r;
          $(`${j.key}-table`).innerHTML = statsTable(r);
          $(`${j.key}-raw`).textContent = pp(r);
          log(`  ${j.label}: concluido!`,'success');
          finished=true; break;
        }
        if(st==='failed'){
          log(`  ${j.label}: falhou.`,'error');
          $(`${j.key}-raw`).textContent = pp(r);
          finished=true; break;
        }
      }catch(e){
        log(`  Erro polling ${j.label}: ${e.message}`,'error');
      }
    }
    if(!finished) log(`  ${j.label}: timeout — use cURL para verificar.`,'warn');
  }

  setStep(7,'done');
  log('Etapa 7 concluida.','success');
}

// ================================================================
//  STEP 8 — Compile Report
// ================================================================
function step8(){
  setStep(8,'running');
  log('Etapa 8: Compilando relatorio...');

  // KPIs
  const nums = S.elevations.filter(e=>typeof e.api==='number').map(e=>e.api);
  if(nums.length){
    const mx=Math.max(...nums), mn=Math.min(...nums), avg=nums.reduce((a,b)=>a+b,0)/nums.length;
    $('k-elev-max').textContent = mx.toFixed(0);
    $('k-elev-min').textContent = mn.toFixed(0);
    $('k-elev-avg').textContent = avg.toFixed(1);
    $('k-elev-diff').textContent = (mx-mn).toFixed(0);
  } else {
    const refs = VERTICES.map(v=>v.ref);
    const mx=Math.max(...refs), mn=Math.min(...refs), avg=refs.reduce((a,b)=>a+b,0)/refs.length;
    $('k-elev-max').textContent = mx+'*';
    $('k-elev-min').textContent = mn+'*';
    $('k-elev-avg').textContent = avg.toFixed(1)+'*';
    $('k-elev-diff').textContent = (mx-mn)+'*';
  }
  $('k-scenes').textContent = S.scenes.length;
  $('k-field').textContent = S.fieldId || 'N/A';
  show('sec-summary');

  // SVG
  renderSVG();
  show('sec-polygon');

  setStep(8,'done');
  log('Relatorio compilado com sucesso!','success');
}

// ================================================================
//  SVG Polygon
// ================================================================
function renderSVG(){
  const W=520, H=420, P=65;
  const lons=VERTICES.map(v=>v.lon), lats=VERTICES.map(v=>v.lat);
  const mnLo=Math.min(...lons), mxLo=Math.max(...lons);
  const mnLa=Math.min(...lats), mxLa=Math.max(...lats);
  const rLo=mxLo-mnLo||.001, rLa=mxLa-mnLa||.001;
  const pW=W-2*P, pH=H-2*P;

  const toXY = (lo,la) => ({
    x: P+((lo-mnLo)/rLo)*pW,
    y: P+((mxLa-la)/rLa)*pH
  });

  const pts = VERTICES.map(v=>toXY(v.lon,v.lat));
  const pathD = pts.map((p,i)=>`${i?'L':'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')+'Z';

  let s = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">`;
  s += `<rect width="${W}" height="${H}" fill="#070f18" rx="10"/>`;

  // title
  s += `<text x="${W/2}" y="22" fill="#00d4aa" font-size="13" font-weight="bold" text-anchor="middle" font-family="sans-serif">Poligono do Terreno — Santa Catarina</text>`;

  // grid
  for(let i=0;i<=4;i++){
    const gx=P+(i/4)*pW, gy=P+(i/4)*pH;
    s += `<line x1="${gx}" y1="${P}" x2="${gx}" y2="${P+pH}" stroke="#1a2a3c" stroke-width="1"/>`;
    s += `<line x1="${P}" y1="${gy}" x2="${P+pW}" y2="${gy}" stroke="#1a2a3c" stroke-width="1"/>`;
  }

  // axis labels
  for(let i=0;i<=4;i++){
    const lo = mnLo + (i/4)*rLo;
    const la = mxLa - (i/4)*rLa;
    s += `<text x="${P+(i/4)*pW}" y="${P+pH+16}" fill="#6b7f94" font-size="8" text-anchor="middle" font-family="monospace">${lo.toFixed(4)}</text>`;
    s += `<text x="${P-5}" y="${P+(i/4)*pH+3}" fill="#6b7f94" font-size="8" text-anchor="end" font-family="monospace">${la.toFixed(4)}</text>`;
  }

  // polygon
  s += `<path d="${pathD}" fill="rgba(0,212,170,.1)" stroke="#00d4aa" stroke-width="2" stroke-linejoin="round"/>`;

  // edge distances (approximate)
  for(let i=0;i<VERTICES.length;i++){
    const j=(i+1)%VERTICES.length;
    const v1=VERTICES[i], v2=VERTICES[j];
    const p1=pts[i], p2=pts[j];
    const dist = haversine(v1.lat,v1.lon,v2.lat,v2.lon);
    const mx2=(p1.x+p2.x)/2, my2=(p1.y+p2.y)/2;
    s += `<text x="${mx2}" y="${my2-5}" fill="#3d8bfd" font-size="9" text-anchor="middle" font-family="sans-serif">${dist.toFixed(0)}m</text>`;
  }

  // vertices
  const labelOffsets = [
    {dx:14,dy:-14}, {dx:-14,dy:-14}, {dx:14,dy:18}, {dx:-14,dy:18}
  ];
  VERTICES.forEach((v,i)=>{
    const p=pts[i];
    const alt = (S.elevations[i]&&typeof S.elevations[i].api==='number') ? S.elevations[i].api : v.ref;
    let col='#00d4aa';
    if(alt>=80) col='#ff4d5e'; else if(alt>=30) col='#f5c542';
    const off = labelOffsets[i];
    const anch = off.dx>0?'start':'end';

    s += `<circle cx="${p.x}" cy="${p.y}" r="8" fill="${col}" stroke="#fff" stroke-width="1.5"/>`;
    s += `<text x="${p.x}" y="${p.y+4}" fill="#0b1420" font-size="8" font-weight="bold" text-anchor="middle" font-family="sans-serif">${v.id.slice(1)}</text>`;
    s += `<text x="${p.x+off.dx}" y="${p.y+off.dy}" fill="${col}" font-size="11" font-weight="bold" text-anchor="${anch}" font-family="sans-serif">${v.id}: ${alt}m</text>`;
    s += `<text x="${p.x+off.dx}" y="${p.y+off.dy+12}" fill="#6b7f94" font-size="8.5" text-anchor="${anch}" font-family="monospace">${v.lat.toFixed(4)}, ${v.lon.toFixed(4)}</text>`;
  });

  // legend
  s += `<circle cx="${P}" cy="${H-14}" r="5" fill="#00d4aa"/><text x="${P+10}" y="${H-10}" fill="#6b7f94" font-size="9" font-family="sans-serif">&lt;30m</text>`;
  s += `<circle cx="${P+60}" cy="${H-14}" r="5" fill="#f5c542"/><text x="${P+70}" y="${H-10}" fill="#6b7f94" font-size="9" font-family="sans-serif">30-79m</text>`;
  s += `<circle cx="${P+130}" cy="${H-14}" r="5" fill="#ff4d5e"/><text x="${P+140}" y="${H-10}" fill="#6b7f94" font-size="9" font-family="sans-serif">&ge;80m</text>`;

  s += '</svg>';
  $('svg-wrap').innerHTML = s;
}

function haversine(lat1,lon1,lat2,lon2){
  const R=6371000, rad=Math.PI/180;
  const dLat=(lat2-lat1)*rad, dLon=(lon2-lon1)*rad;
  const a=Math.sin(dLat/2)**2 + Math.cos(lat1*rad)*Math.cos(lat2*rad)*Math.sin(dLon/2)**2;
  return R*2*Math.atan2(Math.sqrt(a),Math.sqrt(1-a));
}

// ================================================================
//  MAIN PIPELINE
// ================================================================
async function startPipeline(){
  const btn = $('btn-start');
  btn.disabled = true;
  btn.textContent = 'Executando...';
  for(let i=1;i<=8;i++) setStep(i,'pending');

  log('=== EOSDA Terrain Analyzer — Iniciando pipeline ===');

  // 1
  await step1();

  // 2
  await step2();

  // 3
  await step3();

  // 4,5,6 with rate-limit delay
  await step4();
  await sleep(6500);
  await step5();
  await sleep(6500);
  await step6();

  // 7
  await step7();

  // 8
  step8();

  log('=== Pipeline concluido! ===','success');
  btn.textContent = 'Analise Concluida';
}
