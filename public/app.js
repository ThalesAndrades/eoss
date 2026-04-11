// ================================================================
//  EOSDA Terrain Analyzer — Full Orchestration (v2)
// ================================================================

const API_KEY  = '[oculta-no-servidor]';
const BASE_URL = `${window.location.origin}/api`;

const DEFAULT_AOI_POINTS = [
  { lat:-28.515979, lon:-48.990591 },
  { lat:-28.517864, lon:-48.993337 },
  { lat:-28.520220, lon:-48.991213 },
  { lat:-28.518787, lon:-48.988187 },
];

// ---- state ----
const S = {
  fieldId:null, elevations:[], scenes:[],
  taskNdvi:null, taskMulti:null, taskSoil:null,
  resNdvi:null, resMulti:null, resSoil:null,
  aoiPoints: DEFAULT_AOI_POINTS.slice(),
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
    payload.index_value,
    payload.data && payload.data.elevation,
    payload.data && payload.data.alt,
    payload.data && payload.data.value,
    payload.data && payload.data.index_value,
    payload.result && payload.result.elevation,
  ];

  for(const c of candidates){
    const n = pickNumber(c);
    if(n != null) return n;
  }

  return null;
}

function setText(id, v){
  const el = $(id);
  if(!el) return;
  el.textContent = v;
}

function verticesFromPoints(points){
  return points.map((p,i)=>({
    id:`P${i+1}`,
    lat:p.lat,
    lon:p.lon,
    ref:null
  }));
}

function polygonFromPoints(points){
  const ring = points.map(p=>[p.lon, p.lat]);
  if(points.length) ring.push([points[0].lon, points[0].lat]);
  return { type:'Polygon', coordinates:[ring] };
}

function orient(ax, ay, bx, by, cx, cy){
  return (bx-ax)*(cy-ay) - (by-ay)*(cx-ax);
}

function onSeg(ax, ay, bx, by, cx, cy){
  return Math.min(ax,bx) <= cx && cx <= Math.max(ax,bx) && Math.min(ay,by) <= cy && cy <= Math.max(ay,by);
}

function segIntersects(a, b, c, d){
  const o1 = orient(a.lon,a.lat,b.lon,b.lat,c.lon,c.lat);
  const o2 = orient(a.lon,a.lat,b.lon,b.lat,d.lon,d.lat);
  const o3 = orient(c.lon,c.lat,d.lon,d.lat,a.lon,a.lat);
  const o4 = orient(c.lon,c.lat,d.lon,d.lat,b.lon,b.lat);

  if(o1 === 0 && onSeg(a.lon,a.lat,b.lon,b.lat,c.lon,c.lat)) return true;
  if(o2 === 0 && onSeg(a.lon,a.lat,b.lon,b.lat,d.lon,d.lat)) return true;
  if(o3 === 0 && onSeg(c.lon,c.lat,d.lon,d.lat,a.lon,a.lat)) return true;
  if(o4 === 0 && onSeg(c.lon,c.lat,d.lon,d.lat,b.lon,b.lat)) return true;

  return (o1 > 0) !== (o2 > 0) && (o3 > 0) !== (o4 > 0);
}

function isSelfIntersecting(points){
  if(!Array.isArray(points) || points.length < 4) return false;
  const n = points.length;
  for(let i=0;i<n;i++){
    const a = points[i];
    const b = points[(i+1)%n];
    for(let j=i+1;j<n;j++){
      if(Math.abs(i-j) <= 1) continue;
      if(i === 0 && j === n-1) continue;
      const c = points[j];
      const d = points[(j+1)%n];
      if(segIntersects(a,b,c,d)) return true;
    }
  }
  return false;
}

function getAoiPoints(){
  return Array.isArray(S.aoiPoints) ? S.aoiPoints : [];
}

function getVertices(){
  return verticesFromPoints(getAoiPoints());
}

function getPolygon(){
  return polygonFromPoints(getAoiPoints());
}

