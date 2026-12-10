'use strict';
const { R, HttpError } = require('../lib/http');
const V = require('../lib/validate');
const D = require('../lib/domain');
const cfg = require('../lib/config');
const { regJson } = require('../lib/me');
const pay = require('../lib/payments');
const crypto = require('node:crypto');

/* Assinatura do webhook do Mercado Pago (x-signature). Só exigida se MP_WEBHOOK_SECRET estiver configurado. */
function signatureOk(ctx, id) {
  if (!cfg.mpWebhookSecret) return true;
  const sig = String(ctx.req.headers['x-signature'] || ''), rid = String(ctx.req.headers['x-request-id'] || '');
  const ts = (sig.match(/ts=(\d+)/) || [])[1], v1 = (sig.match(/v1=([a-f0-9]+)/i) || [])[1];
  if (!ts || !v1) return false;
  const want = crypto.createHmac('sha256', cfg.mpWebhookSecret).update(`id:${String(id).toLowerCase()};request-id:${rid};ts:${ts};`).digest('hex');
  const a = Buffer.from(want), b = Buffer.from(v1.toLowerCase());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const TIPOS = ['profissional', 'educacao', 'loja', 'fornecedor', 'palestrante', 'evento', 'marca', 'campeonato', 'tecnologia'];

function validate(b, plans) {
  const E = {}, nome = V.str(b.nome, 80), descricao = V.str(b.descricao, 500);
  if (nome.length < 2) E.nome = 'Informe o nome que será exibido.';
  if (!plans[b.plan]) E.plan = 'Escolha um plano.';
  if (!['mensal', 'anual'].includes(b.cycle)) E.cycle = 'Escolha o ciclo de cobrança.';
  return { E, nome, descricao };
}

R.post('/api/registration', { auth: true }, async ctx => {
  const me = ctx.account, b = ctx.body, plans = await D.plansMap();
  if (await D.one('SELECT 1 FROM registrations WHERE account_id=?', me.id)) throw new HttpError(409, 'Você já tem um cadastro de divulgação.');
  if (!TIPOS.includes(b.tipo)) throw new HttpError(422, 'Escolha o tipo de perfil.', { tipo: 'Escolha o tipo de perfil.' });
  const { E, nome, descricao } = validate(b, plans);
  if (Object.keys(E).length) throw new HttpError(422, 'Confira os campos.', E);
  const now = D.now();
  await D.tx(async () => {
    await D.run('INSERT INTO registrations(account_id,tipo,nome,descricao,plan,cycle,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)', me.id, b.tipo, nome, descricao, b.plan, b.cycle, now, now);
    if ((b.tipo === 'profissional' || b.tipo === 'palestrante') && !D.isProAcc(me)) await D.run(`UPDATE accounts SET obj='divulgar' WHERE id=?`, me.id);
    for (const a of await D.all(`SELECT id FROM accounts WHERE role='admin'`)) await D.notify(a.id, 'admin', `Novo cadastro aguardando análise: ${nome}.`, 'admin');
  });
  return { reg: await regJson(me.id, plans), isPro: D.isProAcc(await D.one('SELECT * FROM accounts WHERE id=?', me.id)) };
});

R.put('/api/registration', { auth: true }, async ctx => {
  const me = ctx.account, b = ctx.body, plans = await D.plansMap();
  const reg = await D.one('SELECT * FROM registrations WHERE account_id=?', me.id);
  if (!reg) throw new HttpError(404, 'Você ainda não tem cadastro de divulgação.');
  const { E, nome, descricao } = validate({ ...b, plan: b.plan || reg.plan, cycle: b.cycle || reg.cycle }, plans);
  if (Object.keys(E).length) throw new HttpError(422, 'Confira os campos.', E);
  const planChange = (b.plan && b.plan !== reg.plan) || (b.cycle && b.cycle !== reg.cycle);
  if (planChange && D.payOk(reg)) throw new HttpError(409, 'Seu plano já está pago. Fale com o suporte para trocar.');
  const status = reg.status === 'recusado' ? 'pendente' : reg.status;
  await D.run('UPDATE registrations SET nome=?, descricao=?, plan=?, cycle=?, status=?, updated_at=? WHERE id=?', nome, descricao, b.plan || reg.plan, b.cycle || reg.cycle, status, D.now(), reg.id);
  return { reg: await regJson(me.id, plans) };
});

R.post('/api/registration/delete', { auth: true }, async ctx => {
  await D.tx(async () => {
    await D.run(`DELETE FROM listings WHERE owner_id=? AND mod<>'network'`, ctx.account.id);
    await D.run('DELETE FROM registrations WHERE account_id=?', ctx.account.id);
  });
  return { ok: true };
});

R.post('/api/registration/pay', { auth: true }, async ctx => {
  if (!cfg.mpToken) throw new HttpError(503, 'O pagamento online ainda não está configurado. A equipe confirma o pagamento manualmente.');
  const reg = await D.one('SELECT * FROM registrations WHERE account_id=?', ctx.account.id);
  if (!reg) throw new HttpError(404, 'Você ainda não tem cadastro de divulgação.');
  const plan = (await D.plansMap())[reg.plan];
  try { return { url: await pay.createCheckout(reg, plan, ctx.account) }; }
  catch (e) { console.error('[pagamento]', e.message); throw new HttpError(502, 'Não foi possível abrir o pagamento agora. Tente de novo em instantes.'); }
});

R.post('/api/payments/confirm', { auth: true }, async ctx => {
  if (!cfg.mpToken) throw new HttpError(503, 'Pagamento online não configurado.');
  const reg = await D.one('SELECT * FROM registrations WHERE account_id=?', ctx.account.id);
  if (!reg) throw new HttpError(404, 'Cadastro não encontrado.');
  try { await pay.applyPayment(String(ctx.body.payment_id || ''), reg.id); } catch (e) { console.error('[pagamento]', e.message); }
  return { reg: await regJson(ctx.account.id) };
});

R.post('/api/webhooks/mercadopago', { webhook: true }, async ctx => {
  if (!cfg.mpToken) return { ok: true };
  const b = ctx.body || {}, q = ctx.query;
  const type = b.type || q.type || q.topic;
  const id = (b.data && b.data.id) || q['data.id'] || (q.topic === 'payment' ? q.id : '');
  if (type === 'payment' && id && !signatureOk(ctx, id)) throw new HttpError(401, 'Assinatura inválida.');
  if (type === 'payment' && id) { try { await pay.applyPayment(String(id)); } catch (e) { console.error('[webhook]', e.message); throw new HttpError(500, 'retry'); } }
  return { ok: true };
});
