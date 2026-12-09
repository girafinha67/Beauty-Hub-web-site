'use strict';
/* Login e cadastro com Google e Apple.
   GET  /api/auth/oauth/:provider/start     -> redireciona ao provedor
   GET  /api/auth/oauth/google/callback     -> volta do Google (código na URL)
   POST /api/auth/oauth/apple/callback      -> volta da Apple (form_post, vem de outro site: sem X-BH)
   POST /api/auth/complete                  -> quem entrou por Google/Apple completa nome, telefone, CPF/CNPJ e aceite */
const { R, HttpError, sessionCookie } = require('../lib/http');
const S = require('../lib/security');
const V = require('../lib/validate');
const D = require('../lib/domain');
const cfg = require('../lib/config');
const O = require('../lib/oauth');
const { meJson } = require('../lib/me');

const startLimit = S.limiter(40, 9e5, 'oauth-start'), backLimit = S.limiter(60, 9e5, 'oauth-back'), completeLimit = S.limiter(20, 36e5, 'oauth-complete');
const NO_PW = '!'; // não é um hash válido: a conta só entra pelo provedor (ou depois de definir senha em "Esqueci minha senha")

const back = error => ({ __redirect: `/?oauth_error=${error}#entrar` }), clear = () => O.bindCookie('', 0);
const fail = (ctx, code) => { ctx.setCookie(clear()); return back(code); };

const nameFrom = (claims, userJson) => {
  let n = claims.name;
  if (!n && userJson && userJson.name) n = [userJson.name.firstName, userJson.name.lastName].filter(Boolean).join(' ');
  if (!n) n = claims.email.split('@')[0].replace(/[._-]+/g, ' ');
  return V.str(n.replace(/\s+/g, ' '), 120) || 'Usuária';
};

async function finish(ctx, p, q) {
  if (!O.known(p) || !O.enabled(p)) return fail(ctx, 'naoconfigurado');
  if (!(await backLimit(ctx.ip))) return fail(ctx, 'muitas');
  if (q.error) return fail(ctx, /cancel|denied/i.test(q.error) ? 'cancelado' : 'falhou');
  const st = O.readState(q.state);
  const bound = O.cookieOf(ctx.req.headers.cookie, O.BIND_COOKIE);
  if (!st || st.p !== p || !bound || !O.safeEq(bound, st.n) || !q.code) return fail(ctx, 'sessao');
  let who;
  try { who = await O.exchange(p, q.code, st.n); }
  catch (e) { console.warn(`[oauth] ${p}: ${e.message}`); return fail(ctx, 'falhou'); }

  const ident = await D.one('SELECT account_id FROM identities WHERE provider=? AND sub=?', p, who.sub);
  let acc = ident ? await D.one('SELECT * FROM accounts WHERE id=?', ident.account_id) : null;
  if (!acc) {
    if (!who.email || !who.verified) return fail(ctx, 'sememail');
    const same = await D.one('SELECT * FROM accounts WHERE lower(email)=?', who.email);
    try {
      if (same) {
        if (!cfg.oauthLinkByEmail) return fail(ctx, 'emailexiste'); // evita que alguém que cadastrou o e-mail alheio com senha "herde" a conta
        await D.run('INSERT INTO identities(provider,sub,account_id,email,created_at) VALUES(?,?,?,?,?)', p, who.sub, same.id, who.email, D.now());
        acc = same;
      } else {
        const userJson = (() => { try { return q.user ? JSON.parse(q.user) : null; } catch { return null; } })();
        await D.tx(async () => {
          const r = await D.run('INSERT INTO accounts(nome,tel,doc,email,obj,papel,pw,created_at) VALUES(?,?,?,?,?,?,?,?)', nameFrom(who, userJson), '', '', who.email, 'encontrar', 'Cliente', NO_PW, D.now());
          await D.run('INSERT INTO identities(provider,sub,account_id,email,created_at) VALUES(?,?,?,?,?)', p, who.sub, Number(r.lastInsertRowid), who.email, D.now());
        });
        acc = await D.one('SELECT * FROM accounts WHERE lower(email)=?', who.email);
      }
    } catch (e) { // dois logins iguais ao mesmo tempo: o banco barra o segundo; quem chegou depois só tenta de novo
      if (D.isUnique(e)) return fail(ctx, 'falhou');
      throw e;
    }
  }
  ctx.setCookie(clear());
  ctx.setCookie(sessionCookie(await S.createSession(acc.id), S.SESSION_SEC));
  return { __redirect: '/#home' };
}

R.get('/api/auth/oauth/:provider/start', async ctx => {
  const p = ctx.params.provider;
  if (!O.known(p)) throw new HttpError(404, 'Rota não encontrada.');
  if (!O.enabled(p)) return back('naoconfigurado');
  if (!(await startLimit(ctx.ip))) return back('muitas');
  const s = O.start(p);
  ctx.setCookie(s.cookie);
  return { __redirect: s.url };
});

R.get('/api/auth/oauth/:provider/callback', async ctx => finish(ctx, ctx.params.provider, ctx.query));

R.post('/api/auth/oauth/:provider/callback', { webhook: true, raw: true, max: 64 * 1024 }, async ctx => {
  const f = Object.fromEntries(new URLSearchParams(ctx.body.toString('utf8')));
  return finish(ctx, ctx.params.provider, f);
});

R.post('/api/auth/complete', { auth: true }, async ctx => {
  if (!(await completeLimit(String(ctx.account.id)))) throw new HttpError(429, 'Muitas tentativas. Aguarde um pouco e tente de novo.');
  const acc = ctx.account;
  if (acc.doc) throw new HttpError(409, 'Seu cadastro já está completo.');
  const b = ctx.body, E = {};
  const enc = b.obj !== 'divulgar', obj = enc ? 'encontrar' : 'divulgar';
  const papel = enc ? (['Cliente', 'Aluna ou estudante', 'Profissional de beleza'].includes(b.papel) ? b.papel : 'Cliente') : '';
  const nome = V.str(b.nome, 120), tel = V.digits(b.tel), doc = V.digits(b.doc);
  if (nome.split(/\s+/).filter(Boolean).length < 2 || nome.length < 5) E.nome = 'Informe seu nome completo.';
  if (tel.length < 10 || tel.length > 11) E.tel = 'Informe o telefone com DDD.';
  if (enc ? !V.cpfOk(doc) : !(V.cpfOk(doc) || V.cnpjOk(doc))) E.doc = enc ? 'CPF inválido. Confira os números.' : 'CPF ou CNPJ inválido. Confira os números.';
  if (b.aceite !== true) E.aceite = 'Aceite os termos para continuar.';
  if (Object.keys(E).length) throw new HttpError(422, 'Confira os campos.', E);
  await D.run("UPDATE accounts SET nome=?, tel=?, doc=?, obj=?, papel=? WHERE id=? AND doc=''", nome, V.maskTel(tel), doc, obj, papel, acc.id);
  return await meJson(await D.one('SELECT * FROM accounts WHERE id=?', acc.id));
});
