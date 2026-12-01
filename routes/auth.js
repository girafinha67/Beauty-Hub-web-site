'use strict';
const { R, HttpError, sessionCookie } = require('../lib/http');
const S = require('../lib/security');
const V = require('../lib/validate');
const D = require('../lib/domain');
const cfg = require('../lib/config');
const { sendMail } = require('../lib/mail');
const { meJson } = require('../lib/me');

/* Login: só as FALHAS contam (por IP+e-mail, por IP e, num teto maior, só por e-mail contra ataque distribuído). Entrar com a senha certa nunca gasta o limite; antes, o 9º login em 15 min era barrado mesmo com a senha correta. */
const deleteLimit = S.limiter(5, 9e5, 'delete-account'), signupLimit = S.limiter(10, 36e5, 'signup'), loginIp = S.failLimiter(60, 9e5, 'login-fail-ip'), loginMail = S.failLimiter(10, 9e5, 'login-fail-ip-mail'), loginMailAll = S.failLimiter(40, 9e5, 'login-fail-mail'), forgotLimit = S.limiter(5, 36e5, 'forgot');
const EMAIL_NORM = v => String(v || '').trim().toLowerCase();

R.get('/api/me', async ctx => await meJson(ctx.account));

R.post('/api/auth/signup', async ctx => {
  if (!(await signupLimit(ctx.ip))) throw new HttpError(429, 'Muitas tentativas. Aguarde um pouco e tente de novo.');
  const b = ctx.body, E = {};
  const enc = b.obj !== 'divulgar';
  const obj = enc ? 'encontrar' : 'divulgar';
  const papel = enc ? (['Cliente', 'Aluna ou estudante', 'Profissional de beleza'].includes(b.papel) ? b.papel : 'Cliente') : '';
  const nome = V.str(b.nome, 120), email = EMAIL_NORM(b.email), tel = V.digits(b.tel), doc = V.digits(b.doc);
  if (nome.split(/\s+/).filter(Boolean).length < 2 || nome.length < 5) E.nome = 'Informe seu nome completo.';
  if (tel.length < 10 || tel.length > 11) E.tel = 'Informe o telefone com DDD.';
  if (enc ? !V.cpfOk(doc) : !(V.cpfOk(doc) || V.cnpjOk(doc))) E.doc = enc ? 'CPF inválido. Confira os números.' : 'CPF ou CNPJ inválido. Confira os números.';
  if (!V.emailOk(email)) E.email = 'Informe um e-mail válido, como nome@email.com.';
  else if (await D.one('SELECT 1 FROM accounts WHERE lower(email)=?', email)) E.email = 'Este e-mail já tem cadastro. Volte e entre na sua conta.';
  if (!V.senhaOk(b.senha)) E.senha = 'A senha precisa de 8 caracteres, um número e um caractere especial.';
  if (b.aceite !== true) E.aceite = 'Aceite os termos para continuar.';
  if (Object.keys(E).length) throw new HttpError(422, 'Confira os campos.', E);
  let r;
  try {
    r = await D.run('INSERT INTO accounts(nome,tel,doc,email,obj,papel,pw,created_at) VALUES(?,?,?,?,?,?,?,?)',
      nome, V.maskTel(tel), doc, email, obj, papel, await S.hashPassword(b.senha), D.now());
  } catch (e) { // dois cadastros com o mesmo e-mail ao mesmo tempo: o banco barra o segundo
    if (D.isUnique(e)) throw new HttpError(422, 'Confira os campos.', { email: 'Este e-mail já tem cadastro. Volte e entre na sua conta.' });
    throw e;
  }
  const t = await S.createSession(Number(r.lastInsertRowid));
  ctx.setCookie(sessionCookie(t, S.SESSION_SEC));
  return await meJson(await D.one('SELECT * FROM accounts WHERE id=?', Number(r.lastInsertRowid)));
});

