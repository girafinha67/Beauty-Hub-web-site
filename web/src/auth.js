/* ===== Entrada: login, criação de conta e redefinição de senha (tudo no servidor) ===== */
Object.assign(ICONS,{
 mail:'<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m4 7 8 6 8-6"/>',
 phone:'<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A15 15 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
 idcard:'<rect x="3" y="6" width="18" height="12" rx="2.5"/><path d="M3 10.5h18M7 15h4"/>',
 eye:'<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
 eyeoff:'<path d="M3 3l18 18M10.6 6.2A9.6 9.6 0 0 1 12 5.5C18.4 5.5 22 12 22 12a17 17 0 0 1-3.2 3.9M6.6 7.7A17 17 0 0 0 2 12s3.6 6.5 10 6.5c1.6 0 3-.4 4.2-1M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
 chev:'<path d="m9 5 7 7-7 7"/>',
 back:'<path d="m15 5-7 7 7 7"/>',
 out:'<path d="M9 4H5v16h4M16 8l4 4-4 4M20 12H9"/>'
});
const AUTH_ROUTES=['entrar','criar-conta'];
const AU={obj:'encontrar',papel:'Cliente',nome:'',tel:'',doc:'',email:'',senha:'',aceite:false,err:{}};
const emailOk=v=>/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
const senhaOk=v=>v.length>=8&&/\d/.test(v)&&/[^A-Za-z0-9]/.test(v);
const digits=v=>String(v||'').replace(/\D/g,'');
function cpfOk(v){
  v=digits(v);if(v.length!==11||/^(\d)\1+$/.test(v))return false;
  for(const n of [9,10]){let s=0;for(let i=0;i<n;i++)s+=+v[i]*(n+1-i);const d=(s*10)%11%10;if(d!==+v[n])return false}
  return true;
}
function cnpjOk(v){
  v=digits(v);if(v.length!==14||/^(\d)\1+$/.test(v))return false;
  for(const n of [12,13]){let s=0,p=n-7;for(let i=0;i<n;i++){s+=+v[i]*p--;if(p<2)p=9}const d=s%11<2?0:11-s%11;if(d!==+v[n])return false}
  return true;
}
const maskTel=v=>{v=digits(v).slice(0,11);return v.length>10?`(${v.slice(0,2)}) ${v.slice(2,7)}-${v.slice(7)}`:v.length>6?`(${v.slice(0,2)}) ${v.slice(2,6)}-${v.slice(6)}`:v.length>2?`(${v.slice(0,2)}) ${v.slice(2)}`:v};
const censorDoc=v=>{const d=String(v||'').replace(/\D/g,'');if(d.length===11)return '***.'+d.slice(3,6)+'.'+d.slice(6,9)+'-**';if(d.length===14)return '**.***.'+d.slice(5,8)+'/'+d.slice(8,12)+'-**';return d?'•'.repeat(Math.min(d.length,14)):''};
const censorMail=e=>{const [u,d]=String(e||'').split('@');if(!d)return '';const [dn,...t]=d.split('.');return u.slice(0,1)+'•••••@'+dn.slice(0,1)+'•••'+(t.length?'.'+t.join('.'):'')};
const maskDoc=(v,cnpj)=>{v=digits(v).slice(0,cnpj?14:11);
  if(v.length>11)return v.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{0,2})$/,'$1.$2.$3/$4-$5').replace(/[-/.]$/,'');
  return v.replace(/^(\d{3})(\d{0,3})(\d{0,3})(\d{0,2})$/,(m,a,b,c,d)=>a+(b?'.'+b:'')+(c?'.'+c:'')+(d?'-'+d:''))};
async function logout(){
  try{await POST('/api/auth/logout')}catch(e){}
  S={acc:null,setup:null,reg:null,favs:[],follows:[],interest:[],joined:[],counts:{notif:0,msgs:0},plans:S.plans,cfg:S.cfg,q:''};
  CACHE.clear();stopPolling();closeSheet();go('entrar');
}

