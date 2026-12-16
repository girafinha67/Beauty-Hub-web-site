/* ===================== v3.0.0 ===================== */
/* Conta e segurança, compartilhar, denúncias, remarcar, resposta às avaliações,
   edição de anúncios, moderação de denúncias no painel, PWA (instalar e modo sem internet). */
Object.assign(ICONS,{
 share:'<circle cx="18" cy="5" r="2.6"/><circle cx="6" cy="12" r="2.6"/><circle cx="18" cy="19" r="2.6"/><path d="m8.3 10.8 7.4-4.4M8.3 13.2l7.4 4.4"/>',
 flag:'<path d="M5 21V4"/><path d="M5 4h11l-1.8 3.6L16 11H5"/>',
 download:'<path d="M12 4v11"/><path d="m7.5 11 4.5 4.5 4.5-4.5"/><path d="M5 20h14"/>',
 pause:'<rect x="6.5" y="5" width="3.6" height="14" rx="1"/><rect x="13.9" y="5" width="3.6" height="14" rx="1"/>',
 play:'<path d="M8 5.5v13l10.5-6.5z"/>',
 key:'<circle cx="8" cy="15" r="3.6"/><path d="m10.6 12.4 8.4-8.4M16 7l2.5 2.5M13.5 9.5 15.5 11.5"/>',
 refresh:'<path d="M20 11a8 8 0 0 0-14.3-4.2L4 8.5"/><path d="M4 4v4.5h4.5"/><path d="M4 13a8 8 0 0 0 14.3 4.2L20 15.5"/><path d="M20 20v-4.5h-4.5"/>',
 clock:'<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
 copy:'<rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5"/>',
 reply:'<path d="m9 8-5 4.5L9 17"/><path d="M4 12.5h9a7 7 0 0 1 7 7"/>',
 mobile:'<rect x="7" y="2.8" width="10" height="18.4" rx="2.4"/><path d="M11 18h2"/>'
});

const IOS=/iphone|ipad|ipod/i.test(navigator.userAgent)&&!window.MSStream;
const STANDALONE=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
let INSTALL=null;
addEventListener('beforeinstallprompt',e=>{e.preventDefault();INSTALL=e;const b=$('[data-install]');if(b)b.hidden=false});
addEventListener('appinstalled',()=>{INSTALL=null;toast('App instalado. Procure o HAS BEAUTY na sua tela inicial.')});

/* ----- compartilhar ----- */
async function shareLink(title,text,url){
 try{if(navigator.share){await navigator.share({title,text,url});return}}catch(e){if(e&&e.name==='AbortError')return}
 try{await navigator.clipboard.writeText(url);toast('Link copiado')}
 catch(e){openSheet(`${closeBtn}<div class="body"><h2>Compartilhar</h2><div class="f"><label for="sh-u">Copie o link</label><input id="sh-u" type="text" readonly value="${esc(url)}"></div></div>`);const i=$('#sh-u');if(i)i.select()}
}
const proUrl=id=>location.origin+'/#profissional/'+id;

