'use strict';
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
process.env.DB_FILE = ':memory:';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'bh-'));
module.exports.boot = async () => {
  const { start } = require('../server');
  const server = await start(0);
  const base = 'http://127.0.0.1:' + server.address().port;
  const client = () => {
    const jar = new Map(); /* vários cookies, como o navegador */
    const call = async (method, url, body, raw) => {
      const h = { 'X-BH': '1', ...(jar.size ? { Cookie: [...jar].map(([k, v]) => k + '=' + v).join('; ') } : {}) };
      if (body && !raw) h['Content-Type'] = 'application/json';
      const r = await fetch(base + url, { method, headers: h, body: raw ? body : body ? JSON.stringify(body) : undefined });
      const sc = r.headers.getSetCookie();
      for (const c of sc) { const [k, v = ''] = c.split(';')[0].split('='); if (v) jar.set(k.trim(), v); else jar.delete(k.trim()); }
      const text = Buffer.from(await r.arrayBuffer()).toString('utf8'); /* Buffer não descarta o BOM, ao contrário de r.text() */ let j = null; try { j = JSON.parse(text); } catch {}
      return { status: r.status, body: j, text, headers: r.headers };
    };
    return { get: u => call('GET', u), post: (u, b) => call('POST', u, b || {}), put: (u, b) => call('PUT', u, b), patch: (u, b) => call('PATCH', u, b), del: u => call('DELETE', u), raw: (u, buf) => call('POST', u, buf, true) };
  };
  return { server, base, client, db: require('../lib/db') };
};
module.exports.CPF = ['52998224725', '11144477735', '39053344705', '16899535009', '71428793860'];
module.exports.CNPJ = '11222333000181';
