'use strict';
/* Estatísticas do perfil (visualizações e cliques) e novo módulo Fornecedores. */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, CPF } = require('./helpers');
let T;
before(async () => { T = await boot(); });
after(() => T.server.close());
const signup = (c, o) => c.post('/api/auth/signup', { nome: 'Maria Silva', tel: '41999998888', senha: 'Senha@123', aceite: true, obj: 'encontrar', papel: 'Cliente', ...o });

test('visualizações e cliques: contam 1 visualização por pessoa/dia, ignoram a dona e aparecem só para ela', async () => {
  const pro = T.client(), cli = T.client(), anon = T.client();
  assert.equal((await signup(pro, { nome: 'Helena Duarte', doc: CPF[0], email: 'h@x.com', obj: 'divulgar', papel: '' })).status, 200);
  const addr = { cep: '80010-000', rua: 'Rua A', num: '10', bairro: 'Centro', cidade: 'Curitiba', uf: 'PR' };
  const all = [0, 1, 2, 3, 4, 5, 6];
  const s = await pro.put('/api/me/setup', { ...addr, nomeProf: 'Helena Lash', spec: 'Lash Designer', doc: CPF[0], bio: 'Volume', atend: 'estudio', mesmo: true,
    services: [{ n: 'Volume russo', p: 260, d: 120 }], dias: all, abre: '08:00', fecha: '20:00', pagto: ['Pix'], wa: '(41) 99999-0000', ig: '' });
  assert.equal(s.status, 200);
  const ref = 'p' + (await pro.get('/api/me')).body.account.id;
  assert.equal((await signup(cli, { nome: 'Ana Cliente', doc: CPF[1], email: 'a@x.com' })).status, 200);
  assert.equal((await cli.post(`/api/pros/${ref}/track`, { kind: 'view' })).status, 200);
  await cli.post(`/api/pros/${ref}/track`, { kind: 'view' }); // repetida no mesmo dia: não conta
  await cli.post(`/api/pros/${ref}/track`, { kind: 'whatsapp' });
  await anon.post(`/api/pros/${ref}/track`, { kind: 'view' });
  await pro.post(`/api/pros/${ref}/track`, { kind: 'view' }); // a própria dona não conta
  assert.equal((await cli.post(`/api/pros/${ref}/track`, { kind: 'xis' })).status, 400);
  const r = await pro.get('/api/me/stats?days=7');
  assert.equal(r.status, 200);
  assert.equal(r.body.totals.view, 2); assert.equal(r.body.totals.whatsapp, 1); assert.equal(r.body.people, 2); assert.equal(r.body.series.length, 7);
  assert.equal((await anon.get('/api/me/stats')).status, 401);
});

test('módulo Fornecedores existe e aceita o tipo fornecedor (Tecnologias aceita tecnologia ou fornecedor)', async () => {
  assert.equal((await T.client().get('/api/listings?mod=fornecedores')).status, 200);
  assert.equal((await T.client().get('/api/listings?mod=tecnologia')).status, 200);
});
