'use strict';
const { R, HttpError } = require('../lib/http');
const V = require('../lib/validate');
const D = require('../lib/domain');
const { visibleListings, NOT_SUSPENDED } = require('./pros');

const UFS = ['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'];
const ATEND = ['Atacado e varejo', 'Atacado', 'Varejo'], ENVIO = ['Envio nacional', 'Envio regional', 'Retirada no local'];
const MODS = {
  educacao: { tipo: 'educacao', cats: ['Cursos', 'Especializações', 'Mentorias', 'Workshops'], date: 'opt', course: true },
  eventos: { tipo: 'evento', cats: ['Congresso', 'Feira', 'Workshop', 'Encontro', 'Palestra'], date: 'req', end: true },
  campeonatos: { tipo: 'campeonato', cats: ['Competição', 'Seletiva'], date: 'req', champ: true },
  lojas: { tipo: 'loja', cats: ['Loja online', 'Loja física'], shop: true },
  marcas: { tipo: 'marca', cats: ['Marca oficial', 'Distribuidor'], shop: true, prods: true },
  fornecedores: { tipo: 'fornecedor', cats: ['Distribuidor', 'Atacado', 'Importador', 'Indústria'], shop: true },
  tecnologia: { tipo: 'tecnologia', alt: ['fornecedor'], cats: ['Luzes e iluminação', 'Equipamentos', 'Mobiliário', 'Software'], price: true },
  network: { tipo: null, cats: ['Meetup'], date: 'req' }
};
const list = (v, n, max) => (Array.isArray(v) ? v : String(v || '').split(',')).map(x => V.str(x, max)).filter(Boolean).slice(0, n);

/* Validação dos campos de um anúncio (usada ao criar e ao editar). `cur` é o anúncio atual na edição: uma data que já era a dele não é recusada por estar no passado. */
function parseListing(b, M, cur) {
  const E = {}, today = D.nowLocal().date;
  const title = V.str(b.title, 120), desc = V.str(b.desc, 600), cat = V.str(b.cat, 40), cidade = V.str(b.cidade, 80);
  if (title.length < 3) E.title = 'Informe o título.';
  if (desc.length < 10) E.desc = 'Descreva em pelo menos 10 caracteres.';
  if (!M.cats.includes(cat)) E.cat = 'Escolha a categoria.';
  if (!cidade) E.cidade = 'Informe a cidade.';
  if (!UFS.includes(b.uf)) E.uf = 'Escolha a UF.';
  let date = '', end = '';
  if (M.date) {
    date = V.str(b.date, 10);
    if (date ? !V.isDate(date) : M.date === 'req') E.date = 'Informe a data.';
    else if (date && date < today && !(cur && cur.date === date)) E.date = 'A data não pode ser no passado.';
    end = V.str(b.end, 10);
    if (M.end && end) { if (!V.isDate(end) || end < date) E.end = 'A data final deve ser igual ou depois da inicial.'; } else end = '';
  }
  let modal = '', nivel = '', stxt = '', atend = '', envio = '', marca = '', price = null;
  if (M.course) { modal = ['Presencial', 'Online', 'Híbrido'].includes(b.modal) ? b.modal : ''; nivel = ['Iniciante', 'Intermediário', 'Avançado'].includes(b.nivel) ? b.nivel : ''; if (!modal) E.modal = 'Escolha a modalidade.'; if (!nivel) E.nivel = 'Escolha o nível.'; }
  if (M.champ) { stxt = ['Inscrições abertas', 'Inscrições encerradas', 'Em breve'].includes(b.stxt) ? b.stxt : ''; if (!stxt) E.stxt = 'Escolha a situação das inscrições.'; }
  if (M.shop) { atend = ATEND.includes(b.atend) ? b.atend : ''; envio = ENVIO.includes(b.envio) ? b.envio : ''; if (!atend) E.atend = 'Escolha o tipo de atendimento.'; if (!envio) E.envio = 'Escolha o envio.'; }
  if (M.price) { marca = V.str(b.marca, 60); price = parseFloat(String(b.price).replace(',', '.')); if (!marca) E.marca = 'Informe a marca.'; if (!(price > 0)) E.price = 'Informe o preço de referência.'; }
  return { E, v: { title, desc, cat, cidade, date, end, modal, nivel, stxt, atend, envio, marca, price } };
}

