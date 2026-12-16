'use strict';
/* v3.0.0: dados da conta e senha, resposta às avaliações, denúncias, exportação do admin e notificações avulsas. */
const { R, HttpError } = require('../lib/http');
const S = require('../lib/security');
const V = require('../lib/validate');
const D = require('../lib/domain');
const M = require('../lib/moderation');
const Ev = require('../lib/moderation/evidence');

/* ---------- conta: dados e senha ---------- */
R.put('/api/me/account', { auth: true }, async ctx => {
  const nome = V.str(ctx.body.nome, 120), tel = V.digits(ctx.body.tel), E = {};
  if (nome.split(/\s+/).filter(Boolean).length < 2 || nome.length < 5) E.nome = 'Informe seu nome completo.';
  if (tel.length < 10 || tel.length > 11) E.tel = 'Informe o telefone com DDD.';
  if (Object.keys(E).length) throw new HttpError(422, 'Confira os campos.', E);
  await D.run('UPDATE accounts SET nome=?, tel=? WHERE id=?', nome, V.maskTel(tel), ctx.account.id);
  return { ok: true, nome, tel: V.maskTel(tel) };
});

const pwFail = S.failLimiter(5, 9e5, 'change-password');
R.post('/api/me/password', { auth: true }, async ctx => {
  const acc = ctx.account, key = String(acc.id), oauthOnly = acc.pw === '!';
  const atual = typeof ctx.body.atual === 'string' ? ctx.body.atual : '', nova = ctx.body.nova;
  if (!oauthOnly) {
    if (await pwFail.blocked(key)) throw new HttpError(429, 'Muitas tentativas erradas. Aguarde alguns minutos.');
    if (!atual) throw new HttpError(422, 'Informe a senha atual.', { atual: 'Informe a senha atual.' });
    if (atual.length > 200 || !(await S.verifyPassword(atual, acc.pw))) {
      await pwFail.fail(key);
      throw new HttpError(422, 'A senha atual está incorreta.', { atual: 'A senha atual está incorreta.' });
    }
  }
  if (!V.senhaOk(nova)) throw new HttpError(422, 'A nova senha precisa de 8 caracteres, um número e um caractere especial.', { nova: 'A nova senha precisa de 8 caracteres, um número e um caractere especial.' });
  if (!oauthOnly && nova === atual) throw new HttpError(422, 'A nova senha precisa ser diferente da atual.', { nova: 'A nova senha precisa ser diferente da atual.' });
  const pw = await S.hashPassword(nova);
  await D.tx(async () => {
    await D.run('UPDATE accounts SET pw=? WHERE id=?', pw, acc.id);
    await D.run('DELETE FROM sessions WHERE account_id=? AND token_hash<>?', acc.id, S.sha(ctx.sid || ''));
    await D.run('DELETE FROM reset_tokens WHERE account_id=?', acc.id);
  });
  if (!oauthOnly) await pwFail.clear(key);
  return { ok: true };
});

/* ---------- resposta da profissional a uma avaliação ---------- */
async function myReview(ctx) {
  const r = await D.one(`SELECT * FROM reviews WHERE id=? AND status='aprovada'`, +ctx.params.id);
  if (!r || r.pro_id !== ctx.account.id) throw new HttpError(404, 'Avaliação não encontrada.');
  return r;
}
R.post('/api/reviews/:id/reply', { auth: true }, async ctx => {
  const r = await myReview(ctx), texto = V.str(ctx.body.texto, 600);
  if (!texto) throw new HttpError(422, 'Escreva sua resposta.', { texto: 'Escreva sua resposta.' });
  if (V.str(ctx.body.texto, 601).length > 600) throw new HttpError(422, 'A resposta passa de 600 caracteres.', { texto: 'Use até 600 caracteres.' });
  const at = D.now();
  await D.run('UPDATE reviews SET reply_text=?, reply_at=? WHERE id=?', texto, at, r.id);
  if (!r.reply_text) {
    const nome = (await D.one(`SELECT COALESCE(NULLIF(s.nome_prof,''), a.nome) n FROM accounts a LEFT JOIN setups s ON s.account_id=a.id WHERE a.id=?`, r.pro_id)).n;
    await D.notify(r.author_id, 'review', `${nome} respondeu à sua avaliação.`, 'profissional/p' + r.pro_id);
  }
  return { ok: true, reply: { texto, at } };
});
R.delete('/api/reviews/:id/reply', { auth: true }, async ctx => {
  const r = await myReview(ctx);
  await D.run(`UPDATE reviews SET reply_text='', reply_at='' WHERE id=?`, r.id);
  return { ok: true };
});

