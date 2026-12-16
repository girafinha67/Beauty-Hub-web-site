'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const zlib = require('node:zlib');
const path = require('node:path');
const cfg = require('./config');
const { sessionAccount, SESSION_SEC } = require('./security');
const dataCache = require('./cache');
const rcache = require('./rcache');
const storage = require('./storage');
const { fixedCounter } = require('./ratelimit');
const metrics = require('./metrics');

class HttpError extends Error {
  constructor(status, message, fields) { super(message); this.status = status; this.fields = fields; }
}
const routes = [];
function add(method, p, opts, handler) {
  if (typeof opts === 'function') { handler = opts; opts = {}; }
  const keys = [];
  const rx = new RegExp('^' + p.replace(/:([a-z]+)/gi, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$');
  routes.push({ method, rx, keys, opts, handler, pattern: p });
}
const R = { get: (...a) => add('GET', ...a), post: (...a) => add('POST', ...a), put: (...a) => add('PUT', ...a), patch: (...a) => add('PATCH', ...a), delete: (...a) => add('DELETE', ...a) };

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8' };

/* Defesa em profundidade contra CSRF, além do cabeçalho X-BH e do cookie SameSite: se o navegador informa a origem da escrita, ela precisa ser este mesmo site. */
const OWN_HOSTS = new Set([(() => { try { return new URL(cfg.baseUrl).host; } catch { return ''; } })()].filter(Boolean));
function sameOrigin(req) {
  const sfs = req.headers['sec-fetch-site'];
  if (sfs && sfs !== 'same-origin' && sfs !== 'none') return false;
  const o = req.headers.origin;
  if (!o) return true; // clientes sem Origin (curl, apps nativas): continuam protegidos pelo X-BH
  try { const h = new URL(o).host; return h === req.headers.host || OWN_HOSTS.has(h); } catch { return false; }
}
function secHeaders(res) {
  if (metrics.state.draining) res.setHeader('Connection', 'close'); // em desligamento: o cliente abre a próxima conexão em outra instância
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(), microphone=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('Content-Security-Policy', `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; object-src 'none'; img-src 'self' data:${storage.mediaOrigin ? ' ' + storage.mediaOrigin : ''}; connect-src 'self' https://nominatim.openstreetmap.org https://viacep.com.br; frame-ancestors 'none'; base-uri 'self'; form-action 'self'${cfg.prod ? '; upgrade-insecure-requests' : ''}`);
  if (cfg.prod) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
}
function sendJson(res, status, obj, cookies, req) {
  const body = storage.rewrite(Buffer.from(JSON.stringify(obj))); // com CDN, /uploads/... vira a URL da CDN
  if (cookies && cookies.length) res.setHeader('Set-Cookie', cookies);
  const h = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...(req && req.bhOver ? { Connection: 'close' } : {}) };
  if (body.length > 1024 && req && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
    return zlib.gzip(body, { level: 5 }, (e, z) => {
      if (res.writableEnded || res.destroyed) return;
      if (e) { res.writeHead(status, { ...h, 'Content-Length': body.length }); return res.end(body); }
      res.writeHead(status, { ...h, 'Content-Encoding': 'gzip', 'Vary': 'Accept-Encoding', 'Content-Length': z.length }); res.end(z);
    });
  }
  res.writeHead(status, { ...h, 'Content-Length': body.length });
  res.end(body);
}
/* Cache curto de respostas públicas (GET sem login): memória do processo + Redis compartilhado (lib/rcache.js). */
function sendCached(res, hit, req, isHit) {
  const h = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...(isHit ? { 'X-Cache': 'HIT' } : {}) };
  if (hit.body.length > 1024 && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
    if (!hit.gz) hit.gz = zlib.gzipSync(hit.body, { level: 5 });
    res.writeHead(200, { ...h, 'Content-Encoding': 'gzip', 'Vary': 'Accept-Encoding', 'Content-Length': hit.gz.length }); return res.end(hit.gz);
  }
  res.writeHead(200, { ...h, 'Content-Length': hit.body.length }); res.end(hit.body);
}

