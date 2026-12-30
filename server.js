'use strict';

// MORGAN INTELLIGENCE execution gateway — cTrader Open API JSON/WebSocket.
// All cTrader application credentials and trader tokens remain server-side.
const express = require('express');
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const WebSocket = require('ws');
const cors = require('cors');

const app = express();
const server = http.createServer(app);
const PORT = Number(process.env.PORT || 8788);
const APP_KEY = process.env.APP_ACCESS_KEY || '';
const CLIENT_ID = process.env.CTRADER_CLIENT_ID || '';
const CLIENT_SECRET = process.env.CTRADER_CLIENT_SECRET || '';
const REDIRECT_URI = process.env.CTRADER_REDIRECT_URI || '';
const FRONTEND_URL = process.env.FRONTEND_URL || 'https://morgankat.github.io/silkline/';
const TOKEN_KEY = process.env.TOKEN_ENCRYPTION_KEY || '';
const TOKEN_PATH = process.env.TOKEN_STORE_PATH || path.join(__dirname, 'data', 'ctrader-tokens.enc');
const TRADING_ENABLED = String(process.env.TRADING_ENABLED || 'true').toLowerCase() === 'true';
const ALLOW_LIVE = String(process.env.ALLOW_LIVE || 'false').toLowerCase() === 'true';
const ALLOW_LIVE_AUTO = String(process.env.ALLOW_LIVE_AUTO || 'false').toLowerCase() === 'true';
const MAX_ORDER_VOLUME = Number(process.env.MAX_ORDER_VOLUME || 100000);
const MAX_OPEN_POSITIONS = Number(process.env.MAX_OPEN_POSITIONS || 1);
const MAX_SL_DISTANCE_PRICE = Number(process.env.MAX_SL_DISTANCE_PRICE || 50);
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || FRONTEND_URL).split(',').map(x => x.trim()).filter(Boolean);

if (!/^[a-f0-9]{64}$/i.test(APP_KEY)) throw new Error('APP_ACCESS_KEY must be exactly 64 hexadecimal characters (32 random bytes).');
if (!CLIENT_ID || !CLIENT_SECRET || !REDIRECT_URI) throw new Error('Set CTRADER_CLIENT_ID, CTRADER_CLIENT_SECRET and CTRADER_REDIRECT_URI.');
if (!/^[a-f0-9]{64}$/i.test(TOKEN_KEY)) throw new Error('TOKEN_ENCRYPTION_KEY must be exactly 64 hexadecimal characters (32 bytes).');
if (!(MAX_ORDER_VOLUME > 0) || !(MAX_OPEN_POSITIONS > 0) || !(MAX_SL_DISTANCE_PRICE > 0)) throw new Error('Invalid risk-limit environment settings.');

app.disable('x-powered-by');
app.use(cors({ origin(origin, cb) { if (!origin || ALLOWED_ORIGINS.includes(origin)) return cb(null, true); return cb(new Error('Origin not allowed')); }, methods: ['GET','POST','OPTIONS'], allowedHeaders: ['Content-Type','X-App-Key'] }));
app.use(express.json({ limit: '32kb' }));

function safeEqual(a, b) {
  const aa = Buffer.from(String(a || ''));
  const bb = Buffer.from(String(b || ''));
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}
function requireKey(req, res, next) {
  if (!safeEqual(req.get('X-App-Key'), APP_KEY)) return res.status(401).json({ error: 'Invalid backend access key.' });
  next();
}
function encrypt(text) {
  const iv = crypto.randomBytes(12), key = Buffer.from(TOKEN_KEY, 'hex');
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return JSON.stringify({ v: 1, iv: iv.toString('hex'), tag: c.getAuthTag().toString('hex'), data: body.toString('hex') });
}
function decrypt(blob) {
  const x = JSON.parse(blob), d = crypto.createDecipheriv('aes-256-gcm', Buffer.from(TOKEN_KEY, 'hex'), Buffer.from(x.iv, 'hex'));
  d.setAuthTag(Buffer.from(x.tag, 'hex'));
  return Buffer.concat([d.update(Buffer.from(x.data, 'hex')), d.final()]).toString('utf8');
}
let tokenState = null;
function loadTokens() {
  try { if (fs.existsSync(TOKEN_PATH)) tokenState = JSON.parse(decrypt(fs.readFileSync(TOKEN_PATH, 'utf8'))); }
  catch (e) { console.error('Token store could not be decrypted:', e.message); tokenState = null; }
}
function saveTokens() {
  const dir = path.dirname(TOKEN_PATH); fs.mkdirSync(dir, { recursive: true });
  const tmp = TOKEN_PATH + '.tmp'; fs.writeFileSync(tmp, encrypt(JSON.stringify(tokenState)), { mode: 0o600 }); fs.renameSync(tmp, TOKEN_PATH);
}
loadTokens();
const oauthStates = new Map();
const authAttempts = new Map();
const accountOrderLocks = new Map();

