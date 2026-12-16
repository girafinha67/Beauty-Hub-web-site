/* ===== Painel administrativo (exige conta administradora; os dados vêm do servidor) ===== */
const A={tab:'visao',reg:'todos'};
const statusPill=s=>`<span class="status ${s==='aprovado'||s==='aprovada'||s==='pago'||s==='isento'?'ok':s==='pendente'||s==='aguardando'?'':'bad'}">${esc(s[0].toUpperCase()+s.slice(1))}</span>`;
async function adminPage(){
  const tabs=[['visao','Visão geral'],['cad','Cadastros'],['cont','Conteúdo'],['den','Denúncias'],['ia','Casos IA'],['planos','Planos'],['mod','Moderação'],['demo','Demonstração']];
  let body='',pend=0;
  const ov=await GET('/api/admin/overview');pend=ov.pending+ov.listingsPending;
  if(A.tab==='visao'){
    body=`<div class="stats"><div class="stat"><b>${ov.accounts}</b><small>Contas criadas</small></div><div class="stat"><b>${ov.regs}</b><small>Cadastros de divulgação</small></div><div class="stat"><b>${ov.pending}</b><small>Cadastros aguardando análise</small></div><div class="stat"><b>${ov.listingsPending}</b><small>Anúncios aguardando aprovação</small></div><div class="stat"><b>${ov.active}</b><small>Perfis com plano ativo</small></div><div class="stat"><b>${BRL(ov.revenue)}</b><small>Receita mensal dos planos pagos</small></div></div>`;
  }
  if(A.tab==='den')body=await adminDenuncias();
  if(A.tab==='ia')body=await adminModeracao();
  if(A.tab==='cad'){
    const list=(await GET('/api/admin/registrations?status='+A.reg)).items;
    body=`<div class="row-actions" style="margin-bottom:14px"><a class="btn sm ghost" href="/api/admin/export/registrations.csv" download>${ic('download')}Exportar cadastros (planilha)</a></div><div class="chips" style="margin-bottom:16px">${['todos','pendente','aprovado','recusado','suspenso'].map(s=>`<button class="chip ${A.reg===s?'on':''}" data-areg="${s}">${s[0].toUpperCase()+s.slice(1)}</button>`).join('')}</div>
    <div class="tw"><table><thead><tr><th>Nome</th><th>Perfil</th><th>Cidade</th><th>Plano</th><th>Pagamento</th><th>Selo</th><th>Status</th><th>Ações</th></tr></thead><tbody>${list.map(r=>{
      const pl=S.plans[r.plan]||{name:r.plan},tp=(PROFILE_TYPES.find(t=>t.id===r.tipo)||{}).name||r.tipo;
      return `<tr><td><b style="font-weight:500">${esc(r.nome)}</b><br><small style="color:var(--muted)">${esc(r.owner)} · ${esc(r.email)} · ${esc(r.tel)}</small></td><td>${esc(tp)}</td><td>${esc(r.cidade||'—')}</td><td>${esc(pl.name)}<br><small style="color:var(--muted)">${r.cycle}</small></td>
       <td>${statusPill(r.pay_status==='pago'&&!r.payOk?'vencido':r.pay_status)}${r.pay_status==='pago'&&r.paid_until?`<br><small style="color:var(--muted)">até ${dmy(r.paid_until)}</small>`:''}<br><button class="btn sm ghost" data-regpay="${r.id}:pago">Confirmar pagamento</button> <button class="btn sm ghost" data-regpay="${r.id}:isento">Isentar</button></td>
       <td><label class="ck"><input type="checkbox" data-averify="${r.id}" ${r.verified?'checked':''}><span>Verificada</span></label></td><td>${statusPill(r.status)}</td>
       <td><div class="row-actions"><button class="btn sm" data-reg="${r.id}:aprovado">Aprovar</button><button class="btn sm ghost" data-reg="${r.id}:recusado">Recusar</button><button class="btn sm ghost" data-reg="${r.id}:suspenso">Suspender</button></div></td></tr>`}).join('')||'<tr><td colspan="8" style="text-align:center;color:var(--muted)">Nenhum cadastro neste filtro.</td></tr>'}</tbody></table></div>`;
  }
  if(A.tab==='cont'){
    const rows=(await GET('/api/admin/listings')).items;
    body=`<p style="color:var(--muted);margin-top:0">Aprove anúncios novos e defina o que aparece em destaque ou oculto nas páginas públicas.</p><div class="tw"><table><thead><tr><th>Título</th><th>Módulo</th><th>Responsável</th><th>Status</th><th>Destaque</th><th>Visível</th><th>Ações</th></tr></thead><tbody>${rows.map(i=>`<tr><td><b style="font-weight:500">${esc(i.title)}</b><br><small style="color:var(--muted)">${esc(i.city)}</small></td><td>${MOD_NAME[i.mod]||i.mod}</td><td>${esc(i.owner)}</td><td>${statusPill(i.status)}</td>
      <td><input type="checkbox" data-afeat="${i.id}" ${i.featured?'checked':''} aria-label="Destaque"></td><td><input type="checkbox" data-ahide="${i.id}" ${i.hidden?'':'checked'} aria-label="Visível"></td>
      <td><div class="row-actions"><button class="btn sm" data-lst="${i.id}:aprovado">Aprovar</button><button class="btn sm ghost" data-lst="${i.id}:recusado">Recusar</button><button class="btn sm ghost" data-dellisting="${i.id}" aria-label="Excluir">${ic('trash')}</button></div></td></tr>`).join('')||'<tr><td colspan="7" style="text-align:center;color:var(--muted)">Nenhum anúncio ainda.</td></tr>'}</tbody></table></div>`;
  }
  if(A.tab==='planos'){
    const P=(await GET('/api/admin/plans')).plans;S.plans=P;
    body=`<p style="color:var(--muted);margin-top:0">As alterações valem para o cadastro e para todos os perfis. Procedimentos: 0 significa ilimitado.</p><div class="stack">${Object.entries(P).map(([k,p])=>`<div class="panel" data-plan-panel="${k}"><h3>${esc(p.name)}</h3><div class="filters" style="margin:0 0 16px"><div class="f"><label for="pp-${k}">Preço mensal (R$)</label><input id="pp-${k}" type="number" min="0" step="0.01" value="${p.price}" data-pplan="${k}"></div><div class="f"><label for="pc-${k}">Limite de procedimentos</label><input id="pc-${k}" type="number" min="0" step="1" value="${p.perms.proc}" data-pplan="${k}"></div></div>
     <div class="perm">${Object.entries(PERM_LABELS).map(([pk,l])=>`<label class="ck"><input type="checkbox" data-pplan="${k}" data-pperm="${pk}" ${p.perms[pk]?'checked':''}><span>${l}</span></label>`).join('')}</div></div>`).join('')}</div>`;
  }
  if(A.tab==='mod'){
    const rv=(await GET('/api/admin/reviews')).items,th=(await GET('/api/admin/threads')).items;
    body=`<h2 style="font-size:28px">Avaliações</h2><div class="tw"><table><thead><tr><th>Avaliação</th><th>Sobre</th><th>Nota</th><th>Status</th><th>Ações</th></tr></thead><tbody>${rv.map(v=>`<tr><td><b style="font-weight:500">${esc(v.autor)}</b><br><small style="color:var(--muted)">${esc(v.texto||'Sem comentário')}</small></td><td>${esc(v.alvo)}</td><td>${v.nota}</td><td>${statusPill(v.status)}</td><td><div class="row-actions">${v.status==='aprovada'?`<button class="btn sm ghost" data-rev="${v.id}:removida">Remover</button>`:`<button class="btn sm" data-rev="${v.id}:aprovada">Restaurar</button>`}</div></td></tr>`).join('')||'<tr><td colspan="5" style="text-align:center;color:var(--muted)">Nenhuma avaliação ainda.</td></tr>'}</tbody></table></div>
    <h2 style="font-size:28px;margin-top:32px">Conversas do Network</h2><div class="tw"><table><thead><tr><th>Pergunta</th><th>Autor</th><th>Ação</th></tr></thead><tbody>${th.map(t=>`<tr><td>${esc(t.question)}<br><small style="color:var(--muted)">${esc(t.tag)} · ${ago(t.created_at)}</small></td><td>${esc(t.autor)}</td><td><button class="btn sm ghost" data-delthread="${t.id}">${ic('trash')}Excluir</button></td></tr>`).join('')||'<tr><td colspan="3" style="text-align:center;color:var(--muted)">Nenhuma conversa.</td></tr>'}</tbody></table></div>`;
  }
  if(A.tab==='demo'){const dm=await GET('/api/admin/demo'),have=new Set(dm.items.map(x=>x.tipo));
    body=`<p style="color:var(--muted);max-width:60ch;margin:6px 0 16px">Abra uma conta de teste de cada categoria para ver o app como aquele perfil. Só você, logada como administradora, consegue entrar. As contas de demonstração não aparecem para o público e saem todas de uma vez no botão abaixo.</p><div class="demo-grid">${dm.tipos.map(t=>`<button class="btn ghost" data-demoin="${t.id}">${have.has(t.id)?'Entrar como ':'Criar e entrar como '}${esc(t.name)}</button>`).join('')}</div><p style="margin-top:22px"><button class="btn ghost" data-democlear>Apagar contas de demonstração${dm.items.length?' ('+dm.items.length+')':''}</button></p>`}
  if(A.tab==='mod'){const ps=(await GET('/api/admin/posts')).items;body+=`<h2 style="font-size:28px;margin-top:32px">Publicações</h2><div class="tw"><table><thead><tr><th>Publicação</th><th>Autora</th><th>Ação</th></tr></thead><tbody>${ps.map(x=>`<tr><td>${esc(x.texto||'(só foto)')}${x.photo?` <a href="${esc(x.photo)}" target="_blank" rel="noopener">foto</a>`:''}<br><small style="color:var(--muted)">${ago(x.created_at)}</small></td><td>${esc(x.autor)}</td><td><button class="btn sm ghost" data-adelpost="${x.id}">${ic('trash')}Excluir</button></td></tr>`).join('')||'<tr><td colspan="3" style="text-align:center;color:var(--muted)">Nenhuma publicação.</td></tr>'}</tbody></table></div>`}
  app().innerHTML=header('admin')+`<main class="wrap" style="padding-bottom:8px"><h1 class="pg-h1">Painel administrativo</h1><div class="tabs" role="tablist">${tabs.map(([k,l])=>`<button role="tab" aria-selected="${A.tab===k}" data-atab="${k}">${l}${(k==='cad'&&ov.pending)||(k==='cont'&&ov.listingsPending)||(k==='den'&&ov.reports)?` (${k==='cad'?ov.pending:k==='cont'?ov.listingsPending:ov.reports})`:''}</button>`).join('')}</div>${body}</main>`+footer();
}

