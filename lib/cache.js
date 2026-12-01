'use strict';
/* Versão dos dados públicos. Sobe a cada escrita bem-sucedida e invalida os caches de leitura.
   - ver:    contador local; os caches de cada processo guardam a versão em que foram criados.
   - shared: contador global no Redis; entra no nome das chaves do cache compartilhado.
   Com Redis, toda escrita (INCR + aviso por pub/sub) invalida todas as instâncias em milissegundos. Se uma mensagem se perder (Redis fora do ar),
   a confirmação a cada 2 s e a expiração curta (TTL) das entradas limitam a defasagem. Sem Redis, só a versão local existe, como antes. */
const R = require('./redis');
const c = { ver: 1, shared: 0, bump, resync, start };

async function bump() {
  c.ver++;
  const n = await R.cmd(cl => cl.incr(R.P + 'ver'));
  if (typeof n === 'number') { c.shared = n; R.cmd(cl => cl.publish(R.P + 'inval', R.INSTANCE + ':' + n)); }
}
async function resync() {
  const n = await R.cmd(cl => cl.get(R.P + 'ver'));
  if (n === undefined) return;
  const v = Number(n || 0);
  if (v !== c.shared) { c.shared = v; c.ver++; }
}
let timer = null;
function start() {
  if (timer || !R.st.enabled) return;
  R.on('inval', msg => { const [inst, n] = String(msg).split(':'); if (inst !== R.INSTANCE) { c.shared = Number(n); c.ver++; } });
  R.onReady(() => { c.ver++; resync(); }); // ao (re)conectar pode ter perdido avisos: descarta o que está em memória
  timer = setInterval(resync, 2000); timer.unref();
  resync();
}
module.exports = c;
