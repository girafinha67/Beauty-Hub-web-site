'use strict';
/* Moderação: o que cada usuária vê de si (punições, denúncias, contestações) e o painel da administradora. */
const { R, HttpError } = require('../lib/http');
const V = require('../lib/validate');
const D = require('../lib/domain');
const S = require('../lib/security');
const M = require('../lib/moderation');
const AI = require('../lib/moderation/ai');
const Rules = require('../lib/moderation/rules');
const San = require('../lib/moderation/sanctions');
const Ev = require('../lib/moderation/evidence');

const A = { admin: true };
const daysAgo = iso => (Date.now() - Date.parse(iso)) / 864e5;
const appealLimit = S.limiter(5, 36e5, 'appeal-create');

/* Pode contestar: quem foi punida, quem teve conteúdo ocultado e quem teve a denúncia rejeitada. */
async function standing(caseRow, accountId, policy) {
  const sanction = await D.one(`SELECT * FROM mod_sanctions WHERE case_id=? AND account_id=? AND revoked_at=''`, caseRow.id, accountId);
  const hidden = caseRow.target_id === accountId && caseRow.status === 'decidido' && caseRow.decision === 'APPROVED';
  const rejected = caseRow.status === 'decidido' && caseRow.decision === 'REJECTED' && !!await D.one(
    `SELECT 1 FROM mod_case_reports x JOIN reports r ON r.id=x.report_id WHERE x.case_id=? AND r.reporter_id=?`, caseRow.id, accountId);
  if (!sanction && !hidden && !rejected) return null;
  const since = sanction ? sanction.created_at : caseRow.decided_at;
  return { sanction, role: sanction || hidden ? 'denunciada' : 'denunciante', open: !!since && daysAgo(since) <= policy.appealDays };
}

/* ---------- área da usuária (só dados dela; nunca quem denunciou) ---------- */
R.get('/api/me/moderation', { auth: true }, async ctx => {
  const me = ctx.account.id, policy = await Rules.get(), now = D.now();
  const sanctions = await D.all('SELECT id, case_id, kind, days, rule_title, ends_at, created_at, revoked_at FROM mod_sanctions WHERE account_id=? ORDER BY id DESC LIMIT 100', me);
  const appeals = await D.all('SELECT case_id, texto, status, resposta, created_at, decided_at FROM mod_appeals WHERE account_id=? ORDER BY id DESC LIMIT 100', me);
  const reports = await D.all(`SELECT r.id, r.tipo, r.motivo, r.status, r.created_at, x.case_id, c.status AS cstatus, c.decision
    FROM reports r LEFT JOIN mod_case_reports x ON x.report_id=r.id LEFT JOIN mod_cases c ON c.id=x.case_id WHERE r.reporter_id=? ORDER BY r.id DESC LIMIT 50`, me);
  /* Conteúdo ocultado sem punição (ex.: decisão que só removeu) também precisa aparecer para quem pode contestar. */
  const affected = await D.all(`SELECT DISTINCT c.id, c.tipo, c.status, c.decision, c.decided_at, c.target_id FROM mod_cases c
    WHERE (c.target_id=? AND c.status='decidido' AND c.decision='APPROVED') OR c.id IN (SELECT case_id FROM mod_sanctions WHERE account_id=?) ORDER BY c.id DESC LIMIT 50`, me, me);
  const cases = [];
  for (const c of affected) {
    const st = await standing(c, me, policy);
    const ev = c.target_id === me ? JSON.parse((await D.one('SELECT evidence FROM mod_cases WHERE id=?', c.id)).evidence) : null;
    cases.push({ id: c.id, tipo: c.tipo, trecho: ev ? String(ev.content).slice(0, 200) : '', canAppeal: !!st && st.open && !appeals.some(a => a.case_id === c.id) });
  }
  const mine = [];
  for (const r of reports) {
    const decided = r.cstatus === 'decidido';
    mine.push({ id: r.id, tipo: r.tipo, motivo: r.motivo, status: r.status, at: r.created_at, caseId: r.case_id,
      resultado: r.status === 'aberta' ? 'em análise' : r.status === 'resolvida' ? 'medidas tomadas' : 'sem violação',
      canAppeal: decided && r.decision === 'REJECTED' && daysAgo((await D.one('SELECT decided_at FROM mod_cases WHERE id=?', r.case_id)).decided_at) <= policy.appealDays && !appeals.some(a => a.case_id === r.case_id) });
  }
  const restriction = await San.activeRestriction(me);
  return { restriction: restriction ? { kind: restriction.kind, endsAt: restriction.ends_at, rule: restriction.rule_title } : null,
    sanctions: sanctions.map(s => ({ ...s, active: !s.revoked_at && (s.kind === 'banimento' || (s.kind === 'suspensao' && s.ends_at > now)) })), cases, reports: mine, appeals, appealDays: policy.appealDays };
});