/* limite de requisições por IP (janela de 1 min), compartilhado entre instâncias quando há Redis. Folgado: várias pessoas podem dividir o mesmo IP de operadora. */
const ipLimit = { r: fixedCounter(cfg.rateRead, 60000, 'http-r'), w: fixedCounter(cfg.rateWrite, 60000, 'http-w'), h: fixedCounter(cfg.rateWebhook, 60000, 'http-h') }; // leitura, escrita, webhook
function parseCookies(h) {
  const o = {};
  String(h || '').split(';').forEach(p => { const i = p.indexOf('='); if (i > 0) o[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); });
  return o;
}
function readBody(req, max) {
  return new Promise((resolve, reject) => {
    const chunks = []; let n = 0, over = false;
    /* Passou do limite: para de guardar o que chega, responde 413 de verdade e só depois (no 'finish' da resposta) derruba a conexão. */
    req.on('data', c => { if (over) return; n += c.length; if (n > max) { over = true; req.bhOver = true; chunks.length = 0; reject(new HttpError(413, 'Arquivo ou texto grande demais.')); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
/* IP do cliente. Atrás do proxy da Render, usa True-Client-IP (definido pela Cloudflare). O X-Forwarded-For só entra como reserva: a Render apenas acrescenta valores a ele, então o cliente consegue falsificá-lo. */
function clientIp(req) {
  if (cfg.trustProxy) {
    const h = String(req.headers[cfg.ipHeader] || '').split(',')[0].trim();
    if (h) return h;
    const x = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (x) return x;
  }
  return req.socket.remoteAddress || '';
}
/* Escritas que não mudam dados públicos (chat, notificações) não precisam zerar o cache de leitura. */
const QUIET = /^\/api\/(conversations|notifications|counters)/;

const COOKIE = 'bh_sid';
const sessionCookie = (t, maxAgeSec) =>
  `${COOKIE}=${t}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${cfg.cookieSecure ? '; Secure' : ''}`;

/* GET /metrics (Prometheus). Desligado (404) sem METRICS_TOKEN; com ele, exige "Authorization: Bearer <token>" (comparação em tempo constante). */
function metricsEndpoint(req, res) {
  const ok = cfg.metricsToken && req.method === 'GET' && (() => {
    const got = Buffer.from(String(req.headers.authorization || '').replace(/^Bearer\s+/i, '')), want = Buffer.from(cfg.metricsToken);
    return got.length === want.length && crypto.timingSafeEqual(got, want);
  })();
  if (!cfg.metricsToken) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Não encontrado'); }
  if (!ok) { res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8', 'WWW-Authenticate': 'Bearer' }); return res.end('Não autorizado'); }
  const body = require('./prom').render();
  res.writeHead(200, { 'Content-Type': 'text/plain; version=0.0.4; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body) }); res.end(body);
}
const safeDecode = v => { try { return decodeURIComponent(v); } catch { return v; } }; // o caminho já foi decodificado uma vez: um "%" sobrando não pode virar erro 500
async function api(req, res, url) {
  const method = req.method;
  let matched = null, pathOk = false;
  for (const r of routes) {
    const m = url.pathname.match(r.rx);
    if (!m) continue;
    pathOk = true;
    if (r.method === method) { matched = { r, m }; break; }
  }
  if (!matched) return sendJson(res, pathOk ? 405 : 404, { error: pathOk ? 'Método não permitido.' : 'Rota não encontrada.' }, null, req);
  const { r, m } = matched;
  res.bhRoute = r.pattern;
  if (method !== 'GET' && !r.opts.webhook && (req.headers['x-bh'] !== '1' || !sameOrigin(req))) return sendJson(res, 403, { error: 'Requisição inválida.' }, null, req);

  if (cfg.maintenance && method !== 'GET') return sendJson(res, 503, { error: 'O HAS BEAUTY está em manutenção rápida. Tente de novo em alguns minutos.' }, null, req);
  const cookies = [];
  const ipc = clientIp(req);
  if (await ipLimit[r.opts.webhook ? 'h' : method !== 'GET' ? 'w' : 'r'](ipc)) { res.setHeader('Retry-After', '30'); return sendJson(res, 429, { error: 'Muitos acessos em pouco tempo. Aguarde alguns segundos e tente de novo.' }, null, req); }
  const sid = parseCookies(req.headers.cookie)[COOKIE];
  const ctx = {
    req, res, url, ip: clientIp(req), sid, cookies,
    params: Object.fromEntries(r.keys.map((k, i) => [k, safeDecode(m[i + 1])])),
    query: Object.fromEntries(url.searchParams),
    account: await sessionAccount(sid), body: null,
    setCookie: c => cookies.push(c)
  };
  if (r.opts.auth || r.opts.admin) {
    if (!ctx.account) throw new HttpError(401, 'Entre na sua conta para continuar.');
    if (r.opts.admin && ctx.account.role !== 'admin') throw new HttpError(403, 'Acesso restrito.');
  }
  if (ctx.account && method !== 'GET' && ctx.account.role !== 'admin') { // suspensão/banimento: a lista de rotas barradas está em lib/moderation/sanctions.js
    const msg = await require('./moderation/sanctions').blockMessage(ctx.account.id, method, r.pattern);
    if (msg) throw new HttpError(403, msg);
  }
  if (method !== 'GET' && method !== 'DELETE') {
    const raw = await readBody(req, r.opts.max || (r.opts.raw ? 8 * 1024 * 1024 : 256 * 1024)); // opts.max: rotas que recebem texto + foto num JSON só
    if (r.opts.raw) ctx.body = raw;
    else if (raw.length) {
      try { ctx.body = JSON.parse(raw.toString('utf8')); } catch { throw new HttpError(400, 'JSON inválido.'); }
    } else ctx.body = {};
    if (!r.opts.raw && (ctx.body === null || typeof ctx.body !== 'object')) throw new HttpError(400, 'Corpo inválido.');
  }
  if (ctx.account && ctx.account.__renewed && sid) cookies.push(sessionCookie(sid, SESSION_SEC));
  const ckey = r.opts.cache && method === 'GET' && !ctx.account && !cookies.length ? url.pathname + url.search : null;
  if (ckey) {
    const { entry, hit } = await rcache.getOrCompute(ckey, r.opts.cache, async () => { const o = await r.handler(ctx); return storage.rewrite(Buffer.from(JSON.stringify(o === undefined ? { ok: true } : o))); });
    return sendCached(res, entry, req, hit);
  }
  const out = await r.handler(ctx);
  if (method !== 'GET' && !QUIET.test(url.pathname)) await dataCache.bump(); // espera a invalidação chegar às outras instâncias antes de responder (quem escreve já lê o dado novo)
  /* Respostas que não são JSON (calendário .ics, planilha .csv): o handler devolve { __raw: { type, body, filename? } } */
  if (out && out.__raw) {
    const body = Buffer.isBuffer(out.__raw.body) ? out.__raw.body : Buffer.from(String(out.__raw.body), 'utf8');
    const safe = String(out.__raw.filename || '').replace(/[^A-Za-z0-9._-]/g, '_');
    if (cookies.length) res.setHeader('Set-Cookie', cookies);
    res.writeHead(200, { 'Content-Type': out.__raw.type || 'application/octet-stream', 'Content-Length': body.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
      ...(safe ? { 'Content-Disposition': `attachment; filename="${safe}"` } : {}) });
    return res.end(method === 'HEAD' ? undefined : body);
  }
  /* Rotas de login social respondem com redirecionamento (302) em vez de JSON */
  if (out && out.__redirect) {
    res.writeHead(302, { Location: out.__redirect, 'Cache-Control': 'no-store', ...(cookies.length ? { 'Set-Cookie': cookies } : {}) });
    return res.end();
  }
  sendJson(res, 200, out === undefined ? { ok: true } : out, cookies, req);
}

const GZ = new Map(), BR = new Map();
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.svg', '.json']);
const IMM = { 'Cache-Control': 'public, max-age=31536000, immutable' };
function serveFile(req, res, file, extra = {}) {
  let st;
  try { st = fs.statSync(file); } catch { return false; }
  if (!st.isFile()) return false;
  const etag = `W/"${st.size}-${Math.floor(st.mtimeMs)}"`;
  const h = { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'ETag': etag, 'Cache-Control': 'no-cache', ...extra };
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, h); res.end(); return true; }
  const ext = path.extname(file).toLowerCase();
  const ae = req.headers['accept-encoding'] || '';
  if (COMPRESSIBLE.has(ext) && st.size > 1024 && /\b(br|gzip)\b/.test(ae)) {
    /* Brotli (nível 11, uma vez por versão do arquivo e guardado em memória) é ~20% menor que gzip; gzip fica de reserva. */
    const useBr = /\bbr\b/.test(ae), cache = useBr ? BR : GZ;
    let z = cache.get(file);
    if (!z || z.etag !== etag) {
      const raw = fs.readFileSync(file);
      z = { etag, buf: useBr ? zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length } }) : zlib.gzipSync(raw, { level: 9 }) };
      cache.set(file, z);
    }
    h['Content-Encoding'] = useBr ? 'br' : 'gzip'; h['Vary'] = 'Accept-Encoding'; h['Content-Length'] = z.buf.length;
    res.writeHead(200, h);
    if (req.method === 'HEAD') res.end(); else res.end(z.buf);
    return true;
  }
  h['Content-Length'] = st.size;
  res.writeHead(200, h);
  if (req.method === 'HEAD') res.end(); else fs.createReadStream(file).pipe(res);
  return true;
}
/* Página 404 própria. Navegação (Accept: text/html) recebe a página bonita com status 404; imagens, scripts e afins recebem só o texto curto. */
let NF_PAGE = null;
function notFound(req, res) {
  const wantsHtml = /\btext\/html\b/.test(req.headers.accept || '');
  if (wantsHtml) {
    if (!NF_PAGE) { try { NF_PAGE = fs.readFileSync(path.join(PUBLIC, '404.html')); } catch { NF_PAGE = false; } }
    if (NF_PAGE) {
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': NF_PAGE.length, 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
      return res.end(req.method === 'HEAD' ? undefined : NF_PAGE);
    }
  }
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); res.end('Não encontrado');
}
function safeJoin(base, rel) {
  const full = path.resolve(base, '.' + path.sep + rel);
  return full.startsWith(base + path.sep) || full === base ? full : null;
}
const PUBLIC = path.join(cfg.root, 'public');
const UPLOADS = path.join(cfg.dataDir, 'uploads');

async function handler(req, res) {
  secHeaders(res);
  /* ID de correlação: aproveita o X-Request-Id válido que vier (ou o CF-Ray da Cloudflare/Render) e devolve no cabeçalho; vai para os logs de erro e de requisição lenta. */
  const inRid = String(req.headers['x-request-id'] || '');
  res.bhRid = /^[A-Za-z0-9_.-]{8,64}$/.test(inRid) ? inRid : crypto.randomUUID();
  res.bhRay = String(req.headers['cf-ray'] || '').slice(0, 40);
  res.setHeader('X-Request-Id', res.bhRid);
  const t0 = process.hrtime.bigint();
  res.on('finish', () => { if (req.bhOver) req.destroy(); });
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - t0) / 1e6, route = res.bhRoute || (req.url.startsWith('/uploads/') ? '/uploads/*' : req.url.startsWith('/api/') ? '/api/?' : 'estatico');
    metrics.record(req.method, route, res.statusCode, ms);
    if (ms >= cfg.slowMs || res.statusCode >= 500) metrics.log(res.statusCode >= 500 ? 'error' : 'warn', 'requisicao', { method: req.method, route, status: res.statusCode, ms: Math.round(ms), rid: res.bhRid, ...(res.bhRay ? { cfRay: res.bhRay } : {}) });
  });
  try {
    const url = new URL(req.url, 'http://x');
    let p;
    try { p = decodeURIComponent(url.pathname); } catch { return sendJson(res, 400, { error: 'Endereço inválido.' }, null, req); }
    if (p.startsWith('/api/')) { url.pathname = p; return await api(req, res, url); }
    if (p === '/metrics') return metricsEndpoint(req, res);
    if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { error: 'Método não permitido.' }, null, req);
    if (p.startsWith('/uploads/')) {
      const imm = IMM;
      if (storage.isS3) { if (await storage.serveS3(req, res, p.slice(9), f => serveFile(req, res, f, imm))) return; }
      else { const f = safeJoin(UPLOADS, p.slice(9)); if (f && serveFile(req, res, f, imm)) return; }
    } else {
      const f = safeJoin(PUBLIC, p === '/' ? 'index.html' : p.slice(1));
      const versioned = /^[a-z0-9]{6,32}$/i.test(url.searchParams.get('v') || '') && /\.(js|css)$/.test(p); /* o endereço muda quando o arquivo muda: pode ficar guardado */
      if (p !== '/404.html' && f && serveFile(req, res, f, versioned ? IMM : {})) return;
    }
    return notFound(req, res);
  } catch (e) {
    if (e instanceof HttpError) return sendJson(res, e.status, { error: e.message, ...(e.fields ? { fields: e.fields } : {}) }, null, req);
    /* Sem req.url (traz a busca digitada) e sem o objeto de erro inteiro (no PostgreSQL o campo detail traz o valor duplicado, ex.: o e-mail). Só rota-padrão, código e mensagem. */
    metrics.log('error', 'erro_interno', { method: req.method, route: res.bhRoute || '?', rid: res.bhRid, ...(res.bhRay ? { cfRay: res.bhRay } : {}), code: e && e.code, err: String(e && e.message || e).slice(0, 200), stack: String(e && e.stack || '').split('\n').slice(1, 4).map(l => l.trim().replace(/\(.*[\\/]/, '(')).join(' | ') });
    if (!res.headersSent) sendJson(res, 500, { error: 'Erro interno. Tente novamente.' }, null, req);
  }
}
const routeTable = () => routes.map(r => ({ method: r.method, pattern: r.pattern, auth: !!r.opts.auth, admin: !!r.opts.admin, webhook: !!r.opts.webhook }));
module.exports = { HttpError, R, handler, sessionCookie, UPLOADS, routeTable };
