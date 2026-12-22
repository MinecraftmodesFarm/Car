'use strict';
const fs = require('fs'), path = require('path'), http = require('http'), zlib = require('zlib'), crypto = require('crypto');
const express = require('express');
const { ExpressPeerServer } = require('peer');

const PORT = process.env.PORT || 3000;
const PASSWORD = process.env.GAME_PASSWORD || '';

/* Игра читается и сжимается один раз при старте: отдаётся в 3–4 раза меньше и без нагрузки на процессор. */
const html = fs.readFileSync(path.join(__dirname, 'public', 'game.html'), 'utf8')
  .replace('<head>', '<head><script>window.__OWN_SERVER=true</script>');
if (!html.includes('__OWN_SERVER=true</script>')) throw new Error('В public/game.html не найден <head>');
const raw = Buffer.from(html);
const br = zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length } });
const gz = zlib.gzipSync(raw, { level: 9 });
const etag = '"' + crypto.createHash('sha1').update(raw).digest('base64url') + '"';

const app = express();
app.disable('x-powered-by');
app.get('/health', (req, res) => res.send('ok'));

const server = http.createServer(app);
app.use('/peer', ExpressPeerServer(server, { path: '/', allow_discovery: false, concurrent_limit: 200 }));

app.use((req, res, next) => {
  if (!PASSWORD) return next();
  const given = Buffer.from((req.headers.authorization || '').split(' ')[1] || '', 'base64').toString();
  const pass = given.slice(given.indexOf(':') + 1);
  const hash = v => crypto.createHash('sha256').update(v).digest();
  if (given && crypto.timingSafeEqual(hash(pass), hash(PASSWORD))) return next();
  res.set('WWW-Authenticate', 'Basic realm="game", charset="UTF-8"').status(401).send('Нужен пароль');
});

app.get(['/', '/index.html'], (req, res) => {
  res.set({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', ETag: etag, Vary: 'Accept-Encoding', 'X-Robots-Tag': 'noindex' });
  if (req.headers['if-none-match'] === etag) return res.status(304).end();
  const enc = req.headers['accept-encoding'] || '';
  if (/\bbr\b/.test(enc)) return res.set('Content-Encoding', 'br').end(br);
  if (/\bgzip\b/.test(enc)) return res.set('Content-Encoding', 'gzip').end(gz);
  res.end(raw);
});

server.listen(PORT, '0.0.0.0', () => console.log(`Игра: http://localhost:${PORT}  (${(raw.length / 1e6).toFixed(1)} МБ → br ${(br.length / 1e6).toFixed(1)} МБ, пароль ${PASSWORD ? 'включён' : 'выключен'})`));