function bboxFromPoints(points){
  if(!points.length) return null;
  let mnLat=Infinity,mxLat=-Infinity,mnLon=Infinity,mxLon=-Infinity;
  for(const p of points){
    mnLat=Math.min(mnLat,p.lat); mxLat=Math.max(mxLat,p.lat);
    mnLon=Math.min(mnLon,p.lon); mxLon=Math.max(mxLon,p.lon);
  }
  return { mnLat,mxLat,mnLon,mxLon };
}

function fmtBBox(b){
  if(!b) return '--';
  return `${b.mnLat.toFixed(4)},${b.mnLon.toFixed(4)} | ${b.mxLat.toFixed(4)},${b.mxLon.toFixed(4)}`;
}

function dateISO(deltaDays){
  const d = new Date();
  d.setDate(d.getDate() + deltaDays);
  return d.toISOString().slice(0,10);
}

function sampleVertices(vertices, max=8){
  if(!Array.isArray(vertices) || !vertices.length) return [];
  if(vertices.length <= max) return vertices;
  const out = [];
  for(let i=0;i<max;i++){
    const idx = Math.round((i*(vertices.length-1))/(max-1));
    out.push(vertices[idx]);
  }
  return out;
}

// ================================================================
//  AOI Map (Leaflet)
// ================================================================
let MAP = null;
let MAP_MARKERS = [];
let MAP_LINE = null;
let MAP_POLY = null;
let MAP_OVERLAY = null;
let OVERLAY_ACTIVE = false;
let FINAL_IMAGE_URL = null;

function updateAoiUI(){
  const pts = getAoiPoints();
  setText('aoi-points', String(pts.length));
  setText('aoi-bbox', fmtBBox(bboxFromPoints(pts)));

  const hint = $('map-hint');
  const btn = $('btn-start');
  const invalid = pts.length >= 4 && isSelfIntersecting(pts);
  if(hint){
    if(pts.length < 3) hint.textContent = 'Clique no mapa para adicionar pontos. Use pelo menos 3 pontos para fechar o poligono.';
    else if(invalid) hint.textContent = 'Poligono invalido (auto-interseccao). Ajuste a ordem dos pontos ou use Limpar e desenhe novamente.';
    else hint.textContent = 'Area pronta. Clique em Iniciar Analise Completa para gerar o relatorio.';
  }
  if(btn && btn.textContent !== 'Executando...'){
    btn.disabled = pts.length < 3 || invalid;
  }
}

function clearMapLayers(){
  MAP_MARKERS.forEach(m => m.remove());
  MAP_MARKERS = [];
  if(MAP_LINE){ MAP_LINE.remove(); MAP_LINE = null; }
  if(MAP_POLY){ MAP_POLY.remove(); MAP_POLY = null; }
}

function rebuildMapLayers(){
  if(!MAP || !window.L) return;
  clearMapLayers();

  const pts = getAoiPoints();
  const latlngs = pts.map(p => [p.lat, p.lon]);

  latlngs.forEach(ll => {
    const m = window.L.circleMarker(ll, {
      radius: 6,
      color: '#00d4aa',
      weight: 2,
      fillColor: '#00d4aa',
      fillOpacity: 0.35
    });
    m.addTo(MAP);
    MAP_MARKERS.push(m);
  });

  if(latlngs.length >= 2){
    MAP_LINE = window.L.polyline(latlngs, { color:'#00d4aa', weight:2, opacity:.85 }).addTo(MAP);
  }
  if(latlngs.length >= 3){
    MAP_POLY = window.L.polygon(latlngs, { color:'#00d4aa', weight:2, fillColor:'#00d4aa', fillOpacity:.12 }).addTo(MAP);
  }
}

function setAoiPoints(points, opts={}){
  const next = Array.isArray(points) ? points : [];
  S.aoiPoints = next;
  updateAoiUI();
  rebuildMapLayers();

  if(opts.fit && MAP && window.L && next.length){
    const b = window.L.latLngBounds(next.map(p => [p.lat, p.lon]));
    MAP.fitBounds(b.pad(0.25), { animate:false });
  }
}

window.undoPoint = function undoPoint(){
  const pts = getAoiPoints().slice(0, -1);
  setAoiPoints(pts);
};