R.post('/api/me/appeals', { auth: true }, async ctx => {
  const me = ctx.account.id, texto = V.str(ctx.body.texto, 1000), id = Number(ctx.body.case_id) || 0;
  if (texto.length < 10) throw new HttpError(422, 'Explique o motivo da contestação (mínimo 10 caracteres).', { texto: 'Escreva pelo menos 10 caracteres.' });
  if (!(await appealLimit(String(me)))) throw new HttpError(429, 'Muitas contestações seguidas. Tente mais tarde.');
  const c = await D.one('SELECT * FROM mod_cases WHERE id=?', id);
  const st = c && await standing(c, me, await Rules.get());
  if (!st) throw new HttpError(404, 'Caso não encontrado.'); // mesma resposta para caso alheio: não revela que existe
  if (!st.open) throw new HttpError(409, 'O prazo para contestar este caso terminou.');
  const r = await D.run(`INSERT INTO mod_appeals(case_id,account_id,texto,created_at) VALUES(?,?,?,?) ON CONFLICT(case_id,account_id) DO NOTHING`, id, me, texto, D.now());
  if (!r.changes) throw new HttpError(409, 'Você já contestou este caso.');
  await M.event(id, 'usuario', 'contestacao', { papel: st.role }, me);
  await M.notifyAdmins(`Contestação recebida no caso de moderação #${id}.`);
  return { ok: true };
});

/* ---------- painel ---------- */
const nameOf = async id => (await D.one('SELECT nome FROM accounts WHERE id=?', id) || { nome: 'Conta removida' }).nome;
const summary = async c => ({
  id: c.id, tipo: c.tipo, ref: c.ref, motivo: c.motivo, status: c.status, decision: c.decision, decidedKind: c.decided_kind, reason: c.review_reason,
  ai: c.ai_decision ? { decision: c.ai_decision, confidence: c.ai_confidence, rule: c.ai_rule, rationale: c.ai_rationale } : null,
  at: c.created_at, target: { id: c.target_id, nome: await nameOf(c.target_id) }, trecho: String(JSON.parse(c.evidence).content).slice(0, 200),
  reporters: Number((await D.one('SELECT COUNT(*) n FROM mod_case_reports WHERE case_id=?', c.id)).n)
});
const caseOf = async v => { const c = await D.one('SELECT * FROM mod_cases WHERE id=?', Number(v) || 0); if (!c) throw new HttpError(404, 'Caso não encontrado.'); return c; };
const FILTERS = { revisao: `status='revisao'`, fila: `status IN ('na_fila','processando')`, decididos: `status='decidido'`, todos: '1=1' };

R.get('/api/admin/mod/cases', A, async ctx => {
  const where = FILTERS[ctx.query.status] || FILTERS.revisao;
  const rows = await D.all(`SELECT * FROM mod_cases WHERE ${where} ORDER BY priority DESC, id DESC LIMIT 100`);
  const items = []; for (const c of rows) items.push(await summary(c));
  const counts = {}; for (const k of ['revisao', 'fila', 'decididos']) counts[k] = Number((await D.one(`SELECT COUNT(*) n FROM mod_cases WHERE ${FILTERS[k]}`)).n);
  counts.contestacoes = Number((await D.one(`SELECT COUNT(*) n FROM mod_appeals WHERE status='aberta'`)).n);
  return { items, counts, usage: await AI.usage() };
});

R.get('/api/admin/mod/cases/:id', A, async ctx => {
  const c = await caseOf(ctx.params.id), policy = await Rules.get();
  const reports = await D.all(`SELECT r.id, r.reporter_id, r.motivo, r.detalhe, r.status, r.created_at, a.nome FROM mod_case_reports x
    JOIN reports r ON r.id=x.report_id JOIN accounts a ON a.id=r.reporter_id WHERE x.case_id=? ORDER BY r.id`, c.id);
  for (const r of reports) { // histórico da denunciante: informação para a pessoa que revisa, nunca punição automática
    const h = await D.one(`SELECT COUNT(*) total, SUM(CASE WHEN status='descartada' THEN 1 ELSE 0 END) descartadas FROM reports WHERE reporter_id=?`, r.reporter_id);
    r.historico = { total: Number(h.total), descartadas: Number(h.descartadas || 0) };
  }
  const events = (await D.all('SELECT actor, actor_id, action, data, created_at FROM mod_events WHERE case_id=? ORDER BY id', c.id)).map(e => ({ ...e, data: D.json(e.data, {}) }));
  const sanctions = await D.all('SELECT id, case_id, account_id, kind, days, rule_title, source, ends_at, created_at, revoked_at FROM mod_sanctions WHERE account_id=? ORDER BY id DESC', c.target_id);
  const appeals = await D.all('SELECT * FROM mod_appeals WHERE case_id=? ORDER BY id', c.id);
  for (const a of appeals) a.nome = await nameOf(a.account_id);
  const current = await Ev.capture(c.tipo, c.ref);
  const rule = policy.rules.find(r => r.id === c.ai_rule);
  return {
    ...(await summary(c)), evidence: JSON.parse(c.evidence), intact: await Ev.intact(c),
    current: !current ? 'apagado' : Ev.contentHash(c.tipo, c.ref, current) === c.content_hash ? 'igual' : 'alterado',
    reports, events, sanctions, appeals, rules: policy.rules,
    suggested: rule ? Rules.penaltyFor(policy, rule.severity, await San.strikes(c.target_id, policy.windowDays)) : null
  };
});