/* ----- janela de configurações ----- */
function openSettings(){
 if(needLogin())return;
 const a=S.acc||{},hasPw=a.hasPassword!==false;
 openSheet(`${closeBtn}<div class="body set"><h2>Configurações</h2>
  <section class="set-s"><h3>Seus dados</h3><form class="form" id="acc-form" novalidate>
   <div class="f"><label for="ac-n">Nome completo</label><input id="ac-n" type="text" autocomplete="name" maxlength="120" value="${esc(a.nome||'')}"></div>
   <div class="f"><label for="ac-t">Telefone (com DDD)</label><input id="ac-t" type="tel" inputmode="tel" autocomplete="tel" value="${esc(a.tel||'')}"></div>
   <div class="f"><label for="ac-e">E-mail</label><input id="ac-e" type="email" value="${esc(a.email||'')}" disabled><small class="hint">O e-mail é o seu acesso e não pode ser trocado por aqui.</small></div>
   <div class="err" id="ac-err" role="alert"></div><button class="btn" type="submit">Salvar dados</button></form></section>
  <section class="set-s"><h3>${hasPw?'Trocar senha':'Criar uma senha'}</h3>${hasPw?'':'<p class="note">Você entrou com uma conta social. Crie uma senha para também entrar com e-mail.</p>'}<form class="form" id="pw-form" novalidate>
   ${hasPw?`<div class="f"><label for="pw-a">Senha atual</label><input id="pw-a" type="password" autocomplete="current-password"></div>`:''}
   <div class="f"><label for="pw-n">Nova senha</label><input id="pw-n" type="password" autocomplete="new-password"><small class="hint">8 caracteres, com um número e um caractere especial.</small></div>
   <div class="f"><label for="pw-c">Repita a nova senha</label><input id="pw-c" type="password" autocomplete="new-password"></div>
   <div class="err" id="pw-err" role="alert"></div><button class="btn" type="submit">${hasPw?'Trocar senha':'Criar senha'}</button>${hasPw?'<small class="hint">Por segurança, os outros aparelhos conectados saem da conta.</small>':''}</form></section>
  <section class="set-s"><h3>Moderação</h3><p class="note">Suas advertências, denúncias e contestações.</p><div class="row-actions"><button class="btn ghost" data-mod-me>${ic('flag')}Moderação e punições</button></div></section>
  <section class="set-s"><h3>Aplicativo</h3>
   ${STANDALONE()?'<p class="note">Você já está usando o HAS BEAUTY como aplicativo.</p>':INSTALL?'':IOS?'<p class="note">No iPhone: toque em Compartilhar e depois em “Adicionar à Tela de Início”.</p>':'<p class="note">Pelo menu do navegador, escolha “Instalar app” ou “Adicionar à tela inicial”.</p>'}
   <div class="row-actions">${STANDALONE()?'':`<button class="btn ghost" data-install ${INSTALL?'':'hidden'}>${ic('mobile')}Instalar o aplicativo</button>`}<button class="btn ghost" data-share="app">${ic('share')}Convidar uma amiga</button></div></section>
 </div>`);
}

/* ----- denunciar ----- */
const MOTIVOS=[['spam','Spam ou propaganda'],['ofensivo','Ofensivo ou desrespeitoso'],['falso','Informação falsa'],['golpe','Suspeita de golpe'],['outro','Outro motivo']];
const REP_NAME={perfil:'este perfil',anuncio:'este anúncio',post:'esta publicação',thread:'esta pergunta',resposta:'esta resposta',avaliacao:'esta avaliação',mensagem:'esta mensagem'};
function openReport(tipo,ref){
 if(needLogin())return;
 openSheet(`${closeBtn}<div class="body"><h2>Denunciar</h2><p class="note">Nossa equipe analisa ${REP_NAME[tipo]||'este conteúdo'}. Quem denunciou não é revelada.</p>
  <form class="form" id="report-form" data-tipo="${esc(tipo)}" data-ref="${esc(ref)}" novalidate>
   <div class="radios" role="radiogroup" aria-label="Motivo">${MOTIVOS.map(([k,l],i)=>`<label class="radio"><input type="radio" name="rp-m" value="${k}" ${i===0?'checked':''}><span>${l}</span></label>`).join('')}</div>
   <div class="f"><label for="rp-d">Detalhes (opcional)</label><textarea id="rp-d" maxlength="500" style="min-height:80px"></textarea></div>
   <div class="err" id="rp-err" role="alert"></div><button class="btn" type="submit">Enviar denúncia</button></form></div>`);
}

/* ----- remarcar horário ----- */
function openResched(id){
 const x=(window.AGENDA||[]).find(a=>a.id===+id);if(!x)return;
 const today=isoDate(new Date());
 openSheet(`${closeBtn}<div class="body"><h2>Remarcar horário</h2><p class="note">${esc(x.service)} com ${esc(x.other)}. Hoje: ${dmy(x.date)} às ${x.time}. A profissional confirma de novo o novo horário.</p>
  <form class="form" id="resched-form" data-id="${x.id}" data-pro="${esc(x.proRef)}" novalidate>
   <div class="f"><label for="rs-d">Nova data</label><input id="rs-d" type="date" min="${today}" value="${x.date>=today?x.date:today}"></div>
   <div class="f"><label for="rs-t">Horário</label><select id="rs-t" disabled><option>Escolha a data</option></select></div>
   <p class="note" id="rs-i"></p><div class="err" id="rs-err" role="alert"></div>
   <button class="btn" type="submit" id="rs-ok" disabled>Pedir novo horário</button>${x.reschedules?`<small class="hint">Remarcações usadas: ${x.reschedules} de 3.</small>`:''}</form></div>`);
 loadReschedSlots();
}
async function loadReschedSlots(){
 const f=$('#resched-form');if(!f)return;
 const d=$('#rs-d').value,sel=$('#rs-t'),info=$('#rs-i'),ok=$('#rs-ok');
 if(!d)return;sel.disabled=true;ok.disabled=true;info.textContent='Buscando horários…';
 try{
  const r=await GET(`/api/pros/${f.dataset.pro}/slots?appt=${f.dataset.id}&date=${d}`);
  if(!$('#resched-form'))return;
  sel.innerHTML=r.slots.length?r.slots.map(h=>`<option>${h}</option>`).join(''):'<option value="">Sem horários</option>';
  sel.disabled=!r.slots.length;ok.disabled=!r.slots.length;
  info.textContent=r.slots.length?'':'Sem horários livres neste dia. Tente outra data.';
 }catch(e){info.textContent=e.message||'Não foi possível buscar os horários.'}
}

