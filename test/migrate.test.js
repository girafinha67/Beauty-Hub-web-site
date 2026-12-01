'use strict';
/* Migração SQLite -> PostgreSQL -> SQLite. Só roda com PostgreSQL (node test/run-pg.js); sem DATABASE_URL os testes são pulados. */
/* helpers primeiro: ele define um DATA_DIR temporário ANTES de a configuração ser lida (senão os testes gravariam em data/ do projeto). */
require('./helpers');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DDL } = require('../lib/schema-sqlite');
const ROOT = path.join(__dirname, '..'), SKIP = !process.env.DATABASE_URL && 'precisa de PostgreSQL (node test/run-pg.js)';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bhmig-'));
const TOKEN = 'token-de-migracao-0123456789-0123456789-0123456789';
const cli = (script, args) => { const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(ROOT, 'scripts', script), ...args], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, PG_SSL: 'disable' } }); return { code: r.status, out: (r.stdout || '') + (r.stderr || '') }; };
const pgq = async (sql, p = []) => { const pg = require('pg'); pg.types.setTypeParser(20, Number); const c = new pg.Client({ connectionString: process.env.DATABASE_URL }); await c.connect(); try { return (await c.query(sql, p)).rows; } finally { await c.end(); } };

function seed(file, { withBanner = true } = {}) {
  const db = new DatabaseSync(file); db.exec('PRAGMA foreign_keys=ON'); db.exec(DDL); db.exec('CREATE TABLE IF NOT EXISTS job_marks(key TEXT PRIMARY KEY, at TEXT NOT NULL)');
  if (withBanner) db.exec("ALTER TABLE setups ADD COLUMN banner TEXT NOT NULL DEFAULT ''");
  const t = '2026-03-01T10:00:00.000Z', r = (sql, ...p) => db.prepare(sql).run(...p);
  const nomes = ['Zé "O\'Brien" Açaí 😀', 'Helena Duarte', 'Ana Cliente'];
  nomes.forEach((n, i) => r('INSERT INTO accounts(id,nome,tel,doc,email,obj,papel,role,pw,verified,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)', i + 1, n, '(41) 99999-000' + i, '5299822472' + i, `u${i}@x.com`, i === 2 ? 'encontrar' : 'divulgar', i === 2 ? 'Cliente' : '', i === 1 ? 'admin' : 'user', 'scrypt$x$y', i === 0 ? 1 : 0, t));
  [['basico', 'Básico', 49.9, 0, 0], ['profissional', 'Profissional', 79.9, 1, 1]].forEach(([k, n, p, pop, pos]) => r('INSERT INTO plans(key,name,price,pop,perms,pos) VALUES(?,?,?,?,?,?)', k, n, p, pop, '{"proc":5,"galeria":true}', pos));
  r('INSERT INTO sessions(token_hash,account_id,expires_at,created_at) VALUES(?,?,?,?)', crypto.createHash('sha256').update(TOKEN).digest('hex'), 3, 1893456000000, 1767225600000);
  r('INSERT INTO reset_tokens(token_hash,account_id,expires_at) VALUES(?,?,?)', 'abc', 3, 1893456000000);
  const cols = withBanner ? ',banner' : '';
  r(`INSERT INTO setups(account_id,done,photo,rua,num,bairro,cidade,uf,cep,lat,lng,pref,nome_prof,spec,anos,bio,atend,mesmo,dias,abre,fecha,pagto,wa,updated_at${cols}) VALUES(?,1,'/uploads/a.jpg','Rua Açaí','10','Centro','Curitiba','PR','80000000',?,?,'["Lash"]','Zé Lash','Lash Designer','3 a 5 anos','Bio com acento e emoji 💅','estudio',1,'[1,2,3]','08:00','18:00','["Pix"]','41999990000',?${withBanner ? ",'/uploads/b.jpg'" : ''})`, 1, -25.4284, -49.2733, t);
  r('INSERT INTO setups(account_id,done) VALUES(3,0)');
  r('INSERT INTO services(id,account_id,nome,preco,duracao,pos) VALUES(?,?,?,?,?,?)', 1, 1, 'Volume russo', 260, 120, 0); r('INSERT INTO services(id,account_id,nome,preco,duracao,pos) VALUES(?,?,?,?,?,?)', 2, 1, 'Fio a fio', 49.9, 60, 1);
  r('INSERT INTO photos(id,account_id,file,created_at) VALUES(1,1,?,?)', '/uploads/g.jpg', t);
  r('INSERT INTO registrations(id,account_id,tipo,nome,descricao,plan,cycle,status,pay_status,paid_until,created_at,updated_at) VALUES(1,1,?,?,?,?,?,?,?,?,?,?)', 'profissional', 'Zé Lash', '', 'profissional', 'mensal', 'aprovado', 'pago', '2027-01-01T00:00:00.000Z', t, t);
  r('INSERT INTO payments(id,registration_id,mp_payment_id,amount,created_at) VALUES(1,1,?,?,?)', '123456789', 79.9, t);
  r('INSERT INTO listings(id,owner_id,mod,title,desc,cat,city,date,end,modal,nivel,price,tags,prods,status,featured,hidden,created_at) VALUES(1,1,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)', 'educacao', 'Curso de lash', 'Descrição com "aspas" e \\ barra', 'Cursos', 'Curitiba - PR', '2027-02-01', null, 'Online', 'Iniciante', null, '["a","b"]', '[]', 'aprovado', 1, 0, t);
  r('INSERT INTO listings(id,owner_id,mod,title,desc,cat,city,date,end,price,status,created_at) VALUES(2,2,?,?,?,?,?,?,?,?,?,?)', 'eventos', 'Feira', 'Feira de beleza e cílios', 'Feira', 'São Paulo - SP', '2027-03-01', '2027-03-03', 120.5, 'pendente', t);
  r("INSERT INTO favorites(account_id,ref) VALUES(3,'p1')"); r('INSERT INTO follows(account_id,pro_id) VALUES(3,1)'); r('INSERT INTO interests(account_id,listing_id) VALUES(3,1)');
  r('INSERT INTO appointments(id,client_id,pro_id,service,price,duration,date,time,status,created_at,updated_at) VALUES(1,3,1,?,?,?,?,?,?,?,?)', 'Volume russo', 260, 120, '2027-01-10', '10:00', 'concluido', t, t);
  r('INSERT INTO reviews(id,appointment_id,pro_id,author_id,nota,texto,status,created_at) VALUES(1,1,1,3,5,?,?,?)', 'Perfeito! 😍', 'aprovada', t);
  r('INSERT INTO conversations(id,a_id,b_id,last_at) VALUES(1,1,3,?)', t);
  r('INSERT INTO messages(id,conv_id,sender_id,body,created_at,read_at) VALUES(1,1,3,?,?,NULL)', 'Oi, tem horário?', t); r('INSERT INTO messages(id,conv_id,sender_id,body,created_at,read_at) VALUES(2,1,1,?,?,?)', 'Tenho sim', t, t);
  r('INSERT INTO notifications(id,account_id,kind,text,link,read,created_at) VALUES(1,1,?,?,?,0,?)', 'follow', 'Ana começou a seguir você.', '', t);
  r('INSERT INTO groups(id,name,creator_id,created_at) VALUES(1,?,1,?)', 'Lash Designers SP', t); r('INSERT INTO group_members(group_id,account_id) VALUES(1,1)'); r('INSERT INTO group_members(group_id,account_id) VALUES(1,3)');
  r('INSERT INTO threads(id,author_id,question,tag,created_at) VALUES(1,3,?,?,?)', 'Qual cola vocês usam?', 'Geral', t); r('INSERT INTO replies(id,thread_id,author_id,body,created_at) VALUES(1,1,1,?,?)', 'Uso a de secagem rápida.', t);
  r('INSERT INTO posts(id,account_id,texto,photo,created_at) VALUES(1,1,?,?,?)', 'Trabalho novo', '', t);
  r('INSERT INTO job_marks(key,at) VALUES(?,?)', 'plan-soon:1:x', t);
  db.close();
}
const SRC = path.join(tmp, 'origem.db');