/* ===== Roteador ===== */
const ROUTES=['home','eventos','educacao','campeonatos','lojas','fornecedores','marcas','tecnologia','network','mercado','radar','busca','favoritos','cadastro','meu-perfil','admin','entrar','criar-conta','completar-conta','configurar-perfil','agendamentos','mensagens','perfil','profissional'];
let routeSeq=0;
/* Tela 404 dentro do app (rotas de #endereço). O servidor tem a sua própria em /404.html para caminhos que não existem. */
function notFoundPage(){
  return `<main class="nf" role="main"><div class="nf-card">
    <div class="nf-mark" aria-hidden="true"><svg viewBox="0 0 356 358"><use href="#hb-mark"/></svg></div>
    <p class="nf-code">404</p>
    <h1>Página não encontrada</h1>
    <p class="nf-txt">O endereço que você abriu não existe ou foi movido. Volte ao início e continue de onde parou.</p>
    <div class="nf-act"><button class="btn" data-go="${S.acc?'home':'entrar'}">${S.acc?'Ir para o início':'Entrar'}</button>${S.acc?'<button class="btn ghost" data-go="busca">Buscar profissionais</button>':''}</div>
  </div></main>`;
}
async function route(){
  const seq=++routeSeq;
  let [r,arg]=(location.hash||'#home').slice(1).split('/');
  if(!ROUTES.includes(r)||(r==='profissional'&&!/^p\d+$/.test(arg||''))){ /* endereço que não existe: página 404 própria (antes caía em silêncio na Início) */
    CUR='404';document.body.classList.remove('appmode');
    app().innerHTML=notFoundPage();document.title='Página não encontrada | HAS BEAUTY';window.scrollTo(0,0);return;
  }
  const redir=to=>{r=to;history.replaceState(null,'','#'+to)};
  if(!S.acc&&!AUTH_ROUTES.includes(r))redir('entrar');
  if(S.acc&&AUTH_ROUTES.includes(r))redir(needProfile()?'completar-conta':'home');
  if(S.acc&&needProfile()&&r!=='completar-conta')redir('completar-conta');   /* entrou por Google/Apple e ainda falta telefone e CPF/CNPJ */
  if(S.acc&&!needProfile()&&r==='completar-conta')redir('home');
  if(S.acc&&needSetup()&&r!=='configurar-perfil'&&!AUTHY.includes(r))redir('configurar-perfil');
  if(r==='admin'&&!isAdmin())redir('home');
  if(r!=='mensagens')MSG.cur=null;
  CUR=r;document.body.classList.toggle('appmode',!AUTHY.includes(r));
  if(r==='completar-conta'){completePage(true);document.title='Complete seu cadastro | HAS BEAUTY';window.scrollTo(0,0);return}
  if(AUTH_ROUTES.includes(r)){authPage(r);document.title=(r==='entrar'?'Entrar':'Criar conta')+' | HAS BEAUTY';return}
  const pages={home:homePage,mercado:mercadoPage,network:netPage,radar:radarPage,busca:searchPage,favoritos:favPage,cadastro:signupPage,'meu-perfil':meuPerfil,admin:adminPage,'configurar-perfil':()=>setupPage(),agendamentos:agendaPage,mensagens:msgPage,perfil:perfilPage,profissional:()=>proPage(arg)};
  let done=false;const snap=app().innerHTML;
  const skT=AUTHY.includes(r)?0:setTimeout(()=>{if(!done&&seq===routeSeq&&app().innerHTML===snap){app().innerHTML=skelPage(r);window.scrollTo(0,0)}},90);
  try{try{await (MODS[r]?modPage(r):pages[r]())}finally{done=true;clearTimeout(skT)}}
  catch(e){
    if(seq!==routeSeq||e.status===401)return;
    app().innerHTML=header(r)+`<main class="wrap"><div class="empty-state mt40"><p>${esc(e.status!==undefined?(e.message||'Não foi possível carregar.'):'Não foi possível abrir esta página agora. Toque em tentar de novo.')}</p><button class="btn" data-retry>Tentar de novo</button></div></main>`+footer();
  }
  if(seq!==routeSeq)return;
  const t={home:'HAS BEAUTY',cadastro:'Cadastro | HAS BEAUTY','meu-perfil':'Meu perfil | HAS BEAUTY',admin:'Admin | HAS BEAUTY',busca:'Busca | HAS BEAUTY',favoritos:'Favoritos | HAS BEAUTY',mercado:'Mercado | HAS BEAUTY',network:'Network | HAS BEAUTY',radar:'Radar | HAS BEAUTY','configurar-perfil':(needSetup()?'Complete seu cadastro':'Editar perfil')+' | HAS BEAUTY',agendamentos:'Agendamentos | HAS BEAUTY',mensagens:'Mensagens | HAS BEAUTY',perfil:'Meu perfil | HAS BEAUTY',profissional:'Perfil | HAS BEAUTY'};
  document.title=t[r]||(MOD_NAME[r]+' | HAS BEAUTY');
  window.scrollTo(0,0);
}
function go(r){if(location.hash==='#'+r)route();else location.hash=r}
function refreshHeader(){const h=$('.hdr');if(h)h.outerHTML=deskHeader(CUR)}
function syncFav(id){
  const f=S.favs.includes(id);
  $$(`[data-fav="${id}"]`).forEach(b=>{b.classList.toggle('on',f);b.setAttribute('aria-pressed',f);if(b.classList.contains('heart'))b.setAttribute('aria-label',f?'Remover dos favoritos':'Salvar nos favoritos');else{const s=$('span',b);if(s)s.textContent=f?'Salvo nos favoritos':'Salvar nos favoritos'}});
  refreshHeader();
}
const reloadHere=()=>route();