/* ----- resposta da profissional a uma avaliação ----- */
function openRevReply(id,txt){
 openSheet(`${closeBtn}<div class="body"><h2>${txt?'Editar resposta':'Responder avaliação'}</h2><p class="note">Sua resposta fica visível no seu perfil. Seja gentil: é um cartão de visitas.</p>
  <form class="form" id="revreply-form" data-id="${esc(id)}" novalidate><div class="f"><label for="rr-t">Sua resposta</label><textarea id="rr-t" maxlength="600" style="min-height:110px">${esc(txt||'')}</textarea></div>
  <div class="err" id="rr-err" role="alert"></div><div class="row-actions"><button class="btn" type="submit">Publicar resposta</button>${txt?`<button class="btn ghost" type="button" data-revreply-del="${esc(id)}">Apagar resposta</button>`:''}</div></form></div>`);
}
const revReplyHTML=(r,own)=>r.reply?`<div class="rev-reply"><b>${ic('reply')}Resposta da profissional</b><p>${esc(r.reply.texto)}</p><small>${ago(r.reply.at)}</small>${own?`<button class="linkbtn" data-revreply="${r.id}" data-txt="${esc(r.reply.texto)}">Editar resposta</button>`:''}</div>`:own?`<button class="btn sm ghost rev-btn" data-revreply="${r.id}" data-txt="">${ic('reply')}Responder</button>`:'';

/* ----- painel: denúncias e motivo ao recusar/suspender ----- */
const REP_STATUS={aberta:'Aberta',resolvida:'Resolvida',descartada:'Descartada'};
async function adminDenuncias(){
 const r=await GET('/api/admin/reports?status='+(A.rep||'aberta'));
 const f=['aberta','resolvida','descartada'];
 return `<p class="note">A análise automática, as punições e as contestações ficam na aba <button class="linkbtn" data-atab="ia">Casos IA</button>.</p><p style="color:var(--muted);margin-top:0">Denúncias enviadas por usuárias. “Remover conteúdo” apaga ou oculta o item e avisa o responsável.</p>
 <div class="chips" style="margin-bottom:16px">${f.map(s=>`<button class="chip ${(A.rep||'aberta')===s?'on':''}" data-arep="${s}">${REP_STATUS[s]} (${r.counts[s]||0})</button>`).join('')}</div>
 <div class="stack">${r.items.length?r.items.map(i=>`<div class="panel rep"><div class="rep-h"><span class="status ${i.status==='aberta'?'':'ok'}">${REP_STATUS[i.status]}</span><b>${esc((MOTIVOS.find(m=>m[0]===i.motivo)||[])[1]||i.motivo)}</b><small>${ago(i.created_at)} · por ${esc(i.reporter.nome)}</small></div>
  <h3>${esc(i.alvo.label)}</h3>${i.alvo.resumo?`<p class="rep-s">${esc(i.alvo.resumo)}</p>`:''}${i.detalhe?`<p class="rep-d">“${esc(i.detalhe)}”</p>`:''}
  ${i.status==='aberta'?`<div class="row-actions">${i.alvo.existe?`<button class="btn sm" data-rep="${i.id}:remover">Remover conteúdo</button>`:''}<button class="btn sm ghost" data-rep="${i.id}:resolvida">Marcar como resolvida</button><button class="btn sm ghost" data-rep="${i.id}:descartada">Descartar</button></div>`:''}</div>`).join(''):`<div class="empty-state">Nenhuma denúncia ${REP_STATUS[A.rep||'aberta'].toLowerCase()}.</div>`}</div>`;
}
function askMotivo(id,st){
 openSheet(`${closeBtn}<div class="body"><h2>${st==='recusado'?'Recusar cadastro':'Suspender cadastro'}</h2><p class="note">Se quiser, explique o motivo. A pessoa recebe o texto na notificação.</p>
  <form class="form" id="motivo-form" data-id="${id}" data-st="${st}" novalidate><div class="f"><label for="mt-t">Motivo (opcional)</label><textarea id="mt-t" maxlength="300" style="min-height:90px"></textarea></div>
  <div class="err" id="mt-err" role="alert"></div><button class="btn" type="submit">${st==='recusado'?'Recusar':'Suspender'}</button></form></div>`);
}

