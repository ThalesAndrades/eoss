const express = require('express');
const https = require('https');
const path = require('path');
const { URL } = require('url');

const app = express();
const PORT = process.env.PORT || 3000;

const API_KEY = process.env.EOSDA_API_KEY || '';
const BASE_URL = 'https://api-connect.eos.com';

app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json({ limit: '2mb' }));
app.use(express.text({ type: 'text/plain', limit: '2mb' }));

app.use('/api', (req, res, next) => {
  if (req.path === '/health') return next();
  if (API_KEY) return next();
  res.status(500).json({ error: 'EOSDA API key ausente. Defina EOSDA_API_KEY no ambiente.' });
});

function proxyRequest(targetUrl, options, body) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    const payload = body
      ? (typeof body === 'string' ? body : JSON.stringify(body))
      : null;

    const reqOptions = {
      hostname: parsed.hostname,
      port: 443,
      path: parsed.pathname + parsed.search,
      method: options.method || 'GET',
      headers: { ...(options.headers || {}) },
    };

    if (payload) {
      reqOptions.headers['Content-Length'] = Buffer.byteLength(payload, 'utf8');
    }

    const req = https.request(reqOptions, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        resolve({
          status: res.statusCode,
          headers: res.headers,
          body: Buffer.concat(chunks).toString('utf8'),
        });
      });
    });

    req.on('error', reject);
    req.setTimeout(45000, () => { req.destroy(); reject(new Error('Request timeout (45s)')); });

    if (payload) req.write(payload);
    req.end();
  });
}

// Health check
app.get('/api/health', (_req, res) => res.json({ ok: true }));

// Terrain elevation
app.get('/api/terrain/:lat/:lon', async (req, res) => {
  try {
    const { lat, lon } = req.params;
    const url = `${BASE_URL}/api/render/terrain/point/${lat}/${lon}?api_key=${API_KEY}`;
    const r = await proxyRequest(url, { method: 'GET' });
    res.status(r.status).type('json').send(r.body);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Search Sentinel-2
app.post('/api/search/sentinel2', async (req, res) => {
  try {
    const url = `${BASE_URL}/api/lms/search/v2/sentinel2`;
    const body = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
    const r = await proxyRequest(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain', 'x-api-key': API_KEY },
    }, body);
    res.status(r.status).type('json').send(r.body);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Statistics API
app.post('/api/statistics', async (req, res) => {
  try {
    const url = `${BASE_URL}/api/gdw/api?api_key=${API_KEY}`;
    const r = await proxyRequest(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': API_KEY },
    }, req.body);
    res.status(r.status).type('json').send(r.body);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Poll async task
app.get('/api/poll/:taskId', async (req, res) => {
  try {
    const url = `${BASE_URL}/api/gdw/api/${req.params.taskId}?api_key=${API_KEY}`;
    const r = await proxyRequest(url, {
      method: 'GET',
      headers: { 'x-api-key': API_KEY },
    });
    res.status(r.status).type('json').send(r.body);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Field Management
app.post('/api/field', async (req, res) => {
  try {
    const url = `${BASE_URL}/field-management?api_key=${API_KEY}`;
    const r = await proxyRequest(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': API_KEY },
    }, req.body);
    res.status(r.status).type('json').send(r.body);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// SPA fallback
app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`EOSDA Terrain Analyzer running at http://localhost:${PORT}`);
});
