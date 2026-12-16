/* ===================== Moderação: área da usuária e painel da administradora ===================== */
const MOD_TIPO={perfil:'Perfil',anuncio:'Anúncio',post:'Publicação',thread:'Pergunta',resposta:'Resposta',avaliacao:'Avaliação',mensagem:'Mensagem'};
const MOD_DEC={APPROVED:'Denúncia procede',REJECTED:'Sem violação',REPORTER_ABUSE:'Denúncia de má-fé',NEEDS_REVIEW:'Precisa de revisão'};
const MOD_KIND={advertencia:'Advertência',suspensao:'Suspensão',banimento:'Banimento'};
const MOD_SEV={leve:'Leve',media:'Média',grave:'Grave'};
const MOD_EV={caso_aberto:'Caso aberto',denuncia:'Nova denúncia',analise:'Análise da IA',enviado_para_revisao:'Enviado para revisão',falha_ia:'Falha na IA',decidido:'Decisão',decidido_no_painel_de_denuncias:'Decidido em Denúncias',punicao:'Punição aplicada',punicao_retirada:'Punição retirada',reanalise_pedida:'Reanálise pedida',contestacao:'Contestação enviada',contestacao_aceita:'Contestação aceita',contestacao_negada:'Contestação negada'};
const modMotivo=m=>(MOTIVOS.find(x=>x[0]===m)||[])[1]||m;
const modDays=n=>`${n} ${n===1?'dia':'dias'}`;
const modPunText=(k,d)=>MOD_KIND[k]+(k==='suspensao'?' de '+modDays(d):'');
const modWhen=iso=>iso?new Date(iso).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}):'';

/* ----- área da usuária ----- */
async function openModeration(){
 if(needLogin())return;
 const r=await GET('/api/me/moderation');
 const appeal=id=>`<button class="btn sm ghost" data-mappeal="${id}">Contestar decisão</button>`;
 const asked=id=>{const a=r.appeals.find(x=>x.case_id===id);return a?`<p class="mod-ap"><b>Contestação ${a.status==='aberta'?'em análise':a.status}</b>: ${esc(a.texto)}${a.resposta?`<br><b>Resposta:</b> ${esc(a.resposta)}`:''}</p>`:''};
 const sancCases=r.sanctions.map(s=>s.case_id);
 const items=r.sanctions.map(s=>{const c=r.cases.find(x=>x.id===s.case_id);
  return `<div class="panel mod-item"><div class="rep-h"><span class="status ${s.active?'bad':'ok'}">${s.revoked_at?'Retirada':s.active?'Em vigor':'Registrada'}</span><b>${modPunText(s.kind,s.days)}</b><small>${ago(s.created_at)}</small></div>
   <p>${esc(s.rule_title)}${s.kind==='suspensao'&&s.active?` · até ${modWhen(s.ends_at)}`:''}</p>${c&&c.trecho?`<p class="rep-s">“${esc(c.trecho)}”</p>`:''}${asked(s.case_id)}${c&&c.canAppeal?appeal(c.id):''}</div>`});
 r.cases.filter(c=>!sancCases.includes(c.id)).forEach(c=>items.push(`<div class="panel mod-item"><div class="rep-h"><span class="status">Conteúdo ocultado</span><b>${MOD_TIPO[c.tipo]||c.tipo}</b></div>${c.trecho?`<p class="rep-s">“${esc(c.trecho)}”</p>`:''}${asked(c.id)}${c.canAppeal?appeal(c.id):''}</div>`));
 openSheet(`${closeBtn}<div class="body mod-me"><h2>Moderação e punições</h2>
  ${r.restriction?`<div class="mod-warn" role="alert"><b>${r.restriction.kind==='banimento'?'Sua conta foi banida':'Sua conta está suspensa'}</b><span>${esc(r.restriction.rule)}${r.restriction.endsAt&&r.restriction.kind==='suspensao'?` · até ${modWhen(r.restriction.endsAt)}`:''}</span></div>`:''}
  <h3>Sobre a sua conta</h3>${items.join('')||'<div class="empty-state">Nenhuma advertência ou punição.</div>'}
  <h3>Denúncias que você fez</h3>${r.reports.map(x=>`<div class="panel mod-item"><div class="rep-h"><span class="status ${x.status==='aberta'?'':'ok'}">${esc(x.resultado)}</span><b>${MOD_TIPO[x.tipo]||x.tipo}</b><small>${ago(x.at)}</small></div><p>${esc(modMotivo(x.motivo))}</p>${x.caseId&&!sancCases.includes(x.caseId)?asked(x.caseId):''}${x.canAppeal?appeal(x.caseId):''}</div>`).join('')||'<div class="empty-state">Você ainda não fez denúncias.</div>'}
  <p class="note">Você pode contestar uma decisão em até ${modDays(r.appealDays)}. Uma pessoa responde.</p></div>`);
}
function openAppeal(id){
 openSheet(`${closeBtn}<div class="body"><h2>Contestar decisão</h2><p class="note">Explique por que a decisão deve ser revista. Cada caso aceita uma contestação.</p>
  <form class="form" id="appeal-form" data-id="${id}" novalidate><div class="f"><label for="ap-t">Seu motivo</label><textarea id="ap-t" maxlength="1000" style="min-height:130px"></textarea></div>
  <div class="err" id="ap-err" role="alert"></div><div class="row-actions"><button class="btn" type="submit">Enviar contestação</button><button class="btn ghost" type="button" data-mod-me>Voltar</button></div></form></div>`);
}