/* ----- eventos ----- */
document.addEventListener('click',e=>{
 const t=e.target;let el;if(!t.closest)return;
 if(el=t.closest('[data-settings]')){openSettings();return}
 if(el=t.closest('[data-install]')){if(INSTALL){const p=INSTALL;INSTALL=null;p.prompt();p.userChoice.finally(()=>{el.hidden=true})}return}
 if(el=t.closest('[data-share]')){const k=el.dataset.share;
  if(k==='app')shareLink('HAS BEAUTY','Para quem vive de beleza. Conheça o HAS BEAUTY.',location.origin+'/');
  else{const p=CACHE.get(k);shareLink((p&&p.name?p.name+' no ':'')+'HAS BEAUTY',p&&p.name?`Veja o perfil de ${p.name} no HAS BEAUTY.`:'Veja este perfil no HAS BEAUTY.',proUrl(k))}return}
 if(el=t.closest('[data-report]')){const [tp,...rest]=el.dataset.report.split(':');openReport(tp,rest.join(':'));return}
 if(el=t.closest('[data-resched]')){openResched(el.dataset.resched);return}
 if(el=t.closest('[data-revreply]')){openRevReply(el.dataset.revreply,el.dataset.txt||'');return}
 if(el=t.closest('[data-revreply-del]')){act(async()=>{await DEL(`/api/reviews/${el.dataset.revreplyDel}/reply`);closeSheet();toast('Resposta apagada');route()});return}
 if(el=t.closest('[data-editlisting]')){const l=(typeof MYLIST!=='undefined'?MYLIST:[]).find(x=>x.id===el.dataset.editlisting);if(!l)return;
  const [cid,uf]=String(l.city||'').split(' - ');
  openListingForm(l.mod,{},{...l,cidade:cid||'',uf:uf||'',tags:(l.tags||[]).join(', ')},l.id);return}
 if(el=t.closest('[data-pauselisting]')){const [id,on]=el.dataset.pauselisting.split(':');act(async()=>{await POST(`/api/listings/${id}/pause`,{on:on==='1'});toast(on==='1'?'Anúncio pausado':'Anúncio reativado');route()});return}
 if(el=t.closest('[data-notclear]')){act(async()=>{const r=await DEL('/api/notifications');toast(r.removed?'Notificações antigas apagadas':'Nada para apagar');openNotifs()});return}
 if(el=t.closest('[data-arep]')){A.rep=el.dataset.arep;adminPage();return}
 if(el=t.closest('[data-rep]')){const [id,a]=el.dataset.rep.split(':');
  act(async()=>{await PATCH('/api/admin/reports/'+id,a==='remover'?{acao:'remover'}:{status:a});toast(a==='remover'?'Conteúdo removido':'Denúncia atualizada');adminPage()});return}
 if(el=t.closest('[data-opmenu]')){const m=$('#'+el.dataset.opmenu);if(m)m.hidden=!m.hidden;return}
});