/* ----- visual (v2.9): cartão com cabeçalho vinho no celular; painel da marca + formulário no computador ----- */
const AUTHY=[...AUTH_ROUTES,'completar-conta'];
const needProfile=()=>!!S.acc&&!!S.acc.needsProfile;
const OAUTH_MSG={
 cancelado:'Login cancelado. Você pode tentar de novo quando quiser.',
 sessao:'Não foi possível confirmar o login (a sessão expirou). Tente de novo.',
 falhou:'Não foi possível entrar com essa conta agora. Tente de novo em instantes.',
 naoconfigurado:'Esse tipo de login ainda não está ativado neste servidor.',
 emailexiste:'Já existe uma conta com esse e-mail. Entre com seu e-mail e sua senha (ou use "Esqueci minha senha").',
 sememail:'O provedor não informou um e-mail verificado. Use outro método para entrar.',
 muitas:'Muitas tentativas. Aguarde alguns minutos e tente de novo.'
};
const logoMark=(sm)=>`<span class="pinlogo ${sm?'sm':''}"><svg viewBox="0 0 356 358" role="img" aria-label="HAS BEAUTY"><use href="#hb-mark"/></svg></span>`;
/* assinatura completa (monograma + HAS BEAUTY), só em tamanhos grandes: abaixo disso usa-se o monograma */
const logoFull=()=>`<svg class="hb-full" viewBox="0 0 596 481" role="img" aria-label="HAS BEAUTY"><use href="#hb-logo" width="596" height="481"/></svg>`;
const bubbles='<i class="bubble b1"></i><i class="bubble b2"></i><i class="bubble b3"></i><i class="bubble b4"></i>';
const G_SVG='<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';
const A_SVG='<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701"/></svg>';
const socialBtns=()=>`<div class="ax-soc"><button type="button" class="ax-sb g" data-social="google">${G_SVG}<span>Continuar com o Google</span></button><button type="button" class="ax-sb a" data-social="apple">${A_SVG}<span>Continuar com a Apple</span></button></div><div class="ax-or"><span>ou</span></div>`;
/* moldura única das três telas */
function axShell(title,sub,body,cls=''){
  const again=!!document.querySelector('.ax-card'); /* a animação de entrada só roda na 1ª vez; refazer a tela (erro, trocar objetivo) não pisca */
  return `<div class="ax">${bubbles}<div class="ax-card ${cls}${again?'':' ax-enter'}">
   <header class="ax-head" aria-hidden="true"><div class="ax-mobhead">${logoMark(true)}<span class="ax-ht">${title}</span></div><div class="ax-brand">${logoFull()}<small>Para quem vive de beleza.</small></div></header>
   <section class="ax-panel"><h1 class="ax-h">${title}</h1><p class="ax-sub">${sub}</p>${body}</section></div></div>`;
}
/* campo: rótulo (com * no computador), campo e, se for senha, o olho */
const axf=(id,label,attrs,err,pw,cls='')=>`<div class="ax-f ${cls}"><label for="${id}">${label}<i aria-hidden="true">*</i></label><div class="ax-row"><div class="ax-inp ${err?'bad':''}"><input id="${id}" ${/type="(email|password)"/.test(attrs)?'autocapitalize="none" autocorrect="off" spellcheck="false" ':''}${attrs}></div>${pw?`<button type="button" class="ax-eye" data-eye aria-label="Mostrar senha">${ic('eye')}</button>`:''}</div>${err?`<div class="err ax-err" role="alert">${err}</div>`:''}</div>`;
const axObjs=()=>{const opt=(k,ico,t,d)=>`<button type="button" class="ax-obj" data-obj="${k}" aria-pressed="${AU.obj===k}"><span class="oi">${ic(ico)}</span><span class="ot"><b>${t}</b><small>${d}</small></span><i class="radio"></i></button>`;
  return `<span class="ax-cap">Qual o seu objetivo?</span><div class="ax-objs">${opt('encontrar','search','Quero encontrar','Profissionais, cursos, eventos e lojas.')}${opt('divulgar','star','Quero divulgar','Mostre seu trabalho ou negócio.')}</div>`};
