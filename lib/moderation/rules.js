'use strict';
/* Regras da plataforma e política de punição. Os padrões vêm dos Termos de uso; a administradora ajusta pelo painel (tabela mod_settings). */
const D = require('../db');

const SEVERITY = ['leve', 'media', 'grave'];
const DEFAULTS = {
  mode: 'automatico',            // 'automatico' aplica casos leves/médios claros; 'assistido' só recomenda
  minConfidence: 0.85,
  autoMaxDays: 3,                // maior suspensão que a IA aplica sozinha (0 = só advertência)
  windowDays: 180,               // punições mais antigas que isso não contam para reincidência
  appealDays: 30,
  ladder: [0, 3, 15, -1],        // 0 = advertência, N = suspensão de N dias, -1 = banimento
  rules: [
    { id: 'spam', title: 'Spam ou propaganda indevida', severity: 'leve', text: 'Divulgação repetitiva, fora de lugar ou não solicitada, correntes e links sem relação com o mercado da beleza.' },
    { id: 'ofensa', title: 'Ofensa ou desrespeito', severity: 'media', text: 'Xingamentos, humilhação ou ataques pessoais contra outra pessoa. Crítica educada a um serviço não é ofensa.' },
    { id: 'falsidade', title: 'Informação falsa ou enganosa', severity: 'media', text: 'Afirmações enganosas sobre serviço, produto, evento ou profissional, e avaliações falsas. Opinião negativa não é falsidade.' },
    { id: 'golpe', title: 'Golpe ou fraude', severity: 'grave', text: 'Pedido de pagamento antecipado suspeito, roubo de dados, identidade falsa ou venda inexistente.' },
    { id: 'odio', title: 'Discriminação, assédio ou ameaça', severity: 'grave', text: 'Discurso de ódio, discriminação, assédio, conteúdo sexual não solicitado ou ameaça.' },
    { id: 'ilegal', title: 'Conteúdo ilegal ou perigoso', severity: 'grave', text: 'Qualquer conteúdo que viole a lei ou coloque alguém em risco, incluindo exploração de menores.' }
  ]
};
async function get() {
  const row = await D.one(`SELECT value FROM mod_settings WHERE key='policy'`);
  let saved = {}; if (row) { try { saved = JSON.parse(row.value); } catch { saved = {}; } }
  return { ...DEFAULTS, ...saved };
}
/* Valida o que vem do painel. Devolve { policy } ou { error }. */
function check(b, cur) {
  const p = { ...cur };
  const int = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
  if (b.mode !== undefined) { if (!['automatico', 'assistido'].includes(b.mode)) return { error: 'Modo inválido.' }; p.mode = b.mode; }
  if (b.minConfidence !== undefined) { if (!(typeof b.minConfidence === 'number' && b.minConfidence >= 0.7 && b.minConfidence <= 1)) return { error: 'A confiança mínima vai de 0,70 a 1.' }; p.minConfidence = b.minConfidence; }
  if (b.autoMaxDays !== undefined) { if (!int(b.autoMaxDays, 0, 7)) return { error: 'A IA pode suspender sozinha por no máximo 7 dias.' }; p.autoMaxDays = b.autoMaxDays; }
  if (b.windowDays !== undefined) { if (!int(b.windowDays, 30, 730)) return { error: 'A janela de reincidência vai de 30 a 730 dias.' }; p.windowDays = b.windowDays; }
  if (b.appealDays !== undefined) { if (!int(b.appealDays, 7, 90)) return { error: 'O prazo de contestação vai de 7 a 90 dias.' }; p.appealDays = b.appealDays; }
  if (b.ladder !== undefined) {
    if (!Array.isArray(b.ladder) || b.ladder.length < 1 || b.ladder.length > 8 || !b.ladder.every(n => int(n, -1, 365))) return { error: 'Escala de punições inválida.' };
    p.ladder = b.ladder;
  }
  if (b.rules !== undefined) {
    const ok = Array.isArray(b.rules) && b.rules.length >= 1 && b.rules.length <= 20 && b.rules.every(r => r && /^[a-z0-9_-]{2,30}$/.test(r.id) && SEVERITY.includes(r.severity)
      && typeof r.title === 'string' && r.title.trim() && r.title.length <= 80 && typeof r.text === 'string' && r.text.trim() && r.text.length <= 400);
    if (!ok || new Set(b.rules.map(r => r.id)).size !== b.rules.length) return { error: 'Regras inválidas: cada uma precisa de id único, título, texto e gravidade.' };
    p.rules = b.rules.map(r => ({ id: r.id, title: r.title.trim(), text: r.text.trim(), severity: r.severity }));
  }
  return { policy: p };
}
async function save(policy) {
  await D.run(`INSERT INTO mod_settings(key,value) VALUES('policy',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, JSON.stringify(policy));
}
/* Próxima punição proporcional: a gravidade define o degrau inicial e cada punição vigente na janela sobe um degrau. */
function penaltyFor(policy, severity, strikes) {
  const i = Math.min(policy.ladder.length - 1, Math.max(0, SEVERITY.indexOf(severity)) + strikes);
  const d = policy.ladder[i];
  return d < 0 ? { kind: 'banimento', days: 0 } : d === 0 ? { kind: 'advertencia', days: 0 } : { kind: 'suspensao', days: d };
}
module.exports = { get, check, save, penaltyFor, DEFAULTS, SEVERITY };