/* ---------- denúncias ---------- */
const TIPOS = ['perfil', 'anuncio', 'post', 'thread', 'resposta', 'avaliacao', 'mensagem'];
const MOTIVOS = ['spam', 'ofensivo', 'falso', 'golpe', 'outro'];
const STATUS = ['aberta', 'resolvida', 'descartada'];
const PREFIX = { perfil: 'p', anuncio: 'l', thread: 't' };
const reportLimit = S.limiter(10, 36e5, 'report-create');

/* "p12", "12" ou 12 -> forma canônica guardada em reports.ref ("p12", "l5", "t3", "7") */
function canonRef(tipo, ref) {
  const m = String(ref == null ? '' : ref).trim().match(/^([a-z]?)(\d{1,12})$/i);
  const pre = PREFIX[tipo] || '';
  if (!m || (m[1] && m[1].toLowerCase() !== pre)) return null;
  return pre + +m[2];
}
const idOf = ref => +String(ref).replace(/\D/g, '');
const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

/* Descreve o alvo da denúncia: quem é o dono (para impedir autodenúncia e avisar), um rótulo e um resumo. */
async function target(tipo, ref) {
  const id = idOf(ref), none = { existe: false, owner: 0, label: 'Conteúdo removido', resumo: '' };
  let r;
  switch (tipo) {
    case 'perfil':
      r = await D.one(`SELECT a.id, COALESCE(NULLIF(s.nome_prof,''), a.nome) n, s.spec, s.cidade, s.uf FROM accounts a JOIN setups s ON s.account_id=a.id WHERE a.id=? AND s.done=1`, id);
      return r ? { existe: true, owner: r.id, label: r.n, resumo: clip([r.spec, r.cidade && `${r.cidade} - ${r.uf}`].filter(Boolean).join(' · '), 120) } : none;
    case 'anuncio':
      r = await D.one('SELECT id, owner_id, title, mod, city FROM listings WHERE id=?', id);
      return r ? { existe: true, owner: r.owner_id, label: r.title, resumo: clip(`${r.mod} · ${r.city}`, 120) } : none;
    case 'post':
      r = await D.one(`SELECT p.id, p.account_id, p.texto, COALESCE(NULLIF(s.nome_prof,''), a.nome) n FROM posts p JOIN accounts a ON a.id=p.account_id LEFT JOIN setups s ON s.account_id=a.id WHERE p.id=?`, id);
      return r ? { existe: true, owner: r.account_id, label: `Publicação de ${r.n}`, resumo: clip(r.texto, 140) } : none;
    case 'thread':
      r = await D.one('SELECT id, author_id, question FROM threads WHERE id=?', id);
      return r ? { existe: true, owner: r.author_id, label: clip(r.question, 80), resumo: '' } : none;
    case 'resposta':
      r = await D.one('SELECT r.id, r.author_id, r.body, t.question FROM replies r JOIN threads t ON t.id=r.thread_id WHERE r.id=?', id);
      return r ? { existe: true, owner: r.author_id, label: `Resposta em “${clip(r.question, 50)}”`, resumo: clip(r.body, 140) } : none;
    case 'avaliacao':
      r = await D.one(`SELECT id, author_id, nota, texto FROM reviews WHERE id=? AND status='aprovada'`, id);
      return r ? { existe: true, owner: r.author_id, label: `Avaliação de ${r.nota} ${r.nota === 1 ? 'estrela' : 'estrelas'}`, resumo: clip(r.texto, 140) } : none;
    case 'mensagem':
      r = await D.one(`SELECT m.id, m.sender_id, m.body, c.a_id, c.b_id FROM messages m JOIN conversations c ON c.id=m.conv_id WHERE m.id=?`, id);
      return r ? { existe: true, owner: r.sender_id, label: 'Mensagem de conversa', resumo: clip(r.body, 140), parts: [r.a_id, r.b_id] } : none;
  }
  return none;
}

