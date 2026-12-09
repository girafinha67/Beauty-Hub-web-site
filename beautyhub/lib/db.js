'use strict';
/* Camada de dados única do HAS BEAUTY. Toda consulta é assíncrona:
     await one(sql, ...params)  -> linha ou undefined      await all(...) -> lista
     await run(...)             -> { changes, lastInsertRowid }
     await tx(async () => {...}) -> transação; dentro dela, one/all/run usam sozinhos a conexão da transação.
   Escreva SQL com "?" e que rode nos dois bancos (SQLite é o padrão; PostgreSQL quando há DATABASE_URL). */
const { AsyncLocalStorage } = require('node:async_hooks');
const fs = require('node:fs');
const path = require('node:path');
const cfg = require('./config');

const driver = cfg.databaseUrl ? require('./db-pg') : require('./db-sqlite');
const als = new AsyncLocalStorage();
const cur = () => als.getStore() || driver;

const one = (sql, ...p) => cur().one(sql, ...p);
const all = (sql, ...p) => cur().all(sql, ...p);
const run = (sql, ...p) => cur().run(sql, ...p);
function tx(fn) {
  const t = als.getStore();
  if (t) return fn(t); // já dentro de uma transação: participa dela
  return driver.tx(c => als.run(c, () => fn(c)));
}
/* Trava por chave até o fim da transação (impede duas requisições de agendarem o mesmo horário ao mesmo tempo). No SQLite a transação já é exclusiva. */
/* Roda fn com o banco só para ela (SQLite). No PostgreSQL não há o que travar. */
const exclusive = fn => driver.exclusive ? driver.exclusive(fn) : fn(null);
const lock = async key => { const t = als.getStore(); if (t && t.lock) await t.lock(key); };
const now = () => new Date().toISOString();
const isUnique = e => !!e && (e.code === '23505' || /UNIQUE constraint failed/i.test(String(e.message)));

let ready = null;
function init() {
  ready = ready || (async () => {
    try { fs.mkdirSync(path.join(cfg.dataDir, 'uploads'), { recursive: true }); } catch { /* disco somente leitura (Vercel): sem imagens locais */ } // enquanto as imagens ficam em disco local
    await driver.init();
    if (!(await one('SELECT 1 FROM plans LIMIT 1'))) { // planos iniciais (configuração editável no painel admin, não é conteúdo de exemplo)
      const off = { galeria: false, destaquePerfil: false, avaliacoes: false, agendamento: false, prioridade: false, selo: false, destaqueHome: false, newsletter: false, suporte: false };
      const defs = [
        ['basico', 'Básico', 49.9, 0, { proc: 5, ...off }],
        ['profissional', 'Profissional', 79.9, 1, { proc: 0, ...off, galeria: true, destaquePerfil: true, avaliacoes: true, agendamento: true, prioridade: true }],
        ['premium', 'Premium', 129.9, 0, { proc: 0, galeria: true, destaquePerfil: true, avaliacoes: true, agendamento: true, prioridade: true, selo: true, destaqueHome: true, newsletter: true, suporte: true }]
      ];
      for (const [i, [k, n, p, pop, perms]] of defs.entries())
        await run('INSERT INTO plans(key,name,price,pop,perms,pos) VALUES(?,?,?,?,?,?) ON CONFLICT(key) DO NOTHING', k, n, p, pop, JSON.stringify(perms), i);
    }
  })();
  return ready;
}

module.exports = { one, all, run, tx, lock, exclusive, now, init, isUnique, driver: driver.name, raw: () => driver.raw(), stats: () => driver.stats(), stmtCacheSize: () => driver.stmtCacheSize(), close: () => driver.close() };