/* Decisão humana (também usada para rever uma decisão anterior). */
R.post('/api/admin/mod/cases/:id/decide', A, async ctx => {
  const c = await caseOf(ctx.params.id), b = ctx.body, me = ctx.account.id, decision = b.decision;
  if (!['APPROVED', 'REJECTED', 'REPORTER_ABUSE'].includes(decision)) throw new HttpError(422, 'Escolha a decisão.');
  const reporters = (await D.all(`SELECT DISTINCT r.reporter_id id FROM mod_case_reports x JOIN reports r ON r.id=x.report_id WHERE x.case_id=?`, c.id)).map(r => r.id);
  if (c.target_id === me || reporters.includes(me)) throw new HttpError(409, 'Você é parte deste caso. Outra administradora precisa decidir.');
  const policy = await Rules.get();
  const kind = b.penalty === undefined ? 'auto' : b.penalty;
  if (!['auto', 'nenhuma', 'advertencia', 'suspensao', 'banimento'].includes(kind)) throw new HttpError(422, 'Punição inválida.');
  if (kind === 'suspensao' && !(Number.isInteger(b.days) && b.days >= 1 && b.days <= 365)) throw new HttpError(422, 'Informe de 1 a 365 dias.', { days: 'De 1 a 365.' });
  const rule = policy.rules.find(r => r.id === (b.rule_id || c.ai_rule));
  let punished = 0;
  if (decision !== 'REJECTED' && kind !== 'nenhuma') {
    if (decision === 'APPROVED') { if (!rule) throw new HttpError(422, 'Escolha a regra que foi violada.', { rule_id: 'Escolha a regra.' }); punished = c.target_id; }
    else {
      punished = Number(b.reporter_id) || (reporters.length === 1 ? reporters[0] : 0);
      if (!reporters.includes(punished)) throw new HttpError(422, 'Indique qual denunciante agiu de má-fé.', { reporter_id: 'Escolha a denunciante.' });
    }
  }
  const note = V.str(b.note, 500);
  await D.tx(async () => {
    await D.lock(c.target_id * 10 + 7);
    /* O caso deixa de valer como estava: desfaz punições e ocultação anteriores antes de aplicar a nova decisão. */
    for (const s of await D.all(`SELECT id FROM mod_sanctions WHERE case_id=? AND revoked_at=''`, c.id)) await San.revoke(s.id, me);
    await M.unhide(c);
    await D.run(`UPDATE mod_cases SET status='decidido', decision=?, decided_kind='admin', decided_by=?, review_reason='', locked_at=0, decided_at=?, updated_at=? WHERE id=?`, decision, me, D.now(), D.now(), c.id);
    if (decision === 'APPROVED' && b.hide !== false) await M.hide(c);
    if (punished) {
      const sev = decision === 'APPROVED' ? rule.severity : 'media';
      const p = kind === 'auto' ? Rules.penaltyFor(policy, sev, await San.strikes(punished, policy.windowDays)) : { kind, days: kind === 'suspensao' ? b.days : 0 };
      const title = decision === 'APPROVED' ? rule.title : 'Denúncia de má-fé';
      await San.apply({ accountId: punished, caseId: c.id, kind: p.kind, days: p.days, ruleTitle: title, reason: note, source: 'admin', by: me });
      await M.event(c.id, 'admin', 'punicao', { ...p, conta: punished, regra: title }, me);
    }
    await M.closeReports(c.id, decision, me);
    await M.event(c.id, 'admin', 'decidido', { decision, nota: note }, me);
  });
  await San.refresh();
  return { ok: true };
});

