'use strict';
/* Otimização real de imagens com sharp (pacote opcional). Sem ele, os testes de otimização são pulados e o app segue só com a limpeza estrutural. */
/* helpers primeiro: ele define um DATA_DIR temporário ANTES de a configuração ser lida (senão os testes gravariam em data/ do projeto). */
require('./helpers');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const images = require('../lib/images');
const F = require('./fixtures');
let sharp = null; try { sharp = require('sharp'); } catch { /* opcional */ }
const SKIP = !sharp && 'sharp não instalado';
const photo = async (w, h, fmt = 'jpeg', extra = {}) => sharp({ create: { width: w, height: h, channels: 3, background: { r: 200, g: 80, b: 120 } } })[fmt](extra).toBuffer();

test('otimiza: foto grande vira WebP bem menor, com o lado maior limitado', { skip: SKIP }, async () => {
  const big = await photo(4000, 3000, 'jpeg', { quality: 95 });
  const o = await images.optimize(big);
  assert.equal(o.ext, 'webp'); assert.ok(o.buf.length < big.length / 3, `${big.length} -> ${o.buf.length}`);
  const m = await sharp(o.buf).metadata(); assert.equal(m.format, 'webp'); assert.equal(Math.max(m.width, m.height), 1600); assert.equal(m.width / m.height, 4 / 3);
  const small = await images.optimize(await photo(300, 200)); const ms = await sharp(small.buf).metadata(); assert.equal(ms.width, 300, 'imagem pequena não é ampliada');
});

test('otimiza: aplica a orientação do EXIF e remove todos os metadados (inclusive GPS)', { skip: SKIP }, async () => {
  const o = await images.optimize(F.JPG_EXIF); // 2x2 com orientação 6 (gira 90°), GPS e fabricante
  assert.ok(!o.buf.includes('MARCA-SEGREDO') && !o.buf.includes('COMENTARIO-SEGREDO'));
  const m = await sharp(o.buf).metadata(); assert.ok(!m.exif && !m.icc, 'sem EXIF'); assert.ok(!m.orientation);
  const wide = await sharp({ create: { width: 40, height: 20, channels: 3, background: '#fff' } }).jpeg().withMetadata({ orientation: 6 }).toBuffer();
  assert.equal((await sharp(wide).metadata()).orientation, 6, 'a entrada de teste tem mesmo orientação 6');
  const r = await sharp((await images.optimize(wide)).buf).metadata(); assert.deepEqual([r.width, r.height], [20, 40], 'a foto deitada ficou em pé (orientação aplicada nos pixels)');
});

test('rejeita imagem corrompida, truncada e "bomba de pixels"; PNG com alfa continua com transparência', { skip: SKIP }, async () => {
  const good = await photo(800, 600);
  assert.equal((await images.optimize(good.subarray(0, 300))).error, 'invalid');
  assert.equal((await images.optimize(Buffer.concat([good.subarray(0, 200), Buffer.alloc(300, 7), good.subarray(500)]))).error === undefined, false, 'corrompido no meio é detectado');
  const bomb = await sharp({ create: { width: 9000, height: 9000, channels: 3, background: '#000' } }).png({ compressionLevel: 9 }).toBuffer(); // 81 MP, poucos KB
  assert.ok(bomb.length < 6 * 1024 * 1024, 'cabe no limite de 6 MB e mesmo assim é recusada: ' + bomb.length);
  assert.equal((await images.optimize(bomb)).error, 'toolarge');
  const alpha = await sharp({ create: { width: 50, height: 50, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 0.4 } } }).png().toBuffer();
  const oa = await images.optimize(alpha); const ma = await sharp(oa.buf).metadata(); assert.equal(ma.hasAlpha, true);
});

test('fim a fim: upload grande é salvo otimizado; upload corrompido recebe 415; pixels demais recebem 413', { skip: SKIP }, async () => {
  const { boot, CPF } = require('./helpers'); const T = await boot(), c = T.client();
  try {
    await c.post('/api/auth/signup', { nome: 'Helena Duarte', tel: '41999998888', senha: 'Senha@123', aceite: true, obj: 'divulgar', papel: '', doc: CPF[0], email: 'img@x.com' });
    const big = await photo(3500, 2500, 'jpeg', { quality: 92 });
    const r = await c.raw('/api/me/photo', big); assert.equal(r.status, 200); assert.match(r.body.photo, /\.webp$/);
    const got = Buffer.from(await (await fetch(T.base + r.body.photo)).arrayBuffer()); assert.ok(got.length < big.length / 3);
    assert.equal((await sharp(got).metadata()).width, 400, 'foto de perfil sai com no máximo 400 px');
    assert.equal((await c.raw('/api/me/photo', Buffer.concat([big.subarray(0, 400), Buffer.alloc(2000, 1)]))).status, 415);
    const bomb = await sharp({ create: { width: 9000, height: 9000, channels: 3, background: '#000' } }).png({ compressionLevel: 9 }).toBuffer();
    assert.equal((await c.raw('/api/me/photo', bomb)).status, 413);
  } finally { T.server.close(); }
});