const axPapel=()=>AU.obj==='encontrar'?`<div class="ax-f"><label for="s-papel">Você é</label><div class="ax-row"><div class="ax-inp ax-sel"><select id="s-papel" data-au="papel">${['Cliente','Aluna ou estudante','Profissional de beleza'].map(o=>`<option ${o===AU.papel?'selected':''}>${o}</option>`).join('')}</select>${ic('chev')}</div></div></div>`:'';
const axAceite=E=>`<label class="ax-ck"><input type="checkbox" data-au="aceite" ${AU.aceite?'checked':''}><span>Ao continuar, eu concordo com os <button type="button" class="lk" data-info="termos">Termos de Uso</button> e a <button type="button" class="lk" data-info="priv">Política de Privacidade</button> do HAS BEAUTY.</span></label>${E.aceite?`<div class="err ax-err" role="alert">${E.aceite}</div>`:''}`;
const axPersonal=E=>{const enc=AU.obj==='encontrar';return `<div class="ax-grid">
    ${axf('s-nome','Nome completo','type="text" data-au="nome" autocomplete="name" placeholder="Ex: Maria Silva" value="'+esc(AU.nome)+'"',E.nome,0,'ax-full')}
    ${axf('s-tel','Telefone','type="tel" data-au="tel" inputmode="tel" autocomplete="tel" placeholder="(41) 99999-9999" value="'+esc(AU.tel)+'"',E.tel)}
    ${axf('s-doc',enc?'CPF':'CPF ou CNPJ','type="text" data-au="doc" inputmode="numeric" placeholder="'+(enc?'000.000.000-00':'CPF ou CNPJ')+'" value="'+esc(AU.doc)+'"',E.doc)}</div>`};

function loginPage(msg){
  const note=msg||AU.flash||'';AU.flash='';
  app().innerHTML=axShell('Entrar','Acesse sua conta HAS BEAUTY.',`${socialBtns()}
   <form id="login-form" novalidate>
    ${axf('l-email','E-mail','type="email" autocomplete="email" inputmode="email" placeholder="E-mail" value="'+esc(AU.email)+'"','')}
    ${axf('l-senha','Senha','type="password" autocomplete="current-password" placeholder="Senha"','',1)}
    <div class="ax-err formerr" id="l-err" role="alert">${note}</div>
    <button class="ax-go" type="submit">Entrar</button>
   </form>
   <button type="button" class="ax-link" data-auth="forgot">Esqueci minha senha</button>
   <p class="ax-alt"><span>Novo por aqui?</span> <button type="button" data-auth="signup">Criar conta</button></p>`,'ax-login');
}
function signupAuthPage(){
  const E=AU.err;
  app().innerHTML=axShell('Criar conta','Junte-se ao HAS BEAUTY e conecte-se com o mercado da beleza.',`${socialBtns()}
   <form id="signup-form" novalidate>
    ${axObjs()}${axPapel()}${axPersonal(E)}
    ${axf('s-email','E-mail','type="email" data-au="email" autocomplete="email" placeholder="nome@email.com" value="'+esc(AU.email)+'"',E.email)}
    ${axf('s-senha','Senha','type="password" data-au="senha" autocomplete="new-password" placeholder="Crie uma senha" value="'+esc(AU.senha)+'"',E.senha,1)}
    <p class="ax-hint">Mínimo de 8 caracteres, com um número e um caractere especial (!@#$%...).</p>
    ${axAceite(E)}
    <div class="ax-err formerr" role="alert">${esc(E.form||'')}</div>
    <button class="ax-go" type="submit">Criar conta</button>
   </form>
   <p class="ax-alt"><span>Já tem conta?</span> <button type="button" data-auth="login">Entrar</button></p>`,'ax-wide');
}
/* quem entrou por Google/Apple: falta o que o login social não traz (objetivo, telefone, CPF/CNPJ e aceite dos termos) */
function completePage(fresh){
  if(fresh||AU.cdone!==S.acc.id){Object.assign(AU,{cdone:S.acc.id,nome:S.acc.nome||'',tel:'',doc:'',aceite:false,err:{}})}
  const E=AU.err,first=esc((S.acc.nome||'').split(' ')[0]);
  app().innerHTML=axShell('Quase lá!',`Olá, ${first}! Falta pouco para liberar sua conta.`,`
   <form id="complete-form" novalidate>
    ${axObjs()}${axPapel()}${axPersonal(E)}
    ${axAceite(E)}
    <div class="ax-err formerr" role="alert">${esc(E.form||'')}</div>
    <button class="ax-go" type="submit">Concluir cadastro</button>
   </form>
   <button type="button" class="ax-link" data-logout>Sair da conta</button>`,'ax-wide');
}
function authPage(r){window.scrollTo(0,0);r==='criar-conta'?signupAuthPage():loginPage()}

