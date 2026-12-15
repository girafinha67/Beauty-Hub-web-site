'use strict';
/* A Vercel (api/index.js) e o servidor comum (server.js) precisam carregar exatamente os mesmos módulos de rotas,
   senão uma tela chama uma API que "não existe" no site publicado (erro "Rota não encontrada."). */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const lista = f => { const m = fs.readFileSync(path.join(__dirname, '..', f), 'utf8').match(/\[((?:\s*'[a-z0-9]+'\s*,?)+)\]\s*\.forEach\(r => require\('\.{1,2}\/routes\//); return m ? [...m[1].matchAll(/'([a-z0-9]+)'/g)].map(x => x[1]).sort() : null; };
test('server.js e api/index.js carregam as mesmas rotas', () => {
  const a = lista('server.js'), b = lista('api/index.js');
  assert.ok(a && b, 'lista de rotas não encontrada');
  assert.deepEqual(b, a);
  for (const r of a) assert.ok(fs.existsSync(path.join(__dirname, '..', 'routes', r + '.js')), r);
  const arquivos = fs.readdirSync(path.join(__dirname, '..', 'routes')).map(f => f.replace(/\.js$/, '')).sort();
  assert.deepEqual(a, arquivos, 'toda rota em routes/ precisa estar nas duas listas');
});
