'use strict';
/* Avisos por WhatsApp e SMS (confirmação de agendamento). Usa a API do Twilio quando TWILIO_SID/TWILIO_TOKEN existem;
   sem isso, escreve a mensagem no log (modo desenvolvimento). Nunca derruba a requisição: falhas só vão para o log. */
const cfg = require('./config');
const { digits } = require('./validate');

const e164 = tel => { const d = digits(tel); if (d.length === 10 || d.length === 11) return '+55' + d; if (d.length >= 12 && d.startsWith('55')) return '+' + d; return ''; };

async function twilio(to, from, body) {
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${cfg.twilioSid}/Messages.json`, {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(cfg.twilioSid + ':' + cfg.twilioToken).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ To: to, From: from, Body: body })
  });
  if (!r.ok) console.error('[aviso] Twilio falhou', r.status, (await r.text()).slice(0, 200));
  return r.ok;
}
async function sendText(tel, text) {
  const to = e164(tel), ch = cfg.notifyChannel;
  if (!to || ch === 'off') return false;
  if (!cfg.twilioSid || !cfg.twilioToken) { console.log(`[aviso para ${to}] ${text}`); return false; }
  let ok = false;
  try {
    if ((ch === 'whatsapp' || ch === 'ambos') && cfg.twilioWaFrom) ok = await twilio('whatsapp:' + to, cfg.twilioWaFrom, text);
    if ((!ok && ch === 'whatsapp' && cfg.twilioFrom) || ch === 'sms' || ch === 'ambos') ok = (cfg.twilioFrom ? await twilio(to, cfg.twilioFrom, text) : false) || ok;
  } catch (e) { console.error('[aviso] erro', e.message); }
  return ok;
}
/* dispara sem esperar a resposta do provedor */
const fire = (tel, text) => { sendText(tel, text).catch(e => console.error('[aviso] erro', e.message)); };
const dmy = d => String(d).split('-').reverse().join('/');
module.exports = { fire, sendText, e164, dmy };