/* ----- painel ----- */
const usageHTML=u=>{
 const pct=Math.min(100,Math.round(u.neurons/u.budget*100)),blocked=u.blockedUntil>Date.now();
 return `<div class="panel mod-usage"><div class="rep-h"><b>Franquia de IA hoje</b><small>${esc(u.model)}</small></div>
  <div class="mod-bar" role="progressbar" aria-label="Consumo da franquia" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><i style="width:${pct}%"></i></div>
  <p>${u.neurons} de ${u.budget} Neurons (${pct}%) · ${u.calls} análises · ${u.errors} falhas</p>
  ${u.configured?'':'<p class="mod-alert">IA não configurada: defina CLOUDFLARE_ACCOUNT_ID e CLOUDFLARE_API_TOKEN no servidor. Enquanto isso, os casos vão para revisão humana.</p>'}
  ${blocked?`<p class="mod-alert">Franquia esgotada. A fila volta em ${modWhen(u.blockedUntil)}.</p>`:''}</div>`;
};
const caseCard=c=>`<div class="panel rep"><div class="rep-h"><span class="status ${c.status==='decidido'?'ok':''}">${c.status==='decidido'?MOD_DEC[c.decision]:c.status==='revisao'?'Em revisão':'Na fila'}</span><b>#${c.id} · ${MOD_TIPO[c.tipo]||c.tipo}</b><small>${ago(c.at)}</small></div>
 <p class="rep-s">“${esc(c.trecho)}”</p><p class="rep-d">${esc(c.target.nome)} · ${modMotivo(c.motivo)} · ${c.reporters} ${c.reporters===1?'denúncia':'denúncias'}${c.status==='revisao'&&c.reason?`<br>Motivo da revisão: ${esc(c.reason)}`:''}${c.status==='decidido'?`<br>Decidido ${c.decidedKind==='ia'?'pela IA':'por uma pessoa'}`:''}</p>
 <div class="row-actions"><button class="btn sm" data-mcase="${c.id}">Abrir caso</button></div></div>`;