test('migração: prepara esquema e simula (dry-run) sem gravar nada', { skip: SKIP }, async () => {
  seed(SRC);
  assert.equal(cli('db-migrate.js', ['status']).code, 0);
  let r = cli('db-migrate.js', ['up']); assert.equal(r.code, 0, r.out); assert.match(r.out, /001_init/);
  assert.match(cli('db-migrate.js', ['up']).out, /já está atualizado/);
  assert.equal(cli('db-migrate.js', ['down']).code, 1, 'down exige --yes');
  r = cli('db-copy.js', ['sqlite-to-pg', '--sqlite', SRC, '--dry-run']); assert.equal(r.code, 0, r.out); assert.match(r.out, /SIMULAÇÃO OK/);
  assert.equal((await pgq('SELECT COUNT(*) AS n FROM accounts'))[0].n, 0, 'dry-run não deixa nada');
});

test('migração: cópia real confere por tabela, recusa destino cheio e acerta as sequências', { skip: SKIP }, async () => {
  let r = cli('db-copy.js', ['sqlite-to-pg', '--sqlite', SRC]); assert.equal(r.code, 0, r.out); assert.match(r.out, /MIGRAÇÃO CONCLUÍDA/); assert.doesNotMatch(r.out, /DIFERE/);
  assert.equal((await pgq('SELECT COUNT(*) AS n FROM accounts'))[0].n, 3);
  const l = (await pgq('SELECT "desc", "end", price FROM listings ORDER BY id'));
  assert.equal(l[0].desc, 'Descrição com "aspas" e \\ barra'); assert.equal(l[0].end, null); assert.equal(l[1].end, '2027-03-03'); assert.equal(l[1].price, 120.5);
  assert.equal((await pgq("SELECT nome FROM accounts WHERE id=1"))[0].nome, 'Zé "O\'Brien" Açaí 😀');
  assert.equal((await pgq('SELECT expires_at FROM sessions'))[0].expires_at, 1893456000000);
  assert.equal((await pgq('SELECT preco FROM services WHERE id=2'))[0].preco, 49.9);
  r = cli('db-copy.js', ['sqlite-to-pg', '--sqlite', SRC]); assert.equal(r.code, 1); assert.match(r.out, /não está vazio/);
  const id = (await pgq("INSERT INTO accounts(nome,tel,doc,email,pw,created_at) VALUES('N','1','1','novo@x.com','x','t') RETURNING id"))[0].id; assert.equal(id, 4, 'a sequência continua depois do maior id migrado');
  await pgq('DELETE FROM accounts WHERE id=4');
  r = cli('db-copy.js', ['verify', '--sqlite', SRC]); assert.equal(r.code, 0, r.out); assert.match(r.out, /Bancos idênticos/);
});

