'use strict';
const { R, HttpError } = require('../lib/http');
const V = require('../lib/validate');
const D = require('../lib/domain');

const display = async id => await D.one(`SELECT a.id, a.obj, a.papel, COALESCE(NULLIF(s.nome_prof,''), a.nome) AS name, COALESCE(s.photo,'') AS photo
  FROM accounts a LEFT JOIN setups s ON s.account_id=a.id WHERE a.id=?`, id);
async function convFor(id, me) {
  const c = await D.one('SELECT * FROM conversations WHERE id=?', +id);
  if (!c || (c.a_id !== me && c.b_id !== me)) throw new HttpError(404, 'Conversa não encontrada.');
  return c;
}

R.get('/api/conversations', { auth: true }, async ctx => {
  const me = ctx.account.id;
  const rows = await D.all('SELECT * FROM conversations WHERE a_id=? OR b_id=? ORDER BY last_at DESC LIMIT 100', me, me);
  return {
    items: (await Promise.all(rows.map(async c => {
      const other = await display(c.a_id === me ? c.b_id : c.a_id);
      const last = await D.one('SELECT sender_id, body, created_at FROM messages WHERE conv_id=? AND mod_hidden=0 ORDER BY id DESC LIMIT 1', c.id);
      const unread = (await D.one('SELECT COUNT(*) n FROM messages WHERE conv_id=? AND sender_id<>? AND read_at IS NULL AND mod_hidden=0', c.id, me)).n;
      return { id: c.id, with: { id: other.id, name: other.name, photo: other.photo }, last: last ? { body: last.body, at: last.created_at, mine: last.sender_id === me } : null, unread };
    }))).filter(c => c.last)
  };
});

R.post('/api/conversations', { auth: true }, async ctx => {
  const me = ctx.account.id, to = +ctx.body.to;
  if (!to || to === me || !await D.one('SELECT 1 FROM accounts WHERE id=?', to)) throw new HttpError(400, 'Destinatário inválido.');
  const [a, b] = me < to ? [me, to] : [to, me];
  await D.run('INSERT INTO conversations(a_id,b_id,last_at) VALUES(?,?,?) ON CONFLICT(a_id,b_id) DO NOTHING', a, b, D.now());
  const c = await D.one('SELECT id FROM conversations WHERE a_id=? AND b_id=?', a, b);
  const other = await display(to);
  return { id: c.id, with: { id: other.id, name: other.name, photo: other.photo } };
});

R.get('/api/conversations/:id/messages', { auth: true }, async ctx => {
  const me = ctx.account.id, c = await convFor(ctx.params.id, me), after = +ctx.query.after || 0;
  await D.run('UPDATE messages SET read_at=? WHERE conv_id=? AND sender_id<>? AND read_at IS NULL', D.now(), c.id, me);
  const items = (await D.all('SELECT id, sender_id, body, created_at FROM messages WHERE conv_id=? AND id>? AND mod_hidden=0 ORDER BY id LIMIT 200', c.id, after))
    .map(m => ({ id: m.id, mine: m.sender_id === me, body: m.body, at: m.created_at }));
  const other = await display(c.a_id === me ? c.b_id : c.a_id);
  return { items, with: { id: other.id, name: other.name, photo: other.photo } };
});

const sendLimit = require('../lib/security').limiter(30, 6e4, 'chat-send');
R.post('/api/conversations/:id/messages', { auth: true }, async ctx => {
  const me = ctx.account, c = await convFor(ctx.params.id, me.id), body = V.str(ctx.body.body, 2000);
  if (!body) throw new HttpError(400, 'Escreva uma mensagem.');
  if (!(await sendLimit(String(me.id)))) throw new HttpError(429, 'Você está enviando mensagens rápido demais.');
  const now = D.now();
  const id = await D.tx(async () => {
    const r = await D.run('INSERT INTO messages(conv_id,sender_id,body,created_at) VALUES(?,?,?,?)', c.id, me.id, body, now);
    await D.run('UPDATE conversations SET last_at=? WHERE id=?', now, c.id);
    return Number(r.lastInsertRowid);
  });
  return { id, at: now };
});
