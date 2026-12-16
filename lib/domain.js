'use strict';
const cache = require('./cache');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const images = require('./images');
const storage = require('./storage');
const cfg = require('./config');
const { one, all, run, tx, now, lock, isUnique } = require('./db');
const { digits } = require('./validate');
const { HttpError, UPLOADS } = require('./http');

const json = (s, d) => { try { return JSON.parse(s); } catch { return d; } };
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/* ---------- tempo (no fuso do negócio) ---------- */
const tzFmt = new Intl.DateTimeFormat('en-CA', { timeZone: cfg.tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function nowLocal() {
  const p = Object.fromEntries(tzFmt.formatToParts(new Date()).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, min: +p.hour * 60 + +p.minute };
}
const toMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const fromMin = n => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
const weekday = d => { const [y, m, dd] = d.split('-').map(Number); return new Date(Date.UTC(y, m - 1, dd)).getUTCDay(); };

/* ---------- planos e permissões ---------- */
const BASE_PERMS = { proc: 0, galeria: false, destaquePerfil: false, avaliacoes: false, agendamento: false, prioridade: false, selo: false, destaqueHome: false, newsletter: false, suporte: false };
let _plans = null; /* planos mudam só por escrita (invalida pela versão) e, por segurança, expiram em 5 s */
async function plansMap() {
  if (_plans && _plans.v === cache.ver && Date.now() - _plans.at < 5000) return _plans.d;
  const v = cache.ver, d = Object.fromEntries((await all('SELECT * FROM plans ORDER BY pos')).map(p => [p.key, { name: p.name, price: p.price, pop: !!p.pop, perms: { ...BASE_PERMS, ...json(p.perms, {}) } }]));
  _plans = { v, at: Date.now(), d };
  return d;
}
const payOk = r => !!r && (r.pay_status === 'isento' || (r.pay_status === 'pago' && !!r.paid_until && r.paid_until > now()));
const regActive = r => !!r && r.status === 'aprovado' && payOk(r);
function permsOf(reg, plans) { return regActive(reg) ? (plans[reg.plan] || { perms: BASE_PERMS }).perms : BASE_PERMS; }
const planAmount = (p, cycle) => Math.round(p.price * (cycle === 'anual' ? 10 : 1) * 100) / 100;

/* ---------- notificações ---------- */
async function notify(accountId, kind, text, link = '') {
  await run('INSERT INTO notifications(account_id,kind,text,link,read,created_at) VALUES(?,?,?,?,0,?)', accountId, kind, text, link, now());
}

/* ---------- profissionais ---------- */
const isProAcc = a => a.obj === 'divulgar' || a.papel === 'Profissional de beleza';
const roundHalf = n => Math.round(n * 10) / 10;

let _base = null;
async function baseData(id) {
  if (!id && _base && _base.v === cache.ver && Date.now() - _base.at < 8000) return _base.d;
  const v = cache.ver;
  const rows = await all(`SELECT a.id, a.nome, a.verified vflag, s.photo, s.banner, s.cidade, s.uf, s.nome_prof, s.spec, s.anos, s.bio, s.atend, s.mesmo, s.w, s.raio,
      s.dias, s.abre, s.fecha, s.pagto, s.wa, s.ig, s.agenda,
      r.status rstatus, r.plan, r.cycle, r.pay_status, r.paid_until
    FROM accounts a JOIN setups s ON s.account_id=a.id LEFT JOIN registrations r ON r.account_id=a.id
    WHERE s.done=1 AND (a.obj='divulgar' OR a.papel='Profissional de beleza') ${id ? '' : "AND a.email NOT LIKE '%@demo.hasbeauty.invalid'"}
      AND EXISTS(SELECT 1 FROM services v WHERE v.account_id=a.id)
      AND NOT EXISTS(SELECT 1 FROM mod_sanctions ms WHERE ms.account_id=a.id AND (ms.revoked_at='' AND (ms.kind='banimento' OR (ms.kind='suspensao' AND ms.ends_at>?)))) ${id ? 'AND a.id=?' : ''}`, now(), ...(id ? [+id | 0] : []));
  const d = { rows, svcs: {}, cover: {}, rate: {} };
  if (rows.length) {
    /* Um perfil só: consulta apenas os dados dele (antes varria serviços, posts e avaliações de toda a base). */
    const one1 = id ? [+id | 0] : null;
    (await all(`SELECT id, account_id, nome, preco, duracao FROM services ${one1 ? 'WHERE account_id=?' : ''} ORDER BY pos, id`, ...(one1 || []))).forEach(s => (d.svcs[s.account_id] = d.svcs[s.account_id] || []).push(s));
    d.cover = Object.fromEntries((one1
      ? await all(`SELECT account_id, photo FROM posts WHERE account_id=? AND photo<>'' AND mod_hidden=0 ORDER BY id DESC LIMIT 1`, ...one1)
      : await all(`SELECT account_id, photo FROM posts WHERE photo<>'' AND id IN (SELECT MAX(id) FROM posts WHERE photo<>'' AND mod_hidden=0 GROUP BY account_id)`)).map(r => [r.account_id, r.photo]));
    d.rate = Object.fromEntries((await all(`SELECT pro_id, AVG(nota) AS avg, COUNT(*) AS n FROM reviews WHERE status='aprovada' ${one1 ? 'AND pro_id=?' : ''} GROUP BY pro_id`, ...(one1 || []))).map(r => [r.pro_id, r]));
  }
  if (!id) _base = { v, at: Date.now(), d };
  return d;
}

async function loadPros({ viewerId = 0, id = 0 } = {}) {
  const plans = await plansMap();
  const { rows, svcs, cover, rate } = await baseData(id);
  if (!rows.length) return [];
  return rows.map(a => {
    const reg = a.plan ? { status: a.rstatus, pay_status: a.pay_status, paid_until: a.paid_until, plan: a.plan } : null;
    const perms = permsOf(reg, plans);
    let list = svcs[a.id] || [];
    if (perms.proc > 0) list = list.slice(0, perms.proc);
    const w = json(a.w, {}), wk = (a.atend === 'domicilio' || a.mesmo) ? a : w;
    const rt = rate[a.id];
    const waD = digits(a.wa);
    return {
      id: 'p' + a.id, acc: a.id,
      name: a.nome_prof || a.nome, role: a.spec || 'Profissional',
      city: `${wk.cidade || a.cidade} - ${wk.uf || a.uf}`,
      services: list.map(s => ({ id: s.id, n: s.nome, p: s.preco, d: s.duracao })),
      rating: perms.avaliacoes && rt ? roundHalf(rt.avg) : 0,
      reviews: perms.avaliacoes && rt ? rt.n : 0,
      verified: !!a.vflag || perms.selo,
      cover: cover[a.id] || '', bio: a.bio, photo: a.photo, banner: a.banner || '', atend: a.atend, raio: a.raio, anos: a.anos,
      dias: json(a.dias, []), abre: a.abre, fecha: a.fecha, pagto: json(a.pagto, []),
      wa: waD ? '55' + waD : '', ig: a.ig, agenda: perms.agendamento ? a.agenda : '',
      own: a.id === viewerId,
      boost: (perms.prioridade ? 1 : 0) + (perms.destaqueHome ? 1 : 0),
      canReview: perms.avaliacoes, galeria: perms.galeria
    };
  });
}

/* ---------- listagens ---------- */
function listingJson(l, viewerId = 0) {
  const n = l.n_int || 0;
  return {
    id: 'l' + l.id, mod: l.mod, title: l.title, desc: l.desc, cat: l.cat, city: l.city, date: l.date || '', end: l.end || '',
    modal: l.modal, nivel: l.nivel, stxt: l.stxt, atend: l.atend, envio: l.envio, marca: l.marca, price: l.price,
    tags: json(l.tags, []), prods: json(l.prods, []), byName: l.byName, featured: !!l.featured,
    going: n, owner: l.owner_id, mine: l.owner_id === viewerId, status: l.status, hidden: !!l.hidden, paused: !!l.paused
  };
}
const LISTING_SQL = `SELECT l.*, COALESCE(r.nome, a.nome) AS "byName",
    (SELECT COUNT(*) FROM interests i WHERE i.listing_id=l.id) AS n_int
  FROM listings l JOIN accounts a ON a.id=l.owner_id LEFT JOIN registrations r ON r.account_id=a.id`;

/* ---------- upload de imagens ---------- */
/* Confere o conteúdo real (não a extensão), remove EXIF/GPS, otimiza (se o sharp estiver instalado) e grava no armazenamento (disco local ou bucket). */
async function saveImage(buf) {
  if (!Buffer.isBuffer(buf) || !buf.length) throw new HttpError(400, 'Envie uma imagem.');
  if (buf.length > 6 * 1024 * 1024) throw new HttpError(413, 'A imagem passa de 6 MB.');
  const r = images.sanitize(buf);
  if (r.error === 'format') throw new HttpError(415, 'Formato não aceito. Use JPG, PNG ou WebP.');
  if (r.error) throw new HttpError(415, 'Imagem inválida ou corrompida. Tente outra foto.');
  let out = r;
  if (cfg.imageOptimize) {
    const o = await images.optimize(r.buf);
    if (o && o.error === 'toolarge') throw new HttpError(413, 'A imagem tem pixels demais. Reduza a resolução e tente de novo.');
    if (o && o.error) throw new HttpError(415, 'Imagem inválida ou corrompida. Tente outra foto.');
    if (o && o.buf.length < r.buf.length) out = o; // só troca se ficar menor
  }
  const name = crypto.randomBytes(16).toString('hex') + '.' + out.ext;
  try { await storage.put(name, out.buf, out.ext); }
  catch (e) { throw new HttpError(503, 'Não foi possível salvar a foto agora. Tente de novo em instantes.'); }
  return '/uploads/' + name;
}
const removeImage = url => storage.remove(url);

module.exports = { json, norm, nowLocal, toMin, fromMin, weekday, BASE_PERMS, plansMap, payOk, regActive, permsOf, planAmount, notify, isProAcc, loadPros, listingJson, LISTING_SQL, saveImage, removeImage, one, all, run, tx, now, lock, isUnique };