function cleanEnv(e) { return e === 'live' ? 'live' : 'demo'; }
function ctraderHost(env) { return env === 'live' ? 'live.ctraderapi.com' : 'demo.ctraderapi.com'; }
function jsonMsg(payloadType, payload, clientMsgId) { return JSON.stringify({ clientMsgId: clientMsgId || ('morgan-' + Date.now()), payloadType, payload }); }

async function exchangeCode(code) {
  const u = new URL('https://openapi.ctrader.com/apps/token');
  u.search = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT_URI, client_id: CLIENT_ID, client_secret: CLIENT_SECRET }).toString();
  const r = await fetch(u, { headers: { Accept: 'application/json' } });
  const d = await r.json();
  if (!r.ok || !d.accessToken || !d.refreshToken) throw new Error(d.description || d.errorCode || 'cTrader token exchange failed.');
  tokenState = { accessToken: d.accessToken, refreshToken: d.refreshToken, expiresAt: Date.now() + Number(d.expiresIn || 0) * 1000, savedAt: Date.now() };
  saveTokens();
}
async function getAccessToken() {
  if (!tokenState || !tokenState.refreshToken) throw new Error('cTrader authorization is required.');
  if (tokenState.expiresAt - Date.now() > 120000) return tokenState.accessToken;
  const u = new URL('https://openapi.ctrader.com/apps/token');
  u.search = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: tokenState.refreshToken, client_id: CLIENT_ID, client_secret: CLIENT_SECRET }).toString();
  const r = await fetch(u, { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' } });
  const d = await r.json();
  if (!r.ok || !d.accessToken || !d.refreshToken) throw new Error(d.description || d.errorCode || 'cTrader token refresh failed. Re-authorize the account.');
  tokenState = { accessToken: d.accessToken, refreshToken: d.refreshToken, expiresAt: Date.now() + Number(d.expiresIn || 0) * 1000, savedAt: Date.now() };
  saveTokens();
  return tokenState.accessToken;
}

app.get('/health', (_req, res) => res.json({ ok: true, service: 'MORGAN INTELLIGENCE cTrader gateway', time: new Date().toISOString() }));
app.get('/api/ctrader/status', requireKey, (_req, res) => res.json({ authorized: !!(tokenState && tokenState.refreshToken), liveEnabled: ALLOW_LIVE, tradingEnabled: TRADING_ENABLED, liveAutoEnabled: ALLOW_LIVE_AUTO, mode: 'demo-first', tokenExpiresAt: tokenState ? tokenState.expiresAt : null }));
app.post('/api/ctrader/auth-url', requireKey, (req, res) => {
  const env = cleanEnv(req.body && req.body.env);
  const state = crypto.randomBytes(24).toString('hex');
  oauthStates.set(state, { createdAt: Date.now(), env });
  for (const [k, v] of oauthStates) if (Date.now() - v.createdAt > 10 * 60 * 1000) oauthStates.delete(k);
  const u = new URL('https://id.ctrader.com/my/settings/openapi/grantingaccess/');
  u.search = new URLSearchParams({ client_id: CLIENT_ID, redirect_uri: REDIRECT_URI, scope: 'trading', product: 'web', state }).toString();
  res.json({ url: u.toString(), env });
});
app.get('/auth/callback', async (req, res) => {
  const state = String(req.query.state || ''), entry = oauthStates.get(state);
  if (!entry || Date.now() - entry.createdAt > 10 * 60 * 1000) return res.status(400).send('Authorization state is invalid or expired. Return to MORGAN INTELLIGENCE and start authorization again.');
  oauthStates.delete(state);
  if (req.query.error) return res.status(400).send('cTrader authorization was not granted: ' + String(req.query.error).slice(0, 200));
  const code = String(req.query.code || '');
  if (!code) return res.status(400).send('cTrader did not return an authorization code.');
  try {
    await exchangeCode(code);
    res.type('html').send('<!doctype html><meta name="viewport" content="width=device-width"><title>MORGAN authorization</title><body style="font:16px system-ui;background:#0b1026;color:#e8ecff;padding:28px"><h2>cTrader authorization saved</h2><p>Your broker authorization has been encrypted and stored by the MORGAN backend.</p><p>Return to MORGAN INTELLIGENCE and tap <b>Connect DEMO</b> to establish the broker session.</p><p>Do not share your tokens or application secret.</p><a style="color:#55d9bd" href="' + FRONTEND_URL.replace(/"/g, '') + '">Return to MORGAN INTELLIGENCE</a></body>');
  } catch (e) { console.error('OAuth exchange failed:', e.message); res.status(502).send('Authorization code exchange failed. Check the cTrader app credentials and exact redirect URI in hosting settings.'); }
});

const wss = new WebSocket.Server({ noServer: true, maxPayload: 256 * 1024, handleProtocols: protocols => protocols.has('morgan-intel') ? 'morgan-intel' : false });
server.on('upgrade', (req, socket, head) => {
  const u = new URL(req.url, 'http://localhost');
  if (u.pathname !== '/api/ctrader/ws') return socket.destroy();
  const origin = req.headers.origin;
  if (origin && !ALLOWED_ORIGINS.includes(origin)) return socket.destroy();
  const protocols = String(req.headers['sec-websocket-protocol'] || '').split(',').map(x => x.trim());
  const suppliedKey = protocols.find(x => x && x !== 'morgan-intel');
  if (!protocols.includes('morgan-intel') || !safeEqual(suppliedKey, APP_KEY)) return socket.destroy();
  wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req, u));
});

wss.on('connection', async (client, _req, url) => {
  const env = cleanEnv(url.searchParams.get('env'));
  if (env === 'live' && !ALLOW_LIVE) { client.close(4403, 'Live trading is disabled by the backend.'); return; }
  let accessToken;
  try { accessToken = await getAccessToken(); }
  catch (e) { client.close(4401, e.message.slice(0, 120)); return; }
  const broker = new WebSocket(`wss://${ctraderHost(env)}:5036`);
  let accountId = 0, accountIds = new Set(), positions = new Map(), positionsKnown = false, appAuthed = false;
  let heartbeat;
  const sendClient = (raw) => { if (client.readyState === WebSocket.OPEN) client.send(raw); };
  const sendBroker = (type, payload, id) => { if (broker.readyState === WebSocket.OPEN) broker.send(jsonMsg(type, payload, id)); };
  const fail = (message) => sendClient(jsonMsg(2142, { errorCode: 'MORGAN_GATEWAY_REJECTED', description: message }));

  broker.on('open', () => {
    sendBroker(2100, { clientId: CLIENT_ID, clientSecret: CLIENT_SECRET }, 'morgan-app-auth');
    heartbeat = setInterval(() => sendBroker(51, {}, 'morgan-heartbeat'), 10000);
  });
  broker.on('message', raw => {
    let m; try { m = JSON.parse(raw.toString()); } catch (_) { return; }
    const p = m.payload || {};
    if (m.payloadType === 2101) appAuthed = true;
    if (m.payloadType === 2150) accountIds = new Set((p.ctidTraderAccount || []).filter(a => !!a.isLive === (env === 'live')).map(a => String(a.ctidTraderAccountId)));
    if (m.payloadType === 2103) { /* account auth response */ }
    if (m.payloadType === 2125) { positionsKnown = true; positions = new Map((p.position || []).filter(x => x && x.tradeData).map(x => [String(x.positionId), x])); }
    if (m.payloadType === 2126 || m.payloadType === 2132) accountOrderLocks.delete(env + ':' + accountId);
    sendClient(raw.toString());
  });
  broker.on('error', e => { console.error('cTrader websocket:', e.message); fail('Could not connect to cTrader. Check account environment and broker availability.'); });
  broker.on('close', (code, reason) => { clearInterval(heartbeat); if (client.readyState === WebSocket.OPEN) client.close(1011, 'cTrader disconnected: ' + String(reason || code).slice(0, 100)); });

  client.on('message', raw => {
    let m; try { m = JSON.parse(raw.toString()); } catch (_) { return fail('Invalid JSON request.'); }
    const type = Number(m.payloadType), p = m.payload && typeof m.payload === 'object' ? m.payload : {};
    if (!appAuthed && type !== 51) return fail('Waiting for cTrader application authentication.');
    if (type === 2100) return fail('Application credentials are handled only by the secure backend.');
    if (type === 2149) { sendBroker(2149, { accessToken }, m.clientMsgId); return; }
    if (type === 2102) {
      const id = String(p.ctidTraderAccountId || '');
      if (!accountIds.has(id)) return fail('The selected account does not belong to this authorized environment.');
      accountId = id;
      sendBroker(2102, { ctidTraderAccountId: Number(id), accessToken }, m.clientMsgId); return;
    }
    if (type === 51) { sendBroker(51, {}, m.clientMsgId); return; }
    if (!accountId) return fail('Authorize a demo or live trading account first.');
    if (p.ctidTraderAccountId != null && String(p.ctidTraderAccountId) !== accountId) return fail('Account mismatch: request blocked.');
    if (type === 2106) {
      if (!TRADING_ENABLED) return fail('New orders are disabled by the backend kill switch.');
      if (env === 'live' && !ALLOW_LIVE) return fail('Live trading is disabled.');
      if (env === 'live' && String(p.label || '').toUpperCase().includes('AUTO') && !ALLOW_LIVE_AUTO) return fail('Live automatic trading is disabled pending demo validation.');
      if (Number(p.orderType) !== 1) return fail('Only market orders are enabled by this gateway.');
      if (![1,2].includes(Number(p.tradeSide))) return fail('Invalid trade side.');
      if (!(Number(p.symbolId) > 0) || !(Number(p.volume) > 0)) return fail('Symbol and volume are required.');
      if (Number(p.volume) > MAX_ORDER_VOLUME) return fail(`Order volume exceeds backend cap (${MAX_ORDER_VOLUME}).`);
      const sl = Number(p.relativeStopLoss || 0);
      if (!(sl > 0)) return fail('A broker-side stop loss is mandatory.');
      if (sl > MAX_SL_DISTANCE_PRICE * 100000) return fail(`Stop distance exceeds backend cap (${MAX_SL_DISTANCE_PRICE} price units).`);
      if (!positionsKnown) return fail('Open positions have not yet been synchronized. Wait for the account snapshot and retry.');
      if (positions.size >= MAX_OPEN_POSITIONS) return fail(`Maximum open-position limit reached (${MAX_OPEN_POSITIONS}).`);
      const lockKey = env + ':' + accountId, lockUntil = accountOrderLocks.get(lockKey) || 0;
      if (lockUntil > Date.now()) return fail('A previous order is still awaiting broker confirmation. Wait for its execution result.');
      accountOrderLocks.set(lockKey, Date.now() + 15000);
      p.ctidTraderAccountId = Number(accountId);
      p.label = String(p.label || 'MORGAN').slice(0, 50);
    } else if (type === 2111) {
      // Closing a known open position remains allowed even when new trading is disabled.
      const pos = positions.get(String(p.positionId));
      if (!pos) return fail('Cannot close an unverified position ID. Refresh account positions first.');
      if (Number(p.volume) > Number(pos.tradeData.volume)) return fail('Close volume exceeds the currently open volume.');
      p.ctidTraderAccountId = Number(accountId);
    } else {
      // Strict read-only whitelist; requests that can cancel/modify orders or remove protection are blocked.
      const readOnly = new Set([2114, 2116, 2121, 2124, 2127, 2137]);
      if (!readOnly.has(type)) return fail('This cTrader message type is not enabled by the MORGAN gateway.');
      p.ctidTraderAccountId = Number(accountId);
    }
    sendBroker(type, p, m.clientMsgId);
  });
  client.on('close', () => { clearInterval(heartbeat); if (broker.readyState === WebSocket.OPEN || broker.readyState === WebSocket.CONNECTING) broker.close(); });
  client.on('error', () => { clearInterval(heartbeat); if (broker.readyState === WebSocket.OPEN || broker.readyState === WebSocket.CONNECTING) broker.close(); });
});

app.use(express.static(path.join(__dirname, 'frontend'), { extensions: ['html'] }));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'frontend', 'index.html')));
server.listen(PORT, '0.0.0.0', () => console.log(`MORGAN INTELLIGENCE gateway listening on ${PORT}; live=${ALLOW_LIVE}; newOrders=${TRADING_ENABLED}`));