R.post('/api/auth/login', async ctx => {
  const email = EMAIL_NORM(ctx.body.email), pw = typeof ctx.body.senha === 'string' ? ctx.body.senha : '';
  const kIp = ctx.ip, kIm = ctx.ip + '|' + email, kM = email;
  if ((await loginIp.blocked(kIp)) || (await loginMail.blocked(kIm)) || (await loginMailAll.blocked(kM))) throw new HttpError(429, 'Muitas tentativas erradas. Aguarde alguns minutos.');
  if (!V.emailOk(email) || !pw) throw new HttpError(400, 'Informe seu e-mail e sua senha.');
  if (pw.length > 200) throw new HttpError(401, 'E-mail ou senha incorretos.'); // senha gigante não vale CPU de hash
  const failed = async () => { await Promise.all([loginIp.fail(kIp), loginMail.fail(kIm), loginMailAll.fail(kM)]); throw new HttpError(401, 'E-mail ou senha incorretos.'); };
  const acc = await D.one('SELECT * FROM accounts WHERE lower(email)=?', email);
  if (!acc) { await S.burnTime(pw); return await failed(); }
  /* Teclado do celular costuma deixar um espaço no fim (ou no começo) ao colar ou completar a senha: se com o espaço não bate, tenta sem ele. */
  let ok = await S.verifyPassword(pw, acc.pw), used = pw;
  if (!ok && pw.trim() && pw.trim() !== pw && await S.verifyPassword(pw.trim(), acc.pw)) { ok = true; used = pw.trim(); }
  if (!ok) return await failed();
  await Promise.all([loginMail.clear(kIm), loginMailAll.clear(kM)]);
  if (S.needsRehash(acc.pw)) { // hash antigo ou de custo menor: regrava no custo atual (a senha acabou de ser conferida; falhar aqui não impede o login)
    try { await D.run('UPDATE accounts SET pw=? WHERE id=? AND pw=?', await S.hashPassword(used), acc.id, acc.pw); } catch { /* tenta no próximo login */ }
  }
  ctx.setCookie(sessionCookie(await S.createSession(acc.id), S.SESSION_SEC));
  return await meJson(acc);
});

R.post('/api/auth/logout', async ctx => {
  await S.destroySession(ctx.sid);
  ctx.setCookie(sessionCookie('', 0));
  return { ok: true };
});

R.post('/api/auth/forgot', async ctx => {
  const email = EMAIL_NORM(ctx.body.email);
  if (!V.emailOk(email)) throw new HttpError(400, 'Informe um e-mail válido.');
  if (!(await forgotLimit(ctx.ip)) || !(await forgotLimit('m:' + email))) throw new HttpError(429, 'Muitas tentativas. Tente de novo mais tarde.');
  const acc = await D.one('SELECT * FROM accounts WHERE lower(email)=?', email);
  if (acc) {
    const t = S.token();
    await D.run('DELETE FROM reset_tokens WHERE account_id=?', acc.id);
    await D.run('INSERT INTO reset_tokens(token_hash,account_id,expires_at) VALUES(?,?,?)', S.sha(t), acc.id, Date.now() + 36e5);
    await sendMail({ to: acc.email, subject: 'Redefinir sua senha no HAS BEAUTY',
      text: `Olá, ${acc.nome.split(' ')[0]}!\n\nPara escolher uma nova senha, abra o link abaixo (vale por 1 hora):\n${cfg.baseUrl}/?reset=${t}\n\nSe não foi você, ignore este e-mail.` });
  }
  return { ok: true }; // mesma resposta exista a conta ou não
});

R.post('/api/auth/reset', async ctx => {
  const t = typeof ctx.body.token === 'string' ? ctx.body.token : '';
  if (!V.senhaOk(ctx.body.senha)) throw new HttpError(422, 'A nova senha precisa de 8 caracteres, um número e um caractere especial.');
  const row = await D.one('SELECT * FROM reset_tokens WHERE token_hash=?', S.sha(t));
  if (!row || row.expires_at < Date.now()) throw new HttpError(400, 'Link inválido ou vencido. Peça um novo.');
  const pw = await S.hashPassword(ctx.body.senha);
  await D.tx(async () => {
    await D.run('UPDATE accounts SET pw=? WHERE id=?', pw, row.account_id);
    await D.run('DELETE FROM reset_tokens WHERE account_id=?', row.account_id);
    await D.run('DELETE FROM sessions WHERE account_id=?', row.account_id);
  });
  return { ok: true };
});

R.post('/api/me/delete', { auth: true }, async ctx => {
  const acc = ctx.account;
  if (!(await deleteLimit(String(acc.id)))) throw new HttpError(429, 'Muitas tentativas. Aguarde alguns minutos.'); // quem sequestrar uma sessão não adivinha a senha aqui
  if (acc.pw === '!') { // conta criada por Google/Apple, sem senha: confirma digitando o e-mail da conta
    if (String(ctx.body.confirmEmail || '').trim().toLowerCase() !== String(acc.email).toLowerCase()) throw new HttpError(403, 'E-mail incorreto.');
  } else if (!(await S.verifyPassword(String(ctx.body.senha || ''), acc.pw))) throw new HttpError(403, 'Senha incorreta.');
  const s = await D.one('SELECT photo, banner FROM setups WHERE account_id=?', acc.id); // (antes só buscava photo e o banner ficava órfão)
  const files = [];
  if (s) files.push(s.photo, s.banner);
  for (const p of await D.all('SELECT file FROM photos WHERE account_id=?', acc.id)) files.push(p.file);
  for (const p of await D.all('SELECT photo FROM posts WHERE account_id=?', acc.id)) files.push(p.photo);
  await D.run('DELETE FROM accounts WHERE id=?', acc.id); // apaga em cascata tudo da conta
  await Promise.all(files.map(f => D.removeImage(f))); // só depois do banco; remove() não lança (falha vira log)
  ctx.setCookie(sessionCookie('', 0));
  return { ok: true };
});
