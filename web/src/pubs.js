/* ===== Página da profissional (abas Publicações / Sobre / Avaliações) e publicações ===== */
const PP={id:'',tab:'pubs'};
const DIAS_FULL=['Domingo','Segunda-feira','Terça-feira','Quarta-feira','Quinta-feira','Sexta-feira','Sábado'];
const notaTxt=n=>n>=4.5?'Muito satisfeito!':n>=3.5?'Satisfeito':n>=2.5?'Pouco satisfeito':n>=1.5?'Insatisfeito':'Totalmente insatisfeito';
const NOTA_L={5:'Muito satisfeito',4:'Satisfeito',3:'Pouco satisfeito',2:'Insatisfeito',1:'Totalmente insatisfeito'};
const starsRow=n=>Array.from({length:5},(_,i)=>`<span class="${i<n?'on':''}">${ic('star','fill')}</span>`).join('');
function postCard(p,who){
  return `<article class="post"><header>${avatarHTML(who.photo,who.name)}<div><b>${esc(who.name)}</b><small>${ago(p.at)}</small></div></header>
   ${p.texto?`<p>${esc(p.texto)}</p>`:''}${p.photo?`<img src="${esc(p.photo)}" alt="Foto da publicação de ${esc(who.name)}" loading="lazy">`:''}${who.own||!p.id?'':`<footer class="post-f"><button type="button" class="linkbtn mute" data-report="post:${p.id}">${ic('flag')}Denunciar</button></footer>`}</article>`;
}
const SEAL='<svg class="pcc-seal" viewBox="0 0 24 24" role="img" aria-label="Perfil verificado"><path fill="#C9A24B" d="M12 1.5l2.4 1.9 3-.3 1.2 2.8 2.8 1.2-.3 3L22.9 12l-1.9 2.4.3 3-2.8 1.2-1.2 2.8-3-.3L12 22.9l-2.4-1.9-3 .3-1.2-2.8-2.8-1.2.3-3L1.1 12l1.9-2.4-.3-3 2.8-1.2 1.2-2.8 3 .3z"/><path fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="m8 12.3 2.8 2.8L16.2 9.6"/></svg>';
const LINKI='<svg class="pcc-li" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>';
/* estatísticas do perfil: conta visualização e cliques (o servidor ignora a própria dona do perfil) */
function trackPro(id,kind){try{fetch('/api/pros/'+encodeURIComponent(id)+'/track',{method:'POST',headers:{'Content-Type':'application/json','X-BH':'1'},body:JSON.stringify({kind}),keepalive:true,credentials:'same-origin'}).catch(()=>{})}catch(e){}}
document.addEventListener('click',e=>{const el=e.target.closest&&e.target.closest('[data-track]');if(!el)return;const id=el.dataset.trackPro||(typeof PP!=='undefined'&&PP.id);if(id)trackPro(id,el.dataset.track)},true);
function ppCard(p){
  const f=S.follows.includes(p.id),handle=p.ig?'@'+String(p.ig).replace(/^@/,''):'',
    link=p.ig?['https://instagram.com/'+String(p.ig).replace(/^@/,''),'instagram.com/'+String(p.ig).replace(/^@/,'')]:(p.agenda?[p.agenda,String(p.agenda).replace(/^https?:\/\//,'').replace(/\/$/,'')]:null);
  return `<section class="pcc bh">
   <div class="pcc-cover">${p.banner?`<img class="bn-img" src="${esc(p.banner)}" alt="" decoding="async">`:''}${p.verified?`<span class="lq" title="Perfil verificado pelo HAS BEAUTY">${ic('shield')}Selo Lash Quality</span>`:''}</div>
   <div class="pcc-body">
    <div class="pcc-av">${avatarHTML(p.photo,p.name,'xl')}</div>
    ${p.own?`<button class="pcc-btn" data-go="meu-perfil">Editar perfil</button>`:`<button class="pcc-btn" data-follow="${p.id}" aria-pressed="${f}">${f?'Seguindo':'Seguir'}</button>`}
    <h1${p.verified?' class="gold-name"':''}>${esc(p.name)}${p.verified?SEAL:''}</h1>
    ${handle?`<span class="pcc-h">${esc(handle)}</span>`:''}
    <p class="pcc-bio">${esc(p.role)} · ${esc(p.city)}</p>
    <div class="pcc-stats">${p.own?`<button type="button" class="pcc-stat" data-flist="followers"><b data-fcount="${p.id}">${p.followers||0}</b> seguidores</button>`:`<span class="pcc-stat"><b data-fcount="${p.id}">${p.followers||0}</b> seguidores</span>`}</div>
    ${link?`<a class="pcc-link" href="${esc(link[0])}" target="_blank" rel="noopener noreferrer">${LINKI}<span>${esc(link[1])}</span></a>`:''}
   </div></section>`;
}
async function proPage(id){
  if(id&&id!==PP.id){PP.id=id;PP.tab='pubs'}
  const p=await GET('/api/pros/'+PP.id);CACHE.set(p.id,p);
  const svc=p.services.slice().sort((a,b)=>a.p-b.p)[0],today=new Date().getDay(),at=(ATEND.find(x=>x[0]===p.atend)||[])[1]||'';
  const tabs=[['pubs','Publicações'],['sobre','Sobre'],['aval','Avaliações']];
  const last=(p.reviewList||[])[0],tot=p.reviews||0,dist=p.dist||{};
  let body='';
  if(PP.tab==='pubs'){
    body=`${p.gallery.length?`<h2 class="pp-h">${ic('camera')}Galeria de fotos</h2>${portfolioHTML(p)}`:''}
     <h2 class="pp-h">Publicações</h2>${p.posts.length?`<div class="posts">${p.posts.map(x=>postCard(x,p)).join('')}</div>`:`<div class="empty-state">${p.own?'Você ainda não publicou. Crie sua primeira publicação em Meu perfil.':'Esta profissional ainda não fez publicações.'}</div>`}`;
  }
  if(PP.tab==='sobre'){
    const hr=DIAS_FULL.map((n,i)=>`<div class="pp-hr"><span>${n}${i===today?' <em>Hoje</em>':''}</span><b>${(p.dias||[]).includes(i)?`${esc(p.abre)} às ${esc(p.fecha)}`:'Não atende'}</b></div>`).join('');
    body=`<h2 class="pp-h">${ic('user')}Sobre</h2>
     <div class="pp-box"><h3>Descrição</h3><p>${p.bio?esc(p.bio):'Esta profissional ainda não escreveu uma descrição.'}</p></div>
     <div class="pp-box"><h3>Informações</h3><div class="pp-chips">${[p.anos&&'Experiência: '+p.anos,at&&at+(p.atend!=='estudio'?` (até ${p.raio} km)`:''),...(p.pagto||[])].filter(Boolean).map(t=>`<span>${esc(t)}</span>`).join('')}</div></div>
     <div class="pp-box"><h3>Serviços oferecidos</h3><div class="xps">${p.services.map(s=>`<div><span>${esc(s.n)}<small>${durTxt(s.d)}</small></span><b>${brl0(s.p)}</b></div>`).join('')}</div></div>
     <div class="pp-box"><h3>Horário de expediente</h3>${hr}<small class="pp-note">A disponibilidade real aparece ao solicitar o horário.</small></div>`;
  }
  if(PP.tab==='aval'){
    const list=p.reviewList||[];
    body=`<h2 class="pp-h">Avaliações de ${esc(p.name)}</h2>
     ${tot?`<div class="pp-sum"><div><b>${rateTxt(p)}</b><div class="stars">${starsRow(Math.round(p.rating))}</div></div><div class="mid">${notaTxt(p.rating)}</div><div class="end"><b>${tot}</b> avaliaç${tot===1?'ão':'ões'} feita${tot===1?'':'s'}</div></div>
     <div class="pp-dist">${[5,4,3,2,1].map(n=>`<div><span>${n}</span><i><u style="width:${tot?Math.round((dist[n]||0)/tot*100):0}%"></u></i><em>${NOTA_L[n]}</em></div>`).join('')}</div>`:`<div class="empty-state">Ainda sem avaliações. Clientes avaliam depois de um atendimento concluído.</div>`}
     <div class="pp-safe"><b>${ic('shield')}Avaliações seguras</b><p>Só avalia quem teve um atendimento concluído pelo HAS BEAUTY, e a equipe revisa o conteúdo. Compartilhe sua experiência com tranquilidade.</p></div>
     ${list.length?`<h3 class="pp-h2">Mais recentes</h3><div class="stack">${list.map(r=>`<div class="pp-rev"><div class="av">${esc(initials(r.autor))}</div><div><b>${esc(r.autor)}</b><small>${ago(r.at)}</small><div class="rate">${r.nota} ${ic('star','fill')} ${NOTA_L[r.nota]||''}</div>${r.texto?`<p>${esc(r.texto)}</p>`:''}${revReplyHTML(r,p.own)}${p.own||!r.id?'':`<button type="button" class="linkbtn mute" data-report="avaliacao:${r.id}">${ic('flag')}Denunciar</button>`}</div></div>`).join('')}</div>`:''}`;
  }
  const ext=(h,l,k)=>`<a class="btn ghost" href="${esc(h)}" target="_blank" rel="noopener noreferrer"${k?` data-track="${k}"`:''}>${l}</a>`;
  trackPro(p.id,'view');
  app().innerHTML=header('profissional',{nobar:true})+`<main class="wrap pp">
   ${ppCard(p)}
   ${tot?`<div class="pp-rec"><div class="pp-rec-h"><span>Avaliações recentes</span><span class="rate">${ic('star','fill')} ${rateTxt(p)} <span>(${tot})</span></span></div>
     <div class="pp-rec-b">${last?`<div class="pp-mini"><b>${last.nota} ★ · ${ago(last.at)}</b><span>${esc((last.texto||NOTA_L[last.nota]||'').slice(0,60))}</span></div>`:''}<button class="btn ghost" data-pptab="aval">Ler avaliações</button></div></div>`:''}
   <div class="pp-info"><div class="pp-box"><small>${ic('tag')} Valores</small><span>a partir de</span><b class="pr">${svc?brl0(svc.p):'—'}</b><span>${svc?durTxt(svc.d):''}</span></div>
    <div class="pp-box"><small>${ic('pin')} Localização</small><b>${esc(p.city)}</b><span>${esc(at)}</span></div></div>
   <div class="row-actions">${p.own?'':`<button class="btn ghost" data-msg="${p.acc}" data-track="message" data-track-pro="${p.id}">${ic('chat')}Mensagem</button>`}${p.wa?ext('https://wa.me/'+p.wa,ic('chat')+'WhatsApp','whatsapp'):''}${p.ig?ext('https://instagram.com/'+p.ig,'Instagram','instagram'):''}${p.agenda?ext(p.agenda,ic('cal')+'Agenda online','agenda'):''}${favBtn(p.id)}<button class="btn ghost" data-share="${p.id}">${ic('share')}Compartilhar</button>${p.own?'':`<button class="btn ghost mute" data-report="perfil:${p.id}">${ic('flag')}Denunciar</button>`}</div>
   <div class="tabs pp-tabs" role="tablist">${tabs.map(([k,l])=>`<button role="tab" aria-selected="${PP.tab===k}" data-pptab="${k}">${l}${k==='aval'&&tot?`<small>(${tot})</small>`:''}</button>`).join('')}</div>
   ${body}</main>
   <div class="pp-bar"><div><small>a partir de</small><b>${svc?brl0(svc.p):'—'}</b>${svc?`<small>(${durTxt(svc.d)})</small>`:''}</div>${p.own?`<button class="btn" data-go="meu-perfil">Gerenciar perfil</button>`:`<button class="btn" data-xbook="${p.id}" data-track="book" data-track-pro="${p.id}">Solicitar horário</button>`}</div>`;
}

/* ----- publicações (no Meu perfil) ----- */
const resizeImg=(file,max)=>prepImage(file,{max});
let MYPOSTS=[];
function postsTab(list){
  MYPOSTS=list;
  const who={name:(S.setup&&S.setup.nomeProf)||(S.acc&&S.acc.nome)||'',photo:S.setup&&S.setup.photo};
  return `${pubForm()}
   <div class="row-actions"><button class="btn sm ghost" data-xpro="p${S.acc.id}">Ver como as clientes veem</button></div>
   ${list.length?`<div class="posts">${list.map(x=>`<div class="post-own">${postCard(x,who)}<div class="row-actions"><button class="btn sm ghost" data-editpost="${x.id}">${ic('edit')}Editar</button><button class="btn sm ghost" data-delpost="${x.id}" aria-label="Excluir publicação">${ic('trash')}Excluir</button></div></div>`).join('')}</div>`:`<p class="note">Você ainda não publicou. A foto é opcional: pode publicar só com texto.</p>`}`;
}
/* estado do formulário aberto: chave anti-duplicação (a mesma publicação reenviada vira uma só), foto escolhida */
let PF={k:uid(),file:null,prev:''};
function pubReset(){if(PF.prev)URL.revokeObjectURL(PF.prev);PF={k:uid(),file:null,prev:''}}
const PUB_MAX=1000,IMG_ACCEPT='image/jpeg,image/png,image/webp,image/heic,image/heif';
function pubForm(){
  pubReset();
  return `<div class="pubf"><textarea id="np-t" maxlength="${PUB_MAX}" placeholder="Compartilhe uma novidade, promoção ou dica com suas clientes…" aria-label="Texto da publicação"></textarea>
   <div class="pubf-c"><span id="np-c">0/${PUB_MAX}</span></div>
   <div id="np-p" class="pubf-p" hidden><img alt="Prévia da foto"><button type="button" data-npx aria-label="Remover foto">${ic('trash')}</button></div>
   <div class="pubf-r"><label class="btn ghost sm">${ic('camera')}<span id="np-l">Foto (opcional)</span><input id="np-f" type="file" accept="${IMG_ACCEPT}" hidden></label><button class="btn sm" type="button" data-postsend>Publicar</button></div>
   <div id="np-e" class="err" role="alert" hidden></div></div>`;
}
const pubErr=(id,m)=>{const e=$(id);if(e){e.textContent=m||'';e.hidden=!m}};
function pubPreview(url){const p=$('#np-p');if(!p)return;p.hidden=!url;const i=p.querySelector('img');if(i)i.src=url||'';const l=$('#np-l');if(l)l.textContent=url?'Trocar foto':'Foto (opcional)'}
document.addEventListener('input',e=>{if(e.target.id==='np-t'){const c=$('#np-c');if(c)c.textContent=e.target.value.length+'/'+PUB_MAX}});
document.addEventListener('change',e=>{
  const t=e.target;
  if(t.id==='np-f'){const f=t.files[0];t.value='';if(!f)return;pubErr('#np-e','');
    if(PF.prev)URL.revokeObjectURL(PF.prev);PF.file=f;PF.prev=URL.createObjectURL(f);pubPreview(PF.prev)}
  if(t.id==='ep-f'){const f=t.files[0];t.value='';if(!f)return;if(EP.prev)URL.revokeObjectURL(EP.prev);EP.file=f;EP.quitar=false;EP.prev=URL.createObjectURL(f);epPaint()}
});
/* editar publicação */
let EP={id:0,file:null,prev:'',quitar:false,cur:''};
function epPaint(){
  const url=EP.quitar?'':(EP.prev||EP.cur),p=$('#ep-p');if(!p)return;
  p.hidden=!url;const i=p.querySelector('img');if(i)i.src=url||'';
}
function openEditPost(id){
  const p=MYPOSTS.find(x=>String(x.id)===String(id));if(!p)return;
  if(EP.prev)URL.revokeObjectURL(EP.prev);EP={id:p.id,file:null,prev:'',quitar:false,cur:p.photo||''};
  openSheet(`${closeBtn}<div class="body"><h2>Editar publicação</h2><div class="pubf">
   <textarea id="ep-t" maxlength="${PUB_MAX}" aria-label="Texto da publicação">${esc(p.texto||'')}</textarea>
   <div id="ep-p" class="pubf-p" ${EP.cur?'':'hidden'}><img alt="Foto da publicação" src="${esc(EP.cur)}"><button type="button" data-epx aria-label="Remover foto">${ic('trash')}</button></div>
   <div class="pubf-r"><label class="btn ghost sm">${ic('camera')}Trocar foto<input id="ep-f" type="file" accept="${IMG_ACCEPT}" hidden></label><button class="btn sm" type="button" data-epsave>Salvar</button></div>
   <div id="ep-e" class="err" role="alert" hidden></div></div></div>`);
}
document.addEventListener('click',e=>{
  const t=e.target;let el;
  if(el=t.closest('[data-pptab]')){PP.tab=el.dataset.pptab;proPage();window.scrollTo(0,0);return}
  if(t.closest('[data-npx]')){if(PF.prev)URL.revokeObjectURL(PF.prev);PF.file=null;PF.prev='';pubPreview('');return}
  if(t.closest('[data-epx]')){EP.quitar=true;EP.file=null;epPaint();return}
  if(el=t.closest('[data-editpost]')){openEditPost(el.dataset.editpost);return}
  if(el=t.closest('[data-epsave]')){
    if(el.disabled)return;
    const texto=($('#ep-t').value||'').trim();pubErr('#ep-e','');
    if(!texto&&!EP.file&&(EP.quitar||!EP.cur)){pubErr('#ep-e','A publicação precisa de texto ou foto.');return}
    el.disabled=true;el.textContent='Salvando…';
    (async()=>{
      try{
        const body={texto};
        if(EP.file)body.foto=await blobB64(await prepImage(EP.file,{max:1600}));else if(EP.quitar)body.quitarFoto=true;
        await API('PUT','/api/me/posts/'+EP.id,JSON.stringify(body),true,'application/json');
        toast('Publicação atualizada');closeSheet();if(CUR==='perfil')perfilPage();else meuPerfil();
      }catch(er){pubErr('#ep-e',er.message||'Não consegui salvar. Tente de novo.');el.disabled=false;el.textContent='Salvar'}
    })();
    return;
  }
  if(el=t.closest('[data-postsend]')){
    if(el.disabled)return; /* toque duplo não publica duas vezes */
    const txt=($('#np-t').value||'').trim(),f=PF.file;pubErr('#np-e','');
    if(!txt&&!f){pubErr('#np-e','Escreva algo ou escolha uma foto.');return}
    el.disabled=true;el.textContent=f?'Enviando foto…':'Publicando…';
    (async()=>{
      try{
        const body={texto:txt,k:PF.k};
        if(f)body.foto=await blobB64(await prepImage(f,{max:1600}));
        await API('POST','/api/me/posts',JSON.stringify(body),true,'application/json',3); /* repete com a mesma chave se a rede cair: não duplica */
        pubReset();toast('Publicado!');closeSheet();if(CUR==='perfil')perfilPage();else meuPerfil();
      }catch(er){pubErr('#np-e',er.message||'Não consegui publicar. Tente de novo.');el.disabled=false;el.textContent='Publicar'}
    })();
    return;
  }
  if(el=t.closest('[data-delpost]')){
    if(!el.dataset.sure){el.dataset.sure='1';el.textContent='Confirmar?';return}
    act(async()=>{await DEL('/api/me/posts/'+el.dataset.delpost);toast('Publicação excluída');meuPerfil()});return}
  if(el=t.closest('[data-adelpost]')){act(async()=>{await POST(`/api/admin/posts/${el.dataset.adelpost}/delete`);toast('Publicação removida');adminPage()});return}
});

function openPostSheet(){openSheet(`${closeBtn}<div class="body"><h2>Nova publicação</h2><p class="note" style="margin:0">A foto é opcional.</p>${pubForm()}</div>`)}
document.addEventListener('click',e=>{if(e.target.closest('[data-newpost]'))openPostSheet()});
