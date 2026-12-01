'use strict';
/* Armazenamento de imagens. Dois drivers com a mesma interface:
   - local (padrão): arquivos em DATA_DIR/uploads, como sempre foi.
   - s3: bucket S3-compatível (Cloudflare R2). Ativado quando S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID e S3_SECRET_ACCESS_KEY estão definidos.
   O banco continua guardando "/uploads/<nome>": nada é reescrito e as imagens antigas seguem valendo.
   Com MEDIA_BASE_URL (CDN), as respostas da API já saem com a URL da CDN; sem ela, o app entrega a imagem do bucket (ou do disco, se ainda não migrou). */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { Readable, pipeline } = require('node:stream');
const cfg = require('./config');
const metrics = require('./metrics');
const { S3 } = require('./s3');

const UPLOADS = path.join(cfg.dataDir, 'uploads');
const NAME_RX = /^[a-f0-9]{32}\.(jpg|png|webp)$/;
const CT = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const CACHE = 'public, max-age=31536000, immutable';
const st = { puts: 0, putFail: 0, gets: 0, getFail: 0, deletes: 0, deleteFail: 0, localFallback: 0, redirects: 0 };

const have = [cfg.s3Endpoint, cfg.s3Bucket, cfg.s3AccessKeyId, cfg.s3SecretAccessKey];
const isS3 = have.every(Boolean);
if (have.some(Boolean) && !isS3) metrics.log('error', 'storage_config_incompleta', { dica: 'Defina S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID e S3_SECRET_ACCESS_KEY juntos. Usando o disco local.' });
const client = isS3 ? new S3({ endpoint: cfg.s3Endpoint, bucket: cfg.s3Bucket, accessKeyId: cfg.s3AccessKeyId, secretAccessKey: cfg.s3SecretAccessKey, region: cfg.s3Region, timeoutMs: cfg.s3TimeoutMs }) : null;
const key = name => cfg.s3Prefix + name;
const nameOf = url => { const n = path.basename(String(url || '')); return String(url || '').startsWith('/uploads/') && NAME_RX.test(n) ? n : null; };
const localPath = name => path.join(UPLOADS, name);
const mediaOrigin = cfg.mediaBaseUrl ? (() => { try { return new URL(cfg.mediaBaseUrl).origin; } catch { return ''; } })() : '';

async function put(name, buf, ext) {
  if (!NAME_RX.test(name)) throw new Error('nome de arquivo inválido');
  if (!isS3) { await fs.promises.writeFile(localPath(name), buf, { flag: 'wx' }); st.puts++; return; }
  try {
    const r = await client.put(key(name), buf, { contentType: CT[ext], cacheControl: CACHE });
    const md5 = crypto.createHash('md5').update(buf).digest('hex');
    if (/^[a-f0-9]{32}$/.test(r.etag) && r.etag !== md5) throw new Error('o bucket devolveu um ETag diferente do arquivo enviado (corrompido no envio)');
    st.puts++;
  } catch (e) { st.putFail++; metrics.log('error', 'storage_put_falhou', { err: String(e.message).slice(0, 200) }); throw e; }
}
/* Remove a imagem do bucket e do disco (se ainda houver cópia). Nunca lança: falha vira log e contador (use files-check.js para achar sobras). */
async function remove(url) {
  const name = nameOf(url); if (!name) return;
  st.deletes++;
  if (isS3) { try { await client.del(key(name)); } catch (e) { st.deleteFail++; metrics.log('error', 'storage_delete_falhou', { err: String(e.message).slice(0, 160) }); } }
  try { await fs.promises.unlink(localPath(name)); } catch { /* não existia no disco */ }
}
/* Entrega /uploads/<nome> quando o driver é S3. Devolve true se respondeu. */
async function serveS3(req, res, rawName, serveLocal) {
  const name = NAME_RX.test(rawName) ? rawName : null; if (!name) return false;
  if (cfg.mediaBaseUrl) { // CDN: se ainda existir só no disco (não migrada), serve daqui; senão manda para a CDN
    if (serveLocal(localPath(name))) { st.localFallback++; return true; }
    st.redirects++;
    res.writeHead(302, { Location: `${cfg.mediaBaseUrl}/${key(name)}`, 'Cache-Control': 'public, max-age=3600' }); res.end(); return true;
  }
  let r = null;
  try { r = await client.get(key(name)); st.gets++; } catch (e) { st.getFail++; metrics.log('error', 'storage_get_falhou', { err: String(e.message).slice(0, 160) }); }
  if (!r) { if (serveLocal(localPath(name))) { st.localFallback++; return true; } return false; }
  const etag = r.headers.get('etag');
  const h = { 'Content-Type': r.headers.get('content-type') || CT[path.extname(name).slice(1)], 'Cache-Control': CACHE, ...(etag ? { ETag: etag } : {}) };
  if (etag && req.headers['if-none-match'] === etag) { await r.arrayBuffer().catch(() => {}); res.writeHead(304, h); res.end(); return true; }
  const len = r.headers.get('content-length'); if (len) h['Content-Length'] = len;
  res.writeHead(200, h);
  if (req.method === 'HEAD') { await r.arrayBuffer().catch(() => {}); res.end(); return true; }
  pipeline(Readable.fromWeb(r.body), res, () => {});
  return true;
}
/* Troca "/uploads/" pela URL da CDN dentro de respostas JSON (só valores que COMEÇAM com /uploads/; texto de usuário com aspas escapadas não é tocado). */
function rewrite(buf) {
  if (!cfg.mediaBaseUrl) return buf;
  const s = buf.toString('utf8');
  if (!s.includes('"/uploads/')) return buf;
  return Buffer.from(s.replace(/(?<!\\)"\/uploads\//g, `"${cfg.mediaBaseUrl}/${cfg.s3Prefix}`));
}
const stats = () => ({ driver: isS3 ? 's3' : 'local', cdn: !!cfg.mediaBaseUrl, ...st });
module.exports = { isS3, client, put, remove, serveS3, rewrite, stats, nameOf, key, UPLOADS, NAME_RX, CT, mediaOrigin };
