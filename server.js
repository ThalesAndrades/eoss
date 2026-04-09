const express = require('express');
const http = require('http');
const https = require('https');
const path = require('path');
const { URL } = require('url');

const app = express();
const PORT = process.env.PORT || 3000;

const API_KEY = 'apk.87e8b9f68c5712aa13e6264fa2476e2c3e6c6dae2b13410c9ef222e20cce8f51';
const BASE_URL = 'https://api-connect.eos.com';

app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json({ limit: '1mb' }));
app.use(express.text({ limit: '1mb' }));

// Proxy helper: forwards requests to the EOSDA API
function proxyRequest(targetUrl, options, body) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    const reqOptions = {
      hostname: parsed.hostname,
      port: parsed.port || 443,
      path: parsed.pathname + parsed.search,
      method: options.method || 'GET',
      headers: options.headers || {},
    };

    const req = https.request(reqOptions, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const rawBody = Buffer.concat(chunks).toString('utf8');
        resolve({
          status: res.statusCode,
          headers: res.headers,
          body: rawBody,
        });
      });
    });

    req.on('error', reject);
    req.setTimeout(30000, () => {
      req.destroy();
      reject(new Error('Request timeout'));
    });

    if (body) {
      req.write(typeof body === 'string' ? body : JSON.stringify(body));
    }
    req.end();
  });
}

// --- ROUTE: Terrain elevation for a single point ---
app.get('/api/terrain/:lat/:lon', async (req, res) => {
  try {
    const { lat, lon } = req.params;
    const url = `${BASE_URL}/api/render/terrain/point/${lat}/${lon}?api_key=${API_KEY}`;
    const result = await proxyRequest(url, { method: 'GET' });
    res.status(result.status).set('Content-Type', 'application/json').send(result.body);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- ROUTE: Search Sentinel-2 scenes ---
app.post('/api/search/sentinel2', async (req, res) => {
  try {
    const url = `${BASE_URL}/api/lms/search/v2/sentinel2`;
    const body = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
    const result = await proxyRequest(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain',
        'x-api-key': API_KEY,
      },
    }, body);
    res.status(result.status).set('Content-Type', 'application/json').send(result.body);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- ROUTE: Statistics API (NDVI, multi-index, soil moisture) ---
app.post('/api/statistics', async (req, res) => {
  try {
    const url = `${BASE_URL}/api/gdw/api?api_key=${API_KEY}`;
    const result = await proxyRequest(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': API_KEY,
      },
    }, req.body);
    res.status(result.status).set('Content-Type', 'application/json').send(result.body);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- ROUTE: Poll async task ---
app.get('/api/poll/:taskId', async (req, res) => {
  try {
    const { taskId } = req.params;
    const url = `${BASE_URL}/api/gdw/api/${taskId}?api_key=${API_KEY}`;
    const result = await proxyRequest(url, {
      method: 'GET',
      headers: {
        'x-api-key': API_KEY,
      },
    });
    res.status(result.status).set('Content-Type', 'application/json').send(result.body);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- ROUTE: Field Management - create field ---
app.post('/api/field', async (req, res) => {
  try {
    const url = `${BASE_URL}/field-management?api_key=${API_KEY}`;
    const result = await proxyRequest(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': API_KEY,
      },
    }, req.body);
    res.status(result.status).set('Content-Type', 'application/json').send(result.body);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- Fallback: serve index.html ---
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`EOSDA Terrain Analyzer running at http://localhost:${PORT}`);
});