test('migração: a verificação percebe diferença de conteúdo', { skip: SKIP }, async () => {
  await pgq("UPDATE accounts SET nome='Adulterado' WHERE id=2");
  let r = cli('db-copy.js', ['verify', '--sqlite', SRC]); assert.equal(r.code, 1); assert.match(r.out, /DIFERE\s+accounts/); assert.match(r.out, /conteúdo diferente/);
  await pgq("UPDATE accounts SET nome='Helena Duarte' WHERE id=2");
  await pgq("DELETE FROM messages WHERE id=2");
  r = cli('db-copy.js', ['verify', '--sqlite', SRC]); assert.equal(r.code, 1); assert.match(r.out, /DIFERE\s+messages/);
  await pgq("INSERT INTO messages(id,conv_id,sender_id,body,created_at,read_at) VALUES(2,1,1,'Tenho sim','2026-03-01T10:00:00.000Z','2026-03-01T10:00:00.000Z')");
  assert.equal(cli('db-copy.js', ['verify', '--sqlite', SRC]).code, 0);
});

test('migração: cópia de volta para SQLite (rollback com dados novos) e recusa sobrescrever', { skip: SKIP }, async () => {
  const OUT = path.join(tmp, 'volta.db');
  await pgq("INSERT INTO threads(author_id,question,tag,created_at) VALUES(3,'Pergunta feita depois da migração?','Geral','2026-04-01T00:00:00.000Z')");
  let r = cli('db-copy.js', ['pg-to-sqlite', '--out', OUT]); assert.equal(r.code, 0, r.out); assert.match(r.out, /Cópia de volta concluída/);
  const db = new DatabaseSync(OUT, { readOnly: true });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM accounts').get().n, 3); assert.equal(db.prepare('SELECT COUNT(*) n FROM threads').get().n, 2, 'dados criados depois da migração voltam');
  assert.equal(db.prepare('SELECT desc FROM listings WHERE id=1').get().desc, 'Descrição com "aspas" e \\ barra'); assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok'); db.close();
  assert.equal(fs.existsSync(OUT + '.tmp'), false);
  r = cli('db-copy.js', ['pg-to-sqlite', '--out', OUT]); assert.equal(r.code, 1); assert.match(r.out, /já existe/);
  r = cli('db-copy.js', ['verify', '--sqlite', OUT]); assert.equal(r.code, 0, r.out);
  await pgq("DELETE FROM threads WHERE question LIKE 'Pergunta feita%'");
});