document.addEventListener('submit',e=>{
 const f=e.target;if(!f||!f.id)return;
 const say=(id,m)=>{const x=$('#'+id);if(x)x.textContent=m||''};
 if(f.id==='acc-form'){e.preventDefault();say('ac-err');
  act(async()=>{try{const r=await PUT('/api/me/account',{nome:$('#ac-n').value.trim(),tel:$('#ac-t').value.trim()});
   S.acc.nome=r.nome;S.acc.tel=r.tel;closeSheet();toast('Dados atualizados');route()}
  catch(er){say('ac-err',(er.fields&&(er.fields.nome||er.fields.tel))||er.message)}});return}
 if(f.id==='pw-form'){e.preventDefault();say('pw-err');
  const n=$('#pw-n').value,c=$('#pw-c').value,a=$('#pw-a');
  if(n!==c){say('pw-err','As senhas novas não são iguais.');return}
  act(async()=>{try{await POST('/api/me/password',{atual:a?a.value:'',nova:n});if(S.acc)S.acc.hasPassword=true;closeSheet();toast('Senha atualizada. Os outros aparelhos saíram da conta.')}
  catch(er){say('pw-err',(er.fields&&(er.fields.atual||er.fields.nova))||er.message)}});return}
 if(f.id==='report-form'){e.preventDefault();say('rp-err');
  const m=(f.querySelector('input[name="rp-m"]:checked')||{}).value;
  act(async()=>{try{await POST('/api/reports',{tipo:f.dataset.tipo,ref:f.dataset.ref,motivo:m,detalhe:$('#rp-d').value.trim()});closeSheet();toast('Denúncia enviada. Obrigada por avisar.')}
  catch(er){say('rp-err',(er.fields&&Object.values(er.fields)[0])||er.message)}});return}
 if(f.id==='resched-form'){e.preventDefault();say('rs-err');
  act(async()=>{try{await POST(`/api/appointments/${f.dataset.id}/reschedule`,{date:$('#rs-d').value,time:$('#rs-t').value});closeSheet();toast('Novo horário solicitado. Aguarde a confirmação.');agendaPage()}
  catch(er){say('rs-err',er.message)}});return}
 if(f.id==='revreply-form'){e.preventDefault();say('rr-err');
  act(async()=>{try{await POST(`/api/reviews/${f.dataset.id}/reply`,{texto:$('#rr-t').value.trim()});closeSheet();toast('Resposta publicada');route()}
  catch(er){say('rr-err',(er.fields&&er.fields.texto)||er.message)}});return}
 if(f.id==='motivo-form'){e.preventDefault();
  act(async()=>{try{await PATCH('/api/admin/registrations/'+f.dataset.id,{status:f.dataset.st,motivo:$('#mt-t').value.trim()});closeSheet();toast('Status atualizado: '+f.dataset.st);adminPage()}
  catch(er){say('mt-err',er.message)}});return}
},true);
document.addEventListener('change',e=>{if(e.target&&e.target.id==='rs-d')loadReschedSlots()});

/* ----- conexão e instalação ----- */
let wasOff=false;
addEventListener('offline',()=>{wasOff=true;toast('Você está sem internet. Algumas telas podem não carregar.')});
addEventListener('online',()=>{if(wasOff){wasOff=false;toast('Conexão de volta.')}});
if('serviceWorker' in navigator&&location.protocol==='https:'||location.hostname==='localhost'){
 addEventListener('load',()=>{try{navigator.serviceWorker.register('/sw.js').catch(()=>{})}catch(e){}});
}

/* ===================== skeleton de carregamento ===================== */
const sk=(w,h,c='')=>`<i class="sk ${c}" style="width:${w};height:${h}"></i>`;
const skCard=()=>`<div class="sk-card">${sk('64px','64px','r')}<div class="sk-col">${sk('62%','18px')}${sk('40%','13px')}${sk('78%','13px')}</div></div>`;
const skRow=()=>`<div class="sk-card">${sk('44px','44px','r')}<div class="sk-col">${sk('50%','15px')}${sk('85%','12px')}</div></div>`;
const SK_KIND={home:'home',busca:'list',mercado:'list',network:'list',radar:'list',favoritos:'list',profissional:'profile'};
function skelBody(r){
 const k=SK_KIND[r]||(MODS&&MODS[r]?'list':'rows');
 if(k==='home')return `<section class="sk-hero">${sk('30%','14px')}${sk('52%','40px')}${sk('78%','16px')}${sk('100%','54px','pill')}</section><main class="wrap">${sk('46%','22px')}<div class="sk-tiles">${Array(6).fill(sk('100%','92px','card')).join('')}</div>${sk('40%','22px')}${skCard()}${skCard()}</main>`;
 if(k==='profile')return `<div class="sk-banner">${sk('100%','100%','')}</div><main class="wrap sk-prof">${sk('88px','88px','r')}${sk('55%','26px')}${sk('38%','14px')}<div class="sk-two">${sk('100%','96px','card')}${sk('100%','96px','card')}</div>${sk('100%','54px','pill')}${skCard()}</main>`;
 if(k==='list')return `<main class="wrap">${sk('52%','30px')}${sk('100%','50px','pill')}<div class="sk-chips">${Array(4).fill(sk('92px','38px','pill')).join('')}</div>${skCard()}${skCard()}${skCard()}${skCard()}</main>`;
 return `<main class="wrap">${sk('48%','30px')}${sk('70%','14px')}${skRow()}${skRow()}${skRow()}${skRow()}${skRow()}</main>`;
}
function skelPage(r){let h='';try{h=header(r)}catch(e){}return `<div role="status" aria-busy="true" aria-label="Carregando a página" class="sk-page">${h}${skelBody(r)}</div>`}
