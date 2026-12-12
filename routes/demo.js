'use strict';
/* Modo demonstração (só administradoras): abre uma conta de teste de cada categoria para ver o app como aquele perfil.
   - Não existe senha nem login "coringa": só quem já está logada como administradora cria e entra nas contas demo.
   - A conta demo tem senha aleatória que ninguém conhece; o acesso é por sessão trocada pelo servidor, e a sessão da administradora fica guardada para voltar.
   - Contas demo não aparecem para o público (listas e busca) e podem ser apagadas todas de uma vez. */
const crypto = require('node:crypto');
const { R, HttpError, sessionCookie } = require('../lib/http');
const S = require('../lib/security');
const D = require('../lib/domain');
const { meJson } = require('../lib/me');

const DEMO_DOMAIN = 'demo.hasbeauty.invalid', BACK = 'bh_demo_back', BACK_SEC = 8 * 3600;
const LABEL = { profissional: 'Profissional', loja: 'Loja', fornecedor: 'Fornecedor', evento: 'Evento', educacao: 'Cursos e mentorias', palestrante: 'Palestrante', marca: 'Marca', tecnologia: 'Tecnologia', campeonato: 'Campeonato' };
const isDemo = email => String(email || '').toLowerCase().endsWith('@' + DEMO_DOMAIN);
const backCookie = (v, sec) => `${BACK}=${v}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${sec}${require('../lib/config').cookieSecure ? '; Secure' : ''}`;
const readBack = ctx => { const m = String(ctx.req.headers.cookie || '').match(new RegExp('(?:^|;\\s*)' + BACK + '=([^;]+)')); return m ? decodeURIComponent(m[1]) : ''; };
const A = { admin: true };

R.get('/api/admin/demo', A, async ctx => ({
  items: await D.all(`SELECT a.id, r.tipo FROM accounts a JOIN registrations r ON r.account_id=a.id WHERE a.email LIKE ?`, `demo-%-${ctx.account.id}@${DEMO_DOMAIN}`),
  tipos: Object.entries(LABEL).map(([id, name]) => ({ id, name }))
}));

R.post('/api/admin/demo', A, async ctx => {
  const admin = ctx.account, tipo = String(ctx.body.tipo || '');
  if (isDemo(admin.email)) throw new HttpError(403, 'Volte para a conta de administradora primeiro.');
  if (!LABEL[tipo]) throw new HttpError(422, 'Escolha uma categoria.');
  const email = `demo-${tipo}-${admin.id}@${DEMO_DOMAIN}`;
  let acc = await D.one('SELECT * FROM accounts WHERE email=?', email);
  if (!acc) {
    const plans = await D.plansMap(), top = Object.keys(plans).pop(), now = D.now(), pro = tipo === 'profissional' || tipo === 'palestrante';
    await D.tx(async () => {
      const r = await D.run(`INSERT INTO accounts(nome,tel,doc,email,obj,papel,role,pw,verified,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)`,
        `Demo ${LABEL[tipo]}`, '', '00000000000', email, 'divulgar', pro ? 'Profissional de beleza' : 'Cliente', 'user', await S.hashPassword(crypto.randomBytes(32).toString('hex')), 0, now);
      await D.run(`INSERT INTO registrations(account_id,tipo,nome,descricao,plan,cycle,status,pay_status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)`,
        Number(r.lastInsertRowid), tipo, `Demo ${LABEL[tipo]}`, 'Conta de demonstração.', top, 'mensal', 'aprovado', 'isento', now, now);
    });
    acc = await D.one('SELECT * FROM accounts WHERE email=?', email);
  }
  if (ctx.sid) ctx.setCookie(backCookie(ctx.sid, BACK_SEC));
  ctx.account = null; // evita que a renovação automática da sessão antiga sobrescreva o cookie novo
  ctx.setCookie(sessionCookie(await S.createSession(acc.id), 8 * 3600));
  return await meJson(acc);
});

R.post('/api/demo/exit', { auth: true }, async ctx => {
  if (!isDemo(ctx.account.email)) throw new HttpError(403, 'Você não está no modo demonstração.');
  const adminAcc = await S.sessionAccount(readBack(ctx));
  if (!adminAcc || adminAcc.role !== 'admin') throw new HttpError(401, 'A sessão da administradora expirou. Entre de novo.');
  await S.destroySession(ctx.sid);
  ctx.account = null;
  ctx.setCookie(sessionCookie(readBack(ctx), S.SESSION_SEC));
  ctx.setCookie(backCookie('', 0));
  return await meJson(adminAcc);
});

R.post('/api/admin/demo/clear', A, async ctx => {
  if (isDemo(ctx.account.email)) throw new HttpError(403, 'Volte para a conta de administradora primeiro.');
  const rows = await D.all(`SELECT id FROM accounts WHERE email LIKE ?`, `demo-%-${ctx.account.id}@${DEMO_DOMAIN}`), files = [];
  for (const { id } of rows) {
    const s = await D.one('SELECT photo, banner FROM setups WHERE account_id=?', id);
    if (s) files.push(s.photo, s.banner);
    for (const p of await D.all('SELECT file FROM photos WHERE account_id=?', id)) files.push(p.file);
    for (const p of await D.all('SELECT photo FROM posts WHERE account_id=?', id)) files.push(p.photo);
    await D.run('DELETE FROM accounts WHERE id=?', id);
  }
  await Promise.all(files.map(f => D.removeImage(f)));
  return { ok: true, removed: rows.length };
});
module.exports = { isDemo, DEMO_DOMAIN };
