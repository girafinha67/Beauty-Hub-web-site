'use strict';
/* Apoio aos testes com Redis: sobe/derruba um redis-server próprio do teste (precisa do binário redis-server no PATH). */
const { spawn, spawnSync } = require('node:child_process');
const net = require('node:net');
const HAS_REDIS = !spawnSync('redis-server', ['--version']).error;
const freePort = () => new Promise(res => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function startRedis(port) {
  const p = spawn('redis-server', ['--port', String(port), '--bind', '127.0.0.1', '--save', '', '--appendonly', 'no'], { stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { // espera aceitar conexões
    const ok = await new Promise(r => { const c = net.connect(port, '127.0.0.1').on('connect', () => { c.destroy(); r(true); }).on('error', () => r(false)); });
    if (ok) return p; await sleep(100);
  }
  p.kill(); throw new Error('redis-server não subiu');
}
const stopRedis = p => new Promise(res => { p.once('exit', res); p.kill('SIGKILL'); });
async function until(fn, ms = 8000, step = 100) { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) return false; await sleep(step); } }
module.exports = { HAS_REDIS, freePort, sleep, startRedis, stopRedis, until };