/* ----- ações ----- */
document.addEventListener('click',e=>{
  const t=e.target;let el;
  if(el=t.closest('[data-auth]')){
    const a=el.dataset.auth;
    if(a==='signup'){AU.err={};go('criar-conta')}
    else if(a==='login'){go('entrar')}
    else if(a==='forgot'){openForgot()}
    return;
  }
  if(el=t.closest('[data-social]')){
    const p=el.dataset.social;
    if(S.cfg&&S.cfg.social&&!S.cfg.social[p]){toast('Entrar '+(p==='google'?'com o Google':'com a Apple')+' ainda não está ativado neste servidor.');return}
    el.classList.add('busy');el.setAttribute('aria-busy','true');
    location.href='/api/auth/oauth/'+p+'/start';return}
  if(el=t.closest('[data-obj]')){AU.obj=el.dataset.obj;AU.err={};CUR==='completar-conta'?completePage():signupAuthPage();return}
  if(el=t.closest('[data-eye]')){const i=el.parentElement.querySelector('input'),show=i.type==='password';i.type=show?'text':'password';el.innerHTML=ic(show?'eyeoff':'eye');el.setAttribute('aria-label',show?'Ocultar senha':'Mostrar senha');return}
  if(t.closest('[data-logout]')){logout();toast('Você saiu da conta');return}
},true);
document.addEventListener('input',e=>{
  const t=e.target,k=t.dataset&&t.dataset.au;if(!k)return;
  if(k==='tel')t.value=maskTel(t.value);
  if(k==='doc')t.value=maskDoc(t.value,AU.obj==='divulgar');
  AU[k]=t.type==='checkbox'?t.checked:t.value;
  if(AU.err[k]){delete AU.err[k];const er=t.closest('.ax-f,.ax-ck')?.querySelector('.err');if(er)er.remove();t.closest('.ax-f')?.querySelector('.ax-inp')?.classList.remove('bad')}
});
/* voltou pelo botão "voltar" do navegador depois de ir ao Google/Apple: destrava os botões */
addEventListener('pageshow',e=>{if(e.persisted)$$('.ax-sb.busy').forEach(b=>{b.classList.remove('busy');b.removeAttribute('aria-busy')})});
document.addEventListener('change',e=>{const t=e.target;if(t.dataset&&t.dataset.au==='papel')AU.papel=t.value});