R.post('/api/admin/mod/cases/:id/reanalyze', A, async ctx => {
  const c = await caseOf(ctx.params.id);
  if (c.status !== 'revisao') throw new HttpError(409, 'Só casos em revisão podem voltar para a fila.');
  await D.run(`UPDATE mod_cases SET status='na_fila', decision='', review_reason='', attempts=0, next_at=0, updated_at=? WHERE id=?`, D.now(), c.id);
  await M.event(c.id, 'admin', 'reanalise_pedida', {}, ctx.account.id);
  M.kick();
  return { ok: true };
});
R.post('/api/admin/mod/process', A, async () => ({ processed: await M.processQueue(5), usage: await AI.usage() }));

R.get('/api/admin/mod/appeals', A, async () => {
  const rows = await D.all(`SELECT p.*, a.nome FROM mod_appeals p JOIN accounts a ON a.id=p.account_id ORDER BY CASE p.status WHEN 'aberta' THEN 0 ELSE 1 END, p.id DESC LIMIT 100`);
  return { items: rows };
});
R.post('/api/admin/mod/appeals/:id', A, async ctx => {
  const p = await D.one('SELECT * FROM mod_appeals WHERE id=?', Number(ctx.params.id) || 0), me = ctx.account.id;
  if (!p) throw new HttpError(404, 'Contestação não encontrada.');
  if (p.status !== 'aberta') throw new HttpError(409, 'Esta contestação já foi respondida.');
  if (typeof ctx.body.aceitar !== 'boolean') throw new HttpError(422, 'Informe se aceita ou nega.');
  if (p.account_id === me) throw new HttpError(409, 'Você não pode julgar a sua própria contestação.');
  const resposta = V.str(ctx.body.resposta, 500), c = await caseOf(p.case_id);
  if (!resposta) throw new HttpError(422, 'Escreva a resposta para a usuária.', { resposta: 'Escreva a resposta.' });
  await D.tx(async () => {
    const u = await D.run(`UPDATE mod_appeals SET status=?, resposta=?, decided_by=?, decided_at=? WHERE id=? AND status='aberta'`, ctx.body.aceitar ? 'aceita' : 'negada', resposta, me, D.now(), p.id);
    if (!u.changes) return;
    if (ctx.body.aceitar) {
      const isTarget = p.account_id === c.target_id;
      for (const s of await D.all(`SELECT id FROM mod_sanctions WHERE case_id=? AND account_id=? AND revoked_at=''`, c.id, p.account_id)) await San.revoke(s.id, me);
      if (isTarget && c.decision === 'APPROVED') { // o conteúdo volta e o caso passa a rejeitado
        await M.unhide(c);
        await D.run(`UPDATE mod_cases SET decision='REJECTED', decided_kind='admin', decided_by=?, decided_at=?, updated_at=? WHERE id=?`, me, D.now(), D.now(), c.id);
        await D.run(`UPDATE reports SET status='descartada', handled_by=?, handled_at=? WHERE id IN (SELECT report_id FROM mod_case_reports WHERE case_id=?)`, me, D.now(), c.id);
      } else if (!isTarget && c.decision === 'REJECTED') { // denunciante tinha razão em contestar: o caso reabre
        await D.run(`UPDATE mod_cases SET status='revisao', decision='NEEDS_REVIEW', review_reason='reaberto por contestação da denunciante', updated_at=? WHERE id=?`, D.now(), c.id);
        await D.run(`UPDATE reports SET status='aberta', handled_by=NULL, handled_at=NULL WHERE id IN (SELECT report_id FROM mod_case_reports WHERE case_id=?)`, c.id);
      }
    }
    await M.event(c.id, 'admin', ctx.body.aceitar ? 'contestacao_aceita' : 'contestacao_negada', { resposta }, me);
    await D.notify(p.account_id, 'moderacao', `Sua contestação foi ${ctx.body.aceitar ? 'aceita' : 'negada'}. Veja a resposta em Meu perfil, Configurações, Moderação.`, 'meu-perfil');
  });
  await San.refresh();
  return { ok: true };
});
R.post('/api/admin/mod/sanctions/:id/revoke', A, async ctx => {
  const s = await San.revoke(Number(ctx.params.id) || 0, ctx.account.id);
  if (!s) throw new HttpError(404, 'Punição não encontrada ou já retirada.');
  if (s.case_id) await M.event(s.case_id, 'admin', 'punicao_retirada', { sancao: s.id }, ctx.account.id);
  await San.refresh();
  return { ok: true };
});

R.get('/api/admin/mod/settings', A, async () => ({ policy: await Rules.get(), usage: await AI.usage() }));
R.put('/api/admin/mod/settings', A, async ctx => {
  const r = Rules.check(ctx.body, await Rules.get());
  if (r.error) throw new HttpError(422, r.error);
  await Rules.save(r.policy);
  return { ok: true, policy: r.policy };
});
