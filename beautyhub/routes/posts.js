'use strict';
const { R, HttpError } = require('../lib/http');
const D = require('../lib/domain');
const limit = require('../lib/security').limiter(30, 36e5, 'posts-create');

const MAX_BODY = 9 * 1024 * 1024; // texto + foto em base64 (a foto passa de no máximo 6 MB depois de decodificada)
const MAX_TEXT = 1000;

/* O texto ia na URL (?texto=): com acentos e emojis, 1000 caracteres passam de 16 KB e o servidor derrubava a conexão. Agora vai no corpo (JSON).
   O formato antigo (imagem crua no corpo + ?texto=) continua aceito. */
function readInput(ctx) {
  if (/application\/json/i.test(ctx.req.headers['content-type'] || '')) {
    let b; try { b = JSON.parse(Buffer.from(ctx.body).toString('utf8') || '{}'); } catch { throw new HttpError(400, 'JSON inválido.'); }
    if (!b || typeof b !== 'object') throw new HttpError(400, 'Corpo inválido.');
    let buf = null;
    if (typeof b.foto === 'string' && b.foto) buf = Buffer.from(b.foto.startsWith('data:') ? b.foto.slice(b.foto.indexOf(',') + 1) : b.foto, 'base64');
    return { texto: b.texto, buf, k: b.k, quitar: b.quitarFoto === true };
  }
  return { texto: ctx.query.texto, buf: Buffer.isBuffer(ctx.body) && ctx.body.length ? ctx.body : null, k: ctx.query.k, quitar: false };
}
const cleanText = t => String(t == null ? '' : t).replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

/* Duas requisições iguais (toque duplo, tentativa repetida pela rede lenta) viram UMA publicação: a chave "k" vem do aparelho. */
const recent = new Map();
setInterval(() => { const n = Date.now(); for (const [k, e] of recent) if (n - e.at > 6e5) recent.delete(k); }, 6e4).unref();

/* Publicação da profissional: texto e/ou foto (a foto é opcional). */
R.post('/api/me/posts', { auth: true, raw: true, max: MAX_BODY }, async ctx => {
  const me = ctx.account;
  if (!D.isProAcc(me)) throw new HttpError(403, 'Publicações são para perfis profissionais.');
  if (!await D.one('SELECT 1 FROM setups WHERE account_id=? AND done=1', me.id)) throw new HttpError(409, 'Conclua o seu perfil antes de publicar.');
  const inp = readInput(ctx), texto = cleanText(inp.texto);
  if (texto.length > MAX_TEXT) throw new HttpError(422, `O texto passa de ${MAX_TEXT} caracteres.`, { texto: `Use até ${MAX_TEXT} caracteres.` });
  if (!texto && !inp.buf) throw new HttpError(422, 'Escreva algo ou escolha uma foto.', { texto: 'Escreva algo ou escolha uma foto.' });
  const key = inp.k ? me.id + ':' + String(inp.k).slice(0, 64) : '';
  if (key && recent.has(key)) return recent.get(key).p; // mesma publicação já enviada
  const work = (async () => {
    if (!(await limit(String(me.id)))) throw new HttpError(429, 'Muitas publicações em pouco tempo. Tente mais tarde.');
    let photo = '';
    try {
      if (inp.buf) photo = await D.saveImage(inp.buf, 'post');
      const name = (await D.one('SELECT nome_prof FROM setups WHERE account_id=?', me.id) || {}).nome_prof || me.nome;
      const id = await D.tx(async () => {
        const r = await D.run('INSERT INTO posts(account_id,texto,photo,created_at) VALUES(?,?,?,?)', me.id, texto, photo, D.now());
        /* um INSERT só para todas as seguidoras (antes era um por seguidora, em fila, dentro da requisição) */
        await D.run(`INSERT INTO notifications(account_id,kind,text,link,read,created_at) SELECT account_id, 'publicacao', CAST(? AS TEXT), CAST(? AS TEXT), 0, CAST(? AS TEXT) FROM follows WHERE pro_id=?`,
          `${name} fez uma nova publicação.`, 'profissional/p' + me.id, D.now(), me.id);
        return Number(r.lastInsertRowid);
      });
      return { id, texto, photo };
    } catch (e) { if (photo) await D.removeImage(photo); throw e; } // não deixa a foto órfã se o banco falhar
  })();
  if (key) { recent.set(key, { at: Date.now(), p: work }); work.catch(() => recent.delete(key)); }
  return work;
});
/* Editar: troca o texto e, se vier foto nova, a foto; "quitarFoto" tira a foto. */
R.put('/api/me/posts/:id', { auth: true, raw: true, max: MAX_BODY }, async ctx => {
  const p = await D.one('SELECT * FROM posts WHERE id=? AND account_id=?', +ctx.params.id, ctx.account.id);
  if (!p) throw new HttpError(404, 'Publicação não encontrada.');
  const inp = readInput(ctx), texto = inp.texto === undefined ? p.texto : cleanText(inp.texto);
  if (texto.length > MAX_TEXT) throw new HttpError(422, `O texto passa de ${MAX_TEXT} caracteres.`, { texto: `Use até ${MAX_TEXT} caracteres.` });
  if (!texto && !inp.buf && (inp.quitar || !p.photo)) throw new HttpError(422, 'A publicação precisa de texto ou foto.', { texto: 'Escreva algo ou mantenha a foto.' });
  let photo = p.photo, novo = '';
  try {
    if (inp.buf) photo = novo = await D.saveImage(inp.buf, 'post');
    else if (inp.quitar) photo = '';
    await D.run('UPDATE posts SET texto=?, photo=? WHERE id=? AND account_id=?', texto, photo, p.id, ctx.account.id);
  } catch (e) { if (novo) await D.removeImage(novo); throw e; }
  if (photo !== p.photo) await D.removeImage(p.photo);
  return { id: p.id, texto, photo };
});
R.get('/api/me/posts', { auth: true }, async ctx =>
  ({ items: await D.all('SELECT id, texto, photo, created_at AS at FROM posts WHERE account_id=? ORDER BY id DESC LIMIT 100', ctx.account.id) }));
R.delete('/api/me/posts/:id', { auth: true }, async ctx => {
  const p = await D.one('SELECT * FROM posts WHERE id=? AND account_id=?', +ctx.params.id, ctx.account.id);
  if (!p) throw new HttpError(404, 'Publicação não encontrada.');
  await D.run('DELETE FROM posts WHERE id=?', p.id); await D.removeImage(p.photo);
  return { ok: true };
});
/* Moderação */
R.get('/api/admin/posts', { admin: true }, async () => ({
  items: await D.all(`SELECT p.id, p.texto, p.photo, p.created_at, a.nome autor FROM posts p JOIN accounts a ON a.id=p.account_id ORDER BY p.id DESC LIMIT 100`)
}));
R.post('/api/admin/posts/:id/delete', { admin: true }, async ctx => {
  const p = await D.one('SELECT * FROM posts WHERE id=?', +ctx.params.id);
  if (!p) throw new HttpError(404, 'Publicação não encontrada.');
  await D.run('DELETE FROM posts WHERE id=?', p.id); await D.removeImage(p.photo);
  return { ok: true };
});
