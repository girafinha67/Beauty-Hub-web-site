'use strict';
/* Cliente da Cloudflare Workers AI (REST, só no servidor) e controle da franquia diária de Neurons.
   O token nunca sai daqui: não vai para o front, para o banco nem para o log. */
const D = require('../db');

const env = (k, d) => (process.env[k] !== undefined && process.env[k] !== '' ? process.env[k] : d);
const num = (k, d) => { const n = Number(env(k, d)); return Number.isFinite(n) && n >= 0 ? n : d; };
/* Lido a cada chamada: trocar a variável não exige mudar código (e os testes apontam para um simulador local). */
function config() {
  return {
    account: env('CLOUDFLARE_ACCOUNT_ID', ''), token: env('CLOUDFLARE_API_TOKEN', ''),
    model: env('CF_AI_MODEL', '@cf/meta/llama-3.3-70b-instruct-fp8-fast'),
    base: env('CF_AI_BASE', 'https://api.cloudflare.com/client/v4').replace(/\/$/, ''),
    budget: num('CF_AI_DAILY_NEURONS', 9000),        // margem abaixo dos 10.000 gratuitos
    rateIn: num('CF_AI_NEURONS_IN', 26668),          // Neurons por milhão de tokens (do modelo padrão)
    rateOut: num('CF_AI_NEURONS_OUT', 204805),
    timeoutMs: num('CF_AI_TIMEOUT_MS', 20000)
  };
}
const configured = () => { const c = config(); return !!(c.account && c.token); };

const today = () => new Date().toISOString().slice(0, 10);                    // a franquia zera às 00:00 UTC
const nextReset = () => Date.parse(today() + 'T00:00:00Z') + 864e5 + 60000;
const MAX_OUT = 500;

async function usageRow() {
  await D.run('INSERT INTO mod_usage(day) VALUES(?) ON CONFLICT(day) DO NOTHING', today());
  return D.one('SELECT * FROM mod_usage WHERE day=?', today());
}
async function usage() {
  const c = config(), u = await usageRow();
  return { day: u.day, neurons: Math.round(u.neurons * 10) / 10, budget: c.budget, calls: Number(u.calls), errors: Number(u.errors), blockedUntil: Number(u.blocked_until), model: c.model, configured: configured() };
}

class AiError extends Error {
  /* kind: 'quota' (espera o dia virar) | 'retry' (tenta de novo) | 'config' (credencial/modelo) | 'output' (resposta inútil) */
  constructor(kind, message, retryAt) { super(message); this.kind = kind; this.retryAt = retryAt || 0; }
}

async function complete(messages, schema) {
  const c = config();
  if (!configured()) throw new AiError('config', 'Workers AI sem credenciais (CLOUDFLARE_ACCOUNT_ID e CLOUDFLARE_API_TOKEN).');
  const u = await usageRow();
  if (Number(u.blocked_until) > Date.now()) throw new AiError('quota', 'Franquia diária esgotada.', Number(u.blocked_until));
  const chars = messages.reduce((n, m) => n + m.content.length, 0);
  const estimate = (Math.ceil(chars / 3) * c.rateIn + MAX_OUT * c.rateOut) / 1e6;
  /* Reserva atômica antes de chamar: duas instâncias não estouram o teto juntas. */
  const got = await D.run('UPDATE mod_usage SET neurons=neurons+?, calls=calls+1 WHERE day=? AND neurons+?<=?', estimate, today(), estimate, c.budget);
  if (!got.changes) throw new AiError('quota', 'Teto diário de Neurons atingido.', nextReset());
  const settle = async (real, failed) => D.run('UPDATE mod_usage SET neurons=neurons+?, errors=errors+? WHERE day=?', real - estimate, failed ? 1 : 0, u.day);

  let res, body;
  try {
    res = await fetch(`${c.base}/accounts/${encodeURIComponent(c.account)}/ai/run/${c.model}`, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + c.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages, temperature: 0, max_tokens: MAX_OUT, response_format: { type: 'json_schema', json_schema: schema } }),
      signal: AbortSignal.timeout(c.timeoutMs)
    });
    body = await res.json().catch(() => null);
  } catch (e) { // sem resposta: pode ter sido cobrado, então a reserva fica
    await settle(estimate, true);
    throw new AiError('retry', 'Falha de rede ou tempo esgotado ao falar com a Workers AI.');
  }
  if (!res.ok || !body || body.success === false) {
    const msg = String((body && body.errors && body.errors[0] && body.errors[0].message) || '').slice(0, 200);
    await settle(0, true);
    if (res.status === 429 && /allocation|daily|neuron/i.test(msg)) {
      await D.run('UPDATE mod_usage SET blocked_until=? WHERE day=?', nextReset(), u.day);
      throw new AiError('quota', 'A Cloudflare informou que a franquia do dia acabou.', nextReset());
    }
    if (res.status === 429 || res.status >= 500 || /JSON Mode/i.test(msg)) throw new AiError('retry', `Workers AI respondeu ${res.status}. ${msg}`);
    throw new AiError('config', `Workers AI recusou a chamada (${res.status}). ${msg}`);
  }
  const r = body.result || {};
  const tok = r.usage || {};
  const real = tok.prompt_tokens !== undefined ? (tok.prompt_tokens * c.rateIn + (tok.completion_tokens || 0) * c.rateOut) / 1e6 : estimate;
  await settle(real, false);
  let out = r.response !== undefined ? r.response : r.choices && r.choices[0] && r.choices[0].message && r.choices[0].message.content;
  if (typeof out === 'string') { try { out = JSON.parse(out.replace(/^\s*```(?:json)?|```\s*$/g, '')); } catch { out = null; } }
  if (!out || typeof out !== 'object') throw new AiError('output', 'A IA não devolveu um JSON válido.');
  return { out, neurons: Math.round(real * 100) / 100, model: c.model };
}
module.exports = { complete, config, configured, usage, AiError, nextReset };