window.clearPolygon = function clearPolygon(){
  setAoiPoints([]);
};

window.useDefaultPolygon = function useDefaultPolygon(){
  setAoiPoints(DEFAULT_AOI_POINTS.slice(), { fit:true });
};

async function checkHealth(){
  try{
    const d = await api('/api/health');
    setText('api-health', d.api_key_configured ? 'OK' : 'SEM CHAVE');
  }catch{
    setText('api-health','OFFLINE');
  }
}

function initMap(){
  if(!window.L) return;
  const el = $('map');
  if(!el) return;

  const pts = getAoiPoints();
  const center = pts.length ? [pts[0].lat, pts[0].lon] : [-28.5179, -48.9906];

  MAP = window.L.map(el, { preferCanvas:true, zoomControl:true });
  window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap'
  }).addTo(MAP);

  MAP.setView(center, 14);
  MAP.on('click', (e) => {
    const cur = getAoiPoints().slice();
    if(cur.length >= 30){
      log('Limite de 30 pontos atingido. Use Desfazer/Limpar.','warn');
      return;
    }
    cur.push({ lat: e.latlng.lat, lon: e.latlng.lng });
    setAoiPoints(cur);
  });

  updateAoiUI();
  rebuildMapLayers();
  if(pts.length >= 3){
    setAoiPoints(pts, { fit:true });
  }
}

function setOverlayOpacity(v){
  const val = Math.max(0, Math.min(1, v));
  if(MAP_OVERLAY && MAP_OVERLAY.setOpacity) MAP_OVERLAY.setOpacity(val);
}

function buildOverlayUrl(scene, band){
  if(!scene || !scene.tms) return null;
  const url = String(scene.tms);
  if(url.includes('{band}')) return url.replace('{band}', encodeURIComponent(band));
  return url;
}

function applyOverlay(){
  if(!MAP || !window.L) return;
  const band = ($('band-select') && $('band-select').value) ? $('band-select').value : 'NDVI';
  const idx = ($('scene-select') && $('scene-select').value) ? Number($('scene-select').value) : 0;
  const scene = Array.isArray(S.scenes) ? S.scenes[idx] : null;
  const url = buildOverlayUrl(scene, band);
  if(!url){
    log('Overlay indisponivel: selecione uma cena valida.','warn');
    return;
  }

  if(MAP_OVERLAY){ MAP_OVERLAY.remove(); MAP_OVERLAY = null; }
  MAP_OVERLAY = window.L.tileLayer(url, { opacity: 0.65, maxZoom: 19, crossOrigin: true });
  MAP_OVERLAY.addTo(MAP);
  const op = $('opacity') ? Number($('opacity').value) / 100 : 0.65;
  setOverlayOpacity(op);
}

function removeOverlay(){
  if(MAP_OVERLAY){ MAP_OVERLAY.remove(); MAP_OVERLAY = null; }
}

window.toggleOverlay = function toggleOverlay(){
  OVERLAY_ACTIVE = !OVERLAY_ACTIVE;
  if(OVERLAY_ACTIVE) applyOverlay();
  else removeOverlay();
};

window.onOverlayOpacity = function onOverlayOpacity(){
  const op = $('opacity') ? Number($('opacity').value) / 100 : 0.65;
  setOverlayOpacity(op);
};

window.onBandChange = function onBandChange(){
  if(!OVERLAY_ACTIVE) return;
  applyOverlay();
};

window.onSceneSelectChange = function onSceneSelectChange(){
  if(!OVERLAY_ACTIVE) return;
  applyOverlay();
};

document.addEventListener('DOMContentLoaded', () => {
  initMap();
  checkHealth();
  updateAoiUI();
});

function lon2x(lon, z){
  const n = Math.pow(2, z);
  return ((lon + 180) / 360) * n * 256;
}

