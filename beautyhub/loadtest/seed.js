'use strict';
/* Popula um banco de STAGING com dados sintéticos para o teste de carga (profissionais, serviços, publicações, anúncios).
     LOADTEST_CONFIRM=sim node loadtest/seed.js --pros 2000 --listings 1500 --i-know-this-is-staging
   Usa o mesmo banco do app (DATABASE_URL ou SQLite em DATA_DIR). RECUSA rodar se já existir qualquer conta: nunca mistura dados sintéticos com dados reais. */
const a = process.argv.slice(2), opt = (n, d) => { const i = a.indexOf('--' + n); return i >= 0 ? +a[i + 1] : d; };
(async () => {
  if (process.env.LOADTEST_CONFIRM !== 'sim' || !a.includes('--i-know-this-is-staging')) throw new Error('Confirme que o banco é de STAGING: LOADTEST_CONFIRM=sim e --i-know-this-is-staging');
  const D = require('../lib/db'); await D.init();
  const n = (await D.one('SELECT COUNT(*) AS n FROM accounts')).n; if (n) throw new Error(`O banco já tem ${n} conta(s). Use um banco de staging vazio: recuso misturar com dados reais.`);
  const N = opt('pros', 2000), L = opt('listings', 1500), now = new Date().toISOString(), cidades = [['São Luís', 'MA'], ['São Paulo', 'SP'], ['Fortaleza', 'CE'], ['Recife', 'PE'], ['Belém', 'PA']];
  const t0 = Date.now();
  await D.tx(async () => {
    for (let i = 1; i <= N; i++) {
      const c = cidades[i % 5];
      const id = (await D.run('INSERT INTO accounts(nome,tel,doc,email,obj,papel,pw,created_at) VALUES(?,?,?,?,?,?,?,?)', `Profissional ${i} Silva`, '98999990000', '5299822472' + (i % 10), `p${i}@carga.invalid`, 'divulgar', '', 'scrypt$invalido$invalido', now)).lastInsertRowid;
      await D.run("INSERT INTO setups(account_id,done,photo,rua,num,bairro,cidade,uf,cep,nome_prof,spec,anos,bio,atend,mesmo,dias,abre,fecha,pagto,wa) VALUES(?,1,'',?,?,?,?,?,?,?,?,?,?,?,1,'[2,3,4,5,6]','09:00','18:00','[\"Pix\"]','98999990000')", id, 'Rua A', '10', 'Centro', c[0], c[1], '65000000', 'Lash ' + i, 'Lash Designer', '3 a 5 anos', 'Bio da profissional ' + i + ' com texto razoável para busca.', 'estudio');
      for (let k = 0; k < 3; k++) await D.run('INSERT INTO services(account_id,nome,preco,duracao,pos) VALUES(?,?,?,?,?)', id, ['Volume russo', 'Fio a fio', 'Manutenção'][k], 100 + k * 30, 60, k);
      for (let k = 0; k < 3; k++) await D.run('INSERT INTO posts(account_id,texto,photo,created_at) VALUES(?,?,?,?)', id, `Post ${k} da ${i}`, '', now);
    }
    for (let i = 1; i <= L; i++) await D.run('INSERT INTO listings(owner_id,mod,title,"desc",cat,city,date,status,created_at) VALUES(?,?,?,?,?,?,?,?,?)', 1 + (i % N), 'educacao', 'Curso ' + i, 'Descrição do curso ' + i + ' bem longa', 'Cursos', 'São Luís - MA', '2027-03-01', 'aprovado', now);
  });
  console.log(`Semeado: ${N} profissionais e ${L} anúncios em ${Date.now() - t0} ms (${D.driver}). As contas sintéticas usam e-mails @carga.invalid e senha inválida: ninguém consegue entrar nelas.`);
  await D.close();
})().catch(e => { console.error('ERRO:', e.message); process.exit(1); });