document.addEventListener('submit',async e=>{
  const f=e.target;
  if(f.id==='login-form'){
    e.preventDefault();
    const em=$('#l-email').value.trim().toLowerCase(),pw=$('#l-senha').value;AU.email=em;
    const box=$('#l-err');
    if(!emailOk(em)||!pw){box.textContent='Informe seu e-mail e sua senha.';return}
    try{applyMe(await POST('/api/auth/login',{email:em,senha:pw}))}catch(er){box.textContent=er.message;return}
    AU.senha='';toast('Bem-vinda, '+firstName()+'!');startPolling();go('home');
  }
  if(f.id==='signup-form'){
    e.preventDefault();
    const E={},enc=AU.obj==='encontrar';
    if(AU.nome.trim().split(/\s+/).filter(Boolean).length<2||AU.nome.trim().length<5)E.nome='Informe seu nome completo.';
    const tel=digits(AU.tel);if(tel.length<10||tel.length>11)E.tel='Informe o telefone com DDD.';
    if(enc?!cpfOk(AU.doc):!(cpfOk(AU.doc)||cnpjOk(AU.doc)))E.doc=enc?'CPF inválido. Confira os números.':'CPF ou CNPJ inválido. Confira os números.';
    const em=AU.email.trim().toLowerCase();
    if(!emailOk(em))E.email='Informe um e-mail válido, como nome@email.com.';
    if(!senhaOk(AU.senha))E.senha='A senha precisa de 8 caracteres, um número e um caractere especial.';
    if(!AU.aceite)E.aceite='Aceite os termos para continuar.';
    if(!Object.keys(E).length){
      try{applyMe(await POST('/api/auth/signup',{obj:AU.obj,papel:AU.papel,nome:AU.nome.trim(),tel:AU.tel,doc:AU.doc,email:em,senha:AU.senha,aceite:AU.aceite}))}
      catch(er){Object.assign(E,er.fields||{});if(!Object.keys(E).length)E.form=er.message}
    }
    AU.err=E;
    if(Object.keys(E).length){signupAuthPage();const first=$('.ax-f .err,.ax-ck+.err');first&&first.closest('.ax-f')?.querySelector('input,select')?.focus();return}
    Object.assign(AU,{senha:'',aceite:false,err:{}});
    toast('Conta criada com sucesso!');startPolling();go('configurar-perfil');
  }
  if(f.id==='complete-form'){
    e.preventDefault();
    const E={},enc=AU.obj==='encontrar';
    if(AU.nome.trim().split(/\s+/).filter(Boolean).length<2||AU.nome.trim().length<5)E.nome='Informe seu nome completo.';
    const tel=digits(AU.tel);if(tel.length<10||tel.length>11)E.tel='Informe o telefone com DDD.';
    if(enc?!cpfOk(AU.doc):!(cpfOk(AU.doc)||cnpjOk(AU.doc)))E.doc=enc?'CPF inválido. Confira os números.':'CPF ou CNPJ inválido. Confira os números.';
    if(!AU.aceite)E.aceite='Aceite os termos para continuar.';
    if(!Object.keys(E).length){
      try{applyMe(await POST('/api/auth/complete',{obj:AU.obj,papel:AU.papel,nome:AU.nome.trim(),tel:AU.tel,doc:AU.doc,aceite:AU.aceite}))}
      catch(er){Object.assign(E,er.fields||{});if(!Object.keys(E).length)E.form=er.message}
    }
    AU.err=E;
    if(Object.keys(E).length){completePage();const bad=$('.ax-f .err');bad&&bad.closest('.ax-f')?.querySelector('input,select')?.focus();return}
    Object.assign(AU,{aceite:false,err:{},doc:'',tel:'',cdone:0});
    toast('Cadastro concluído!');go('home');
  }
  if(f.id==='forgot-form'){
    e.preventDefault();
    const em=$('#fg-email').value.trim().toLowerCase(),box=$('#fg-err');
    if(!emailOk(em)){box.textContent='Informe um e-mail válido.';return}
    try{await POST('/api/auth/forgot',{email:em})}catch(er){box.textContent=er.message;return}
    AU.email=em;closeSheet();toast('Se esse e-mail tiver conta, enviamos o link para criar uma nova senha.');
  }
  if(f.id==='reset-form'){
    e.preventDefault();
    const pw=$('#rs-senha').value,box=$('#rs-err');
    if(!senhaOk(pw)){box.textContent='A nova senha precisa de 8 caracteres, um número e um caractere especial.';return}
    try{await POST('/api/auth/reset',{token:f.dataset.token,senha:pw})}catch(er){box.textContent=er.message;return}
    closeSheet();toast('Senha redefinida. Entre com a nova senha.');go('entrar');
  }
});
function openForgot(){
  openSheet(`${closeBtn}<div class="body"><h2>Redefinir senha</h2><p style="margin:0;color:var(--muted)">Informe o e-mail da conta. Enviaremos um link para você escolher uma nova senha.</p>
   <form id="forgot-form" class="form" novalidate><div class="f"><label for="fg-email">E-mail</label><input id="fg-email" type="email" autocomplete="email" autocapitalize="none" autocorrect="off" spellcheck="false" value="${esc(AU.email)}"></div><div class="err" id="fg-err" role="alert" style="color:var(--bad);font-size:13px"></div><button class="btn" type="submit">Enviar link</button></form></div>`);
}
function openReset(token){
  openSheet(`${closeBtn}<div class="body"><h2>Nova senha</h2><p style="margin:0;color:var(--muted)">Escolha uma nova senha para a sua conta.</p>
   <form id="reset-form" class="form" data-token="${esc(token)}" novalidate><div class="f"><label for="rs-senha">Nova senha</label><input id="rs-senha" type="password" autocomplete="new-password" autocapitalize="none" autocorrect="off" spellcheck="false"></div><p class="hint">Mínimo de 8 caracteres, com um número e um caractere especial.</p><div class="err" id="rs-err" role="alert" style="color:var(--bad);font-size:13px"></div><button class="btn" type="submit">Salvar nova senha</button></form></div>`);
}