R.post('/api/reports', { auth: true }, async ctx => {
  const me = ctx.account, b = ctx.body, E = {};
  if (!TIPOS.includes(b.tipo)) throw new HttpError(422, 'Escolha o que você quer denunciar.', { tipo: 'Tipo inválido.' });
  if (!MOTIVOS.includes(b.motivo)) E.motivo = 'Escolha o motivo da denúncia.';
  const detalhe = V.str(b.detalhe, 500);
  if (typeof b.detalhe === 'string' && b.detalhe.trim().length > 500) E.detalhe = 'Use até 500 caracteres.';
  const ref = canonRef(b.tipo, b.ref);
  if (!ref) E.ref = 'Item inválido.';
  if (Object.keys(E).length) throw new HttpError(422, 'Confira os campos.', E);
  if (!(await reportLimit(String(me.id)))) throw new HttpError(429, 'Você enviou muitas denúncias seguidas. Tente de novo mais tarde.');
  const t = await target(b.tipo, ref);
  if (!t.existe) throw new HttpError(404, 'Esse conteúdo não existe mais.');
  if (t.owner === me.id) throw new HttpError(400, 'Você não pode denunciar o seu próprio conteúdo.');
  if (b.tipo === 'mensagem' && !t.parts.includes(me.id)) throw new HttpError(404, 'Esse conteúdo não existe mais.');
  /* Trava por denunciante: toque duplo ou requisições simultâneas não duplicam. O caso de moderação nasce na mesma transação. */
  const id = await D.tx(async () => {
    await D.lock(me.id * 10 + 6);
    if (await D.one(`SELECT 1 FROM reports WHERE reporter_id=? AND tipo=? AND ref=? AND status='aberta'`, me.id, b.tipo, ref))
      throw new HttpError(409, 'Você já denunciou isso. Nossa equipe vai analisar.');
    const snap = await Ev.capture(b.tipo, ref);
    if (snap && await D.one(`SELECT 1 FROM mod_cases c JOIN mod_case_reports x ON x.case_id=c.id JOIN reports r ON r.id=x.report_id WHERE r.reporter_id=? AND r.motivo=? AND c.tipo=? AND c.ref=? AND c.content_hash=?`,
      me.id, b.motivo, b.tipo, ref, Ev.contentHash(b.tipo, ref, snap)))
      throw new HttpError(409, 'Essa denúncia já foi analisada. Se discorda do resultado, conteste em Meu perfil, Configurações, Moderação.');
    const r = await D.run('INSERT INTO reports(reporter_id,tipo,ref,motivo,detalhe,status,created_at) VALUES(?,?,?,?,?,?,?)', me.id, b.tipo, ref, b.motivo, detalhe, 'aberta', D.now());
    const rid = Number(r.lastInsertRowid);
    await M.attach({ id: rid, reporter_id: me.id, tipo: b.tipo, ref, motivo: b.motivo }, t.owner);
    return rid;
  });
  for (const a of await D.all(`SELECT id FROM accounts WHERE role='admin'`)) await D.notify(a.id, 'admin', `Nova denúncia (${b.motivo}): ${t.label}.`, 'admin');
  if (process.env.VERCEL) await M.processQueue(1); else M.kick(); // em função sem servidor nada roda depois da resposta
  return { ok: true, id };
});