function lat2y(lat, z){
  const rad = lat * Math.PI / 180;
  const n = Math.pow(2, z);
  const y = (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2;
  return y * n * 256;
}

function clamp(v, a, b){ return Math.max(a, Math.min(b, v)); }

function pickZoomForBBox(bbox, maxW=1400, maxH=900){
  if(!bbox) return 14;
  for(let z=19; z>=6; z--){
    const x1 = lon2x(bbox.mnLon, z), x2 = lon2x(bbox.mxLon, z);
    const y1 = lat2y(bbox.mxLat, z), y2 = lat2y(bbox.mnLat, z);
    const w = Math.abs(x2-x1), h = Math.abs(y2-y1);
    if(w <= maxW && h <= maxH) return z;
  }
  return 6;
}

function imgFromUrl(url){
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Falha ao baixar tile (CORS ou rede)'));
    img.src = url;
  });
}

async function drawTilesToCanvas(tmsUrl, bbox, z){
  const xMin = lon2x(bbox.mnLon, z);
  const xMax = lon2x(bbox.mxLon, z);
  const yMin = lat2y(bbox.mxLat, z);
  const yMax = lat2y(bbox.mnLat, z);

  const wPx = Math.max(1, Math.floor(Math.abs(xMax - xMin)));
  const hPx = Math.max(1, Math.floor(Math.abs(yMax - yMin)));

  const maxW = 1600, maxH = 1000;
  const scale = Math.min(1, maxW / wPx, maxH / hPx);

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(wPx * scale));
  canvas.height = Math.max(1, Math.floor(hPx * scale));
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const tx0 = Math.floor(Math.min(xMin, xMax) / 256);
  const tx1 = Math.floor((Math.max(xMin, xMax) - 1) / 256);
  const ty0 = Math.floor(Math.min(yMin, yMax) / 256);
  const ty1 = Math.floor((Math.max(yMin, yMax) - 1) / 256);

  const tasks = [];
  for(let tx=tx0; tx<=tx1; tx++){
    for(let ty=ty0; ty<=ty1; ty++){
      const url = tmsUrl
        .replace('{z}', String(z))
        .replace('{x}', String(tx))
        .replace('{y}', String(ty));

      tasks.push({ tx, ty, url });
    }
  }

  const limit = 6;
  let idx = 0;
  async function worker(){
    while(idx < tasks.length){
      const cur = tasks[idx++];
      const img = await imgFromUrl(cur.url);
      const dx = (cur.tx * 256 - Math.min(xMin, xMax)) * scale;
      const dy = (cur.ty * 256 - Math.min(yMin, yMax)) * scale;
      const ds = 256 * scale;
      ctx.drawImage(img, dx, dy, ds, ds);
    }
  }
  const workers = Array.from({length: Math.min(limit, tasks.length)}, () => worker());
  await Promise.all(workers);

  return { canvas, scale, x0: Math.min(xMin, xMax), y0: Math.min(yMin, yMax), z };
}

