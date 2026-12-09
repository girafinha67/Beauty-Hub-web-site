'use strict';
const { R, HttpError } = require('../lib/http');
const V = require('../lib/validate');
const D = require('../lib/domain');

/* Serviços da profissional, um a um. Antes só dava para mexer neles salvando o perfil inteiro (que apagava e recriava todos). */
const MAX_SVC = 40;
const DURS = [30, 45, 60, 90, 120, 150, 180, 210, 240];
const row = s => ({ id: s.id, n: s.nome, p: s.preco, d: s.duracao });

async function guard(ctx) {
  if (!D.isProAcc(ctx.account)) throw new HttpError(403, 'Serviços são para perfis profissionais.');
  if (!await D.one('SELECT 1 FROM setups WHERE account_id=? AND done=1', ctx.account.id)) throw new HttpError(409, 'Conclua o seu perfil antes de gerenciar os serviços.');
}
function check(b) {
  const E = {}, n = V.str(b && b.n, 60), p = parseFloat(String(b && b.p).replace(',', '.')), d = +(b && b.d);
  if (n.length < 2) E.n = 'Informe o nome do serviço.';
  if (!(p > 0 && p < 100000)) E.p = 'Informe um preço entre R$ 0,01 e R$ 99.999,99.';
  if (!DURS.includes(d)) E.d = 'Escolha uma duração da lista.';
  if (Object.keys(E).length) throw new HttpError(422, Object.values(E)[0], E);
  return { n, p: Math.round(p * 100) / 100, d };
}
async function limitInfo(accId) {
  const reg = await D.one('SELECT * FROM registrations WHERE account_id=?', accId);
  const proc = D.permsOf(reg, await D.plansMap()).proc; // 0 = sem limite; senão o plano só mostra os primeiros N serviços
  return { max: MAX_SVC, visible: proc > 0 ? proc : MAX_SVC };
}
const list = async accId => (await D.all('SELECT id, nome, preco, duracao FROM services WHERE account_id=? ORDER BY pos, id', accId)).map(row);

R.get('/api/me/services', { auth: true }, async ctx => { await guard(ctx); return { items: await list(ctx.account.id), ...(await limitInfo(ctx.account.id)) }; });

R.post('/api/me/services', { auth: true }, async ctx => {
  await guard(ctx);
  const v = check(ctx.body), acc = ctx.account.id;
  await D.tx(async () => {
    await D.lock(acc * 10 + 2);
    const cur = await D.all('SELECT nome FROM services WHERE account_id=?', acc);
    if (cur.length >= MAX_SVC) throw new HttpError(409, `Você já tem ${MAX_SVC} serviços.`);
    if (cur.some(c => D.norm(c.nome) === D.norm(v.n))) throw new HttpError(422, 'Você já tem um serviço com esse nome.', { n: 'Serviço repetido.' });
    const pos = ((await D.one('SELECT MAX(pos) m FROM services WHERE account_id=?', acc)) || {}).m;
    await D.run('INSERT INTO services(account_id,nome,preco,duracao,pos) VALUES(?,?,?,?,?)', acc, v.n, v.p, v.d, (pos == null ? -1 : pos) + 1);
  });
  return { items: await list(acc), ...(await limitInfo(acc)) };
});

R.put('/api/me/services/:id', { auth: true }, async ctx => {
  await guard(ctx);
  const v = check(ctx.body), acc = ctx.account.id, id = +ctx.params.id;
  await D.tx(async () => {
    await D.lock(acc * 10 + 2);
    if (!await D.one('SELECT 1 FROM services WHERE id=? AND account_id=?', id, acc)) throw new HttpError(404, 'Serviço não encontrado.');
    if ((await D.all('SELECT id, nome FROM services WHERE account_id=?', acc)).some(c => c.id !== id && D.norm(c.nome) === D.norm(v.n))) throw new HttpError(422, 'Você já tem um serviço com esse nome.', { n: 'Serviço repetido.' });
    await D.run('UPDATE services SET nome=?, preco=?, duracao=? WHERE id=? AND account_id=?', v.n, v.p, v.d, id, acc);
  });
  return { items: await list(acc), ...(await limitInfo(acc)) };
});

R.delete('/api/me/services/:id', { auth: true }, async ctx => {
  await guard(ctx);
  const acc = ctx.account.id;
  if (!await D.one('SELECT 1 FROM services WHERE id=? AND account_id=?', +ctx.params.id, acc)) throw new HttpError(404, 'Serviço não encontrado.');
  if ((await D.one('SELECT COUNT(*) n FROM services WHERE account_id=?', acc)).n <= 1) throw new HttpError(409, 'Mantenha ao menos um serviço no perfil.');
  await D.run('DELETE FROM services WHERE id=? AND account_id=?', +ctx.params.id, acc);
  return { items: await list(acc), ...(await limitInfo(acc)) };
});