const A = { admin: true };
R.get('/api/admin/reports', A, async ctx => {
  const st = STATUS.includes(ctx.query.status) ? ctx.query.status : null;
  const rows = await D.all(`SELECT r.*, a.nome AS reporter_nome FROM reports r JOIN accounts a ON a.id=r.reporter_id ${st ? 'WHERE r.status=?' : ''}
    ORDER BY CASE r.status WHEN 'aberta' THEN 0 ELSE 1 END, r.id DESC LIMIT 200`, ...(st ? [st] : []));
  const items = [];
  for (const r of rows) {
    const t = await target(r.tipo, r.ref);
    items.push({ id: r.id, tipo: r.tipo, ref: r.ref, motivo: r.motivo, detalhe: r.detalhe, status: r.status, created_at: r.created_at, handled_at: r.handled_at || '',
      reporter: { id: r.reporter_id, nome: r.reporter_nome }, alvo: { label: t.label, resumo: t.resumo, existe: t.existe } });
  }
  const counts = { aberta: 0, resolvida: 0, descartada: 0 };
  for (const c of await D.all('SELECT status, COUNT(*) n FROM reports GROUP BY status')) if (c.status in counts) counts[c.status] = Number(c.n);
  return { items, counts };
});

/* Remove (ou oculta) o conteúdo denunciado com a mesma lógica da moderação do painel. */
async function removeTarget(tipo, ref, t) {
  const id = idOf(ref), files = [];
  await D.tx(async () => {
    if (tipo === 'perfil') {
      const acc = await D.one('SELECT role FROM accounts WHERE id=?', id), reg = await D.one('SELECT * FROM registrations WHERE account_id=?', id);
      if (acc && acc.role === 'admin') throw new HttpError(409, 'Não é possível suspender uma administradora.');
      if (!reg) throw new HttpError(409, 'Este perfil não tem cadastro de divulgação para suspender. Fale com o responsável pela conta.');
      await D.run(`UPDATE registrations SET status='suspenso', updated_at=? WHERE id=?`, D.now(), reg.id);
      await D.notify(id, 'cadastro', 'Seu cadastro foi suspenso após uma denúncia. Fale com a equipe do HAS BEAUTY.', 'meu-perfil');
    } else if (tipo === 'anuncio') {
      await D.run(`UPDATE listings SET hidden=1, status='recusado' WHERE id=?`, id);
      await D.notify(t.owner, 'anuncio', `Seu anúncio “${t.label}” foi removido após uma denúncia.`, 'meu-perfil');
    } else if (tipo === 'post') {
      const p = await D.one('SELECT photo FROM posts WHERE id=?', id); if (p) files.push(p.photo);
      await D.run('DELETE FROM posts WHERE id=?', id);
      await D.notify(t.owner, 'moderacao', 'Uma publicação sua foi removida após uma denúncia.');
    } else if (tipo === 'thread') {
      await D.run('DELETE FROM threads WHERE id=?', id);
      await D.notify(t.owner, 'moderacao', 'Uma pergunta sua no Network foi removida após uma denúncia.', 'network');
    } else if (tipo === 'resposta') {
      await D.run('DELETE FROM replies WHERE id=?', id);
      await D.notify(t.owner, 'moderacao', 'Uma resposta sua no Network foi removida após uma denúncia.', 'network');
    } else if (tipo === 'avaliacao') {
      await D.run(`UPDATE reviews SET status='removida' WHERE id=?`, id);
      await D.notify(t.owner, 'moderacao', 'Uma avaliação sua foi removida após uma denúncia.');
    } else if (tipo === 'mensagem') {
      await D.run('DELETE FROM messages WHERE id=?', id);
    }
  });
  await Promise.all(files.map(f => D.removeImage(f)));
}

