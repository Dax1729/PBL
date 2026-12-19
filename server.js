'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { CarPricePredictor } = require('./src/predictor');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const DEFAULT_ARTIFACT = path.join(__dirname, 'artifacts', 'model.json');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png'
};

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > 1024 * 1024) {
        reject(new Error('Payload too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

function createServer(initialPredictor, artifactPath = DEFAULT_ARTIFACT) {
  let predictor = initialPredictor;
  let lastMtime = fs.existsSync(artifactPath) ? fs.statSync(artifactPath).mtimeMs : 0;

  function getActivePredictor() {
    if (fs.existsSync(artifactPath)) {
      const mtime = fs.statSync(artifactPath).mtimeMs;
      if (mtime > lastMtime) {
        predictor = new CarPricePredictor(artifactPath);
        lastMtime = mtime;
      }
    }
    return predictor;
  }

  return http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = reqUrl.pathname;
    const activePredictor = getActivePredictor();

    if (req.method === 'GET' && pathname === '/api/health') {
      const meta = activePredictor.getMetadata();
      return sendJson(res, 200, { status: 'ok', records: meta.meta.recordCount });
    }

    if (req.method === 'GET' && pathname === '/api/metadata') {
      return sendJson(res, 200, activePredictor.getMetadata());
    }

    if (req.method === 'POST' && pathname === '/api/predict') {
      try {
        const body = await readJsonBody(req);
        const result = activePredictor.predict(body);
        return sendJson(res, 200, result);
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    if (req.method === 'GET') {
      const relPath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      const safePath = path.normalize(path.join(PUBLIC_DIR, relPath));
      if (!safePath.startsWith(PUBLIC_DIR) || !fs.existsSync(safePath) || fs.statSync(safePath).isDirectory()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('Not Found');
      }
      const ext = path.extname(safePath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': 'no-store'
      });
      return fs.createReadStream(safePath).pipe(res);
    }

    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
  });
}

if (require.main === module) {
  const predictor = new CarPricePredictor();
  const server = createServer(predictor);
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`Car Resale Value Prediction Server running at http://127.0.0.1:${PORT}`);
  });
}

module.exports = { createServer };