test('migração: recusa origem com registros órfãos, texto com NUL e coluna que se perderia', { skip: SKIP }, async () => {
  const BAD = path.join(tmp, 'orfao.db'); seed(BAD);
  let d = new DatabaseSync(BAD); d.exec('PRAGMA foreign_keys=OFF'); d.prepare('INSERT INTO services(account_id,nome,preco,duracao,pos) VALUES(999,?,?,?,0)').run('Fantasma', 10, 30); d.close();
  let r = cli('db-copy.js', ['sqlite-to-pg', '--sqlite', BAD, '--dry-run']); assert.equal(r.code, 1); assert.match(r.out, /órfãos/);
  const NUL = path.join(tmp, 'nul.db'); seed(NUL); d = new DatabaseSync(NUL); d.prepare('UPDATE posts SET texto=? WHERE id=1').run('a\u0000b'); d.close();
  r = cli('db-copy.js', ['sqlite-to-pg', '--sqlite', NUL, '--dry-run']); assert.equal(r.code, 1); assert.match(r.out, /NUL em posts\.texto/);
  const EXTRA = path.join(tmp, 'extra.db'); seed(EXTRA); d = new DatabaseSync(EXTRA); d.exec('ALTER TABLE posts ADD COLUMN segredo TEXT'); d.close();
  r = cli('db-copy.js', ['sqlite-to-pg', '--sqlite', EXTRA, '--dry-run']); assert.equal(r.code, 1); assert.match(r.out, /não tem em "posts": segredo/);
});

test('migração: banco antigo sem a coluna banner migra (com aviso) e a aplicação sobe em cima do banco migrado', { skip: SKIP }, async () => {
  await pgq('TRUNCATE accounts, plans, job_marks CASCADE');
  const OLD = path.join(tmp, 'antigo.db'); seed(OLD, { withBanner: false });
  let r = cli('db-copy.js', ['sqlite-to-pg', '--sqlite', OLD]); assert.equal(r.code, 0, r.out); assert.match(r.out, /aviso: "setups" não tem banner/);
  const { boot } = require('./helpers'); const T = await boot();
  try {
    const pros = await (await fetch(T.base + '/api/pros', { headers: { 'X-BH': '1' } })).json();
    assert.equal(pros.items.length, 1); assert.equal(pros.items[0].name, 'Zé Lash'); assert.equal(pros.items[0].reviews, 0, 'sem avaliação visível: o plano do teste não inclui avaliações');
    const me = await (await fetch(T.base + '/api/me', { headers: { 'X-BH': '1', Cookie: 'bh_sid=' + TOKEN } })).json();
    assert.equal(me.account.nome, 'Ana Cliente', 'a sessão migrada continua valendo'); assert.deepEqual(me.favs, ['p1']);
    const l = await (await fetch(T.base + '/api/listings?mod=educacao', { headers: { 'X-BH': '1' } })).json();
    assert.equal(l.items[0].desc, 'Descrição com "aspas" e \\ barra'); assert.equal(l.items[0].going, 1);
  } finally { T.server.close(); }
});