R.patch('/api/admin/reports/:id', A, async ctx => {
  const rep = await D.one('SELECT * FROM reports WHERE id=?', +ctx.params.id);
  if (!rep) throw new HttpError(404, 'Denúncia não encontrada.');
  const b = ctx.body, acao = b.acao;
  if (acao !== undefined && acao !== 'remover') throw new HttpError(400, 'Ação inválida.');
  if (b.status !== undefined && !STATUS.includes(b.status)) throw new HttpError(400, 'Status inválido.');
  if (b.status === undefined && !acao) throw new HttpError(400, 'Informe o status ou a ação.');
  if (acao === 'remover' && b.status !== undefined && b.status !== 'resolvida') throw new HttpError(422, 'Remover o conteúdo resolve a denúncia.');
  const status = acao === 'remover' ? 'resolvida' : b.status;
  if (acao === 'remover') {
    const t = await target(rep.tipo, rep.ref);
    if (!t.existe) throw new HttpError(404, 'O conteúdo denunciado já não existe.');
    await removeTarget(rep.tipo, rep.ref, t);
    await D.run(`UPDATE reports SET status='resolvida', handled_by=?, handled_at=? WHERE tipo=? AND ref=? AND status='aberta'`, ctx.account.id, D.now(), rep.tipo, rep.ref);
  }
  await D.run('UPDATE reports SET status=?, handled_by=?, handled_at=? WHERE id=?', status, status === 'aberta' ? null : ctx.account.id, status === 'aberta' ? null : D.now(), rep.id);
  await M.syncLegacy(rep, status, ctx.account.id);
  return { ok: true, status };
});

/* ---------- exportação de cadastros (CSV para planilha) ---------- */
const cell = v => {
  let s = String(v == null ? '' : v).replace(/[\r\n]+/g, ' ');
  if (/^[=+\-@\t]/.test(s)) s = "'" + s; // fórmula em planilha: vira texto
  return '"' + s.replace(/"/g, '""') + '"';
};
R.get('/api/admin/export/registrations.csv', A, async () => {
  const rows = await D.all(`SELECT r.id, r.tipo, r.nome, a.nome AS responsavel, a.email, a.tel, COALESCE(s.cidade || ' - ' || s.uf, '') AS cidade, r.plan, r.cycle, r.status,
      r.pay_status, r.paid_until, a.verified, r.created_at
    FROM registrations r JOIN accounts a ON a.id=r.account_id LEFT JOIN setups s ON s.account_id=a.id ORDER BY r.id`);
  const head = ['ID', 'Tipo', 'Nome', 'Responsável', 'E-mail', 'Telefone', 'Cidade', 'Plano', 'Ciclo', 'Status', 'Pagamento', 'Pago até', 'Verificada', 'Cadastrado em'];
  const lines = [head.map(cell).join(';'), ...rows.map(r => [r.id, r.tipo, r.nome, r.responsavel, r.email, r.tel, r.cidade === ' - ' ? '' : r.cidade, r.plan, r.cycle, r.status,
    r.pay_status, r.paid_until ? String(r.paid_until).slice(0, 10) : '', r.verified ? 'Sim' : 'Não', String(r.created_at).slice(0, 10)].map(cell).join(';'))];
  return { __raw: { type: 'text/csv; charset=utf-8', filename: `cadastros-${D.nowLocal().date}.csv`, body: '﻿' + lines.join('\r\n') + '\r\n' } };
});

/* ---------- notificações: marcar uma e limpar as lidas ---------- */
R.post('/api/notifications/:id/read', { auth: true }, async ctx => {
  const r = await D.run('UPDATE notifications SET read=1 WHERE id=? AND account_id=?', +ctx.params.id, ctx.account.id);
  if (!r.changes) throw new HttpError(404, 'Notificação não encontrada.');
  return { ok: true };
});
R.delete('/api/notifications', { auth: true }, async ctx => {
  const r = await D.run('DELETE FROM notifications WHERE account_id=? AND read=1', ctx.account.id);
  return { ok: true, removed: r.changes };
});