function drawPolygonOnCanvas(ctx, points, bbox, z, x0, y0, scale){
  const pts = points.map(p => ({
    x: (lon2x(p.lon, z) - x0) * scale,
    y: (lat2y(p.lat, z) - y0) * scale
  }));
  if(pts.length < 3) return;

  ctx.save();
  ctx.globalAlpha = 0.95;
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(255,255,255,.85)';
  ctx.fillStyle = 'rgba(0,212,170,.10)';
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for(let i=1;i<pts.length;i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

window.generateFinalImage = async function generateFinalImage(){
  const meta = $('image-meta');
  const imgEl = $('final-image');
  const dl = $('btn-download-image');
  const sec = $('sec-image');
  if(sec) show('sec-image');

  if(FINAL_IMAGE_URL){
    URL.revokeObjectURL(FINAL_IMAGE_URL);
    FINAL_IMAGE_URL = null;
  }
  if(dl){ dl.style.display='none'; dl.href='#'; }
  if(imgEl) imgEl.removeAttribute('src');

  try{
    if(!OVERLAY_ACTIVE || !MAP_OVERLAY){
      throw new Error('Ative o overlay no mapa (Etapa 3) antes de gerar a imagem.');
    }
    const pts = getAoiPoints();
    if(pts.length < 3) throw new Error('Defina um poligono no mapa.');
    if(isSelfIntersecting(pts)) throw new Error('Poligono invalido (auto-interseccao).');

    const idx = ($('scene-select') && $('scene-select').value) ? Number($('scene-select').value) : 0;
    const scene = Array.isArray(S.scenes) ? S.scenes[idx] : null;
    const band = ($('band-select') && $('band-select').value) ? $('band-select').value : 'NDVI';
    const tmsUrl = buildOverlayUrl(scene, band);
    if(!tmsUrl) throw new Error('Cena/overlay indisponivel.');

    const bbox = bboxFromPoints(pts);
    const z = pickZoomForBBox(bbox);
    if(meta) meta.textContent = `Gerando PNG (${band}) em zoom ${z}...`;

    const { canvas, scale, x0, y0 } = await drawTilesToCanvas(tmsUrl, bbox, z);
    drawPolygonOnCanvas(canvas.getContext('2d'), pts, bbox, z, x0, y0, scale);

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png', 0.92));
    if(!blob) throw new Error('Falha ao gerar PNG.');

    FINAL_IMAGE_URL = URL.createObjectURL(blob);
    if(imgEl) imgEl.src = FINAL_IMAGE_URL;
    if(dl){
      const date = scene && scene.date ? String(scene.date) : dateISO(0);
      const sceneId = scene && scene.sceneID ? String(scene.sceneID) : 'scene';
      dl.download = `eosda_${band}_${date}_${sceneId}.png`.replace(/[^a-zA-Z0-9._-]+/g,'_');
      dl.href = FINAL_IMAGE_URL;
      dl.style.display='inline-flex';
    }
    if(meta) meta.textContent = 'PNG pronto para baixar.';
    log('Imagem final gerada com sucesso.','success');
  }catch(e){
    if(meta) meta.textContent = e.message;
    log(`Imagem final: ${e.message}`,'warn');
  }
};

// ================================================================
//  STEP 1 — Field Management
// ================================================================
async function step1(){
  setStep(1,'running');
  log('Etapa 1: Registrando campo via Field Management...');

  const name = `AOI ${new Date().toISOString().slice(0,19).replace('T',' ')}`;
  const body = {
    type:'Feature',
    properties:{
      name,
      group:'OnSpace.AI'
    },
    geometry: getPolygon()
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
  log('Etapa 2: Consultando elevacao dos vertices (amostras)...');
  const results = [];

  const vertices = sampleVertices(getVertices(), 8);
  for(const v of vertices){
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
    tr.innerHTML = `<td><b>${r.id}</b></td><td>${r.lat}</td><td>${r.lon}</td><td>${r.ref==null?'--':(r.ref+'m')}</td>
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

  const to = new Date();
  const from = new Date();
  from.setDate(from.getDate() - 90);
  const fmt = d => d.toISOString().slice(0,10);

  const body = {
    fields:['sunElevation','cloudCoverage','sceneID','date','dataCoveragePercentage'],
    limit:10, page:1,
    search:{
      date:{from:fmt(from),to:fmt(to)},
      cloudCoverage:{from:0,to:30},
      shape:getPolygon()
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

    const sel = $('scene-select');
    if(sel){
      sel.innerHTML = '';
      list.forEach((s,i)=>{
        const opt = document.createElement('option');
        const cc = s.cloudCoverage!=null ? s.cloudCoverage.toFixed(1)+'%' : '--';
        opt.value = String(i);
        opt.textContent = `${s.date||'--'} | ${cc} | ${s.sceneID||'--'}`;
        sel.appendChild(opt);
      });
      if(bi >= 0) sel.value = String(bi);
    }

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
    date_start:dateISO(-180), date_end:dateISO(0),
    geometry:getPolygon(), reference:'ref_ndvi_onspace', sensors:['sentinel2']
  });
}

async function step5(){
  return submitStats(5,'multi','Multi-indice',{
    bm_type:['NDVI','EVI','MSAVI'],
    date_start:dateISO(-180), date_end:dateISO(0),
    geometry:getPolygon(), reference:'ref_multi_onspace', sensors:['sentinel2']
  });
}

async function step6(){
  return submitStats(6,'soil','Soil Moisture',{
    bm_type:'soilmoisture',
    date_start:dateISO(-60), date_end:dateISO(0),
    geometry:getPolygon(), reference:'ref_soil_onspace',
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
    $('k-elev-max').textContent = '--';
    $('k-elev-min').textContent = '--';
    $('k-elev-avg').textContent = '--';
    $('k-elev-diff').textContent = '--';
  }
  $('k-scenes').textContent = S.scenes.length;
  $('k-field').textContent = S.fieldId || 'N/A';
  show('sec-summary');

  // SVG
  renderSVG();
  show('sec-polygon');
  show('sec-image');

  setStep(8,'done');
  log('Relatorio compilado com sucesso!','success');
}

// ================================================================
//  SVG Polygon
// ================================================================
function renderSVG(){
  const W=520, H=420, P=65;
  const vertices = getVertices();
  if(vertices.length < 3){
    $('svg-wrap').innerHTML = '<div class="info-box">Defina um poligono no mapa para gerar a visualizacao.</div>';
    return;
  }

  const elevById = new Map(
    (S.elevations || [])
      .filter(e => e && typeof e.api === 'number' && e.id)
      .map(e => [e.id, e.api])
  );

  const lons=vertices.map(v=>v.lon), lats=vertices.map(v=>v.lat);
  const mnLo=Math.min(...lons), mxLo=Math.max(...lons);
  const mnLa=Math.min(...lats), mxLa=Math.max(...lats);
  const rLo=mxLo-mnLo||.001, rLa=mxLa-mnLa||.001;
  const pW=W-2*P, pH=H-2*P;

  const toXY = (lo,la) => ({
    x: P+((lo-mnLo)/rLo)*pW,
    y: P+((mxLa-la)/rLa)*pH
  });

  const pts = vertices.map(v=>toXY(v.lon,v.lat));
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
  for(let i=0;i<vertices.length;i++){
    const j=(i+1)%vertices.length;
    const v1=vertices[i], v2=vertices[j];
    const p1=pts[i], p2=pts[j];
    const dist = haversine(v1.lat,v1.lon,v2.lat,v2.lon);
    const mx2=(p1.x+p2.x)/2, my2=(p1.y+p2.y)/2;
    s += `<text x="${mx2}" y="${my2-5}" fill="#3d8bfd" font-size="9" text-anchor="middle" font-family="sans-serif">${dist.toFixed(0)}m</text>`;
  }

  // vertices
  vertices.forEach((v,i)=>{
    const p=pts[i];
    const alt = elevById.get(v.id);
    let col='#00d4aa';
    if(typeof alt === 'number'){
      if(alt>=80) col='#ff4d5e'; else if(alt>=30) col='#f5c542';
    }
    const ang = (i/vertices.length) * Math.PI * 2;
    const off = { dx: Math.cos(ang) * 14, dy: Math.sin(ang) * 14 };
    const anch = off.dx>0?'start':'end';

    s += `<circle cx="${p.x}" cy="${p.y}" r="8" fill="${col}" stroke="#fff" stroke-width="1.5"/>`;
    s += `<text x="${p.x}" y="${p.y+4}" fill="#0b1420" font-size="8" font-weight="bold" text-anchor="middle" font-family="sans-serif">${v.id.slice(1)}</text>`;
    s += `<text x="${p.x+off.dx}" y="${p.y+off.dy}" fill="${col}" font-size="11" font-weight="bold" text-anchor="${anch}" font-family="sans-serif">${v.id}: ${typeof alt === 'number' ? (alt+'m') : '--'}</text>`;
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
  if(getAoiPoints().length < 3){
    log('Defina um poligono com pelo menos 3 pontos no mapa antes de gerar.','warn');
    return;
  }
  if(isSelfIntersecting(getAoiPoints())){
    log('Poligono invalido (auto-interseccao). Ajuste os pontos e tente novamente.','warn');
    return;
  }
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
