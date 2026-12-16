'use strict';
/* Punições: aplicar, consultar, revogar e barrar escritas de quem está suspensa. */
const D = require('../domain');
const cache = require('../cache');

/* Vigente = não revogada e (banimento ou suspensão ainda no prazo). Usado também dentro de SQL (ver ACTIVE_SQL). */
const ACTIVE_SQL = `revoked_at='' AND (kind='banimento' OR (kind='suspensao' AND ends_at>?))`;
async function activeRestriction(accountId) {
  return (await D.one(`SELECT id, kind, ends_at, rule_title FROM mod_sanctions WHERE account_id=? AND ${ACTIVE_SQL} ORDER BY CASE kind WHEN 'banimento' THEN 0 ELSE 1 END, ends_at DESC LIMIT 1`, accountId, D.now())) || null;
}
/* Rotas que publicam ou interagem. Ler, excluir o que é seu, cancelar agendamento, denunciar e contestar continuam liberados. */
const RESTRICTED = new Set([
  'PUT /api/me/setup', 'PUT /api/me/contacts', 'PUT /api/me/account', 'POST /api/me/photo', 'POST /api/me/banner', 'POST /api/me/gallery', 'PUT /api/me/gallery/:id',
  'POST /api/me/posts', 'PUT /api/me/posts/:id', 'POST /api/me/services', 'PUT /api/me/services/:id',
  'POST /api/listings', 'PUT /api/listings/:id', 'POST /api/listings/:id/interest',
  'POST /api/groups', 'POST /api/groups/:id/join', 'POST /api/threads', 'POST /api/threads/:id/replies',
  'POST /api/conversations', 'POST /api/conversations/:id/messages',
  'POST /api/appointments', 'POST /api/appointments/:id/reschedule', 'POST /api/appointments/:id/review', 'POST /api/reviews/:id/reply',
  'POST /api/registration', 'PUT /api/registration', 'POST /api/waitlist'
]);
async function blockMessage(accountId, method, pattern) {
  if (!RESTRICTED.has(method + ' ' + pattern)) return '';
  const s = await activeRestriction(accountId);
  if (!s) return '';
  return (s.kind === 'banimento' ? 'Sua conta está banida por descumprir as regras.' : `Sua conta está suspensa até ${s.ends_at.slice(0, 10).split('-').reverse().join('/')}.`)
    + ' Veja os detalhes e conteste em Meu perfil, Configurações, Moderação.';
}
const strikes = async (accountId, windowDays) => Number((await D.one(`SELECT COUNT(*) n FROM mod_sanctions WHERE account_id=? AND revoked_at='' AND created_at>?`,
  accountId, new Date(Date.now() - windowDays * 864e5).toISOString())).n);

/* Uma punição por caso e por pessoa. Chamar dentro de transação. */
async function apply({ accountId, caseId, kind, days, ruleTitle, reason, source, by }) {
  if (await D.one(`SELECT 1 FROM mod_sanctions WHERE case_id=? AND account_id=? AND revoked_at=''`, caseId, accountId)) return null;
  const acc = await D.one('SELECT role FROM accounts WHERE id=?', accountId);
  if (!acc || acc.role === 'admin') return null;
  const ends = kind === 'suspensao' ? new Date(Date.now() + days * 864e5).toISOString() : '';
  const r = await D.run(`INSERT INTO mod_sanctions(account_id,case_id,kind,days,rule_title,reason,ends_at,source,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)`,
    accountId, caseId, kind, kind === 'suspensao' ? days : 0, ruleTitle || '', reason || '', ends, source, by || null, D.now());
  const what = kind === 'advertencia' ? 'Você recebeu uma advertência' : kind === 'suspensao' ? `Sua conta foi suspensa por ${days} ${days === 1 ? 'dia' : 'dias'}` : 'Sua conta foi banida';
  await D.notify(accountId, 'moderacao', `${what}${ruleTitle ? ': ' + ruleTitle : ''}. Você pode contestar em Meu perfil, Configurações, Moderação.`, 'meu-perfil');
  return Number(r.lastInsertRowid);
}
async function revoke(id, by) {
  const s = await D.one('SELECT * FROM mod_sanctions WHERE id=?', id);
  if (!s || s.revoked_at) return null;
  await D.run('UPDATE mod_sanctions SET revoked_at=?, revoked_by=? WHERE id=?', D.now(), by, id);
  await D.notify(s.account_id, 'moderacao', 'Uma punição da sua conta foi retirada após revisão.', 'meu-perfil');
  return s;
}
const refresh = () => cache.bump(); // perfis e anúncios suspensos somem das listas na hora
module.exports = { ACTIVE_SQL, RESTRICTED, activeRestriction, blockMessage, strikes, apply, revoke, refresh };
