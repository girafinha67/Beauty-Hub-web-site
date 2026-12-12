'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, CPF } = require('./helpers');
let T, adm, usr;
const signup = (c, o) => c.post('/api/auth/signup', { nome: 'Maria Silva', tel: '41999998888', senha: 'Senha@123', aceite: true, obj: 'encontrar', papel: 'Cliente', ...o });
before(async () => {
  T = await boot(); adm = T.client(); usr = T.client();
  await signup(adm, { nome: 'Admin Geral', doc: CPF[2], email: 'adm@x.com' }); await signup(usr, { nome: 'Ana Cliente', doc: CPF[1], email: 'a@x.com' });
  await T.db.run(`UPDATE accounts SET role='admin' WHERE email='adm@x.com'`);
});
after(() => T.server.close());

test('modo demonstração: só administradora, entra, volta e apaga', async () => {
  assert.equal((await usr.post('/api/admin/demo', { tipo: 'loja' })).status, 403, 'usuária comum não cria demo');
  assert.equal((await adm.post('/api/admin/demo', { tipo: 'xyz' })).status, 422);
  const r = await adm.post('/api/admin/demo', { tipo: 'loja' });
  assert.equal(r.status, 200); assert.equal(r.body.account.demo, true); assert.equal(r.body.reg.tipo, 'loja'); assert.equal(r.body.reg.active, true);
  assert.equal((await adm.get('/api/me')).body.account.demo, true, 'a sessão agora é a da conta demo');
  assert.equal((await adm.post('/api/admin/demo', { tipo: 'marca' })).status, 403, 'dentro da demo não cria outra nem acessa o painel');
  assert.equal((await adm.get('/api/admin/overview')).status, 403, 'conta demo não é administradora');
  const login = await T.client().post('/api/auth/login', { email: 'demo-loja-' + (await T.db.one(`SELECT id FROM accounts WHERE email='adm@x.com'`)).id + '@demo.hasbeauty.invalid', senha: 'Senha@123' });
  assert.equal(login.status, 401, 'sem senha de entrada');
  assert.equal((await usr.post('/api/demo/exit', {})).status, 403);
  const out = await adm.post('/api/demo/exit', {});
  assert.equal(out.status, 200); assert.equal(out.body.account.role, 'admin'); assert.equal(out.body.account.demo, false);
  assert.equal((await adm.get('/api/admin/overview')).status, 200, 'voltou a ser administradora');
  assert.equal((await adm.post('/api/admin/demo', { tipo: 'loja' })).status, 200, 'reabre a mesma conta');
  await adm.post('/api/demo/exit', {});
  assert.equal((await T.db.one(`SELECT COUNT(*) n FROM accounts WHERE email LIKE '%@demo.hasbeauty.invalid'`)).n, 1, 'uma conta por categoria');
  const c = await adm.post('/api/admin/demo/clear', {});
  assert.equal(c.status, 200); assert.equal(c.body.removed, 1);
  assert.equal((await T.db.one(`SELECT COUNT(*) n FROM accounts WHERE email LIKE '%@demo.hasbeauty.invalid'`)).n, 0);
});
