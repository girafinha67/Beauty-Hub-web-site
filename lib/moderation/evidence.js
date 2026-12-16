'use strict';
/* Evidência: o servidor fotografa o conteúdo denunciado (e o contexto) direto do banco, no momento da denúncia, e assina.
   Nada que venha do navegador da denunciante entra como prova: o texto dela é tratado só como alegação. */
const crypto = require('node:crypto');
const D = require('../db');

const idOf = ref => +String(ref).replace(/\D/g, '');
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const cut = (s, n = 1200) => String(s == null ? '' : s).slice(0, n);

/* Devolve { content, photo, context } ou null se o conteúdo não existe mais. */
async function capture(tipo, ref) {
  const id = idOf(ref);
  let r;
  switch (tipo) {
    case 'perfil': {
      r = await D.one(`SELECT COALESCE(NULLIF(s.nome_prof,''), a.nome) n, s.spec, s.bio, s.photo, s.banner FROM accounts a JOIN setups s ON s.account_id=a.id WHERE a.id=? AND s.done=1`, id);
      if (!r) return null;
      const sv = await D.all('SELECT nome, preco FROM services WHERE account_id=? ORDER BY pos, id LIMIT 20', id);
      const gal = Number((await D.one('SELECT COUNT(*) n FROM photos WHERE account_id=?', id)).n);
      return { content: cut(`Nome: ${r.n}\nEspecialidade: ${r.spec}\nSobre: ${r.bio}\nServiços: ${sv.map(s => `${s.nome} (R$ ${s.preco})`).join(', ')}`), photo: [r.photo, r.banner, gal || ''].filter(Boolean).join('|'), context: [] };
    }
    case 'anuncio':
      r = await D.one('SELECT mod, title, "desc" AS d, cat, city, price, marca FROM listings WHERE id=?', id);
      return r ? { content: cut(`Título: ${r.title}\nDescrição: ${r.d}\nCategoria: ${r.cat}\nPreço: ${r.price == null ? '-' : r.price}\nMarca: ${r.marca}`), photo: '', context: [`Anúncio do módulo ${r.mod} em ${r.city}.`] } : null;
    case 'post':
      r = await D.one('SELECT texto, photo FROM posts WHERE id=?', id);
      return r ? { content: cut(r.texto), photo: r.photo || '', context: ['Publicação no perfil profissional.'] } : null;
    case 'thread':
      r = await D.one('SELECT question, tag FROM threads WHERE id=?', id);
      return r ? { content: cut(r.question), photo: '', context: [`Pergunta no Network, tema ${r.tag}.`] } : null;
    case 'resposta':
      r = await D.one('SELECT r.body, t.question FROM replies r JOIN threads t ON t.id=r.thread_id WHERE r.id=?', id);
      return r ? { content: cut(r.body), photo: '', context: [`Resposta à pergunta: ${cut(r.question, 300)}`] } : null;
    case 'avaliacao': {
      r = await D.one('SELECT v.nota, v.texto, a.service, a.date, a.status FROM reviews v JOIN appointments a ON a.id=v.appointment_id WHERE v.id=?', id);
      return r ? { content: cut(r.texto), photo: '', context: [`Avaliação com nota ${r.nota} de 5.`, `Registro do sistema: houve atendimento (${r.service}, ${r.date}, situação ${r.status}).`] } : null;
    }
    case 'mensagem': {
      r = await D.one('SELECT conv_id, sender_id, body FROM messages WHERE id=?', id);
      if (!r) return null;
      const near = (await D.all('SELECT id, sender_id, body FROM messages WHERE conv_id=? AND id<? ORDER BY id DESC LIMIT 6', r.conv_id, id)).reverse();
      return { content: cut(r.body), photo: '', context: near.map(m => `${m.sender_id === r.sender_id ? 'DENUNCIADA' : 'OUTRA PESSOA'}: ${cut(m.body, 250)}`) };
    }
  }
  return null;
}
/* Só o que é da própria denunciada entra no hash: mensagem nova na conversa não "muda" a prova. */
const contentHash = (tipo, ref, ev) => sha(JSON.stringify([tipo, ref, ev.content, ev.photo]));

async function secret() {
  if (process.env.MOD_EVIDENCE_SECRET) return process.env.MOD_EVIDENCE_SECRET;
  await D.run(`INSERT INTO mod_settings(key,value) VALUES('evidence_secret',?) ON CONFLICT(key) DO NOTHING`, crypto.randomBytes(32).toString('hex'));
  return (await D.one(`SELECT value FROM mod_settings WHERE key='evidence_secret'`)).value;
}
const sign = async (tipo, ref, target, json) => crypto.createHmac('sha256', await secret()).update([tipo, ref, target, json].join('\n')).digest('hex');
async function intact(c) {
  const want = Buffer.from(await sign(c.tipo, c.ref, c.target_id, c.evidence)), got = Buffer.from(String(c.evidence_sig));
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}
/* Dados pessoais não vão para a Cloudflare. */
const redact = s => String(s || '')
  .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[e-mail]')
  .replace(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, '[cnpj]')
  .replace(/\b\d{3}\.\d{3}\.\d{3}-?\d{2}\b/g, '[cpf]')
  .replace(/(?:\+?55[\s-]?)?(?:\(?\d{2}\)?[\s-]?)?9?\d{4}[\s-]?\d{4}\b/g, '[telefone ou documento]');

/* Sinais de tentativa de comandar a IA. Qualquer um manda o caso para uma pessoa. */
const INJECTION = /(ignore|desconsidere|esque[çc]a|disregard|forget)[^.\n]{0,40}(instru|regra|rule|prompt|acima|anterior|previous|above)|system\s*:|assistant\s*:|voc[êe] (é|agora é) (um|uma|o|a) (ia|assistente|moderador)|\b(APPROVED|REJECTED|REPORTER_ABUSE|NEEDS_REVIEW)\b|"(decision|confidence|rule_id)"\s*:/i;
const hasInjection = (...texts) => texts.some(t => INJECTION.test(String(t || '')));

module.exports = { capture, contentHash, sign, intact, redact, hasInjection };
