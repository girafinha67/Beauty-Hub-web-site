'use strict';
/* Armazenamento S3/R2: assinatura SigV4 (contra o exemplo oficial da AWS e contra o pacote aws4), cliente contra um servidor S3 independente (s3rver),
   o app gravando e entregando imagens pelo bucket, modo CDN e comportamento com o bucket fora do ar. */
/* helpers primeiro: ele define um DATA_DIR temporário ANTES de a configuração ser lida (senão os testes gravariam em data/ do projeto). */
require('./helpers');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { spawn } = require('node:child_process');
const net = require('node:net');
const http = require('node:http');
const crypto = require('node:crypto');
const F = require('./fixtures');
const AK = 'S3RVER', SK = 'S3RVER', BUCKET = 'bh-test';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bhs3-'));
const freePort = () => new Promise(res => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let S3rver, server, port, s3port, endpoint, proxy;
const newServer = () => new S3rver({ port: s3port, address: '127.0.0.1', silent: true, directory: path.join(tmp, 'bucket'), configureBuckets: [{ name: BUCKET }] });
/* O s3rver NÃO verifica assinaturas (segredo errado e até requisição sem Authorization dão 200). Então a verificação é feita aqui, na frente dele:
   o proxy recalcula a assinatura com o pacote aws4 (implementação independente da nossa) a partir da requisição recebida e devolve 403 se não bater. */
function verifyingProxy(targetPort, secret) {
  const aws4 = require('aws4');
  return http.createServer((req, res) => {
    const chunks = []; req.on('data', c => chunks.push(c)); req.on('end', () => {
      const body = Buffer.concat(chunks), m = /Credential=([^/]+)\/(\d{8})\/([^/]+)\/s3\/aws4_request, SignedHeaders=([^,]+), Signature=([a-f0-9]{64})$/.exec(req.headers.authorization || '');
      let ok = false;
      if (m) {
        const headers = {}; for (const n of m[4].split(';')) if (n !== 'host') headers[n] = req.headers[n];
        const ref = aws4.sign({ host: req.headers.host, method: req.method, path: req.url, headers, body: '', service: 's3', region: m[3] }, { accessKeyId: m[1], secretAccessKey: secret });
        ok = ref.headers.Authorization.endsWith('Signature=' + m[5]) && crypto.createHash('sha256').update(body).digest('hex') === req.headers['x-amz-content-sha256'];
      }
      if (!ok) { res.writeHead(403, { 'Content-Type': 'application/xml' }); return res.end('<Error><Code>SignatureDoesNotMatch</Code></Error>'); }
      const f = http.request({ host: '127.0.0.1', port: targetPort, method: req.method, path: req.url, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
      f.on('error', () => { res.writeHead(502); res.end(); }); f.end(body);
    });
  });
}

before(async () => {
  S3rver = require('s3rver'); s3port = await freePort(); port = await freePort(); endpoint = 'http://127.0.0.1:' + port;
  server = newServer(); await server.run();
  proxy = verifyingProxy(s3port, SK); await new Promise(r => proxy.listen(port, '127.0.0.1', r));
  Object.assign(process.env, { S3_ENDPOINT: endpoint, S3_BUCKET: BUCKET, S3_ACCESS_KEY_ID: AK, S3_SECRET_ACCESS_KEY: SK, S3_REGION: 'us-east-1', S3_TIMEOUT_MS: '1500', DATA_DIR: path.join(tmp, 'data') });
  fs.mkdirSync(path.join(tmp, 'data', 'uploads'), { recursive: true });
});
after(async () => { try { await server.close(); } catch { /* */ } try { proxy.close(); } catch { /* */ } });

test('SigV4: reproduz o exemplo oficial da AWS e coincide com o pacote aws4 (GET, HEAD, DELETE, listagem, caracteres especiais)', () => {
  const { sign } = require('../lib/s3'), aws4 = require('aws4');
  const doc = sign({ method: 'GET', url: 'https://examplebucket.s3.amazonaws.com/test.txt', headers: { range: 'bytes=0-9' }, region: 'us-east-1', accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', now: new Date('2013-05-24T00:00:00Z') });
  assert.match(doc.authorization, /Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41$/);
  const cases = [
    ['PUT', 'https://acct.r2.cloudflarestorage.com/bucket/uploads/abc123.webp', '', '', { 'content-type': 'image/webp', 'cache-control': 'public, max-age=31536000, immutable' }], // PUT com corpo: ver o proxy verificador (o aws4 assina content-length, nós não: ambos são válidos)
    ['GET', 'https://acct.r2.cloudflarestorage.com/bucket?list-type=2&prefix=uploads%2F&max-keys=3', '', '', {}],
    ['DELETE', 'http://127.0.0.1:9000/bucket/uploads/a%20b!\'()*.jpg', '', '', {}],
    ['HEAD', 'https://acct.r2.cloudflarestorage.com/bucket/uploads/ç ã.png', '', '', {}]
  ];
  for (const [method, url, , body, headers] of cases) {
    const now = new Date('2026-11-09T12:34:56Z'), u = new URL(url);
    const mine = sign({ method, url, headers, body, region: 'auto', accessKeyId: 'AKID', secretAccessKey: 'SECRET', now });
    const ref = aws4.sign({ host: u.host, method, path: u.pathname.replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase()) + u.search, headers: { ...headers, 'X-Amz-Date': '20261109T123456Z', 'X-Amz-Content-Sha256': mine['x-amz-content-sha256'] }, body, service: 's3', region: 'auto' }, { accessKeyId: 'AKID', secretAccessKey: 'SECRET' });
    const sigOf = a => a.split('Signature=')[1];
    assert.equal(sigOf(mine.authorization), sigOf(ref.headers.Authorization), `${method} ${url}`);
  }
});

test('cliente S3 contra um servidor S3 independente: put, head, get, list com paginação, delete; assinatura errada é recusada', async () => {
  const { S3 } = require('../lib/s3'); const c = new S3({ endpoint, bucket: BUCKET, accessKeyId: AK, secretAccessKey: SK, region: 'us-east-1', retries: 0 });
  const data = Buffer.from('imagem de teste '.repeat(100));
  const r = await c.put('uploads/a.webp', data, { contentType: 'image/webp', cacheControl: 'public, max-age=31536000, immutable' });
  assert.equal(r.etag, require('node:crypto').createHash('md5').update(data).digest('hex'));
  const h = await c.head('uploads/a.webp'); assert.equal(h.size, data.length); assert.equal(h.type, 'image/webp');
  assert.equal(await c.head('uploads/nao-existe.webp'), null);
  const g = await c.get('uploads/a.webp'); assert.deepEqual(Buffer.from(await g.arrayBuffer()), data); assert.equal(await c.get('uploads/x.webp'), null);
  for (const n of ['b', 'c', 'd', 'e']) await c.put(`uploads/${n}.webp`, Buffer.from(n), { contentType: 'image/webp' });
  await c.put('outro/z.txt', Buffer.from('z'));
  const keys = []; for await (const o of c.list('uploads/')) keys.push(o.key);
  assert.deepEqual(keys.sort(), ['uploads/a.webp', 'uploads/b.webp', 'uploads/c.webp', 'uploads/d.webp', 'uploads/e.webp'], 'listou só o prefixo pedido');
  const odd = "uploads/a b!'()*ç~&.webp"; await c.put(odd, Buffer.from('x')); // chave com caracteres especiais: a assinatura é aceita e a listagem devolve o nome certo
  assert.equal((await c.head(odd)).size, 1); const all = []; for await (const o of c.list('uploads/a b')) all.push(o.key); assert.deepEqual(all, [odd]); await c.del(odd);
  await c.del('uploads/a.webp'); assert.equal(await c.head('uploads/a.webp'), null); await c.del('uploads/a.webp'); // apagar de novo não é erro
  const bad = new S3({ endpoint, bucket: BUCKET, accessKeyId: AK, secretAccessKey: 'errada', region: 'us-east-1', retries: 0 });
  await assert.rejects(() => bad.put('uploads/x.webp', Buffer.from('x')), /HTTP 403/);
});

test('listagem paginada: segue os tokens de continuação e decodifica as entidades XML (servidor falso, porque o s3rver quebra ao paginar no Node 22)', async () => {
  const { S3 } = require('../lib/s3'), http = require('node:http'), seen = [];
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'); seen.push({ token: u.searchParams.get('continuation-token'), max: u.searchParams.get('max-keys'), prefix: u.searchParams.get('prefix'), auth: /AWS4-HMAC-SHA256/.test(req.headers.authorization || '') });
    const page = u.searchParams.get('continuation-token') === 'tok/+=&x' ? '<Contents><Key>uploads/d.webp</Key><Size>4</Size></Contents><IsTruncated>false</IsTruncated>'
      : '<Contents><Key>uploads/a.webp</Key><Size>1</Size></Contents><Contents><Key>uploads/b&#x27;&amp;c.webp</Key><Size>2</Size></Contents><IsTruncated>true</IsTruncated><NextContinuationToken>tok/+=&amp;x</NextContinuationToken>';
    res.end(`<?xml version="1.0"?><ListBucketResult>${page}</ListBucketResult>`);
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  try {
    const c = new S3({ endpoint: 'http://127.0.0.1:' + srv.address().port, bucket: 'b', accessKeyId: 'a', secretAccessKey: 's', region: 'auto', retries: 0 });
    const got = []; for await (const o of c.list('uploads/', { maxKeys: 2 })) got.push([o.key, o.size]);
    assert.deepEqual(got, [['uploads/a.webp', 1], ["uploads/b'&c.webp", 2], ['uploads/d.webp', 4]]);
    assert.equal(seen.length, 2); assert.equal(seen[0].token, null); assert.equal(seen[1].token, 'tok/+=&x', 'o token volta exatamente como veio'); assert.ok(seen.every(s => s.max === '2' && s.prefix === 'uploads/' && s.auth));
  } finally { srv.close(); }
});

test('app com bucket: foto vai para o bucket (não para o disco), é entregue pelo app com cache imutável e some ao apagar', async () => {
  const { boot, CPF } = require('./helpers'); const T = await boot(), storage = require('../lib/storage'); const c = T.client();
  const local = storage.UPLOADS; // o helpers.boot define o próprio DATA_DIR: a verdade é o que o storage usa
  try {
    assert.equal(storage.isS3, true);
    await c.post('/api/auth/signup', { nome: 'Helena Duarte', tel: '41999998888', senha: 'Senha@123', aceite: true, obj: 'divulgar', papel: '', doc: CPF[0], email: 'h@x.com' });
    const up = await c.raw('/api/me/gallery', F.PNG_CLEAN); assert.equal(up.status, 200); const name = path.basename(up.body.url);
    assert.equal(fs.readdirSync(local).length, 0, 'nada gravado no disco local');
    const { S3 } = require('../lib/s3'); const cl = new S3({ endpoint, bucket: BUCKET, accessKeyId: AK, secretAccessKey: SK, region: 'us-east-1' });
    const obj = await cl.head('uploads/' + name); assert.ok(obj && obj.size > 0, 'objeto no bucket'); assert.match(obj.type, /^image\//);
    const r = await fetch(T.base + up.body.url); assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /^image\//); assert.equal(r.headers.get('cache-control'), 'public, max-age=31536000, immutable'); assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(Buffer.from(await r.arrayBuffer()).length, obj.size);
    const etag = r.headers.get('etag'); assert.ok(etag);
    assert.equal((await fetch(T.base + up.body.url, { headers: { 'If-None-Match': etag } })).status, 304);
    const head = await fetch(T.base + up.body.url, { method: 'HEAD' }); assert.equal(head.status, 200); assert.equal(Number(head.headers.get('content-length')), obj.size);
    assert.equal((await fetch(T.base + '/uploads/' + 'f'.repeat(32) + '.webp')).status, 404, 'inexistente');
    for (const bad of ['/uploads/../server.js', '/uploads/%2e%2e%2fserver.js', '/uploads/abc.php', '/uploads/' + 'a'.repeat(32) + '.svg']) assert.equal((await fetch(T.base + bad)).status, 404, bad);
    assert.equal((await c.del('/api/me/gallery/' + up.body.id)).status, 200);
    assert.equal(await cl.head('uploads/' + name), null, 'apagar a foto apaga o objeto do bucket');
    assert.equal((await fetch(T.base + up.body.url)).status, 404);
  } finally { T.server.close(); }
});

test('compatibilidade: imagem antiga que ainda está só no disco continua sendo entregue; excluir conta apaga bucket e disco', async () => {
  const { boot, CPF } = require('./helpers'); const T = await boot(), c = T.client(); const local = require('../lib/storage').UPLOADS;
  try {
    const old = 'a1'.repeat(16) + '.png'; fs.writeFileSync(path.join(local, old), F.PNG_CLEAN);
    const r = await fetch(T.base + '/uploads/' + old); assert.equal(r.status, 200); assert.deepEqual(Buffer.from(await r.arrayBuffer()), F.PNG_CLEAN);
    await c.post('/api/auth/signup', { nome: 'Joana Lima', tel: '41999998888', senha: 'Senha@123', aceite: true, obj: 'divulgar', papel: '', doc: CPF[1], email: 'j@x.com' });
    const up = await c.raw('/api/me/photo', F.PNG_CLEAN); const name = path.basename(up.body.photo);
    await T.db.run('UPDATE setups SET banner=? WHERE account_id=(SELECT id FROM accounts WHERE email=?)', '/uploads/' + old, 'j@x.com'); // banner antigo, só no disco
    assert.equal((await c.post('/api/me/delete', { senha: 'Senha@123' })).status, 200);
    const { S3 } = require('../lib/s3'); const cl = new S3({ endpoint, bucket: BUCKET, accessKeyId: AK, secretAccessKey: SK, region: 'us-east-1' });
    assert.equal(await cl.head('uploads/' + name), null, 'foto no bucket apagada'); assert.equal(fs.existsSync(path.join(local, old)), false, 'banner antigo apagado do disco');
  } finally { T.server.close(); }
});

test('bucket fora do ar: upload recebe 503 sem corromper nada, o app continua de pé e volta quando o bucket volta', async () => {
  const { boot, CPF } = require('./helpers'); const T = await boot(), c = T.client();
  try {
    await c.post('/api/auth/signup', { nome: 'Bia Santos', tel: '41999998888', senha: 'Senha@123', aceite: true, obj: 'divulgar', papel: '', doc: CPF[2], email: 'b@x.com' });
    const ok = await c.raw('/api/me/photo', F.PNG_CLEAN); assert.equal(ok.status, 200);
    await server.close(); await sleep(200);
    const t0 = Date.now(); const r = await c.raw('/api/me/photo', F.PNG_CLEAN);
    assert.equal(r.status, 503); assert.match(r.body.error, /Não foi possível salvar/); assert.ok(Date.now() - t0 < 12000, 'não ficou pendurado: ' + (Date.now() - t0));
    assert.equal((await c.get('/api/me')).body.setup.photo, ok.body.photo, 'a foto anterior continua valendo');
    assert.equal((await fetch(T.base + ok.body.photo)).status, 404, 'leitura com bucket fora: 404 limpo, sem erro 500');
    assert.equal((await fetch(T.base + '/api/health')).status, 200);
    server = newServer(); await server.run(); await sleep(200);
    assert.equal((await c.raw('/api/me/photo', F.PNG_CLEAN)).status, 200, 'voltou');
    assert.ok(require('../lib/storage').stats().putFail >= 1);
  } finally { T.server.close(); }
});

test('rewrite para CDN troca só valores que começam com /uploads/ (não o texto de usuário)', () => {
  const cfg = require('../lib/config'), storage = require('../lib/storage'), old = cfg.mediaBaseUrl;
  cfg.mediaBaseUrl = 'https://cdn.exemplo.com';
  try {
    const out = storage.rewrite(Buffer.from(JSON.stringify({ photo: '/uploads/a.webp', gallery: ['/uploads/b.webp'], texto: 'veja "/uploads/c.webp" aqui', vazio: '' }))).toString();
    const j = JSON.parse(out);
    assert.equal(j.photo, 'https://cdn.exemplo.com/uploads/a.webp'); assert.equal(j.gallery[0], 'https://cdn.exemplo.com/uploads/b.webp'); assert.equal(j.texto, 'veja "/uploads/c.webp" aqui'); assert.equal(j.vazio, '');
  } finally { cfg.mediaBaseUrl = old; }
});

test('modo CDN (processo separado): API entrega URL da CDN, CSP libera a CDN, /uploads redireciona e arquivo só no disco ainda é servido', async () => {
  const p = await freePort(), dir = path.join(tmp, 'cdn-data'); fs.mkdirSync(path.join(dir, 'uploads'), { recursive: true });
  const out = [];
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server.js'], { cwd: path.join(__dirname, '..'), stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, PORT: String(p), DATA_DIR: dir, MEDIA_BASE_URL: 'https://cdn.exemplo.com/', DATABASE_URL: '', REDIS_URL: '' } });
  child.stdout.on('data', d => out.push(String(d))); child.stderr.on('data', d => out.push(String(d)));
  const base = 'http://127.0.0.1:' + p;
  const call = async (m, u, body, cookie, raw) => { const r = await fetch(base + u, { method: m, redirect: 'manual', headers: { 'X-BH': '1', ...(body && !raw ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) }, body: body ? (raw ? body : JSON.stringify(body)) : undefined }); return r; };
  try {
    let up = false; for (let i = 0; i < 60 && !up; i++) { try { up = (await fetch(base + '/api/health')).ok; } catch { await sleep(150); } }
    assert.ok(up, 'subiu: ' + out.join('').slice(-300));
    const s = await call('POST', '/api/auth/signup', { nome: 'Carla Souza', tel: '41999998888', senha: 'Senha@123', aceite: true, obj: 'divulgar', papel: '', doc: require('./helpers').CPF[3], email: 'c@x.com' });
    const cookie = (s.headers.get('set-cookie') || '').split(';')[0];
    const r = await call('POST', '/api/me/photo', F.PNG_CLEAN, cookie, true); const j = await r.json(); assert.equal(r.status, 200, JSON.stringify(j));
    assert.match(j.photo, /^https:\/\/cdn\.exemplo\.com\/uploads\/[a-f0-9]{32}\.(png|webp)$/, 'a resposta já traz a URL da CDN, sem barra dupla');
    assert.match((await (await call('GET', '/api/me', null, cookie)).json()).setup.photo, /^https:\/\/cdn\.exemplo\.com\/uploads\//);
    assert.match(r.headers.get('content-security-policy'), /img-src 'self' data: https:\/\/cdn\.exemplo\.com;/);
    const name = j.photo.split('/').pop();
    const red = await call('GET', '/uploads/' + name); assert.equal(red.status, 302); assert.equal(red.headers.get('location'), j.photo);
    const old = 'b2'.repeat(16) + '.png'; fs.writeFileSync(path.join(dir, 'uploads', old), F.PNG_CLEAN);
    const loc = await call('GET', '/uploads/' + old); assert.equal(loc.status, 200, 'ainda só no disco: o app serve'); assert.equal((await loc.arrayBuffer()).byteLength, F.PNG_CLEAN.length);
  } finally { child.kill(); }
});

const hexName = (i, ext = 'png') => (i.toString(16).padStart(2, '0')).repeat(16) + '.' + ext;
test('files-migrate: simulação não grava, cópia confere, rodar de novo pula, adulteração é detectada e corrigida, nada é apagado', async () => {
  const { migrate } = require('../scripts/files-migrate'), { S3 } = require('../lib/s3');
  const cl = new S3({ endpoint, bucket: BUCKET, accessKeyId: AK, secretAccessKey: SK, region: 'us-east-1', retries: 0 }), prefix = 'mig/';
  const dir = path.join(tmp, 'mig-src'); fs.mkdirSync(dir, { recursive: true });
  const names = [1, 2, 3, 4].map(i => hexName(i)); names.forEach((n, i) => fs.writeFileSync(path.join(dir, n), Buffer.concat([F.PNG_CLEAN, Buffer.from('x'.repeat(i + 1))])));
  fs.writeFileSync(path.join(dir, 'leia-me.txt'), 'não é imagem do app');
  const quiet = () => {}, run = o => migrate({ client: cl, dir, prefix, log: quiet, ...o });
  const inBucket = async () => { const k = []; for await (const o of cl.list(prefix)) k.push(o.key); return k; };
  let r = await run({ dryRun: true }); assert.equal(r.total, 4); assert.equal(r.ignored, 1); assert.equal(r.wouldCopy, 4); assert.equal((await inBucket()).length, 0, 'simulação não grava');
  r = await run({ verifyOnly: true }); assert.equal(r.missing, 4); assert.equal(r.ok, false);
  r = await run({ concurrency: 3 }); assert.deepEqual([r.copied, r.skipped, r.failed, r.ok], [4, 0, 0, true]); assert.equal((await inBucket()).length, 4);
  r = await run({}); assert.deepEqual([r.copied, r.skipped], [0, 4], 'idempotente');
  await cl.put(prefix + names[1], Buffer.from('conteúdo errado')); // alguém adultera um objeto
  r = await run({ verifyOnly: true }); assert.equal(r.mismatch, 1); assert.equal(r.ok, false);
  r = await run({}); assert.deepEqual([r.copied, r.skipped, r.ok], [1, 3, true], 'só o divergente é recopiado');
  assert.equal((await cl.head(prefix + names[1])).size, fs.statSync(path.join(dir, names[1])).size);
  assert.equal(fs.readdirSync(dir).length, 5, 'nada foi apagado do disco');
  await server.close(); await sleep(150);
  r = await run({ concurrency: 2 }); assert.equal(r.failed, 4, 'bucket fora do ar: cada arquivo vira erro, sem lançar'); assert.equal(r.ok, false);
  server = newServer(); await server.run(); await sleep(150);
  assert.equal((await run({})).ok, true);
});

test('files-check: acha ausentes e órfãs; só apaga órfãs antigas com --delete-orphans; preserva o que o banco usa', async () => {
  const { check } = require('../scripts/files-check'), { boot, CPF } = require('./helpers'), T = await boot(), c = T.client();
  const cfg = require('../lib/config'), storage = require('../lib/storage'), cl = storage.client;
  try {
    // estado limpo: os testes anteriores deixaram fotos no bucket, no disco e no banco, e elas apareceriam como órfãs/ausentes
    await T.db.run(`UPDATE setups SET photo='', banner=''`); await T.db.run('DELETE FROM photos'); await T.db.run('DELETE FROM posts');
    for await (const o of cl.list(cfg.s3Prefix)) await cl.del(o.key);
    for (const f of fs.readdirSync(storage.UPLOADS)) fs.unlinkSync(path.join(storage.UPLOADS, f));
    await c.post('/api/auth/signup', { nome: 'Dani Santos', tel: '41999998888', senha: 'Senha@123', aceite: true, obj: 'divulgar', papel: '', doc: CPF[4], email: 'd@x.com' });
    const acc = (await T.db.one('SELECT id FROM accounts WHERE email=?', 'd@x.com')).id;
    const [A, B, C, D, E] = [10, 11, 12, 13, 14].map(i => hexName(i, 'webp'));
    await T.db.run('INSERT INTO setups(account_id) VALUES(?) ON CONFLICT(account_id) DO NOTHING', acc);
    await T.db.run('UPDATE setups SET photo=?, banner=? WHERE account_id=?', '/uploads/' + A, '/uploads/' + E, acc); // A no bucket, E só no disco (ainda não migrada)
    await T.db.run('INSERT INTO posts(account_id,texto,photo,created_at) VALUES(?,?,?,?)', acc, 'post', '/uploads/' + B, new Date().toISOString()); // B não existe em lugar nenhum
    await cl.put(cfg.s3Prefix + A, F.PNG_CLEAN, { contentType: 'image/webp' });
    await cl.put(cfg.s3Prefix + C, F.PNG_CLEAN, { contentType: 'image/webp' });  // órfã no bucket
    fs.writeFileSync(path.join(storage.UPLOADS, D), F.PNG_CLEAN); fs.utimesSync(path.join(storage.UPLOADS, D), new Date(Date.now() - 3 * 864e5), new Date(Date.now() - 3 * 864e5)); // órfã velha no disco
    fs.writeFileSync(path.join(storage.UPLOADS, E), F.PNG_CLEAN);
    const quiet = () => {}, base = { db: T.db, storage, cfg, log: quiet };
    let r = await check({ ...base, minAgeHours: 24 });
    assert.deepEqual(r.missing, [B]); assert.deepEqual(r.orphans.sort(), [C, D].sort()); assert.deepEqual(r.oldOrphans, [D], 'C é recente (acabou de ser enviada): protegida pelo prazo mínimo');
    r = await check({ ...base, minAgeHours: 24, deleteOrphans: true }); assert.equal(r.deleted, 1);
    assert.equal(fs.existsSync(path.join(storage.UPLOADS, D)), false); assert.ok(await cl.head(cfg.s3Prefix + C), 'órfã recente continua');
    await sleep(30); r = await check({ ...base, minAgeHours: 0, deleteOrphans: true }); assert.deepEqual(r.oldOrphans, [C]);
    assert.equal(await cl.head(cfg.s3Prefix + C), null, 'órfã apagada do bucket');
    assert.ok(await cl.head(cfg.s3Prefix + A), 'imagem em uso intacta'); assert.equal(fs.existsSync(path.join(storage.UPLOADS, E)), true, 'imagem em uso, só no disco, intacta');
  } finally { T.server.close(); }
});

test('files-migrate --pull (rollback): baixa do bucket para o disco, confere, é idempotente e não apaga nada', async () => {
  const { pull } = require('../scripts/files-migrate'), { S3 } = require('../lib/s3');
  const cl = new S3({ endpoint, bucket: BUCKET, accessKeyId: AK, secretAccessKey: SK, region: 'us-east-1', retries: 0 }), prefix = 'pull/', dir = path.join(tmp, 'pull-dst');
  const names = [21, 22, 23].map(i => hexName(i, 'webp')); for (const [i, n] of names.entries()) await cl.put(prefix + n, Buffer.concat([F.PNG_CLEAN, Buffer.from('p'.repeat(i + 1))]), { contentType: 'image/webp' });
  await cl.put(prefix + 'lixo.txt', Buffer.from('ignorado'));
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'existente.txt'), 'não mexer');
  const quiet = () => {};
  let r = await pull({ client: cl, dir, prefix, dryRun: true, log: quiet }); assert.deepEqual([r.total, r.wouldPull], [3, 3]); assert.equal(fs.readdirSync(dir).length, 1, 'simulação não grava');
  r = await pull({ client: cl, dir, prefix, log: quiet }); assert.deepEqual([r.pulled, r.skipped, r.failed, r.ok], [3, 0, 0, true]);
  for (const [i, n] of names.entries()) assert.equal(fs.statSync(path.join(dir, n)).size, F.PNG_CLEAN.length + i + 1);
  assert.equal(fs.readdirSync(dir).filter(f => f.endsWith('.part')).length, 0); assert.equal(fs.readFileSync(path.join(dir, 'existente.txt'), 'utf8'), 'não mexer');
  r = await pull({ client: cl, dir, prefix, log: quiet }); assert.deepEqual([r.pulled, r.skipped], [0, 3], 'idempotente');
});

test('storage-smoke: o script de verificação passa contra um bucket que verifica assinaturas e falha com credenciais erradas', async () => {
  const run = env => new Promise(res => { const out = []; const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'scripts/storage-smoke.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, ...env } }); p.stdout.on('data', d => out.push(String(d))); p.stderr.on('data', d => out.push(String(d))); p.on('exit', code => res({ code, out: out.join('') })); });
  let r = await run({}); assert.equal(r.code, 0, r.out); assert.equal((r.out.match(/^\s+OK /gm) || []).length, 6, r.out); assert.match(r.out, /Tudo certo/);
  r = await run({ S3_SECRET_ACCESS_KEY: 'segredo-errado' }); assert.equal(r.code, 1); assert.match(r.out, /FALHA/); assert.match(r.out, /NÃO use este bucket/);
  r = await run({ S3_ENDPOINT: '' }); assert.equal(r.code, 1); assert.match(r.out, /Defina S3_ENDPOINT/);
});