R.get('/api/listings', { cache: 5000 }, async ctx => {
  const mod = ctx.query.mod;
  if (!MODS[mod]) throw new HttpError(400, 'Módulo inválido.');
  const me = ctx.account ? ctx.account.id : 0;
  const limit = Math.min(Math.max(+ctx.query.limit || 500, 1), 500), offset = Math.max(+ctx.query.offset || 0, 0);
  const rows = await visibleListings('AND l.mod=? ORDER BY l.featured DESC, COALESCE(NULLIF(l.date,\'\'),\'9999\') , l.id DESC LIMIT ? OFFSET ?', mod, limit, offset);
  const total = (await D.one(`SELECT COUNT(*) n FROM listings l WHERE l.status='aprovado' AND l.hidden=0 AND l.paused=0 AND l.mod=? AND ${NOT_SUSPENDED}`, mod, D.now())).n;
  return { items: rows.map(l => D.listingJson(l, me)), total, offset, limit };
});

R.get('/api/listings/mine', { auth: true }, async ctx => ({
  items: (await D.all(`${D.LISTING_SQL} WHERE l.owner_id=? ORDER BY l.id DESC`, ctx.account.id)).map(l => D.listingJson(l, ctx.account.id))
}));

R.post('/api/listings', { auth: true }, async ctx => {
  const me = ctx.account, b = ctx.body, M = MODS[b.mod];
  if (!M) throw new HttpError(400, 'Módulo inválido.');
  const reg = await D.one('SELECT * FROM registrations WHERE account_id=?', me.id);
  if (me.role !== 'admin' && M.tipo && !(reg && reg.status === 'aprovado' && [M.tipo, ...(M.alt || [])].includes(reg.tipo)))
    throw new HttpError(403, 'Seu cadastro precisa estar aprovado neste tipo de perfil para publicar aqui.');
  if (me.role !== 'admin' && (await D.one('SELECT COUNT(*) n FROM listings WHERE owner_id=?', me.id)).n >= 30) throw new HttpError(429, 'Limite de anúncios atingido.');
  const { E, v } = parseListing(b, M);
  if (Object.keys(E).length) throw new HttpError(422, 'Confira os campos.', E);
  const { title, desc, cat, cidade, date, end, modal, nivel, stxt, atend, envio, marca, price } = v;
  const r = await D.run(`INSERT INTO listings(owner_id,mod,title,"desc",cat,city,date,"end",modal,nivel,stxt,atend,envio,marca,price,tags,prods,status,created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, me.id, b.mod, title, desc, cat, `${cidade} - ${b.uf}`, date || null, end || null, modal, nivel, stxt, atend, envio, marca, price,
    JSON.stringify(list(b.tags, 8, 30)), JSON.stringify(M.prods ? list(b.prods, 8, 30) : []), me.role === 'admin' ? 'aprovado' : 'pendente', D.now());
  if (me.role !== 'admin') for (const a of await D.all(`SELECT id FROM accounts WHERE role='admin'`)) await D.notify(a.id, 'admin', `Novo anúncio aguardando aprovação: ${title}.`, 'admin');
  return { id: 'l' + Number(r.lastInsertRowid), status: me.role === 'admin' ? 'aprovado' : 'pendente' };
});

const listingOf = async id => { const m = String(id).match(/^l(\d+)$/), l = m && await D.one('SELECT * FROM listings WHERE id=?', +m[1]); return l || null; };
/* Editar o próprio anúncio. Anúncio aprovado só volta para análise se o título ou a descrição mudarem; anúncio recusado volta sempre (é o "reenviar"). */
R.put('/api/listings/:id', { auth: true }, async ctx => {
  const me = ctx.account, l = await listingOf(ctx.params.id);
  if (!l || l.owner_id !== me.id) throw new HttpError(404, 'Anúncio não encontrado.');
  const b = ctx.body, M = MODS[l.mod];
  if (b.mod !== undefined && b.mod !== l.mod) throw new HttpError(422, 'Não é possível trocar o tipo do anúncio. Crie um novo.', { mod: 'O tipo do anúncio não pode mudar.' });
  const { E, v } = parseListing(b, M, l);
  if (Object.keys(E).length) throw new HttpError(422, 'Confira os campos.', E);
  let status = l.status;
  if (me.role !== 'admin') {
    if (l.status === 'recusado') status = 'pendente';
    else if (l.status === 'aprovado' && (v.title !== l.title || v.desc !== l.desc)) status = 'pendente';
  }
  await D.run(`UPDATE listings SET title=?, "desc"=?, cat=?, city=?, date=?, "end"=?, modal=?, nivel=?, stxt=?, atend=?, envio=?, marca=?, price=?, tags=?, prods=?, status=? WHERE id=?`,
    v.title, v.desc, v.cat, `${v.cidade} - ${b.uf}`, v.date || null, v.end || null, v.modal, v.nivel, v.stxt, v.atend, v.envio, v.marca, v.price,
    JSON.stringify(list(b.tags, 8, 30)), JSON.stringify(M.prods ? list(b.prods, 8, 30) : D.json(l.prods, [])), status, l.id);
  if (status === 'pendente' && l.status !== 'pendente') for (const a of await D.all(`SELECT id FROM accounts WHERE role='admin'`)) await D.notify(a.id, 'admin', `Anúncio editado aguardando aprovação: ${v.title}.`, 'admin');
  return { ok: true, status };
});
/* Pausar / reativar: some das listas públicas sem excluir (e sem passar de novo pela análise). */
R.post('/api/listings/:id/pause', { auth: true }, async ctx => {
  const l = await listingOf(ctx.params.id);
  if (!l || l.owner_id !== ctx.account.id) throw new HttpError(404, 'Anúncio não encontrado.');
  if (typeof ctx.body.on !== 'boolean') throw new HttpError(400, 'Informe se quer pausar (on: true) ou reativar (on: false).');
  await D.run('UPDATE listings SET paused=? WHERE id=?', ctx.body.on ? 1 : 0, l.id);
  return { ok: true, paused: ctx.body.on };
});

R.post('/api/listings/:id/delete', { auth: true }, async ctx => {
  const m = ctx.params.id.match(/^l(\d+)$/), l = m && await D.one('SELECT * FROM listings WHERE id=?', +m[1]);
  if (!l || (l.owner_id !== ctx.account.id && ctx.account.role !== 'admin')) throw new HttpError(404, 'Anúncio não encontrado.');
  await D.run('DELETE FROM listings WHERE id=?', l.id);
  return { ok: true };
});

R.post('/api/listings/:id/interest', { auth: true }, async ctx => {
  const m = ctx.params.id.match(/^l(\d+)$/), l = m && await D.one(`SELECT * FROM listings WHERE id=? AND status='aprovado' AND hidden=0 AND paused=0`, +m[1]);
  if (!l) throw new HttpError(404, 'Anúncio não encontrado.');
  const had = await D.one('SELECT 1 FROM interests WHERE account_id=? AND listing_id=?', ctx.account.id, l.id);
  if (had) await D.run('DELETE FROM interests WHERE account_id=? AND listing_id=?', ctx.account.id, l.id);
  else {
    await D.run('INSERT INTO interests(account_id,listing_id) VALUES(?,?) ON CONFLICT DO NOTHING', ctx.account.id, l.id);
    if (l.owner_id !== ctx.account.id) await D.notify(l.owner_id, 'interesse', `${ctx.account.nome.split(' ')[0]} ${l.mod === 'network' ? 'vai participar de' : 'tem interesse em'} “${l.title}”.`);
  }
  return { on: !had, count: (await D.one('SELECT COUNT(*) n FROM interests WHERE listing_id=?', l.id)).n };
});

/* ---------- Network: meetups, grupos e conversas ---------- */
const authorName = `COALESCE(NULLIF(s.nome_prof,''), a.nome)`;
const threadRow = t => ({ id: 't' + t.id, q: t.question, by: t.by, at: t.created_at, tag: t.tag, replies: t.n });

R.get('/api/network', { cache: 5000 }, async ctx => {
  const me = ctx.account ? ctx.account.id : 0, today = D.nowLocal().date;
  const meetups = (await visibleListings(`AND l.mod='network' AND COALESCE(NULLIF(l."end",''), l.date) >= ? ORDER BY l.date`, today)).map(l => D.listingJson(l, me));
  const groups = (await D.all(`SELECT g.id, g.name, (SELECT COUNT(*) FROM group_members m WHERE m.group_id=g.id) AS members FROM groups g ORDER BY members DESC, g.id DESC LIMIT 50`))
    .map(g => ({ id: 'g' + g.id, name: g.name, members: g.members }));
  const threads = (await D.all(`SELECT t.*, ${authorName} AS "by", (SELECT COUNT(*) FROM replies r WHERE r.thread_id=t.id AND r.mod_hidden=0) AS n
    FROM threads t JOIN accounts a ON a.id=t.author_id LEFT JOIN setups s ON s.account_id=a.id WHERE t.mod_hidden=0 ORDER BY t.id DESC LIMIT 30`)).map(threadRow);
  const pros = (await D.loadPros({ viewerId: me })).sort((a, b) => b.rating - a.rating || b.boost - a.boost).slice(0, 3).map(({ canReview, galeria, boost, ...p }) => p);
  return { meetups, groups, threads, pros };
});

const limitPost = require('../lib/security').limiter(20, 36e5, 'community-create');
R.post('/api/groups', { auth: true }, async ctx => {
  const name = V.str(ctx.body.name, 60);
  if (name.length < 3) throw new HttpError(422, 'Dê um nome ao grupo (mínimo 3 letras).');
  if (!(await limitPost('g' + ctx.account.id))) throw new HttpError(429, 'Muitas criações seguidas. Tente mais tarde.');
  if (await D.one('SELECT 1 FROM groups WHERE lower(name)=lower(?)', name)) throw new HttpError(409, 'Já existe um grupo com esse nome.');
  const r = await D.run('INSERT INTO groups(name,creator_id,created_at) VALUES(?,?,?)', name, ctx.account.id, D.now());
  await D.run('INSERT INTO group_members(group_id,account_id) VALUES(?,?)', Number(r.lastInsertRowid), ctx.account.id);
  return { id: 'g' + Number(r.lastInsertRowid) };
});
R.post('/api/groups/:id/join', { auth: true }, async ctx => {
  const m = ctx.params.id.match(/^g(\d+)$/), g = m && await D.one('SELECT * FROM groups WHERE id=?', +m[1]);
  if (!g) throw new HttpError(404, 'Grupo não encontrado.');
  const had = await D.one('SELECT 1 FROM group_members WHERE group_id=? AND account_id=?', g.id, ctx.account.id);
  if (had) await D.run('DELETE FROM group_members WHERE group_id=? AND account_id=?', g.id, ctx.account.id);
  else await D.run('INSERT INTO group_members(group_id,account_id) VALUES(?,?) ON CONFLICT DO NOTHING', g.id, ctx.account.id);
  return { on: !had, members: (await D.one('SELECT COUNT(*) n FROM group_members WHERE group_id=?', g.id)).n };
});

const TAGS = ['Geral', 'Lash Designers', 'Educação', 'Mercado', 'Equipamentos'];
R.post('/api/threads', { auth: true }, async ctx => {
  const q = V.str(ctx.body.q, 200), tag = TAGS.includes(ctx.body.tag) ? ctx.body.tag : 'Geral';
  if (q.length < 8) throw new HttpError(422, 'Escreva a pergunta com pelo menos 8 caracteres.');
  if (!(await limitPost('t' + ctx.account.id))) throw new HttpError(429, 'Muitas publicações seguidas. Tente mais tarde.');
  const r = await D.run('INSERT INTO threads(author_id,question,tag,created_at) VALUES(?,?,?,?)', ctx.account.id, q, tag, D.now());
  return { id: 't' + Number(r.lastInsertRowid) };
});
const threadId = async s => { const m = String(s).match(/^t(\d+)$/); const t = m && await D.one('SELECT * FROM threads WHERE id=? AND mod_hidden=0', +m[1]); if (!t) throw new HttpError(404, 'Conversa não encontrada.'); return t; };
R.get('/api/threads/:id', async ctx => {
  const t = await threadId(ctx.params.id);
  const by = (await D.one(`SELECT ${authorName} AS n FROM accounts a LEFT JOIN setups s ON s.account_id=a.id WHERE a.id=?`, t.author_id)).n;
  const replies = await D.all(`SELECT r.id AS id, ${authorName} AS "by", r.body, r.created_at AS at FROM replies r JOIN accounts a ON a.id=r.author_id LEFT JOIN setups s ON s.account_id=a.id WHERE r.thread_id=? AND r.mod_hidden=0 ORDER BY r.id LIMIT 200`, t.id);
  return { id: 't' + t.id, q: t.question, by, at: t.created_at, tag: t.tag, replies };
});
R.post('/api/threads/:id/replies', { auth: true }, async ctx => {
  const t = await threadId(ctx.params.id), body = V.str(ctx.body.body, 1000);
  if (!body) throw new HttpError(400, 'Escreva sua resposta antes de enviar.');
  if (!(await limitPost('r' + ctx.account.id))) throw new HttpError(429, 'Muitas respostas seguidas. Tente mais tarde.');
  await D.run('INSERT INTO replies(thread_id,author_id,body,created_at) VALUES(?,?,?,?)', t.id, ctx.account.id, body, D.now());
  if (t.author_id !== ctx.account.id) await D.notify(t.author_id, 'resposta', `${ctx.account.nome.split(' ')[0]} respondeu a sua pergunta “${t.question.slice(0, 50)}”.`, 'network');
  return { ok: true };
});
module.exports = { MODS, TAGS };