async function adminModeracao(){
 const view=A.ia||'revisao';
 const views=[['revisao','Revisar'],['fila','Na fila'],['decididos','Decididos'],['contestacoes','Contestações'],['config','Regras']];
 const d=await GET('/api/admin/mod/cases?status='+(['fila','decididos'].includes(view)?view:'revisao'));
 let body='';
 if(view==='contestacoes'){
  const l=(await GET('/api/admin/mod/appeals')).items;
  body=l.map(p=>`<div class="panel rep"><div class="rep-h"><span class="status ${p.status==='aberta'?'':'ok'}">${p.status==='aberta'?'Aberta':p.status==='aceita'?'Aceita':'Negada'}</span><b>${esc(p.nome)}</b><small>caso #${p.case_id} · ${ago(p.created_at)}</small></div>
   <p class="rep-d">“${esc(p.texto)}”</p>${p.resposta?`<p class="rep-s">Resposta: ${esc(p.resposta)}</p>`:''}
   <div class="row-actions"><button class="btn sm ghost" data-mcase="${p.case_id}">Abrir caso</button></div>
   ${p.status==='aberta'?`<form class="form" data-mappeal-answer="${p.id}" novalidate><div class="f"><label for="an-${p.id}">Resposta para a usuária</label><textarea id="an-${p.id}" maxlength="500" style="min-height:70px"></textarea></div><div class="err" role="alert"></div><div class="row-actions"><button class="btn sm" type="submit" value="sim">Aceitar contestação</button><button class="btn sm ghost" type="submit" value="nao">Negar</button></div></form>`:''}</div>`).join('')||'<div class="empty-state">Nenhuma contestação.</div>';
 }else if(view==='config'){
  const p=(await GET('/api/admin/mod/settings')).policy;
  const num=(id,l,v,extra)=>`<div class="f"><label for="${id}">${l}</label><input id="${id}" type="number" value="${v}" ${extra}></div>`;
  body=`<form class="form panel" id="modcfg-form" novalidate>
   <div class="f"><label for="mc-mode">Modo</label><select id="mc-mode"><option value="automatico" ${p.mode==='automatico'?'selected':''}>Automático: aplica só casos claros, leves ou médios</option><option value="assistido" ${p.mode==='assistido'?'selected':''}>Assistido: a IA só recomenda</option></select></div>
   ${num('mc-conf','Confiança mínima (%)',Math.round(p.minConfidence*100),'min="70" max="100"')}
   ${num('mc-auto','Suspensão máxima que a IA aplica sozinha (dias)',p.autoMaxDays,'min="0" max="7"')}
   ${num('mc-window','Reincidência considera os últimos (dias)',p.windowDays,'min="30" max="730"')}
   ${num('mc-appeal','Prazo para contestar (dias)',p.appealDays,'min="7" max="90"')}
   <div class="f"><label for="mc-ladder">Escala de punições</label><input id="mc-ladder" type="text" value="${p.ladder.join(', ')}"><small class="hint">Um número por degrau: 0 é advertência, -1 é banimento, os demais são dias de suspensão.</small></div>
   <h3>Regras</h3>${p.rules.map(r=>`<fieldset class="mod-rule" data-rule="${esc(r.id)}"><div class="f"><label>Título<input type="text" class="mr-title" maxlength="80" value="${esc(r.title)}"></label></div><div class="f"><label>Descrição<textarea class="mr-text" maxlength="400">${esc(r.text)}</textarea></label></div><div class="f"><label>Gravidade<select class="mr-sev">${Object.entries(MOD_SEV).map(([k,l])=>`<option value="${k}" ${r.severity===k?'selected':''}>${l}</option>`).join('')}</select></label></div></fieldset>`).join('')}
   <div class="err" id="mc-err" role="alert"></div><button class="btn" type="submit">Salvar regras</button></form>`;
 }else{
  body=(view==='fila'&&d.items.length?'<div class="row-actions" style="margin-bottom:12px"><button class="btn sm" data-mprocess>Processar fila agora</button></div>':'')
   +(d.items.map(caseCard).join('')||`<div class="empty-state">${view==='revisao'?'Nada esperando revisão.':view==='fila'?'Fila vazia.':'Nenhum caso decidido.'}</div>`);
 }
 return `<p style="color:var(--muted);margin-top:0">A IA recomenda; casos graves, duvidosos ou de possível má-fé esperam uma pessoa.</p>${usageHTML(d.usage)}
  <div class="chips" style="margin:16px 0">${views.map(([k,l])=>`<button class="chip ${view===k?'on':''}" data-mview="${k}">${l}${d.counts[k]!==undefined?` (${d.counts[k]})`:''}</button>`).join('')}</div><div class="stack">${body}</div>`;
}
async function openCase(id){
 const c=await GET('/api/admin/mod/cases/'+id);
 const ev=c.evidence,pending=c.sanctions.filter(s=>s.case_id===c.id&&!s.revoked_at);
 const sug=c.suggested?modPunText(c.suggested.kind,c.suggested.days):'';
 const opt=(v,l,sel)=>`<option value="${v}" ${sel===v?'selected':''}>${l}</option>`;
 const names=[...new Map(c.reports.map(r=>[r.reporter_id,r.nome])).entries()];
 const evData=e=>e.action==='analise'&&e.data.decision?`: ${MOD_DEC[e.data.decision]||e.data.decision}`:e.data.decision?`: ${MOD_DEC[e.data.decision]}`:e.data.reason?`: ${e.data.reason}`:e.data.erro?`: ${e.data.erro}`:'';
 openSheet(`${closeBtn}<div class="body mod-case"><h2>Caso #${c.id} · ${MOD_TIPO[c.tipo]||c.tipo}</h2>
  <p class="note">Conta denunciada: <b>${esc(c.target.nome)}</b>${c.status==='revisao'&&c.reason?`<br>Em revisão: ${esc(c.reason)}`:''}${c.status==='decidido'?`<br>Decisão atual: ${MOD_DEC[c.decision]}`:''}</p>
  ${c.intact?'':'<div class="mod-warn" role="alert"><b>Prova adulterada</b><span>O registro guardado não confere com a assinatura. Não confie nele.</span></div>'}
  <h3>Prova capturada pelo servidor</h3><blockquote class="mod-ev">${esc(ev.content)}</blockquote>
  <p class="note">Conteúdo ${c.current==='igual'?'continua igual':c.current==='alterado'?'foi alterado depois da denúncia':'foi apagado'}.${ev.photo?' Há imagem: a IA não analisa imagens, confira no app.':''}</p>
  ${(ev.context||[]).length?`<h3>Contexto</h3><ul class="mod-list">${ev.context.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:''}
  <h3>Análise da IA</h3>${c.ai?`<p><b>${MOD_DEC[c.ai.decision]||esc(c.ai.decision)}</b> · confiança ${Math.round(c.ai.confidence*100)}%${c.ai.rule?` · regra ${esc((c.rules.find(r=>r.id===c.ai.rule)||{}).title||c.ai.rule)}`:''}<br>${esc(c.ai.rationale)}</p>`:'<p class="note">Sem análise da IA.</p>'}
  <h3>Denúncias</h3><ul class="mod-list">${c.reports.map(r=>`<li><b>${esc(r.nome)}</b> · ${esc(modMotivo(r.motivo))}${r.detalhe?`: “${esc(r.detalhe)}”`:''}<br><small>Histórico: ${r.historico.total} enviadas, ${r.historico.descartadas} descartadas</small></li>`).join('')}</ul>
  <h3>Punições da conta</h3>${c.sanctions.length?`<ul class="mod-list">${c.sanctions.map(s=>`<li>${modPunText(s.kind,s.days)} · ${esc(s.rule_title)} · caso #${s.case_id}${s.revoked_at?' · retirada':` <button class="linkbtn" data-mrevoke="${s.id}" data-case="${c.id}">Retirar</button>`}</li>`).join('')}</ul>`:'<p class="note">Nenhuma.</p>'}
  <h3>${c.status==='decidido'?'Rever a decisão':'Decidir'}</h3>${pending.length?'<p class="note">Uma nova decisão substitui a punição atual deste caso.</p>':''}
  <form class="form" id="decide-form" data-id="${c.id}" novalidate>
   <div class="f"><label for="dc-d">Decisão</label><select id="dc-d">${opt('','Escolha…','')}${opt('APPROVED',MOD_DEC.APPROVED,'')}${opt('REJECTED',MOD_DEC.REJECTED,'')}${opt('REPORTER_ABUSE',MOD_DEC.REPORTER_ABUSE,'')}</select></div>
   <div class="f" data-dshow="APPROVED" hidden><label for="dc-r">Regra violada</label><select id="dc-r">${opt('','Escolha…','')}${c.rules.map(r=>opt(r.id,esc(r.title),(c.ai&&c.ai.rule)||'')).join('')}</select></div>
   <div class="f" data-dshow="REPORTER_ABUSE" hidden><label for="dc-u">Quem agiu de má-fé</label><select id="dc-u">${names.length>1?opt('','Escolha…',''):''}${names.map(([k,n])=>`<option value="${k}">${esc(n)}</option>`).join('')}</select></div>
   <div class="f" data-dshow="APPROVED REPORTER_ABUSE" hidden><label for="dc-p">Punição</label><select id="dc-p">${opt('auto','Proporcional, pela escala'+(sug?` (sugerida: ${sug})`:''),'auto')}${opt('nenhuma','Nenhuma','')}${opt('advertencia','Advertência','')}${opt('suspensao','Suspensão','')}${opt('banimento','Banimento','')}</select></div>
   <div class="f" id="dc-days" hidden><label for="dc-n">Dias de suspensão</label><input id="dc-n" type="number" min="1" max="365" value="3"></div>
   <label class="ck" data-dshow="APPROVED" hidden><input type="checkbox" id="dc-h" checked><span>Ocultar o conteúdo</span></label>
   <div class="f"><label for="dc-t">Observação (opcional)</label><textarea id="dc-t" maxlength="500" style="min-height:70px"></textarea></div>
   <div class="err" id="dc-err" role="alert"></div><div class="row-actions"><button class="btn" type="submit">Registrar decisão</button>${c.status==='revisao'?`<button class="btn ghost" type="button" data-mre="${c.id}">Analisar de novo</button>`:''}</div></form>
  <h3>Histórico</h3><ul class="mod-list">${c.events.map(e=>`<li><small>${modWhen(e.created_at)} · ${e.actor==='ia'?'IA':e.actor==='admin'?'Admin':e.actor==='usuario'?'Usuária':'Sistema'}</small><br>${MOD_EV[e.action]||esc(e.action)}${esc(evData(e))}</li>`).join('')}</ul></div>`);
}

/* ----- eventos ----- */
document.addEventListener('click',e=>{
 const t=e.target;let el;if(!t.closest)return;
 if(t.closest('[data-mod-me]')){act(openModeration);return}
 if(el=t.closest('[data-mappeal]')){openAppeal(el.dataset.mappeal);return}
 if(el=t.closest('[data-mview]')){A.ia=el.dataset.mview;adminPage();return}
 if(el=t.closest('[data-mcase]')){act(()=>openCase(el.dataset.mcase));return}
 if(el=t.closest('[data-mprocess]')){el.disabled=true;act(async()=>{const r=await POST('/api/admin/mod/process');toast(r.processed?`${r.processed} caso(s) processado(s)`:'Nenhum caso pôde ser processado agora');await adminPage()});return}
 if(el=t.closest('[data-mre]')){act(async()=>{await POST(`/api/admin/mod/cases/${el.dataset.mre}/reanalyze`);closeSheet();toast('Caso voltou para a fila');adminPage()});return}
 if(el=t.closest('[data-mrevoke]')){if(!el.dataset.sure){el.dataset.sure='1';el.textContent='Toque de novo para retirar';return}
  act(async()=>{await POST(`/api/admin/mod/sanctions/${el.dataset.mrevoke}/revoke`);toast('Punição retirada');await openCase(el.dataset.case)});return}
});
document.addEventListener('change',e=>{
 const t=e.target;if(!t||!t.closest||!t.closest('#decide-form'))return;
 const d=$('#dc-d').value,p=$('#dc-p').value;
 $$('#decide-form [data-dshow]').forEach(x=>x.hidden=!d||!x.dataset.dshow.split(' ').includes(d));
 $('#dc-days').hidden=!(p==='suspensao'&&d&&d!=='REJECTED');
});
document.addEventListener('submit',e=>{
 const f=e.target;if(!f||!f.getAttribute)return;e.preventDefault();
 const say=(x,m)=>{if(x)x.textContent=m||''};
 if(f.id==='appeal-form'){act(async()=>{try{await POST('/api/me/appeals',{case_id:+f.dataset.id,texto:$('#ap-t').value});toast('Contestação enviada');await openModeration()}catch(er){say($('#ap-err'),er.message)}});return}
 if(f.dataset.mappealAnswer){const aceitar=!!e.submitter&&e.submitter.value==='sim';
  act(async()=>{try{await POST('/api/admin/mod/appeals/'+f.dataset.mappealAnswer,{aceitar,resposta:$('textarea',f).value});toast(aceitar?'Contestação aceita':'Contestação negada');adminPage()}catch(er){say($('.err',f),er.message)}});return}
 if(f.id==='decide-form'){
  const d=$('#dc-d').value,p=$('#dc-p').value,btn=$('button[type=submit]',f);
  if(!d){say($('#dc-err'),'Escolha a decisão.');return}
  if(p==='banimento'&&d!=='REJECTED'&&!btn.dataset.sure){btn.dataset.sure='1';btn.textContent='Toque de novo para banir a conta';return}
  const body={decision:d,note:$('#dc-t').value,rule_id:$('#dc-r').value,reporter_id:+$('#dc-u').value||0,hide:$('#dc-h').checked,penalty:d==='REJECTED'?'nenhuma':p,days:+$('#dc-n').value};
  act(async()=>{try{await POST(`/api/admin/mod/cases/${f.dataset.id}/decide`,body);closeSheet();toast('Decisão registrada');adminPage()}catch(er){say($('#dc-err'),er.message)}});return}
 if(f.id==='modcfg-form'){
  const n=id=>parseInt($('#'+id).value,10);
  const body={mode:$('#mc-mode').value,minConfidence:n('mc-conf')/100,autoMaxDays:n('mc-auto'),windowDays:n('mc-window'),appealDays:n('mc-appeal'),
   ladder:$('#mc-ladder').value.split(',').map(x=>x.trim()===''?NaN:Number(x)),
   rules:$$('.mod-rule',f).map(x=>({id:x.dataset.rule,title:$('.mr-title',x).value,text:$('.mr-text',x).value,severity:$('.mr-sev',x).value}))};
  act(async()=>{try{await PUT('/api/admin/mod/settings',body);toast('Regras salvas');adminPage()}catch(er){say($('#mc-err'),er.message)}});return}
});
