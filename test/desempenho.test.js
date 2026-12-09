'use strict';
/* Entrega rápida (Brotli, cache longo por versão) e página 404 própria. */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot } = require('./helpers');
let T;
before(async () => { T = await boot(); });
after(() => T.server.close());
const get = (u, h = {}) => fetch(T.base + u, { headers: h, redirect: 'manual' });

test('index.html usa arquivos versionados, fonte sem bloquear e tela de abertura', async () => {
  const html = await (await get('/')).text();
  assert.match(html, /\/styles\.css\?v=[a-f0-9]{10}/);
  assert.match(html, /\/app\.js\?v=[a-f0-9]{10}" defer/);
  assert.match(html, /media="print" data-async/);   // fonte liberada depois da 1ª pintura
  assert.match(html, /class="boot"/);                 // algo já aparece antes do JS
});

test('arquivo versionado fica 1 ano no cache; sem versão sempre revalida', async () => {
  const html = await (await get('/')).text();
  const v = html.match(/\/styles\.css\?v=[a-f0-9]+/)[0];
  assert.match((await get(v)).headers.get('cache-control'), /max-age=31536000, immutable/);
  assert.equal((await get('/styles.css')).headers.get('cache-control'), 'no-cache');
});

test('Brotli quando o navegador aceita, gzip como reserva, e o conteúdo é o mesmo', async () => {
  const raw = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'public', 'app.js'));
  const br = await fetch(T.base + '/app.js', { headers: { 'Accept-Encoding': 'br' } });
  assert.equal(br.headers.get('content-encoding'), 'br');
  assert.ok(Buffer.from(await br.arrayBuffer()).equals(raw)); // o fetch já descomprime: tem de voltar idêntico ao arquivo
  const gz = await get('/app.js', { 'Accept-Encoding': 'gzip' });
  assert.equal(gz.headers.get('content-encoding'), 'gzip');
});

test('caminho que não existe: página 404 própria com status 404 para navegador', async () => {
  const r = await get('/pagina-que-nao-existe', { Accept: 'text/html,application/xhtml+xml' });
  assert.equal(r.status, 404);
  assert.match(r.headers.get('content-type'), /text\/html/);
  assert.equal(r.headers.get('x-robots-tag'), 'noindex');
  assert.match(await r.text(), /Página não encontrada/);
  assert.equal((await get('/404.html', { Accept: 'text/html' })).status, 404); // nunca 200
});

test('imagem/script inexistente recebe só texto curto; a API continua em JSON', async () => {
  const a = await get('/foto.png', { Accept: 'image/png' });
  assert.equal(a.status, 404); assert.match(a.headers.get('content-type'), /text\/plain/);
  const u = await get('/uploads/nada.jpg', { Accept: 'image/*' }); assert.equal(u.status, 404);
  const j = await get('/api/rota-inexistente'); assert.equal(j.status, 404);
  assert.deepEqual(await j.json(), { error: 'Rota não encontrada.' });
});