/* ===== Eventos de interface ===== */
document.addEventListener('click',e=>{
  const t=e.target;let el;
  const pop=$('#acc-pop');
  if(t.closest('[data-acc]')){const b=t.closest('[data-acc]'),o=pop.hidden;pop.hidden=!o;b.setAttribute('aria-expanded',o);return}
  if(pop&&!pop.hidden&&!t.closest('#acc-pop'))pop.hidden=true;
  if(t.closest('[data-reload]')){location.reload();return}
  if(t.closest('[data-retry]')){route();return}
  if(t.closest('[data-logout]')){logout();return}
  if(t.closest('[data-back]')){if(history.length>1)history.back();else go('home');return}
  if(t.id==='ov'||t.closest('[data-close]')){closeSheet();return}
  if(el=t.closest('[data-fav]')){if(needLogin())return;const id=el.dataset.fav;act(async()=>{const r=await POST('/api/favorites/toggle',{ref:id});if(r.on)S.favs.push(id);else S.favs=S.favs.filter(x=>x!==id);syncFav(id);toast(r.on?'Salvo nos favoritos':'Removido dos favoritos');if(CUR==='favoritos'&&$('#ov').hidden)favPage()});return}
  if(el=t.closest('[data-follow]')){if(needLogin())return;const id=el.dataset.follow;
    if(FOLLOW_BUSY.has(id))return; /* clique repetido enquanto o anterior não terminou: ignora */
    const want=!S.follows.includes(id);FOLLOW_BUSY.add(id);
    $$(`[data-follow="${id}"]`).forEach(b=>b.disabled=true);
    act(async()=>{const r=await POST('/api/follows/toggle',{pro:id,on:want});
      const had=S.follows.includes(id);
      if(r.on&&!had){S.follows.push(id);S.fc.following++}else if(!r.on&&had){S.follows=S.follows.filter(x=>x!==id);S.fc.following=Math.max(0,S.fc.following-1)}
      $$(`[data-follow="${id}"]`).forEach(b=>{b.textContent=r.on?'Seguindo':'Seguir';b.setAttribute('aria-pressed',r.on)});
      $$(`[data-fcount="${id}"]`).forEach(b=>{b.textContent=r.followers});
      $$('[data-fcount-me]').forEach(b=>{b.textContent=S.fc.following});
      toast(r.on?'Você começou a seguir':'Você deixou de seguir')}).finally(()=>{FOLLOW_BUSY.delete(id);$$(`[data-follow="${id}"]`).forEach(b=>b.disabled=false)});return}
  if(el=t.closest('[data-flist]')){if(needLogin())return;openFollowList(el.dataset.flist);return}
  if(el=t.closest('[data-meet]')){const id=el.dataset.meet;act(async()=>{const r=await POST(`/api/listings/${id}/interest`),k='m:'+id;S.joined=S.joined.filter(x=>x!==k);if(r.on)S.joined.push(k);toast(r.on?'Participação confirmada':'Participação cancelada');if(CUR==='network')netPage();if(!$('#ov').hidden){const it=byId(id);if(it)it.going=r.count;openItem(id)}});return}
  if(el=t.closest('[data-group]')){const id=el.dataset.group;act(async()=>{const r=await POST(`/api/groups/${id}/join`),k='g:'+id;S.joined=S.joined.filter(x=>x!==k);if(r.on)S.joined.push(k);toast(r.on?'Você entrou no grupo':'Você saiu do grupo');netPage()});return}
  if(el=t.closest('[data-interest]')){const id=el.dataset.interest;act(async()=>{const r=await POST(`/api/listings/${id}/interest`);S.interest=S.interest.filter(x=>x!==id);if(r.on)S.interest.push(id);el.textContent=r.on?'Interesse registrado':'Tenho interesse';el.setAttribute('aria-pressed',r.on);toast(r.on?'Interesse registrado':'Interesse removido')});return}
  if(el=t.closest('[data-thread]')){act(()=>openThread(el.dataset.thread));return}
  if(el=t.closest('[data-reply]')){const id=el.dataset.reply,v=$('#reply-t').value.trim();if(!v){toast('Escreva sua resposta antes de enviar');return}act(async()=>{await POST(`/api/threads/${id}/replies`,{body:v});await openThread(id);toast('Resposta enviada');if(CUR==='network')netPage()});return}
  if(t.closest('[data-newthread]')){if(needLogin())return;openSheet(`${closeBtn}<div class="body"><h2>Nova pergunta</h2><form class="form" id="thread-form" novalidate><div class="f"><label for="nt-q">Sua pergunta</label><textarea id="nt-q" maxlength="200" style="min-height:80px"></textarea></div><div class="f"><label for="nt-tag">Assunto</label><select id="nt-tag">${THREAD_TAGS.map(x=>`<option>${x}</option>`).join('')}</select></div><div class="err" id="nt-err" role="alert" style="color:var(--bad);font-size:13px"></div><button class="btn" type="submit">Publicar</button></form></div>`);return}
  if(t.closest('[data-newgroup]')){if(needLogin())return;openSheet(`${closeBtn}<div class="body"><h2>Criar grupo</h2><form class="form" id="group-form" novalidate><div class="f"><label for="ng-n">Nome do grupo</label><input id="ng-n" type="text" maxlength="60"></div><div class="err" id="ng-err" role="alert" style="color:var(--bad);font-size:13px"></div><button class="btn" type="submit">Criar grupo</button></form></div>`);return}
  if(el=t.closest('[data-newlisting]')){if(needLogin())return;openListingForm(el.dataset.newlisting);return}
  if(el=t.closest('[data-dellisting]')){if(!el.dataset.sure){el.dataset.sure='1';el.innerHTML='Confirmar?';return}act(async()=>{await POST(`/api/listings/${el.dataset.dellisting}/delete`);toast('Anúncio excluído');route()});return}
  if(el=t.closest('[data-open]')){openItem(el.dataset.open);return}
  if(el=t.closest('[data-info]')){openInfo(el.dataset.info);return}
  if(el=t.closest('[data-signup]')){
    const tp=el.dataset.signup;if(needLogin())return;
    if(S.reg){const mod=TIPO_MOD[S.reg.tipo];if(S.reg.tipo===tp&&mod&&S.reg.status==='aprovado'){openListingForm(mod);return}go('meu-perfil');return}
    D=newDraft(tp);go('cadastro');return}
  if(el=t.closest('[data-msg]')){startConv(+el.dataset.msg);return}
  if(el=t.closest('[data-conv]')){MSG.cur=+el.dataset.conv;route();return}
  if(t.closest('[data-convback]')){MSG.cur=null;route();return}
  if(el=t.closest('[data-aact]')){const [id,st]=el.dataset.aact.split(':');act(async()=>{await PATCH('/api/appointments/'+id,{status:st});toast('Agendamento atualizado');agendaPage();refreshCounters()});return}
  if(el=t.closest('[data-review]')){openReview(+el.dataset.review);return}
  if(el=t.closest('[data-star]')){REV.nota=+el.dataset.star;paintStars();return}
  if(t.closest('[data-sendreview]')){if(!REV.nota){$('#rv-err').textContent='Escolha uma nota de 1 a 5 estrelas.';return}act(async()=>{await POST(`/api/appointments/${REV.id}/review`,{nota:REV.nota,texto:$('#rv-t').value});closeSheet();toast('Avaliação enviada. Obrigada!');agendaPage()});return}
  if(t.closest('[data-pay]')){act(async()=>{const r=await POST('/api/registration/pay');location.href=r.url});return}
  if(el=t.closest('[data-go]')){closeSheet();$('#nav')?.classList.remove('open');go(el.dataset.go);return}
  if(t.closest('[data-menu]')){const n=$('#nav'),o=n.classList.toggle('open');t.closest('[data-menu]').setAttribute('aria-expanded',o);return}
  /* cadastro */
  if(el=t.closest('[data-tipo]')){D.tipo=el.dataset.tipo;stepRender();return}
  if(t.closest('[data-snext]')){nextStep();return}
  if(t.closest('[data-sback]')){D.step--;D.err={};stepRender();return}
  if(el=t.closest('[data-cycle]')){D.cycle=el.dataset.cycle;stepRender();return}
  if(el=t.closest('[data-plan]')){D.plano=el.dataset.plan;stepRender();return}
  if(t.closest('[data-sfinish]')){finishSignup();return}
  /* perfil */
  if(el=t.closest('[data-ptab]')){PT=el.dataset.ptab;meuPerfil();return}
  if(el=t.closest('[data-delphoto]')){act(async()=>{await DEL('/api/me/gallery/'+el.dataset.delphoto);await loadMe();toast('Foto removida');meuPerfil()});return}
  if(t.closest('[data-delete-profile]')){const b=t.closest('[data-delete-profile]');if(b.dataset.sure){act(async()=>{await POST('/api/registration/delete');await loadMe();D=newDraft();toast('Cadastro excluído');meuPerfil()})}else{b.dataset.sure='1';b.textContent='Toque de novo para confirmar a exclusão'}return}
  if(t.closest('[data-delaccount]')){openSheet(`${closeBtn}<div class="body"><h2>Excluir minha conta</h2><p style="margin:0;color:var(--muted)">Isso apaga seus dados, agendamentos, mensagens e anúncios, e não pode ser desfeito. ${S.acc&&S.acc.hasPassword===false?'Confirme digitando o e-mail da sua conta.':'Confirme com a sua senha.'}</p><form class="form" id="delete-form" novalidate><div class="f"><label for="dl-s">${S.acc&&S.acc.hasPassword===false?'E-mail da conta':'Senha'}</label><input id="dl-s" type="${S.acc&&S.acc.hasPassword===false?'email':'password'}" autocomplete="${S.acc&&S.acc.hasPassword===false?'email':'current-password'}" autocapitalize="none" spellcheck="false"></div><div class="err" id="dl-err" role="alert" style="color:var(--bad);font-size:13px"></div><button class="btn" type="submit">Excluir definitivamente</button></form></div>`);return}
  /* admin */
  if(el=t.closest('[data-atab]')){A.tab=el.dataset.atab;adminPage();return}
  if(el=t.closest('[data-areg]')){A.reg=el.dataset.areg;adminPage();return}
  if(el=t.closest('[data-demoin]')){act(async()=>{applyMe(await POST('/api/admin/demo',{tipo:el.dataset.demoin}));toast('Modo demonstração aberto');go(isPro(S.acc)?'configurar-perfil':'meu-perfil')});return}
  if(el=t.closest('[data-demoexit]')){act(async()=>{applyMe(await POST('/api/demo/exit',{}));toast('De volta como administradora');go('admin')});return}
  if(el=t.closest('[data-democlear]')){act(async()=>{const r=await POST('/api/admin/demo/clear',{});toast(r.removed?'Contas de demonstração apagadas':'Não havia contas de demonstração');adminPage()});return}
  if(el=t.closest('[data-reg]')){const [id,st]=el.dataset.reg.split(':');if(st==='recusado'||st==='suspenso'){askMotivo(id,st);return}act(async()=>{await PATCH('/api/admin/registrations/'+id,{status:st});toast('Status atualizado: '+st);adminPage()});return}
  if(el=t.closest('[data-regpay]')){const [id,st]=el.dataset.regpay.split(':');act(async()=>{await PATCH('/api/admin/registrations/'+id,{pay_status:st});toast('Pagamento atualizado');adminPage()});return}
  if(el=t.closest('[data-lst]')){const [id,st]=el.dataset.lst.split(':');act(async()=>{await PATCH('/api/admin/listings/'+id,{status:st});toast('Anúncio '+st);adminPage()});return}
  if(el=t.closest('[data-rev]')){const [id,st]=el.dataset.rev.split(':');act(async()=>{await PATCH('/api/admin/reviews/'+id,{status:st});toast('Avaliação '+st);adminPage()});return}
  if(el=t.closest('[data-delthread]')){act(async()=>{await POST(`/api/admin/threads/${el.dataset.delthread}/delete`);toast('Conversa excluída');adminPage()});return}
});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){if(!$('#ov').hidden)closeSheet();const p=$('#acc-pop');if(p)p.hidden=true}});
document.addEventListener('input',e=>{
  const t=e.target;
  if(t.dataset&&t.dataset.bind){const k=t.dataset.bind;D.fresh=false;D[k]=t.type==='checkbox'?t.checked:t.value;if(D.err[k]){delete D.err[k];const er=t.closest('.f,.ck')?.querySelector('.err');if(er)er.remove()}if(k==='descricao')$('#bio-n').textContent=t.value.length}
});
document.addEventListener('change',e=>{
  const t=e.target,d=t.dataset||{};
  if(d.afeat){act(async()=>{await PATCH('/api/admin/listings/'+d.afeat,{featured:t.checked});toast('Destaque atualizado')});return}
  if(d.ahide){act(async()=>{await PATCH('/api/admin/listings/'+d.ahide,{hidden:!t.checked});toast(t.checked?'Item visível':'Item oculto nas páginas públicas')});return}
  if(d.averify){act(async()=>{await PATCH('/api/admin/registrations/'+d.averify,{verified:t.checked});toast(t.checked?'Perfil verificado':'Verificação removida')});return}
  if(d.pplan){
    const k=d.pplan,box=t.closest('[data-plan-panel]'),perms={proc:parseInt($('#pc-'+k).value,10)};
    $$('[data-pperm]',box).forEach(c=>perms[c.dataset.pperm]=c.checked);
    act(async()=>{const r=await PUT('/api/admin/plans/'+k,{price:parseFloat($('#pp-'+k).value),perms});S.plans=r.plans;toast('Plano atualizado')});
    return;
  }
  if(t.type==='file'&&d.galadd!==undefined){
    const f=t.files[0];if(!f)return;t.value='';
    act(async()=>{const b=await prepImage(f,{max:1600});await API('POST','/api/me/gallery',b,true);await loadMe();toast('Foto adicionada');meuPerfil()});
  }
});
document.addEventListener('submit',e=>{
  const f=e.target;
  if(f.id==='login-form'||f.id==='signup-form'||f.id==='forgot-form'||f.id==='reset-form')return; /* tratados em auth.js */
  e.preventDefault();
  if(f.id==='q-form'){S.q=$('#q').value.trim();if(CUR==='busca')searchPage();else go('busca');return}
  if(f.id==='contact-form'){
    act(async()=>{try{S.setup=await PUT('/api/me/contacts',{wa:$('#c-wa').value,ig:$('#c-ig').value,agenda:$('#c-ag').disabled?'':$('#c-ag').value});toast('Contatos salvos');meuPerfil()}catch(er){const m=Object.values(er.fields||{})[0];toast(m||er.message)}});return}
  if(f.id==='thread-form'){const q=$('#nt-q').value.trim();act(async()=>{try{const r=await POST('/api/threads',{q,tag:$('#nt-tag').value});closeSheet();toast('Pergunta publicada');netPage()}catch(er){$('#nt-err').textContent=er.message}});return}
  if(f.id==='group-form'){const n=$('#ng-n').value.trim();act(async()=>{try{await POST('/api/groups',{name:n});closeSheet();toast('Grupo criado');netPage();await loadMe()}catch(er){$('#ng-err').textContent=er.message}});return}
  if(f.id==='msg-form'){const ta=$('#msg-t'),v=ta.value.trim();if(!v)return;ta.value='';act(async()=>{await POST(`/api/conversations/${MSG.cur}/messages`,{body:v});await pollThread()});return}
  if(f.id==='delete-form'){const pw=$('#dl-s').value;act(async()=>{try{await POST('/api/me/delete',S.acc&&S.acc.hasPassword===false?{confirmEmail:pw}:{senha:pw});closeSheet();S.acc=null;S.setup=null;S.reg=null;stopPolling();toast('Conta excluída');go('entrar')}catch(er){$('#dl-err').textContent=er.message}});return}
  if(f.id==='listing-form'){
    const mod=f.dataset.mod,F=FORMS[mod],g=k=>{const x=$('#lf-'+k);return x?x.value.trim():''};
    const body={mod,title:g('title'),desc:g('desc'),cat:g('cat'),cidade:g('cidade'),uf:g('uf'),date:g('date'),end:g('end'),tags:g('tags')};
    (F.extra||[]).forEach(k=>body[k]=g(k));
    act(async()=>{try{const eid=f.dataset.edit,r=eid?await PUT('/api/listings/'+eid,body):await POST('/api/listings',body);closeSheet();toast(eid?(r.status==='pendente'?'Alterações enviadas para nova aprovação':'Anúncio atualizado'):r.status==='aprovado'?'Publicado!':'Enviado para aprovação da equipe');if(CUR==='meu-perfil'||CUR==='network'||MODS[CUR])route()}catch(er){if(er.fields&&Object.keys(er.fields).length)openListingForm(mod,er.fields,body,f.dataset.edit||'');else toast(er.message)}});
  }
});
addEventListener('hashchange',route);
/* Trocou de celular para computador (ou o contrário): refaz a página no layout certo, sem perder o que foi digitado. */
MQ.addEventListener('change',()=>{
  setDev();
  if(AUTHY.includes(CUR))return;
  const y=scrollY;
  if(CUR==='configurar-perfil'&&P)setupPage(true);else route();
  scrollTo(0,y);
});

/* ===== Início: pergunta ao servidor quem está logado e só então desenha a tela ===== */
async function boot(){
  const qs=new URLSearchParams(location.search);let resetToken=null,payId=null;
  if(qs.get('reset'))resetToken=qs.get('reset');
  if(qs.get('checkout')==='return')payId=qs.get('payment_id')||qs.get('collection_id');
  if(qs.get('oauth_error'))AU.flash=OAUTH_MSG[qs.get('oauth_error')]||OAUTH_MSG.falhou;
  if(qs.has('reset')||qs.has('checkout')||qs.has('oauth_error'))history.replaceState(null,'',location.pathname+location.hash);
  try{await loadMe()}catch(e){app().innerHTML=`<main class="wrap"><div class="empty-state mt40"><p>${esc(e.message)}</p><button class="btn" data-reload>Tentar de novo</button></div></main>`;return}
  if(S.acc){startPolling();if(payId&&S.reg)await act(async()=>{const r=await POST('/api/payments/confirm',{payment_id:payId});S.reg=r.reg;toast(r.reg.payOk?'Pagamento confirmado!':'Pagamento em processamento. Avisaremos quando for confirmado.')})}
  await route();
  if(resetToken)openReset(resetToken);
}
boot();
