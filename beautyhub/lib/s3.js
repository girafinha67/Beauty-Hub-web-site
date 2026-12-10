'use strict';
/* Cliente S3 mínimo (Cloudflare R2, AWS S3, MinIO...) com assinatura AWS SigV4, sem dependências.
   Endereçamento "path-style": {endpoint}/{bucket}/{chave}. Operações: put, get, head, delete e list (ListObjectsV2). */
const crypto = require('node:crypto');

const sha256 = d => crypto.createHash('sha256').update(d).digest('hex');
const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
const enc = s => encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
const encPath = key => String(key).split('/').map(enc).join('/');

/* Assina uma requisição. Devolve os cabeçalhos finais (incluindo Authorization). Exportada para teste contra vetores conhecidos. */
function sign({ method, url, headers = {}, body = '', region, accessKeyId, secretAccessKey, now = new Date(), service = 's3' }) {
  const u = new URL(url);
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, ''), day = amzDate.slice(0, 8);
  const h = {};
  for (const [k, v] of Object.entries(headers)) h[k.toLowerCase()] = String(v).trim().replace(/\s+/g, ' ');
  h.host = u.host; h['x-amz-date'] = amzDate; h['x-amz-content-sha256'] = h['x-amz-content-sha256'] || sha256(body);
  const names = Object.keys(h).filter(k => k !== 'authorization' && k !== 'content-length').sort();
  const query = [...u.searchParams].map(([k, v]) => [enc(k), enc(v)]).sort((a, b) => a[0] === b[0] ? (a[1] < b[1] ? -1 : 1) : (a[0] < b[0] ? -1 : 1)).map(([k, v]) => k + '=' + v).join('&');
  /* Caminho canônico: cada segmento decodificado e codificado de novo (RFC 3986): o S3 exige %21 %27 %28 %29 %2A, que o URL deixa passar crus. */
  const cpath = u.pathname.split('/').map(seg => { try { return enc(decodeURIComponent(seg)); } catch { return seg; } }).join('/');
  const canonical = [method, cpath, query, names.map(n => `${n}:${h[n]}\n`).join(''), names.join(';'), h['x-amz-content-sha256']].join('\n');
  const scope = `${day}/${region}/${service}/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonical)].join('\n');
  const kSigning = hmac(hmac(hmac(hmac('AWS4' + secretAccessKey, day), region), service), 'aws4_request');
  h.authorization = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${crypto.createHmac('sha256', kSigning).update(toSign).digest('hex')}`;
  return h;
}

/* Entidades XML nomeadas e numéricas (&#x27; &#39;): servidores S3 diferentes escapam de formas diferentes. O &amp; vem por último. */
const unxml = s => s.replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const wait = ms => new Promise(r => setTimeout(r, ms));

class S3 {
  constructor({ endpoint, bucket, accessKeyId, secretAccessKey, region = 'auto', timeoutMs = 10000, retries = 2 }) {
    Object.assign(this, { endpoint: String(endpoint).replace(/\/+$/, ''), bucket, accessKeyId, secretAccessKey, region, timeoutMs, retries });
  }
  url(key, query) { return `${this.endpoint}/${enc(this.bucket)}${key === undefined ? '' : '/' + encPath(key)}${query ? '?' + query : ''}`; }
  /* Requisição com novas tentativas para falha de rede e erro 5xx (todas as operações usadas aqui são idempotentes). */
  async request(method, key, { query, body = '', headers = {}, stream = false } = {}) {
    let last;
    for (let i = 0; i <= this.retries; i++) {
      try {
        const url = this.url(key, query);
        const h = sign({ method, url, headers, body, region: this.region, accessKeyId: this.accessKeyId, secretAccessKey: this.secretAccessKey });
        const r = await fetch(url, { method, headers: h, body: method === 'PUT' ? body : undefined, signal: AbortSignal.timeout(this.timeoutMs) });
        if (r.status >= 500 && i < this.retries) { await r.arrayBuffer().catch(() => {}); await wait(100 * 2 ** i); continue; }
        if (stream) return r;
        return { status: r.status, headers: r.headers, buf: Buffer.from(await r.arrayBuffer()) };
      } catch (e) { last = e; if (i < this.retries) await wait(100 * 2 ** i); }
    }
    throw last;
  }
  async put(key, buf, { contentType = 'application/octet-stream', cacheControl } = {}) {
    const r = await this.request('PUT', key, { body: buf, headers: { 'content-type': contentType, ...(cacheControl ? { 'cache-control': cacheControl } : {}) } });
    if (r.status !== 200) throw new Error(`S3 PUT ${key}: HTTP ${r.status} ${r.buf.toString('utf8').slice(0, 200)}`);
    return { etag: (r.headers.get('etag') || '').replace(/"/g, '') };
  }
  async head(key) {
    const r = await this.request('HEAD', key);
    if (r.status === 404) return null;
    if (r.status !== 200) throw new Error(`S3 HEAD ${key}: HTTP ${r.status}`);
    return { size: Number(r.headers.get('content-length')), etag: (r.headers.get('etag') || '').replace(/"/g, ''), type: r.headers.get('content-type') };
  }
  /* Devolve a Response do fetch (corpo em stream) ou null se não existir. Quem chama consome o corpo. */
  async get(key) {
    const r = await this.request('GET', key, { stream: true });
    if (r.status === 404) { await r.arrayBuffer().catch(() => {}); return null; }
    if (r.status !== 200) { await r.arrayBuffer().catch(() => {}); throw new Error(`S3 GET ${key}: HTTP ${r.status}`); }
    return r;
  }
  async del(key) {
    const r = await this.request('DELETE', key);
    if (r.status !== 204 && r.status !== 200 && r.status !== 404) throw new Error(`S3 DELETE ${key}: HTTP ${r.status}`);
  }
  async *list(prefix = '', { maxKeys } = {}) {
    let token = '';
    do {
      const q = `list-type=2&prefix=${enc(prefix)}${maxKeys ? '&max-keys=' + maxKeys : ''}${token ? '&continuation-token=' + enc(token) : ''}`;
      const r = await this.request('GET', undefined, { query: q });
      if (r.status !== 200) throw new Error(`S3 LIST: HTTP ${r.status} ${r.buf.toString('utf8').slice(0, 200)}`);
      const xml = r.buf.toString('utf8');
      for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
        const k = /<Key>([\s\S]*?)<\/Key>/.exec(m[1]), sz = /<Size>(\d+)<\/Size>/.exec(m[1]), lm = /<LastModified>([\s\S]*?)<\/LastModified>/.exec(m[1]);
        if (k) yield { key: unxml(k[1]), size: sz ? Number(sz[1]) : 0, modified: lm ? Date.parse(lm[1]) : 0 };
      }
      token = /<IsTruncated>true<\/IsTruncated>/.test(xml) ? ((/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/.exec(xml) || [])[1] || '') : '';
      if (token) token = unxml(token);
    } while (token);
  }
}
module.exports = { S3, sign, enc };
