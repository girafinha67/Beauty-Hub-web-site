document.querySelectorAll('link[data-async]').forEach(function(l){l.media='all'});
const PROFILE_TYPES = [
 {id:'profissional',icon:'user',name:'Profissional',sub:'Lash, brows, estética e mais'},
 {id:'educacao',icon:'cap',name:'Educação',sub:'Cursos e especializações'},
 {id:'loja',icon:'bag',name:'Loja',sub:'Lojas físicas e online'},
 {id:'fornecedor',icon:'box',name:'Fornecedor',sub:'Distribuidores e atacado'},
 {id:'palestrante',icon:'chat',name:'Palestrante',sub:'Especialistas que ensinam'},
 {id:'evento',icon:'cal',name:'Evento',sub:'Congressos, feiras e workshops'},
 {id:'marca',icon:'tag',name:'Marca',sub:'Marcas de produtos e serviços'},
 {id:'tecnologia',icon:'cog',name:'Tecnologia',sub:'Equipamentos, software e inovação'},
 {id:'campeonato',icon:'trophy',name:'Campeonato',sub:'Competições e seletivas'}
];
const TIPO_MOD = {educacao:'educacao',evento:'eventos',campeonato:'campeonatos',loja:'lojas',marca:'marcas',fornecedor:'fornecedores',tecnologia:'tecnologia'};
const SERVICES = {'Cílios':['Extensão de cílios – Fio a fio','Volume brasileiro','Volume russo','Volume híbrido','Lash lifting','Remoção de extensão']};
const SPECIALTIES = ['Lash Designer','Educadora','Brow Designer','Esteticista','Nail Designer','Micropigmentadora','Palestrante'];
const PERM_LABELS = {galeria:'Galeria de fotos e vídeos',destaquePerfil:'Perfil em destaque',avaliacoes:'Avaliações de clientes',agendamento:'Link de agendamento',prioridade:'Prioridade nas buscas',selo:'Selo de verificação',destaqueHome:'Destaque na home',newsletter:'Divulgação na newsletter',suporte:'Suporte prioritário'};
const FORMS = {
 educacao:{label:'curso',cats:['Cursos','Especializações','Mentorias','Workshops'],date:'opt',extra:['modal','nivel']},
 eventos:{label:'evento',cats:['Congresso','Feira','Workshop','Encontro','Palestra'],date:'req',end:true},
 campeonatos:{label:'campeonato',cats:['Competição','Seletiva'],date:'req',extra:['stxt']},
 lojas:{label:'loja',cats:['Loja online','Loja física'],extra:['atend','envio']},
 marcas:{label:'marca',cats:['Marca oficial','Distribuidor'],extra:['atend','envio','prods']},
 fornecedores:{label:'fornecedor',cats:['Distribuidor','Atacado','Importador','Indústria'],extra:['atend','envio']},
 tecnologia:{label:'produto',cats:['Luzes e iluminação','Equipamentos','Mobiliário','Software'],extra:['marca','price']},
 network:{label:'meetup',cats:['Meetup'],date:'req'}
};
const OPTS = {modal:['Presencial','Online','Híbrido'],nivel:['Iniciante','Intermediário','Avançado'],stxt:['Inscrições abertas','Inscrições encerradas','Em breve'],atend:['Atacado e varejo','Atacado','Varejo'],envio:['Envio nacional','Envio regional','Retirada no local']};
const EXTRA_LABEL = {modal:'Modalidade',nivel:'Nível',stxt:'Situação das inscrições',atend:'Atendimento',envio:'Envio',marca:'Marca',price:'Preço de referência (R$)',prods:'Produtos (separe por vírgula)'};
const THREAD_TAGS = ['Geral','Lash Designers','Educação','Mercado','Equipamentos'];

let S={acc:null,setup:null,reg:null,favs:[],follows:[],interest:[],joined:[],counts:{notif:0,msgs:0},plans:{},cfg:{},q:''};
const CACHE=new Map();
const remember=l=>{(l||[]).forEach(x=>CACHE.set(x.id,x));return l||[]};
class ApiError extends Error{constructor(status,msg,fields){super(msg);this.status=status;this.fields=fields||{}}}
async function API(method,url,body,raw,ctype,again){
  const h={'X-BH':'1'};let b;
  if(raw){b=body;h['Content-Type']=ctype||'application/octet-stream'}
  else if(body!==undefined){b=JSON.stringify(body);h['Content-Type']='application/json'}
  let r,j=null,aborted=false;
  const tries=again||(method==='GET'?3:1);
  for(let n=0;n<tries;n++){
    const ac=window.AbortController?new AbortController():null,tm=ac&&raw?setTimeout(()=>{aborted=true;ac.abort()},120000):0;
    try{r=await fetch(url,{method,headers:h,body:b,credentials:'same-origin',signal:ac?ac.signal:undefined})}
    catch(e){r=null}
    clearTimeout(tm);
    if(r&&![502,503,504].includes(r.status))break;
    if(n<tries-1)await new Promise(ok=>setTimeout(ok,500*(n+1)+Math.random()*300));
  }
  if(!r)throw new ApiError(0,aborted?'O envio demorou demais. Confira sua internet e tente de novo.':'Sem conexão com o servidor. Verifique sua internet e tente de novo.');
  try{j=await r.json()}catch(e){}
  if(!r.ok){
    if(r.status===401&&S.acc&&!url.startsWith('/api/auth/')){S.acc=null;S.setup=null;S.reg=null;go('entrar')}
    const fb=r.status===413?'O arquivo é grande demais. Escolha uma foto menor.':r.status===431?'O texto enviado é grande demais.':'Algo deu errado. Tente de novo.';
    throw new ApiError(r.status,(j&&j.error)||fb,j&&j.fields);
  }
  return j;
}
const GET=u=>API('GET',u),POST=(u,b)=>API('POST',u,b||{}),PUT=(u,b)=>API('PUT',u,b),PATCH=(u,b)=>API('PATCH',u,b),DEL=u=>API('DELETE',u);
function applyMe(j){
  S.cfg=j.cfg||{};S.plans=j.plans||{};S.acc=j.account||null;S.setup=j.setup||null;S.reg=j.reg||null;
  S.favs=j.favs||[];S.follows=j.follows||[];S.interest=j.interest||[];S.joined=j.joined||[];S.counts=j.counts||{notif:0,msgs:0};
  S.fc={followers:(j.counts&&j.counts.followers)||0,following:(j.counts&&j.counts.following)||0}; /* /api/counters não traz estes dois */
}
const FOLLOW_BUSY=new Set();
async function loadMe(){applyMe(await GET('/api/me'))}
async function act(fn){try{return await fn()}catch(e){toast(e.message||'Algo deu errado.');return undefined}}
const ago=iso=>{
  const s=Math.max(0,(Date.now()-new Date(iso).getTime())/1e3);
  if(s<60)return 'agora';if(s<3600)return Math.floor(s/60)+' min atrás';if(s<86400)return Math.floor(s/3600)+' h atrás';if(s<604800)return Math.floor(s/86400)+' d atrás';
  const d=new Date(iso);return d.toLocaleDateString('pt-BR');
};
const isoDate=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;

addEventListener('unhandledrejection',e=>{e.preventDefault();console.error(e.reason)});
addEventListener('error',e=>{if(e&&e.target&&e.target.tagName==='IMG')return;console.error(e.error||e.message)});
document.addEventListener('error',e=>{const t=e.target;if(!t||t.tagName!=='IMG')return;t.style.visibility='hidden';const p=t.parentElement;if(p)p.classList.add('img-bad');const c=t.closest('.pc');if(c)c.classList.remove('has-cv')},true);
addEventListener('offline',()=>{try{toast('Você está sem internet. Assim que voltar, tudo continua de onde parou.')}catch(e){}});
addEventListener('online',()=>{try{toast('Conexão restabelecida.')}catch(e){}});

const uid=()=>window.crypto&&crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+Math.random().toString(36).slice(2);
async function decodeImg(file){
  if(window.createImageBitmap){try{return await createImageBitmap(file,{imageOrientation:'from-image'})}catch(e){}}
  return new Promise((ok,no)=>{const u=URL.createObjectURL(file),im=new Image();
    im.onload=()=>{URL.revokeObjectURL(u);ok(im)};
    im.onerror=()=>{URL.revokeObjectURL(u);no(new Error('Não consegui abrir essa imagem. Tente uma foto JPG ou PNG.'))};im.src=u});
}
async function prepImage(file,o={}){
  if(!file)throw new Error('Escolha uma imagem.');
  if(!/^image\//.test(file.type||'')&&!/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name||''))throw new Error('Escolha uma imagem (JPG, PNG ou WebP).');
  if(file.size>40*1024*1024)throw new Error('Essa imagem é grande demais. Escolha uma de até 40 MB.');
  const src=await decodeImg(file),w0=src.width,h0=src.height;
  if(!w0||!h0)throw new Error('Não consegui abrir essa imagem.');
  let W,H,sx=0,sy=0,sw=w0,sh=h0;
  if(o.cover){W=o.cover[0];H=o.cover[1];const k=Math.max(W/w0,H/h0);sw=W/k;sh=H/k;sx=(w0-sw)/2;sy=(h0-sh)/2}
  else if(o.square){W=H=o.square;const m=Math.min(w0,h0);sw=sh=m;sx=(w0-m)/2;sy=(h0-m)/2}
  else{const k=Math.min(1,(o.max||1600)/Math.max(w0,h0));W=Math.round(w0*k);H=Math.round(h0*k)}
  const c=document.createElement('canvas');c.width=W;c.height=H;
  const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,W,H);x.drawImage(src,sx,sy,sw,sh,0,0,W,H);
  if(src.close)src.close();
  const lim=o.limit||1.5*1024*1024;let b=null;
  for(const q of [.85,.75,.62,.5]){
    b=await new Promise(r=>c.toBlob(r,'image/jpeg',q));
    if(!b)throw new Error('Não consegui preparar a imagem.');
    if(b.size<=lim)break;
  }
  return b;
}
const blobB64=b=>new Promise((ok,no)=>{const r=new FileReader();r.onload=()=>ok(String(r.result).split(',')[1]||'');r.onerror=()=>no(new Error('Não consegui ler a imagem.'));r.readAsDataURL(b)});

/* ===== Dispositivo: celular (app) ou computador (site) =====
   O site escolhe a "casca" pela largura da tela e troca sozinho se a janela mudar (girar o celular, redimensionar). */
const MQ=matchMedia('(min-width:1024px)');
const DESK=()=>MQ.matches;
const setDev=()=>{document.documentElement.dataset.dev=DESK()?'d':'m'};
setDev();

const $=(s,r=document)=>r.querySelector(s), $$=(s,r=document)=>[...r.querySelectorAll(s)];
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const BRL=n=>'R$ '+Number(n).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
const ICONS={
 edit:'<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
 search:'<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
 pin:'<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
 cal:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
 heart:'<path d="M12 20s-7.5-4.6-9-9.4C2 7.2 4.2 4.5 7.2 4.5c1.9 0 3.4 1 4.8 2.8 1.4-1.8 2.9-2.8 4.8-2.8 3 0 5.2 2.7 4.2 6.1-1.5 4.8-9 9.4-9 9.4z"/>',
 arrow:'<path d="M5 12h14M13 6l6 6-6 6"/>',
 star:'<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
 check:'<path d="m5 12.5 4.5 4.5L19 7.5"/>',
 cap:'<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11.5V16c0 1.5 3 3 6 3s6-1.5 6-3v-4.5M22 9v6"/>',
 trophy:'<path d="M8 4h8v6a4 4 0 0 1-8 0zM8 6H4c0 3 1.5 4.5 4 5M16 6h4c0 3-1.5 4.5-4 5M12 14v4M8 20h8"/>',
 store:'<path d="M4 9l1.5-5h13L20 9v11H4zM4 9h16M10 20v-6h4v6"/>',
 bag:'<path d="M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2"/>',
 cog:'<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>',
 users:'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5c2 .7 3.5 2.5 3.5 5.5"/>',
 user:'<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/>',
 mic:'<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6"/>',
 chat:'<path d="M4 5h16v11H9l-5 4z"/>',
 menu:'<path d="M4 7h16M4 12h16M4 17h16"/>',
 close:'<path d="M6 6l12 12M18 6 6 18"/>',
 lock:'<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
 moon:'<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>',
 sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5"/>',
 box:'<path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5zM3 7.5l9 4.5 9-4.5M12 12v9"/>',
 truck:'<path d="M2 6h11v10H2zM13 9h4l3 3v4h-7"/><circle cx="7" cy="17" r="1.8"/><circle cx="17" cy="17" r="1.8"/>',
 shield:'<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="m8.5 12 2.5 2.5L15.5 10"/>',
 tag:'<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.3"/>',
 grid:'<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>',
 layers:'<path d="m12 3 9 5-9 5-9-5zM3 13l9 5 9-5"/>',
 bars:'<path d="M5 20v-6M12 20V8M19 20V4"/>',
 eyel:'<path d="M3 13c3.5-4 14.5-4 18 0-3.5 4-14.5 4-18 0z"/><path d="M5 8 7 10M9 5.5l.8 2.5M14 5.5l-.8 2.5M19 8l-2 2"/>',
 radar:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><path d="M12 12 18 6"/>',
 info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.1"/>',
 plus:'<path d="M12 5v14M5 12h14"/>'
};
const ic=(n,cls='')=>`<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]||''}</svg>`;
const MON=['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
const MONTHS=['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
const pd=iso=>{const [y,m,d]=iso.split('-').map(Number);return new Date(y,m-1,d)};
const fd=iso=>{const t=pd(iso);return `${t.getDate()} de ${MONTHS[t.getMonth()]} de ${t.getFullYear()}`};
const today=()=>{const t=new Date();return new Date(t.getFullYear(),t.getMonth(),t.getDate())};
const daysTo=iso=>Math.round((pd(iso)-today())/864e5);
function dateLabel(it){
  if(!it.date)return 'Início imediato';
  if(!it.end)return fd(it.date);
  const a=pd(it.date),b=pd(it.end);
  if(a.getMonth()===b.getMonth()&&a.getFullYear()===b.getFullYear())return `${a.getDate()} a ${b.getDate()} de ${MONTHS[a.getMonth()]} de ${a.getFullYear()}`;
  return fd(it.date)+' a '+fd(it.end);
}
function whenTxt(it){
  if(!it.date)return 'Início imediato';
  const last=daysTo(it.end||it.date);
  return last<0?dateLabel(it)+' (encerrado)':dateLabel(it);
}
const inDays=iso=>{const d=daysTo(iso);return d<0?'encerrado':d===0?'hoje':d===1?'amanhã':`em ${d} dias`};
const initials=n=>String(n||'?').split(/\s+/).filter(Boolean).slice(0,2).map(s=>s[0]).join('').toUpperCase();
const hash=s=>{let h=0;for(const ch of String(s))h=(h*31+ch.charCodeAt(0))>>>0;return h};

const PLANS=()=>S.plans;

function benefits(p){
  const x=p.perms,out=['Perfil com localização e contatos'];
  out.push(x.proc>0?`Até ${x.proc} procedimentos`:'Procedimentos ilimitados');
  out.push(x.galeria?'Galeria de fotos e vídeos':'Fotos do seu trabalho');
  ['destaquePerfil','avaliacoes','agendamento','prioridade','selo','destaqueHome','newsletter','suporte'].forEach(k=>{if(x[k])out.push(PERM_LABELS[k])});
  return out;
}

const byId=id=>CACHE.get(id);
const portfolioHTML=p=>{
 const pf=p.portfolio||p.gallery.map(u=>({url:u,svc:0})),tagged=pf.some(g=>g.svc&&!p.own);
 return `<div class="gal ro${tagged?' pf':''}">${pf.map(g=>{const s=g.svc&&p.services.find(x=>x.id===g.svc);
  return `<div class="gt"><img src="${esc(g.url)}" alt="Trabalho de ${esc(p.name)}${s?' · '+esc(s.n):''}" loading="lazy">${s?`<span class="gsv">${esc(s.n)}</span>`:''}${s&&!p.own?`<button class="gbook" data-xbook="${p.id}" data-xsvc="${s.id}" data-track="book" data-track-pro="${p.id}">Agendar este estilo</button>`:''}</div>`}).join('')}</div>`};
const MOD_ICON={educacao:'cap',eventos:'cal',campeonatos:'trophy',lojas:'store',fornecedores:'box',marcas:'tag',tecnologia:'cog',network:'users'};
const MOD_NAME={educacao:'Educação',eventos:'Eventos',campeonatos:'Campeonatos',lojas:'Lojas',fornecedores:'Fornecedores',marcas:'Marcas',tecnologia:'Tecnologias',network:'Network'};
const MODS={
 educacao:{title:'Educação',sub:'Cursos, especializações e mentorias para evoluir na carreira.',
  cta:{title:'Você é educadora?',text:'Divulgue seus cursos e conecte-se com alunas de todo o Brasil.',btn:'Cadastrar meu curso',tipo:'educacao'}},
 eventos:{title:'Eventos',sub:'Congressos, feiras, workshops e encontros do mercado de cílios.',
  cta:{title:'Você organiza um evento?',text:'Divulgue seu evento e seja encontrado por profissionais de todo o Brasil.',btn:'Cadastrar meu evento',tipo:'evento'}},
 campeonatos:{title:'Campeonatos',sub:'Competições e seletivas para mostrar o seu talento.',
  cta:{title:'Organiza um campeonato?',text:'Divulgue sua competição e alcance profissionais de todo o Brasil.',btn:'Cadastrar meu campeonato',tipo:'campeonato'}},
 lojas:{title:'Lojas',sub:'Lojas de produtos para extensão de cílios, na sua cidade e em todo o Brasil.',
  cta:{title:'Quer divulgar sua loja?',text:'Seja encontrada por profissionais de todo o Brasil.',btn:'Cadastrar minha loja',tipo:'loja'}},
 marcas:{title:'Marcas',sub:'As marcas que desenvolvem produtos e soluções para a sua carreira.',
  cta:{title:'É uma marca de produtos para lash?',text:'Cadastre sua marca e conecte-se com profissionais de todo o Brasil.',btn:'Cadastrar minha marca',tipo:'marca'}},
 fornecedores:{title:'Fornecedores',sub:'Distribuidores, atacadistas e indústrias que abastecem o seu estúdio.',
  cta:{title:'É fornecedor do mercado lash?',text:'Cadastre sua empresa e seja encontrado por profissionais e lojas de todo o Brasil.',btn:'Cadastrar meu fornecedor',tipo:'fornecedor'}},
 tecnologia:{title:'Tecnologias',sub:'Equipamentos e inovações para o seu atendimento.',
  cta:{title:'Trabalha com tecnologia para lash?',text:'Cadastre sua empresa e alcance profissionais de todo o Brasil.',btn:'Cadastrar minha empresa',tipo:'tecnologia'}}
};
const NAV=[['home','Explorar'],['eventos','Eventos'],['educacao','Educação'],['mercado','Mercado'],['network','Network'],['radar','Radar']];
const NAV_OF={home:'home',eventos:'eventos',educacao:'educacao',mercado:'mercado',lojas:'mercado',fornecedores:'mercado',marcas:'mercado',tecnologia:'mercado',campeonatos:'mercado',network:'network',radar:'radar'};

const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();

function badgeOf(it){return it.mod==='educacao'?it.modal:it.mod==='campeonatos'?it.stxt:it.cat}
function metaOf(it){
  const m=[];
  if(it.mod==='educacao')m.push(['user',it.byName]);
  if(it.mod==='tecnologia')m.push(['bag',BRL(it.price)]);
  m.push(['pin',it.city]);
  if(it.date)m.push(['cal',whenTxt(it)]);
  return m;
}
const rateTxt=it=>`${it.rating.toFixed(1).replace('.',',')}`;
function card(it){
  const fav=S.favs.includes(it.id);
  const rate=it.rating?`<span class="rate">${ic('star','fill')} ${rateTxt(it)} <span>(${it.reviews})</span></span>`:'<span></span>';
  return `<article class="card" data-open="${it.id}">
   <button class="heart ${fav?'on':''}" data-fav="${it.id}" aria-pressed="${fav}" aria-label="${fav?'Remover dos favoritos':'Salvar nos favoritos'}">${ic('heart')}</button>
   <span class="badge">${esc(badgeOf(it))}</span>
   <h3><button data-open="${it.id}">${esc(it.title)}</button></h3>
   <p>${esc(it.desc)}</p>
   <ul class="meta">${metaOf(it).map(([i,t])=>`<li>${ic(i)}<span>${esc(t)}</span></li>`).join('')}</ul>
   <div class="card-f">${rate}<span class="more">Ver detalhes ${ic('arrow')}</span></div></article>`;
}
function proCard(p){
  const f=S.follows.includes(p.id);
  return `<article class="card" data-xpro="${p.id}">
   <div class="mini">${avatarHTML(p.photo,p.name,'lg')}<div class="grow"><h3 style="padding:0;font-size:28px"><button data-xpro="${p.id}">${esc(p.name)}</button></h3><small>${esc(p.role)}${p.verified?` · <span class="verified">${ic('shield')}Verificada</span>`:''}</small></div></div>
   <ul class="meta"><li>${ic('pin')}<span>${esc(p.city)}</span></li></ul>
   <div class="card-f">${p.rating?`<span class="rate">${ic('star','fill')} ${rateTxt(p)} <span>(${p.reviews})</span></span>`:'<span class="novo">Novo</span>'}<button class="btn sm" data-follow="${p.id}" aria-pressed="${f}">${f?'Seguindo':'Seguir'}</button></div></article>`;
}
function lashArc(){
  let l='',lid='';
  for(let i=0;i<=24;i++){
    const t=i/24,x=20+t*360,y=170-Math.sin(t*Math.PI)*58,th=-Math.PI/2+(t-.5)*1.4,L=22+Math.sin(t*Math.PI)*40;
    const ex=x+Math.cos(th)*L,ey=y+Math.sin(th)*L,cx=x+Math.cos(th)*L*.55+(t<.5?-4:4),cy=y+Math.sin(th)*L*.55;
    lid+=(i?'L':'M')+x.toFixed(1)+' '+y.toFixed(1);
    if(i%1===0)l+=`M${x.toFixed(1)} ${y.toFixed(1)}Q${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`;
  }
  return `<svg class="lash" viewBox="0 0 400 200" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="${lid}"/><path d="${l}"/></g></svg>`;
}
const brand=()=>`<button class="logo" data-go="home" aria-label="HAS BEAUTY, início">${logoMark(true)}<span>HAS BEAUTY</span></button>`;

/* ===== Estrutura: cabeçalho, rodapé, topo das páginas =====
   As páginas têm um só conteúdo e duas "cascas": computador (site, menu no topo) e celular (app, barra inferior).
   header() abre a casca e footer() fecha. O que fica no meio é o mesmo e se ajusta por CSS. */
const app=()=>$('#app');
const TAB_OF={home:'home',agendamentos:'agendamentos',mensagens:'mensagens',perfil:'perfil'};
let SHELL='',SHELLBAR=true;
const isAdmin=()=>!!S.acc&&S.acc.role==='admin';
const regRoute=()=>S.reg?'meu-perfil':'cadastro';
const bellBtn=()=>`<button class="ib" data-xnotif aria-label="Notificações">${ic('bell')}${S.counts.notif?`<span class="cnt">${S.counts.notif}</span>`:''}</button>`;
const demoBar=()=>S.acc&&S.acc.demo?`<div class="demo-bar" role="status"><span>Demo${S.reg?': '+esc((PROFILE_TYPES.find(t=>t.id===S.reg.tipo)||{}).name||''):''}</span><button type="button" data-demoexit>Voltar ao administrador</button></div>`:'';
function header(route,o={}){SHELL=route;SHELLBAR=!o.nobar;return demoBar()+(DESK()?deskHeader(route,o):mobHeader(route,o))}

function deskHeader(route,o={}){
  if(o.nobar||needSetup())return `<header class="hdr"><div class="wrap">${brand()}<div class="hdr-r"><button class="btn sm" data-logout>Sair da conta</button></div></div></header>`;
  const cur=NAV_OF[route]||'',a=myAcc()||{},nm=firstName()||'Conta';
  const items=[['perfil','Meu perfil','user'],['agendamentos','Agendamentos','cal'],['mensagens','Mensagens','chat'],['favoritos','Favoritos','heart'],[regRoute(),S.reg?'Meu plano e divulgação':'Criar perfil de divulgação','star']];
  if(isAdmin())items.push(['admin','Painel administrativo','cog']);
  return `<header class="hdr"><div class="wrap">${brand()}${route==='perfil'?'<span class="hdr-page">Meu perfil</span>':''}
   <nav class="nav" id="nav" aria-label="Principal">${NAV.map(([r,l])=>`<button data-go="${r}" ${cur===r?'aria-current="page"':''}>${l}</button>`).join('')}</nav>
   <div class="hdr-r">
    ${bellBtn()}
    <button class="ib" data-go="favoritos" aria-label="Favoritos">${ic('heart')}${S.favs.length?`<span class="cnt">${S.favs.length}</span>`:''}</button>
    <div class="acc"><button class="accb" data-acc aria-haspopup="true" aria-expanded="false"><span class="av">${esc(initials(a.nome||nm))}</span><span class="nm">${esc(nm)}</span>${ic('chev')}</button>
     <div class="pop" id="acc-pop" hidden>${items.map(([r,t,i])=>`<button data-go="${r}">${ic(i)}<span>${t}</span></button>`).join('')}<hr><button data-logout class="out">${ic('out')}<span>Sair da conta</span></button></div></div>
   </div></div></header>`;
}
function mobHeader(route,o={}){
  const main=TAB_OF[route]!==undefined,setup=route==='configurar-perfil';
  const bar=main
   ?`${logoRow()}<div class="ap-act">${bellBtn()}<button class="ib" data-xmore aria-label="Mais opções">${ic('dots')}</button></div>`
   :`<button class="ap-back" ${setup?'data-xback':'data-back'} aria-label="${setup&&needSetup()?'Sair da conta':'Voltar'}">${ic('back')}</button>${logoRow()}<span class="ap-sp"></span>`;
  return `<div class="app ${o.nobar?'nobar':''}"><header class="ap-top ${main?'home':''}">${bar}</header>`;
}

const legalLinks=()=>[['Sobre','sobre'],['Dúvidas frequentes','faq'],['Termos de uso','termos'],['Privacidade','priv'],...(S.cfg.contactEmail?[['Contato','contato']]:[])];
const legalLine=()=>`© ${new Date().getFullYear()} HAS BEAUTY`;
function deskFooter(){
  const L=([t,k])=>`<li><button data-info="${k}">${t}</button></li>`;
  return `<footer class="ftr"><div class="wrap"><div class="ftr-row">${brand()}
   <ul class="ftr-links">${legalLinks().map(L).join('')}</ul></div>
   <p class="legal">${legalLine()}</p></div></footer>`;
}
function mobLegal(){
  return `<footer class="m-legal"><ul>${legalLinks().map(([t,k])=>`<li><button data-info="${k}">${t}</button></li>`).join('')}</ul><p class="legal">${legalLine()}</p></footer>`;
}
function footer(){
  if(DESK())return deskFooter();
  const main=TAB_OF[SHELL]!==undefined;
  return `${main||!SHELLBAR?'':mobLegal()}${SHELLBAR?tabbar(TAB_OF[SHELL]||''):''}</div>`;
}

function deskHero({title,sub,search,q,ph,home}){
  return `<section class="hero ${home?'home':''}">${home?lashArc():''}<div class="wrap">
   <h1>${title}</h1><p class="sub">${sub}</p>
   ${search?`<form class="search" id="q-form" role="search">${ic('search')}<input id="q" type="search" placeholder="${esc(ph||'Buscar no HAS BEAUTY')}" value="${esc(q||'')}" aria-label="Buscar"><button class="btn sm" type="submit">Buscar</button></form>`:''}
   ${home?`<div class="hero-act"><button class="btn" data-go="${regRoute()}">${S.reg?'Meu plano e divulgação':'Divulgar meu trabalho'} ${ic('arrow')}</button><button class="btn ghost" data-go="network">Conhecer a comunidade</button></div>`:''}
  </div></section>`;
}
function mobHero({title,sub,search,q,ph}){
  return `<h1 class="ap-title">${title}</h1>${sub?`<p class="ap-sub">${sub}</p>`:''}${search?`<form class="ap-search" id="q-form" role="search">${ic('search')}<input id="q" type="search" placeholder="${esc(ph||'Buscar no HAS BEAUTY')}" value="${esc(q||'')}" aria-label="Buscar"><button class="fl" type="submit" aria-label="Buscar">${ic('arrow')}</button></form>`:''}`;
}
const hero=o=>DESK()?deskHero(o):mobHero(o);
function ctaBand(c){
  return `<section class="cta"><div><h3>${c.title}</h3><p>${c.text}</p></div><button class="btn" data-signup="${c.tipo}">${c.btn} ${ic('arrow')}</button></section>`;
}
function secH(t,link){return `<div class="sec-h"><h2>${t}</h2>${link||''}</div>`}
const tile=(k,desc)=>`<button class="mod" data-go="${k}"><span class="ico">${ic(MOD_ICON[k])}</span><h3>${MOD_NAME[k]}</h3><small>${desc}</small></button>`;
const empty=t=>`<div class="empty-state">${t}</div>`;
const loadingHTML=()=>`<div role="status" aria-busy="true" aria-label="Carregando" class="sk-col" style="padding:8px 0">${sk('60%','18px')}${sk('100%','14px')}${sk('85%','14px')}</div>`;

const MF={},MFI={};let MFK='';
const mfNew=()=>({q:'',city:'',cat:[],modal:[],nivel:[],atend:[],envio:[],marca:[],pmin:'',pmax:'',when:'',fav:false});
const MFG=[['cat','Categoria'],['modal','Modalidade'],['nivel','Nível'],['atend','Atendimento'],['envio','Envio'],['marca','Marca']];
const mfNum=v=>{const n=parseFloat(String(v==null?'':v).replace(/[^\d,.-]/g,'').replace(/\.(?=\d{3}\b)/g,'').replace(',','.'));return Number.isFinite(n)?n:null};
const mfNorm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const mfOpts=(items,k)=>[...new Set(items.map(i=>i[k]).filter(Boolean))].sort((a,b)=>String(a).localeCompare(String(b),'pt-BR'));
function mfCount(f){let n=0;if(f.q.trim())n++;if(f.city.trim())n++;MFG.forEach(([k])=>{if(f[k].length)n++});if(f.pmin!==''||f.pmax!=='')n++;if(f.when)n++;if(f.fav)n++;return n}
function mfApply(items,f){
  const q=mfNorm(f.q.trim()),c=mfNorm(f.city.trim()),pmin=mfNum(f.pmin),pmax=mfNum(f.pmax),today=isoDate(new Date()),wk=isoDate(new Date(Date.now()+7*864e5)),mo=isoDate(new Date(Date.now()+31*864e5));
  return items.filter(i=>{
    if(q&&!mfNorm([i.title,i.desc,i.cat,i.city,i.byName,i.marca,(i.tags||[]).join(' ')].join(' ')).includes(q))return false;
    if(c&&!mfNorm(i.city).includes(c))return false;
    for(const [k] of MFG)if(f[k].length&&!f[k].includes(i[k]))return false;
    const p=mfNum(i.price);if(pmin!==null&&(p===null||p<pmin))return false;if(pmax!==null&&(p===null||p>pmax))return false;
    if(f.when){const d=i.date||'';if(!d||d<today)return false;if(f.when==='week'&&d>wk)return false;if(f.when==='month'&&d>mo)return false}
    if(f.fav&&!S.favs.includes(i.id))return false;
    return true});
}
const mfBar=k=>{const f=MF[k],n=mfCount(f);return `<div class="mf-bar"><div class="ap-search mf-s">${ic('search')}<input type="search" data-mf-q placeholder="Buscar nesta página" value="${esc(f.q)}" aria-label="Buscar nesta página"><button class="fl" data-mf-open aria-label="Filtros${n?' ('+n+' ativos)':''}">${ic('sliders')}${n?`<i class="fl-n">${n}</i>`:''}</button></div></div>`};
const mfList=k=>{const items=mfApply(MFI[k]||[],MF[k]);return items.length?items.map(card).join(''):empty(mfCount(MF[k])?'Nada com esses filtros. Tente remover algum.':'Nada publicado aqui por enquanto.')};
function mfSheet(){
  const k=MFK,f=MF[k],all=MFI[k]||[],has=all.some(i=>mfNum(i.price)!==null),hasD=all.some(i=>i.date);
  const chips=(g)=>{const o=mfOpts(all,g);return o.length?`<div class="xchips">${o.map(v=>`<button type="button" class="xchip" data-mf-t="${g}" data-v="${esc(v)}" aria-pressed="${f[g].includes(v)}">${esc(v)}</button>`).join('')}</div>`:''};
  openSheet(`${closeBtn}<div class="body xfs"><h2>Filtros</h2>
   ${MFG.map(([g,l])=>{const c=chips(g);return c?`<span class="xcap">${l}</span>${c}`:''}).join('')}
   <span class="xcap">Cidade ou bairro</span><input class="xin" type="search" data-mf-city placeholder="Ex.: São Luís" value="${esc(f.city)}" aria-label="Cidade">
   ${has?`<span class="xcap">Faixa de preço (R$)</span><div class="xrange"><input type="number" inputmode="numeric" min="0" placeholder="De" data-mf-pmin value="${esc(f.pmin)}" aria-label="Preço mínimo"><span>até</span><input type="number" inputmode="numeric" min="0" placeholder="Até" data-mf-pmax value="${esc(f.pmax)}" aria-label="Preço máximo"></div>`:''}
   ${hasD?`<span class="xcap">Quando</span><div class="xchips">${[['','Qualquer data'],['week','Próximos 7 dias'],['month','Próximos 30 dias'],['next','Só futuros']].map(([v,l])=>`<button type="button" class="xchip" data-mf-when="${v}" aria-pressed="${f.when===v}">${l}</button>`).join('')}</div>`:''}
   <label class="xck"><input type="checkbox" data-mf-fav ${f.fav?'checked':''}><span>Somente meus favoritos</span></label>
   <div class="row-actions xfa"><button class="btn" data-mf-done>${mfLabel()}</button><button class="btn ghost" data-mf-clear>Limpar filtros</button></div></div>`);
}
const mfLabel=()=>{const n=mfApply(MFI[MFK]||[],MF[MFK]).length;return n?`Ver ${n} resultado${n===1?'':'s'}`:'Nenhum resultado'};
function mfRefresh(){const l=$('#mf-list');if(l)l.innerHTML=mfList(MFK);const d=$('[data-mf-done]');if(d)d.textContent=mfLabel();const b=$('[data-mf-open]');if(b){const n=mfCount(MF[MFK]);b.querySelector('.fl-n')?.remove();if(n)b.insertAdjacentHTML('beforeend',`<i class="fl-n">${n}</i>`)}}
let mfT;
document.addEventListener('input',e=>{const t=e.target;if(!t.matches||!MFK||!MF[MFK])return;const f=MF[MFK];
  if(t.matches('[data-mf-q]'))f.q=t.value;else if(t.matches('[data-mf-city]'))f.city=t.value;else if(t.matches('[data-mf-pmin]'))f.pmin=t.value===''?'':String(Math.max(0,+t.value));else if(t.matches('[data-mf-pmax]'))f.pmax=t.value===''?'':String(Math.max(0,+t.value));else return;
  clearTimeout(mfT);mfT=setTimeout(mfRefresh,200)});
document.addEventListener('change',e=>{const t=e.target;if(t.matches&&t.matches('[data-mf-fav]')&&MFK){MF[MFK].fav=t.checked;mfRefresh()}});
document.addEventListener('click',e=>{const t=e.target.closest&&e.target.closest('[data-mf-open],[data-mf-t],[data-mf-when],[data-mf-done],[data-mf-clear]');if(!t||!MFK||!MF[MFK])return;
  const f=MF[MFK];
  if(t.matches('[data-mf-open]'))return mfSheet();
  if(t.matches('[data-mf-t]')){const g=t.dataset.mfT,v=t.dataset.v,i=f[g].indexOf(v);i>=0?f[g].splice(i,1):f[g].push(v);t.setAttribute('aria-pressed',i<0);return mfRefresh()}
  if(t.matches('[data-mf-when]')){f.when=t.dataset.mfWhen;document.querySelectorAll('[data-mf-when]').forEach(b=>b.setAttribute('aria-pressed',b===t));return mfRefresh()}
  if(t.matches('[data-mf-done]'))return closeSheet();
  if(t.matches('[data-mf-clear]')){MF[MFK]=mfNew();closeSheet();const l=$('#mf-list');if(l)l.innerHTML=mfList(MFK);const s=$('[data-mf-q]');if(s)s.value='';mfRefresh()}});
async function modPage(k){
  const M=MODS[k],r=await GET('/api/listings?mod='+k),items=remember(r.items);
  MFK=k;MFI[k]=items;MF[k]=MF[k]||mfNew();
  app().innerHTML=header(k)+hero({title:M.title,sub:M.sub})+
  `<main class="wrap">${items.length?mfBar(k):''}<div class="list" id="mf-list">${mfList(k)}</div>${ctaBand(M.cta)}</main>`+footer();
}
function mercadoPage(){
  const ks=['lojas','fornecedores','marcas','tecnologia','campeonatos'];
  app().innerHTML=header('mercado')+hero({title:'Mercado',sub:'Lojas, fornecedores, marcas, tecnologias e campeonatos reunidos em um só lugar.'})+
  `<main class="wrap"><div class="mod-grid mt40">${ks.map(k=>tile(k,MODS[k].sub)).join('')}</div></main>`+footer();
}

const MOD_KEYS=['educacao','eventos','campeonatos','lojas','fornecedores','marcas','tecnologia'];
function resultsBlock(items,pros){
  let h='';
  MOD_KEYS.forEach(k=>{const l=items.filter(i=>i.mod===k);if(l.length)h+=`${secH(MOD_NAME[k])}<div class="grid">${l.map(card).join('')}</div>`});
  const mt=items.filter(i=>i.mod==='network');
  if(mt.length)h+=`${secH('Meetups')}<div class="grid">${mt.map(card).join('')}</div>`;
  if(pros.length)h+=`${secH('Profissionais')}<div class="grid">${pros.map(proCard).join('')}</div>`;
  return h;
}
async function searchPage(){
  const q=S.q||'',r=q.trim()?await GET('/api/search?q='+encodeURIComponent(q)):{items:[],pros:[]};
  const items=remember(r.items),pros=remember(r.pros);
  app().innerHTML=header('busca')+hero({title:'Busca',sub:q?`Resultados para “${esc(q)}”`:'Digite um termo para buscar.',search:true,q})+
  `<main class="wrap">${items.length+pros.length?resultsBlock(items,pros):`<div class="mt40">${empty(q?'Nada encontrado. Tente outra palavra, como uma técnica ou o nome de uma cidade.':'Use o campo acima para buscar em todo o HAS BEAUTY.')}</div>`}</main>`+footer();
}
async function favPage(){
  const r=await GET('/api/favorites'),items=remember(r.items),pros=remember(r.pros);
  app().innerHTML=header('favoritos')+hero({title:'Favoritos',sub:'O que você salvou para consultar depois.'})+
  `<main class="wrap">${items.length+pros.length?resultsBlock(items,pros):`<div class="mt40">${empty('Você ainda não salvou nada. Toque no coração de um curso, evento, loja ou perfil para guardar aqui.')}</div>`}</main>`+footer();
}
async function radarPage(){
  const rows=remember((await GET('/api/radar')).items);
  app().innerHTML=header('radar')+hero({title:'Radar',sub:'O que vem por aí: eventos, cursos, campeonatos e encontros, em ordem de data.'})+
  `<main class="wrap"><div class="stack mt40 narrow">${rows.length?rows.map(i=>{const d=pd(i.date);return `<div class="row-card" data-open="${i.id}" style="cursor:pointer"><div class="dt"><b>${d.getDate()}</b><span>${MON[d.getMonth()]}</span></div><div style="flex:1;min-width:0"><h3>${esc(i.title)}</h3><small>${MOD_NAME[i.mod]} · ${esc(i.city)} · ${inDays(i.date)}</small></div><button class="btn sm ghost" data-open="${i.id}">Ver</button></div>`}).join(''):empty('Nenhuma data por enquanto.')}</div></main>`+footer();
}

async function netPage(){
  const n=await GET('/api/network');remember(n.meetups);remember(n.pros);
  const meet=m=>{const mj=S.joined.includes('m:'+m.id);return `<article class="card" data-open="${m.id}"><span class="badge">${esc(m.cat)}</span><h3><button data-open="${m.id}">${esc(m.title)}</button></h3><p>${esc(m.desc)}</p><ul class="meta"><li>${ic('cal')}${fd(m.date)}</li><li>${ic('pin')}${esc(m.city)}</li></ul><div class="card-f"><small style="color:var(--muted)">${m.going} confirmado${m.going===1?'':'s'}</small><button class="btn sm" data-meet="${m.id}" aria-pressed="${mj}">${mj?'Participação confirmada':'Quero participar'}</button></div></article>`};
  const grp=g=>{const j=S.joined.includes('g:'+g.id);return `<div class="row-card"><div class="av">${ic('users')}</div><div style="flex:1;min-width:0"><b>${esc(g.name)}</b><small style="display:block">${g.members.toLocaleString('pt-BR')} membro${g.members===1?'':'s'}</small></div><button class="btn sm ${j?'':'ghost'}" data-group="${g.id}" aria-pressed="${j}">${j?'Participando':'Entrar'}</button></div>`};
  const thr=t=>`<div class="row-card" data-thread="${t.id}" style="cursor:pointer"><div class="av">${initials(t.by)}</div><div style="flex:1;min-width:0"><h3>${esc(t.q)}</h3><small>${esc(t.by)} · ${ago(t.at)} · ${t.replies} resposta${t.replies===1?'':'s'}</small></div></div>`;
  app().innerHTML=header('network')+hero({title:'Network',sub:'Conecte-se com profissionais, participe de encontros e troque experiências.'})+
  `<main class="wrap">
   ${secH('Encontros',`<button class="lk2" data-newlisting="network">Criar meetup ${ic('plus')}</button>`)}<div class="grid">${n.meetups.length?n.meetups.map(meet).join(''):empty('Nenhum encontro marcado por enquanto.')}</div>
   ${n.pros.length?`${secH('Profissionais em destaque')}<div class="grid">${n.pros.map(proCard).join('')}</div>`:''}
   ${secH('Grupos',`<button class="lk2" data-newgroup>Criar grupo ${ic('plus')}</button>`)}<div class="stack narrow">${n.groups.length?n.groups.map(grp).join(''):empty('Ainda não há grupos. Crie o primeiro.')}</div>
   ${secH('Conversas',`<button class="lk2" data-newthread>Nova pergunta ${ic('plus')}</button>`)}<div class="stack narrow">${n.threads.length?n.threads.map(thr).join(''):empty('Ninguém perguntou nada ainda. Comece uma conversa.')}</div>
   ${ctaBand({title:'Você é profissional da área?',text:'Crie seu perfil, seja encontrada e conecte-se com profissionais de todo o Brasil.',btn:'Divulgar meu trabalho',tipo:'profissional'})}</main>`+footer();
}

let lastFocus=null,CUR='home';
let ovT=0,toastT=0;
function openSheet(html){
  clearTimeout(ovT);
  const o=$('#ov');if(o.hidden)lastFocus=document.activeElement;
  o.classList.remove('leaving');
  o.innerHTML=`<div class="sheet" role="dialog" aria-modal="true" aria-label="Detalhes" tabindex="-1">${html}</div>`;
  o.hidden=false;$('.sheet',o).focus();
}
function closeSheet(){
  const o=$('#ov');if(o.hidden||o.classList.contains('leaving'))return;
  const done=()=>{o.classList.remove('leaving');o.hidden=true;o.innerHTML='';if(lastFocus&&lastFocus.focus)try{lastFocus.focus()}catch(e){}};
  if(matchMedia('(prefers-reduced-motion:reduce)').matches){done();return}
  o.classList.add('leaving');clearTimeout(ovT);ovT=setTimeout(done,260);
}
function toast(msg){
  const b=$('#toast');clearTimeout(toast.t);clearTimeout(toastT);
  b.innerHTML=`<div class="toast">${esc(msg)}</div>`;
  toast.t=setTimeout(()=>{const t=$('.toast',b);if(!t)return;t.classList.add('leaving');toastT=setTimeout(()=>{b.innerHTML=''},320)},2800);
}
const closeBtn=`<button class="x" data-close aria-label="Fechar">${ic('close')}</button>`;
function favBtn(id){const f=S.favs.includes(id);return `<button class="btn ghost" data-fav="${id}" aria-pressed="${f}">${ic('heart')} <span>${f?'Salvo nos favoritos':'Salvar nos favoritos'}</span></button>`}
const needLogin=()=>{if(!S.acc){go('entrar');return true}return false};

function openItem(id){
  if(String(id)[0]==='p')return openPro(id);
  const it=byId(id);if(!it)return;
  const facts=[];
  if(it.date||it.mod==='educacao')facts.push(['Quando',whenTxt(it)]);
  facts.push(['Local',it.city]);
  if(it.mod==='educacao')facts.push(['Educadora',it.byName],['Modalidade',it.modal],['Nível',it.nivel]);
  if(it.mod==='campeonatos')facts.push(['Inscrições',it.stxt]);
  if(it.atend)facts.push(['Atendimento',it.atend],['Envio',it.envio]);
  if(it.mod==='tecnologia')facts.push(['Marca',it.marca],['Preço de referência',BRL(it.price)]);
  if(it.mod==='network')facts.push(['Confirmados',String(it.going)],['Organização',it.byName]);
  if(it.prods&&it.prods.length)facts.push(['Produtos',it.prods.join(', ')]);
  const on=it.mod==='network'?S.joined.includes('m:'+it.id):S.interest.includes(it.id);
  const act=it.mod==='network'?`<button class="btn" data-meet="${it.id}" aria-pressed="${on}">${on?'Participação confirmada':'Quero participar'}</button>`:`<button class="btn" data-interest="${it.id}" aria-pressed="${on}">${on?'Interesse registrado':'Tenho interesse'}</button>`;
  openSheet(`${closeBtn}<div class="body"><span class="badge">${esc(badgeOf(it))}</span><h2>${esc(it.title)}</h2><p style="margin:0;color:var(--muted)">${esc(it.desc)}</p>
   <div class="facts">${facts.map(([a,b])=>`<div class="fact"><small>${a}</small>${esc(b)}</div>`).join('')}</div>
   ${(it.tags||[]).length?`<div class="tags">${it.tags.map(t=>`<span class="tag">${esc(t)}</span>`).join('')}</div>`:''}
   <div class="row-actions">${it.mine?'':act}${it.mine?'':`<button class="btn ghost" data-msg="${it.owner}">${ic('chat')}Falar com o responsável</button>`}${favBtn(it.id)}${it.mine?'':`<button class="btn ghost mute" data-report="anuncio:${it.id}">${ic('flag')}Denunciar</button>`}</div>
   <p class="note">Inscrição, compra e pagamento acontecem direto com o responsável, fora do HAS BEAUTY.</p></div>`);
}
async function openThread(id){
  const t=await GET('/api/threads/'+id);
  openSheet(`${closeBtn}<div class="body"><span class="tag">${esc(t.tag)}</span><h2>${esc(t.q)}</h2><small style="color:var(--muted)">${esc(t.by)} · ${ago(t.at)}</small>
   <div class="stack">${t.replies.length?t.replies.map(r=>`<div class="row-card" style="align-items:flex-start"><div class="av">${initials(r.by)}</div><div style="flex:1;min-width:0"><b>${esc(r.by)}</b> <small>${ago(r.at)}</small><p style="margin:2px 0 0">${esc(r.body)}</p>${r.id?`<button type="button" class="linkbtn mute" data-report="resposta:${r.id}">${ic('flag')}Denunciar</button>`:''}</div></div>`).join(''):'<p class="note">Ainda sem respostas. Seja a primeira.</p>'}</div>
   <div class="f"><label for="reply-t">Sua resposta</label><textarea id="reply-t" maxlength="1000" style="min-height:80px"></textarea></div><div class="row-actions"><button class="btn" data-reply="${t.id}">Responder</button><button class="btn ghost mute" data-report="thread:${t.id}">${ic('flag')}Denunciar pergunta</button></div></div>`);
}
const INFO={
 sobre:['Sobre o HAS BEAUTY','<p>O HAS BEAUTY conecta clientes, profissionais, educadoras, lojas, marcas, eventos e campeonatos do mercado da beleza. Começamos pelo segmento Lash e a estrutura já prevê novas categorias.</p>'],
 prof:['Para profissionais','<p>Crie seu perfil, escolha um plano e seja encontrada por clientes e parceiros. As clientes solicitam horários e mandam mensagens direto pelo HAS BEAUTY; o pagamento do serviço é combinado com você.</p>'],
 emp:['Para empresas','<p>Lojas, marcas, fornecedores e organizadores de eventos têm cadastro próprio, com anúncios aprovados pela equipe e destaque conforme o plano.</p>'],
 faq:['Dúvidas frequentes','<p><b>O HAS BEAUTY vende serviços?</b><br>Não. A plataforma divulga profissionais e empresas e organiza solicitações de horário. O pagamento dos serviços é combinado diretamente com a profissional.</p><p><b>Como funciona a aprovação?</b><br>Todo cadastro de divulgação entra em análise e só libera os recursos do plano depois de aprovado pela equipe e com o pagamento em dia.</p><p><b>Posso cancelar meu plano?</b><br>Sim, a qualquer momento. O perfil continua ativo enquanto o pagamento estiver em dia.</p><p><b>Quais planos existem?</b><br>Básico, Profissional e Premium, com cobrança mensal ou anual (2 meses grátis).</p>']
};
async function openInfo(k){
  if(INFO[k]){const [t,h]=INFO[k];openSheet(`${closeBtn}<div class="body"><h2>${t}</h2><div class="stack" style="color:var(--muted)">${h}</div></div>`);return}
  await act(async()=>{const r=await GET('/api/content/'+k);openSheet(`${closeBtn}<div class="body"><h2>${esc(r.title)}</h2><div class="stack" style="color:var(--muted)">${r.html}</div></div>`)});
}

const defaultPlan=()=>{const P=PLANS(),k=Object.keys(P);return k.find(x=>P[x].pop)||k[0]};
const newDraft=tipo=>({step:1,tipo:tipo||'profissional',nome:(S.setup&&S.setup.nomeProf)||(S.acc?S.acc.nome:''),descricao:(S.setup&&S.setup.bio)||'',plano:defaultPlan(),cycle:'mensal',err:{},busy:false,done:false,fresh:true});
let D=newDraft();
const fe=k=>D.err[k]?`<div class="err" role="alert">${esc(D.err[k])}</div>`:'';
function planPrice(p){return D.cycle==='mensal'?`${BRL(p.price)} <small>/mês</small>`:`${BRL(p.price*10)} <small>/ano</small>`}
function stepHTML(){
  const head=(t,l)=>`<div class="steps" aria-hidden="true">${[1,2,3].map(i=>`<i class="${i<=D.step?'on':''}"></i>`).join('')}</div><span class="eyebrow">Passo ${D.step} de 3</span><h2>${t}</h2><p class="lead">${l}</p>`;
  const back=D.step>1?`<button class="btn ghost" data-sback>Voltar</button>`:'<span></span>';
  if(D.step===1)return head('Qual é o seu perfil?','Escolha a categoria que melhor representa você ou o seu negócio.')+
   `<div class="opts">${PROFILE_TYPES.map(t=>`<button class="opt" data-tipo="${t.id}" aria-pressed="${D.tipo===t.id}">${ic(t.icon)}<b>${t.name}</b><small>${t.sub}</small></button>`).join('')}</div><div class="nav-row">${back}<button class="btn" data-snext>Continuar ${ic('arrow')}</button></div>`;
  if(D.step===2)return head('Dados do seu perfil','Como você quer aparecer no HAS BEAUTY.')+
   `<form class="form" novalidate><div class="f"><label for="b-np">Nome de exibição (pessoa, estúdio, loja, evento…)</label><input id="b-np" type="text" maxlength="80" data-bind="nome" value="${esc(D.nome)}">${fe('nome')}</div>
    <div class="f"><label for="b-bio">Descrição (opcional)</label><textarea id="b-bio" maxlength="500" data-bind="descricao">${esc(D.descricao)}</textarea><div class="hint"><span id="bio-n">${D.descricao.length}</span>/500</div></div>
    ${D.tipo==='profissional'||D.tipo==='palestrante'?`<p class="note">Seus serviços, horários, endereço e contatos você preenche em “Editar perfil” logo depois.</p>`:`<p class="note">Depois da aprovação você publica seus anúncios (cursos, eventos, produtos…) no seu perfil.</p>`}</form>
    <div class="nav-row">${back}<button class="btn" data-snext>Continuar ${ic('arrow')}</button></div>`;
  const P=PLANS();
  return head('Escolha seu plano','Selecione o plano ideal para o seu perfil.')+
   `<div style="display:flex;justify-content:center"><div class="seg" role="group" aria-label="Ciclo de cobrança"><button data-cycle="mensal" aria-pressed="${D.cycle==='mensal'}">Mensal</button><button data-cycle="anual" aria-pressed="${D.cycle==='anual'}">Anual<small>2 meses grátis</small></button></div></div>
    <div class="plans">${Object.entries(P).map(([k,p])=>`<div class="plan ${p.pop?'pop':''} ${D.plano===k?'sel':''}">${p.pop?'<span class="pop-t">Mais popular</span>':''}<h3>${esc(p.name)}</h3><div class="price">${planPrice(p)}</div>${D.cycle==='anual'?`<small style="color:var(--muted)">Equivale a ${BRL(p.price*10/12)} por mês</small>`:''}<ul>${benefits(p).map(b=>`<li>${ic('check')}<span>${esc(b)}</span></li>`).join('')}</ul><button class="btn ${D.plano===k?'':'ghost'}" data-plan="${k}" aria-pressed="${D.plano===k}">${D.plano===k?'Plano selecionado':'Selecionar plano'}</button></div>`).join('')}</div>
    <p style="font-size:13px;color:var(--muted);text-align:center">Seu cadastro passa por análise da equipe. Os recursos do plano são liberados após a aprovação e a confirmação do pagamento. Você pode cancelar a qualquer momento.</p>
    ${D.err.form?`<div class="err" role="alert" style="text-align:center">${esc(D.err.form)}</div>`:''}
    <div class="nav-row">${back}<button class="btn" data-sfinish ${D.busy?'disabled':''}>Concluir cadastro ${ic('check')}</button></div>`;
}
function signupPage(){
  if(S.reg){go('meu-perfil');return}
  if(D.fresh&&!D.done)D=newDraft(D.tipo);
  app().innerHTML=header('cadastro')+`<main class="wrap"><div class="su"><div class="su-card" id="su">${D.done?doneHTML():stepHTML()}</div></div></main>`+footer();
}
function doneHTML(){
  const pro=D.tipo==='profissional'||D.tipo==='palestrante';
  return `<div class="success"><div class="ok">${ic('check')}</div><h2>Cadastro enviado!</h2><p class="lead" style="max-width:420px;margin:8px auto 20px">Seu perfil está em análise. Você acompanha o status e o pagamento do plano no seu perfil.${pro?' Enquanto isso, complete seus dados profissionais para aparecer nas buscas.':''}</p><div class="row-actions" style="justify-content:center">${pro?'<button class="btn" data-go="configurar-perfil">Completar perfil profissional</button>':''}<button class="btn ${pro?'ghost':''}" data-go="meu-perfil">Acessar meu perfil</button></div></div>`;
}
function validate(){
  const e={};
  if(D.step===2&&D.nome.trim().length<2)e.nome='Informe o nome que será exibido.';
  return e;
}
function stepRender(){const c=$('#su');if(c){c.innerHTML=D.done?doneHTML():stepHTML();window.scrollTo({top:0})}}
function nextStep(){
  D.fresh=false;D.err=validate();
  if(Object.keys(D.err).length){stepRender();const first=$('.err');if(first)first.closest('.f,.ck,.form')?.querySelector('input,select,textarea')?.focus();return}
  D.step++;stepRender();
}
async function finishSignup(){
  if(D.busy)return;D.busy=true;D.err={};stepRender();
  try{
    const r=await POST('/api/registration',{tipo:D.tipo,nome:D.nome.trim(),descricao:D.descricao.trim(),plan:D.plano,cycle:D.cycle});
    S.reg=r.reg;await loadMe();D.done=true;
  }catch(e){D.err=Object.assign({form:e.message},e.fields||{})}
  D.busy=false;stepRender();
}

let PT='sobre',MYLIST=[];
const permsNow=()=>S.reg&&S.reg.active&&S.plans[S.reg.plan]?S.plans[S.reg.plan].perms:{proc:0};
const isProTipo=()=>S.reg&&(S.reg.tipo==='profissional'||S.reg.tipo==='palestrante');
const dmy=iso=>String(iso||'').slice(0,10).split('-').reverse().join('/');
async function meuPerfil(){
  if(!S.reg){app().innerHTML=header('meu-perfil')+`<main class="wrap"><div class="empty-state mt40"><h2 style="font-size:34px;color:var(--ink)">Você ainda não divulga seu trabalho</h2><p>Faça o cadastro em 3 passos e escolha um plano para aparecer no HAS BEAUTY.</p><button class="btn" data-go="cadastro">Divulgar meu trabalho ${ic('arrow')}</button></div></main>`+footer();return}
  const u=S.reg,st=S.setup||{},P=PLANS()[u.plan]||{name:u.plan,price:0,perms:{}},x=permsNow(),tipo=PROFILE_TYPES.find(t=>t.id===u.tipo)||{name:u.tipo};
  const mine=await GET('/api/listings/mine');MYLIST=mine.items;
  let myposts=[];if(PT==='publicacoes'&&isProTipo()){try{myposts=(await GET('/api/me/posts')).items}catch(e){}}
  let rev=[];
  if(isProTipo()&&S.acc){try{rev=(await GET('/api/pros/p'+S.acc.id)).reviewList||[]}catch(e){}}
  const stMap={pendente:['Em análise',''],aprovado:['Aprovado','ok'],recusado:['Recusado','bad'],suspenso:['Suspenso','bad']};
  const [stT,stC]=stMap[u.status]||stMap.pendente;
  const firstWith=perm=>Object.values(PLANS()).find(p=>p.perms[perm]);
  const tabs=[['sobre','Sobre'],['anuncios','Anúncios']];
  if(isProTipo())tabs.push(['servicos','Serviços'],['avaliacoes','Avaliações'],['fotos','Fotos'],['publicacoes','Publicações']);
  tabs.push(['local','Localização']);
  if(!tabs.some(t=>t[0]===PT))PT='sobre';
  const svcAll=st.services||[],svcs=x.proc>0?svcAll.slice(0,x.proc):svcAll;
  let body='';
  if(PT==='sobre')body=`<p>${u.descricao?esc(u.descricao):'Adicione uma descrição para contar sobre o seu trabalho.'}</p>`;
  if(PT==='anuncios'){
    const okMod=TIPO_MOD[u.tipo],can=okMod&&u.status==='aprovado';
    const stl={pendente:'Em análise',aprovado:'Publicado',recusado:'Recusado'};
    body=`${okMod?`<div class="row-actions"><button class="btn sm" data-newlisting="${okMod}" ${can?'':'disabled'}>Novo ${FORMS[okMod].label}</button>${can?'':'<small style="color:var(--muted)">Disponível depois da aprovação do cadastro.</small>'}</div>`:''}
     ${MYLIST.length?`<div class="stack">${MYLIST.map(l=>`<div class="row-card"><div style="flex:1;min-width:0"><h3>${esc(l.title)}</h3><small>${MOD_NAME[l.mod]} · ${stl[l.status]||l.status}${l.paused?' · pausado':''}${l.hidden?' · oculto':''}${l.date?' · '+dateLabel(l):''}</small></div><div class="row-actions" style="flex:none"><button class="btn sm ghost" data-editlisting="${l.id}" aria-label="Editar ${esc(l.title)}">${ic('edit')}</button><button class="btn sm ghost" data-pauselisting="${l.id}:${l.paused?0:1}" aria-label="${l.paused?'Reativar':'Pausar'} ${esc(l.title)}">${ic(l.paused?'play':'pause')}</button><button class="btn sm ghost" data-dellisting="${l.id}" aria-label="Excluir ${esc(l.title)}">${ic('trash')}</button></div></div>`).join('')}</div>`:`<p class="note">Você ainda não publicou anúncios.</p>`}`;
  }
  if(PT==='servicos')body=`${svcManage(svcAll,svcs.length<svcAll.length?`<p class="locked">${ic('lock')}O plano ${esc(P.name)} exibe até ${x.proc} procedimentos. ${svcAll.length-svcs.length} ficam ocultos.</p>`:'')}`;
  if(PT==='avaliacoes')body=x.avaliacoes?(rev.length?`<div class="stack">${rev.map(r=>`<div class="row-card" style="align-items:flex-start"><div class="av">${esc(initials(r.autor))}</div><div><b>${esc(r.autor)}</b> <span class="rate">${ic('star','fill')} ${r.nota}</span> <small>${ago(r.at)}</small>${r.texto?`<p style="margin:2px 0 0">${esc(r.texto)}</p>`:''}${revReplyHTML(r,true)}</div></div>`).join('')}</div>`:`<div class="empty-state">Ainda sem avaliações. Clientes avaliam depois de um atendimento concluído.</div>`):`<p class="locked">${ic('lock')}Avaliações de clientes estão disponíveis a partir do plano ${esc((firstWith('avaliacoes')||{}).name||'superior')}, com o plano ativo.</p>`;
  if(PT==='fotos'){
    const g=st.gallery||[],max=x.galeria?20:3;
    body=`<div class="gal">${g.map(p=>`<div class="gt"><img src="${esc(p.url)}" alt="Foto do trabalho" loading="lazy"><button class="gdel" data-delphoto="${p.id}" aria-label="Remover foto">${ic('trash')}</button>${svcAll.length?`<select class="gsel" data-galsvc="${p.id}" aria-label="Serviço desta foto"><option value="0">Sem serviço</option>${svcAll.map(s=>`<option value="${s.id}"${p.svc===s.id?' selected':''}>${esc(s.n)}</option>`).join('')}</select>`:''}</div>`).join('')}${g.length<max?`<label class="gal-add">${ic('camera')}<span>Adicionar foto</span><input type="file" accept="image/jpeg,image/png,image/webp" data-galadd hidden></label>`:''}</div><p style="color:var(--muted);font-size:13px">${g.length} de ${max} fotos. ${x.galeria?'Galeria ampliada do seu plano.':'Planos com galeria liberam mais fotos.'}</p>`;
  }
  if(PT==='publicacoes')body=postsTab(myposts);
  if(PT==='local')body=st.cidade?`<p>${esc([st.rua&&(st.rua+', '+st.num),st.bairro].filter(Boolean).join(' · '))}</p><p>${esc(st.cidade)} - ${esc(st.uf)}</p><div class="row-actions"><button class="btn sm ghost" data-go="configurar-perfil">Editar endereço</button></div>`:'<p>Informe seu endereço em “Editar perfil”.</p>';
  const link=(href,label,icn)=>`<a class="btn ghost sm" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${ic(icn)}${label}</a>`;
  const waD=digits(st.wa),wa=waD?link('https://wa.me/55'+waD,'WhatsApp','chat'):'',ig=st.ig?link('https://instagram.com/'+st.ig,'Instagram','user'):'';
  const payLine=u.payOk?`Plano pago até ${dmy(u.paid_until)||'sem vencimento'}.`:u.pay_status==='pago'?'Pagamento vencido. Renove para manter os recursos do plano.':'Pagamento pendente.';
  const needsPay=!u.payOk;
  app().innerHTML=header('meu-perfil')+`<main class="wrap"><div class="pf"><div style="min-width:0">
   <div class="pf-hero">${avatarHTML(st.photo,u.nome,'lg')}<div style="flex:1;min-width:200px"><span class="status ${stC}">${stT}</span> ${S.acc&&x.selo?`<span class="verified">${ic('shield')}Verificada</span>`:''}<h1>${esc(u.nome)}</h1><p style="margin:4px 0 0;color:var(--muted)">${esc(tipo.name)}${st.cidade?' · '+esc(st.cidade)+' - '+esc(st.uf):''}</p></div></div>
   <div class="row-actions" style="margin-top:14px">${wa}${ig}${!wa&&!ig?'<small style="color:var(--muted)">Adicione seus contatos ao lado para aparecerem aqui.</small>':''}</div>
   <div class="tabs" role="tablist">${tabs.map(([k,l])=>`<button role="tab" aria-selected="${PT===k}" data-ptab="${k}">${l}${k==='avaliacoes'&&!x.avaliacoes?' '+ic('lock'):''}</button>`).join('')}</div><div class="stack">${body}</div></div>
   <aside style="min-width:0"><div class="panel"><h3>Seu plano</h3><div style="font-size:26px;font-weight:500">${esc(P.name)} <small style="font-size:14px;color:var(--muted)">${BRL(P.price)}/mês · ${u.cycle}</small></div><p class="note" style="margin:6px 0">${payLine}${u.status!=='aprovado'?' Os recursos são liberados após a aprovação.':''}</p>
    ${needsPay&&S.cfg.payments?`<button class="btn sm" data-pay>Pagar ${BRL(u.amount)} agora</button>`:needsPay?`<p class="note">A equipe confirma o pagamento e libera o plano.</p>`:''}
    <ul class="meta" style="margin:10px 0;flex-direction:column;gap:6px">${benefits(P).map(b=>`<li>${ic('check')}${esc(b)}</li>`).join('')}</ul></div>
   <div class="panel"><h3>Contatos</h3><form class="form" id="contact-form" novalidate><div class="f"><label for="c-wa">WhatsApp (com DDD)</label><input id="c-wa" type="text" inputmode="tel" value="${esc(st.wa||'')}" placeholder="(41) 99999-9999"></div><div class="f"><label for="c-ig">Instagram (usuário)</label><input id="c-ig" type="text" value="${esc(st.ig||'')}" placeholder="seuperfil"></div><div class="f"><label for="c-ag">Link de agendamento (https://…)</label><input id="c-ag" type="text" value="${esc(st.agenda||'')}" ${x.agendamento?'':'disabled'} placeholder="https://"></div>${x.agendamento?'':`<small class="locked">${ic('lock')}Disponível a partir do plano ${esc((firstWith('agendamento')||{}).name||'superior')}, com o plano ativo</small>`}<button class="btn sm" type="submit">Salvar contatos</button></form></div>
   <button class="btn ghost sm" data-delete-profile>Excluir meu cadastro de divulgação</button></aside></div></main>`+footer();
}

function openListingForm(mod,E={},v={},editId=''){
  const F=FORMS[mod];if(!F)return;
  const val=k=>esc(v[k]==null?'':v[k]);
  const err=k=>E[k]?`<div class="err" role="alert">${esc(E[k])}</div>`:'';
  const sel=(k,label,opts)=>`<div class="f"><label for="lf-${k}">${label}</label><select id="lf-${k}"><option value="">Selecione</option>${opts.map(o=>`<option ${v[k]===o?'selected':''}>${esc(o)}</option>`).join('')}</select>${err(k)}</div>`;
  const inp=(k,label,type='text',attrs='')=>`<div class="f"><label for="lf-${k}">${label}</label><input id="lf-${k}" type="${type}" value="${val(k)}" ${attrs}>${err(k)}</div>`;
  const today=isoDate(today_());
  openSheet(`${closeBtn}<div class="body"><h2>${editId?'Editar':'Novo'} ${F.label}</h2><form class="form" id="listing-form" data-mod="${mod}"${editId?` data-edit="${esc(editId)}"`:''} novalidate>
   ${inp('title','Título','text','maxlength="120"')}
   <div class="f"><label for="lf-desc">Descrição</label><textarea id="lf-desc" maxlength="600" style="min-height:90px">${val('desc')}</textarea>${err('desc')}</div>
   ${sel('cat','Categoria',F.cats)}
   <div class="xrow"><div class="f" style="flex:2"><label for="lf-cidade">Cidade</label><input id="lf-cidade" type="text" value="${esc(v.cidade||(S.setup&&S.setup.cidade)||'')}">${err('cidade')}</div><div class="f" style="flex:1"><label for="lf-uf">UF</label><select id="lf-uf"><option value="">UF</option>${UFS.map(u=>`<option ${(v.uf||(S.setup&&S.setup.uf))===u?'selected':''}>${u}</option>`).join('')}</select>${err('uf')}</div></div>
   ${F.date?inp('date','Data'+(F.date==='opt'?' de início (opcional)':''),'date',`min="${today}"`):''}${F.end?inp('end','Data final (opcional)','date',`min="${today}"`):''}
   ${(F.extra||[]).map(k=>OPTS[k]?sel(k,EXTRA_LABEL[k],OPTS[k]):k==='price'?inp(k,EXTRA_LABEL[k],'number','min="0" step="0.01" inputmode="decimal"'):inp(k,EXTRA_LABEL[k])).join('')}
   ${inp('tags','Etiquetas (separe por vírgula, opcional)')}
   <p class="note">${mod==='network'?'Encontros passam por aprovação da equipe antes de aparecer.':'Seu anúncio passa por aprovação da equipe antes de aparecer.'}</p>
   <button class="btn" type="submit">${editId?'Salvar alterações':'Enviar para aprovação'}</button></form></div>`);
}
const today_=()=>new Date();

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
const logoFull=()=>`<svg class="hb-full" viewBox="0 0 596 481" role="img" aria-label="HAS BEAUTY"><use href="#hb-logo" width="596" height="481"/></svg>`;
const bubbles='<i class="bubble b1"></i><i class="bubble b2"></i><i class="bubble b3"></i><i class="bubble b4"></i>';
const G_SVG='<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';
const A_SVG='<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701"/></svg>';
const socialBtns=()=>`<div class="ax-soc"><button type="button" class="ax-sb g" data-social="google">${G_SVG}<span>Continuar com o Google</span></button><button type="button" class="ax-sb a" data-social="apple">${A_SVG}<span>Continuar com a Apple</span></button></div><div class="ax-or"><span>ou</span></div>`;
function axShell(title,sub,body,cls=''){
  const again=!!document.querySelector('.ax-card'); /* a animação de entrada só roda na 1ª vez; refazer a tela (erro, trocar objetivo) não pisca */
  return `<div class="ax">${bubbles}<div class="ax-card ${cls}${again?'':' ax-enter'}">
   <header class="ax-head" aria-hidden="true"><div class="ax-mobhead">${logoMark(true)}<span class="ax-ht">${title}</span></div><div class="ax-brand">${logoFull()}<small>Para quem vive de beleza.</small></div></header>
   <section class="ax-panel"><h1 class="ax-h">${title}</h1><p class="ax-sub">${sub}</p>${body}</section></div></div>`;
}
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

Object.assign(ICONS,{
 fan:'<path d="M12 20 4 8M12 20 8 5M12 20l4-15M12 20l8-12M12 20V4"/>',
 curl:'<path d="M4 16c3-6 13-6 16 0M4 16h16"/><path d="M12 9V4M9 5.5 12 4l3 1.5"/>',
 sparkle:'<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z"/>',
 eraser:'<path d="m7 20-4-4L14 5l6 6-8 9zM9 20h11M7 11l6 6"/>',
 camera:'<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
 bell:'<path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4zM10 21h4"/>',
 home:'<path d="M4 11 12 4l8 7v9h-5v-6H9v6H4z"/>',
 dots:'<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
 locate:'<path d="m4 11 16-7-7 16-2-7z"/>',
 trash:'<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>',
 sliders:'<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
 mic:'<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
 brush:'<path d="m5 19 10-10M14 4l6 6-3 3-6-6zM5 19l-1 1"/>'
});
const APP_ROUTES=['home','agendamentos','mensagens','perfil','configurar-perfil'];
const UFS=['AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA','PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'];
const DIAS=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
const PAGTO=['Pix','Cartão de crédito','Cartão de débito','Dinheiro'];
const ANOS=['Menos de 1 ano','1 a 2 anos','3 a 5 anos','Mais de 5 anos'];
const ATEND=[['estudio','No estúdio'],['domicilio','A domicílio'],['ambos','Estúdio e domicílio']];
const DURS=[30,45,60,90,120,150,180,210,240];
const PREFS=['Natural','Fio a fio','Volume brasileiro','Volume russo','Híbrido','Lash lifting','Efeito gatinho','Boneca'];
const durTxt=m=>m<60?m+' min':(m%60?Math.floor(m/60)+'h'+String(m%60).padStart(2,'0'):Math.floor(m/60)+'h');
const isPro=a=>!!a&&!!a.isPro;
const myAcc=()=>S.acc;
const mySetup=()=>S.setup;
const needSetup=()=>!!S.acc&&!(S.setup&&S.setup.done);
const maskCep=v=>{v=digits(v).slice(0,8);return v.length>5?v.slice(0,5)+'-'+v.slice(5):v};
const gp=(o,k)=>k.split('.').reduce((a,p)=>a==null?a:a[p],o);
const sp=(o,k,v)=>{const p=k.split('.'),l=p.pop();let c=o;p.forEach(x=>c=c[x]);c[l]=v};
const firstName=()=>String((myAcc()||{}).nome||'').split(' ')[0]||'';
const greet=()=>{const h=new Date().getHours();return h<5?'Boa madrugada':h<12?'Bom dia':h<18?'Boa tarde':'Boa noite'};
setInterval(()=>{const k=document.querySelector('.ap-hero .kk');if(k&&k.textContent!==greet())k.textContent=greet()},30000);
document.addEventListener('visibilitychange',()=>{const k=document.querySelector('.ap-hero .kk');if(k)k.textContent=greet()});
const brl0=n=>'R$ '+Number(n).toLocaleString('pt-BR',{minimumFractionDigits:n%1?2:0,maximumFractionDigits:2});

const logoRow=()=>`<div class="ap-logo">${logoMark(true)}<b>HAS BEAUTY</b></div>`;
function avatarHTML(photo,name,cls=''){return `<div class="ap-av ${cls}">${photo?`<img src="${esc(photo)}" alt="" loading="lazy" decoding="async">`:(name?`<span>${esc(initials(name))}</span>`:ic('user'))}</div>`}
function tabbar(cur){
 const T=[['home','home','Home'],['agendamentos','cal','Agendamentos'],['mensagens','chat','Mensagens'],['perfil','user','Perfil']];
 const ci=T.findIndex(x=>x[0]===cur),pi=window.__tabI==null?ci:window.__tabI,first=!window.__tbShown;window.__tabI=ci;window.__tbShown=1;
 requestAnimationFrame(()=>tbInit(pi,ci));
 return `<nav class="tbar${first?' tb-in':''}" aria-label="Principal"><svg class="tb-sh" aria-hidden="true"><defs><filter id="tbBlur" filterUnits="userSpaceOnUse" x="-40" y="-40" width="2400" height="300"><feGaussianBlur stdDeviation="6"/></filter></defs><path class="tb-p" fill="none" stroke="rgba(56,17,38,.15)" stroke-width="8" filter="url(#tbBlur)"/></svg><div class="tb-bg" aria-hidden="true"></div><svg class="tb-ed" aria-hidden="true"><defs><linearGradient id="tbGrad" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset=".3" stop-color="#EFBAC9" stop-opacity=".8"/><stop offset=".62" stop-color="#C4AAFF" stop-opacity=".7"/><stop offset="1" stop-color="#fff" stop-opacity=".9"/></linearGradient></defs><path class="tb-p" fill="none" stroke="url(#tbGrad)" stroke-width="1.5"/></svg><span class="tb-bub" aria-hidden="true"></span><div class="tb-row">${T.map(([r,i,l],k)=>`<button data-go="${r}" class="${k===pi&&pi!==ci?'was':''}" ${cur===r?'aria-current="page"':''}>${tbIcon(i)}<span>${l}</span>${r==='mensagens'&&S.counts.msgs?`<em class="cnt">${S.counts.msgs}</em>`:''}</button>`).join('')}</div></nav>`;
}
let P=null,PE={},SUG={},srchT,cepT,qT;
function newSetup(){
 const a=myAcc()||{},old=mySetup();
 const base={photo:'',banner:'',rua:'',num:'',bairro:'',cidade:'',uf:'',cep:'',lat:null,lng:null,pref:[],
  nomeProf:'',spec:'',anos:'',bio:'',doc:a.doc||'',atend:'estudio',mesmo:true,w:{rua:'',num:'',bairro:'',cidade:'',uf:'',cep:''},raio:10,
  services:[],dias:[2,3,4,5,6],abre:'09:00',fecha:'18:00',pagto:['Pix'],wa:maskTel(a.tel||''),ig:'',agenda:''};
 const o=Object.assign(base,old?JSON.parse(JSON.stringify(old)):{});delete o.gallery;return o;
}
const xerr=k=>PE[k]?`<div class="xerr" role="alert">${PE[k]}</div>`:'';
function xf(k,label,o={}){
 const id='x-'+k.replace('.','-'),v=gp(P,k)??'';
 return `<div class="xf ${o.cls||''}"><label for="${id}">${label}${o.req?' *':''}</label><input id="${id}" data-px="${k}" type="${o.type||'text'}" ${o.mode?`inputmode="${o.mode}"`:''} ${o.max?`maxlength="${o.max}"`:''} ${o.auto?`autocomplete="${o.auto}"`:''} placeholder="${esc(o.ph||label)}" value="${esc(v)}" class="${PE[k]?'bad':''}">${xerr(k)}</div>`;
}
function xsel(k,label,opts,o={}){
 const id='x-'+k.replace('.','-'),v=gp(P,k)??'';
 return `<div class="xf ${o.cls||''}"><label for="${id}">${label}${o.req?' *':''}</label><select id="${id}" data-px="${k}" class="${PE[k]?'bad':''}"><option value="">${o.ph||'Selecione'}</option>${opts.map(x=>`<option ${String(x)===String(v)?'selected':''}>${esc(x)}</option>`).join('')}</select>${xerr(k)}</div>`;
}
const chips=(arr,sel,attr)=>`<div class="xchips">${arr.map(([v,l])=>`<button type="button" class="xchip" ${attr}="${esc(v)}" aria-pressed="${sel.includes(v)}">${esc(l)}</button>`).join('')}</div>`;
function addrBlock(t){
 const k=s=>t?t+'.'+s:s,tg=t||'main';
 return `<button type="button" class="xloc" data-xloc="${tg}">${ic('locate')}Usar minha localização atual</button>
 <div class="xf"><div class="xsearch">${ic('search')}<input type="search" data-xbusca="${tg}" placeholder="Buscar endereço" autocomplete="off" aria-label="Buscar endereço"></div><div class="xsug" id="x-sug-${tg}"></div></div>
 ${xf(k('rua'),'Rua/Avenida',{ph:'Rua/Avenida',req:1,auto:'street-address'})}${xf(k('num'),'Número',{ph:'Número',req:1,mode:'numeric'})}${xf(k('bairro'),'Bairro')}
 <div class="xrow">${xf(k('cidade'),'Cidade',{req:1,cls:'g'})}${xsel(k('uf'),'UF',UFS,{req:1,ph:'UF',cls:'uf'})}</div>${xf(k('cep'),'CEP',{ph:'00000-000',mode:'numeric'})}`;
}
function svcCard(s,i){
 return `<div class="xsvc"><div class="xsvc-h"><b>${esc(s.n)}</b><button type="button" class="xdel" data-xdelsvc="${i}" aria-label="Remover ${esc(s.n)}">${ic('trash')}</button></div>
 <div class="xrow"><div class="xf g"><label for="sp${i}">Preço (R$)</label><input id="sp${i}" type="number" inputmode="decimal" min="0" step="0.01" data-xsvc="${i}:p" placeholder="0,00" value="${esc(s.p)}" class="${PE['svc'+i]?'bad':''}"></div>
 <div class="xf g"><label for="sd${i}">Duração</label><select id="sd${i}" data-xsvc="${i}:d">${DURS.map(d=>`<option value="${d}" ${+s.d===d?'selected':''}>${durTxt(d)}</option>`).join('')}</select></div></div>${xerr('svc'+i)}</div>`;
}
function proSections(){
 const wk=P.atend!=='domicilio',dom=P.atend!=='estudio';
 const quick=(SERVICES['Cílios']||[]).filter(n=>!P.services.some(s=>s.n===n));
 return `
 <section class="xsec"><h2>Perfil profissional</h2><p class="xd">Estas informações aparecem para as clientes que encontrarem você.</p>
  ${xf('nomeProf','Nome profissional ou do estúdio',{req:1,ph:'Ex: Helena Lash Studio'})}
  ${xsel('spec','Especialidade principal',SPECIALTIES,{req:1})}
  ${xsel('anos','Tempo de experiência',ANOS)}
  <div class="xf"><label for="x-bio">Sobre o seu trabalho</label><textarea id="x-bio" data-px="bio" maxlength="500" placeholder="Conte sua experiência, técnicas e diferenciais.">${esc(P.bio)}</textarea><div class="xh"><span id="x-bio-n">${P.bio.length}</span>/500</div></div>
  ${xf('doc','CPF ou CNPJ',{req:1,mode:'numeric',ph:'000.000.000-00 ou 00.000.000/0000-00'})}<p class="xh">Usado para verificar o seu perfil. Não aparece publicamente.</p></section>
 <section class="xsec"><h2>Local de trabalho</h2><p class="xd">Onde você atende suas clientes.</p>
  <div class="xseg" role="group" aria-label="Tipo de atendimento">${ATEND.map(([v,l])=>`<button type="button" data-xatend="${v}" aria-pressed="${P.atend===v}">${l}</button>`).join('')}</div>
  ${wk?`<label class="xck"><input type="checkbox" data-px="mesmo" ${P.mesmo?'checked':''}><span>O estúdio fica no endereço informado acima</span></label>${P.mesmo?'':`<h3 class="xsub">Endereço do estúdio</h3>${addrBlock('w')}`}`:''}
  ${dom?`<div class="xf raio"><label for="x-raio">Atendo a domicílio em até</label><select id="x-raio" data-px="raio">${[5,10,20,30,50].map(n=>`<option value="${n}" ${+P.raio===n?'selected':''}>${n} km</option>`).join('')}</select></div>`:''}</section>
 <section class="xsec"><h2>Serviços</h2><p class="xd">Adicione o que você faz, com preço e duração.</p>
  ${quick.length?`<span class="xcap">Toque para adicionar</span><div class="xchips">${quick.map(n=>`<button type="button" class="xchip add" data-xaddsvc="${esc(n)}">${ic('plus')}${esc(n.replace('Extensão de cílios – ',''))}</button>`).join('')}</div>`:''}
  <div class="xadd"><input id="x-custom" type="text" maxlength="60" placeholder="Outro serviço (ex: Manutenção)" aria-label="Outro serviço"><button type="button" class="btn sm ghost" data-xcustom>Adicionar</button></div>
  ${xerr('services')}<div class="xsvcs">${P.services.map(svcCard).join('')}</div></section>
 <section class="xsec"><h2>Horários e pagamento</h2>
  <span class="xcap">Dias de atendimento</span>${chips(DIAS.map((d,i)=>[String(i),d]),P.dias.map(String),'data-xdia')}${xerr('dias')}
  <div class="xrow"><div class="xf g"><label for="x-abre">Abre às</label><input id="x-abre" type="time" data-px="abre" value="${esc(P.abre)}"></div><div class="xf g"><label for="x-fecha">Fecha às</label><input id="x-fecha" type="time" data-px="fecha" value="${esc(P.fecha)}" class="${PE.fecha?'bad':''}"></div></div>${xerr('fecha')}
  <span class="xcap">Formas de pagamento</span>${chips(PAGTO.map(x=>[x,x]),P.pagto,'data-xpag')}</section>
 <section class="xsec"><h2>Contatos</h2><p class="xd">As clientes solicitam horários e falam com você pelo HAS BEAUTY e pelo WhatsApp. O pagamento do serviço é combinado direto com você.</p>
  ${xf('wa','WhatsApp (com DDD)',{req:1,type:'tel',mode:'tel',ph:'(00) 00000-0000'})}${xf('ig','Instagram (usuário)',{ph:'seuperfil'})}</section>`;
}
function setupPage(keep,focusNum){
 const y=window.scrollY;
 if(!keep||!P){P=newSetup();PE={}}
 const a=myAcc()||{},pro=isPro(a),edit=!needSetup();
 const sub=edit?'Atualize seus dados quando quiser.':pro?'Precisamos de mais alguns dados para publicar o seu perfil profissional.':'Precisamos de mais alguns dados para liberar o app.';
 app().innerHTML=header('configurar-perfil',{nobar:true})+hero({title:edit?'Editar perfil':'Complete seu cadastro',sub})+`<main class="wrap ed">
  ${perfilCard(a,P,pro,P,true)}
  <div class="xform"><section class="xsec"><h2>Endereço</h2><p class="xd">Ative sua localização ou busque seu endereço, depois confirme o número.</p>${addrBlock('')}</section>
  ${pro?proSections():`<section class="xsec"><h2>Estilos que você gosta</h2><p class="xd">Opcional. Ajuda a encontrar profissionais para o seu tipo de olhar.</p>${chips(PREFS.map(x=>[x,x]),P.pref,'data-xpref')}</section>`}</div>
  <div class="xtip">${ic('eyel')}<p>${pro?'Depois de concluir, adicione fotos dos seus trabalhos no perfil. Elas fazem toda a diferença para novas clientes.':'Depois de concluir, salve suas profissionais favoritas e solicite um horário direto pelo app.'}</p></div>
  <button class="abtn xfinish" data-xfinish>${edit?'Salvar alterações':'Concluir cadastro'}</button></main>`+footer();
 window.scrollTo(0,y);
 if(focusNum)$('#x-num')?.focus();
}

function fillAddr(a,t,la,lo){
 const o=t==='w'?P.w:P;
 o.rua=a.road||a.pedestrian||a.residential||o.rua;o.num=a.house_number||o.num;
 o.bairro=a.suburb||a.neighbourhood||a.city_district||a.quarter||o.bairro;
 o.cidade=a.city||a.town||a.village||a.municipality||o.cidade;
 const iso=a['ISO3166-2-lvl4']||'';if(iso.startsWith('BR-'))o.uf=iso.slice(3);
 if(a.postcode)o.cep=maskCep(a.postcode);
 if(la!=null&&t!=='w'){P.lat=la;P.lng=lo}
}
function useLoc(t){
 if(!navigator.geolocation){toast('Localização indisponível neste aparelho');return}
 toast('Buscando sua localização…');
 navigator.geolocation.getCurrentPosition(async pos=>{
  const la=pos.coords.latitude,lo=pos.coords.longitude;
  try{const r=await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&accept-language=pt-BR&lat=${la}&lon=${lo}`);const j=await r.json();
   fillAddr(j.address||{},t,la,lo);setupPage(true,true);toast('Endereço preenchido. Confira o número.')}
  catch(e){if(t!=='w'){P.lat=la;P.lng=lo}toast('Não consegui achar o endereço. Preencha manualmente.')}
 },()=>toast('Permissão negada. Busque o endereço ou preencha manualmente.'),{enableHighAccuracy:true,timeout:12000});
}
async function searchAddr(q,t){
 const box=$('#x-sug-'+t);if(!box)return;
 try{const r=await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&countrycodes=br&limit=5&accept-language=pt-BR&q='+encodeURIComponent(q));SUG[t]=await r.json();
  box.innerHTML=SUG[t].length?SUG[t].map((x,i)=>`<button type="button" data-xsug="${t}:${i}">${ic('pin')}<span>${esc(x.display_name)}</span></button>`).join(''):'<small>Nenhum endereço encontrado.</small>';
 }catch(e){box.innerHTML='<small>Busca indisponível agora. Preencha manualmente.</small>'}
}
async function cepLookup(t){
 const o=t==='w'?P.w:P,c=digits(o.cep);if(c.length!==8)return;
 try{const r=await fetch('https://viacep.com.br/ws/'+c+'/json/'),j=await r.json();if(j.erro)return;
  if(j.logradouro)o.rua=j.logradouro;if(j.bairro)o.bairro=j.bairro;if(j.localidade)o.cidade=j.localidade;if(j.uf)o.uf=j.uf;setupPage(true,true)}catch(e){}
}
const bnHTML=(url,cls='')=>`<div class="ap-banner ${cls}${url?' has':''}">${url?`<img class="bn-img" src="${esc(url)}" alt="" decoding="async">`:''}<div class="ap-bn-a"><label class="ap-bn-b" for="x-banner">${ic('camera')}<span>${url?'Trocar banner':'Adicionar banner'}</span><input id="x-banner" type="file" accept="image/*" hidden></label>${url?`<button type="button" class="ap-bn-x" data-xdelbanner aria-label="Remover banner">${ic('trash')}</button>`:''}</div></div>`;
const bnCur=()=>(S.setup&&S.setup.banner)||'';
const bnRerender=()=>{if(CUR==='perfil')perfilPage();else setupPage(true)};
function readBanner(f){
 if(!f)return;
 act(async()=>{
  const b=await prepImage(f,{cover:[1280,427]});
  const r=await API('POST','/api/me/banner',b,true);
  const nb=r.banner+'?v='+Date.now();if(P)P.banner=nb;if(S.setup)S.setup.banner=nb;bnRerender();toast('Banner atualizado')});
}
function readPhoto(f){
 if(!f)return;
 act(async()=>{
  const b=await prepImage(f,{square:640});
  const r=await API('POST','/api/me/photo',b,true);
  if(P)P.photo=r.photo;if(S.setup)S.setup.photo=r.photo;if(CUR==='perfil')perfilPage();else setupPage(true);toast('Foto atualizada')});
}
function addrErrors(o,pre,E,nomeLocal){
 if(!o.rua.trim())E[pre+'rua']='Informe a rua ou avenida.';
 if(!o.num.trim())E[pre+'num']='Informe o número (ou S/N).';
 if(!o.cidade.trim())E[pre+'cidade']='Informe a cidade.';
 if(!o.uf)E[pre+'uf']='Escolha a UF.';
 if(o.cep&&digits(o.cep).length!==8)E[pre+'cep']='O CEP tem 8 números.';
}
function validateSetup(){
 const E={},pro=isPro(myAcc());
 addrErrors(P,'',E);
 if(pro){
  if(P.nomeProf.trim().length<2)E.nomeProf='Informe o nome que será exibido.';
  if(!P.spec)E.spec='Escolha sua especialidade.';
  if(!(cpfOk(P.doc)||cnpjOk(P.doc)))E.doc='CPF ou CNPJ inválido. Confira os números.';
  if(P.atend!=='domicilio'&&!P.mesmo)addrErrors(P.w,'w.',E);
  if(!P.services.length)E.services='Adicione ao menos um serviço.';
  P.services.forEach((s,i)=>{const v=parseFloat(String(s.p).replace(',','.'));if(!(v>0))E['svc'+i]='Informe o preço de “'+s.n+'”.'});
  if(!P.dias.length)E.dias='Escolha ao menos um dia.';
  if(!P.abre||!P.fecha||P.abre>=P.fecha)E.fecha='O horário de fechamento deve ser depois da abertura.';
  const w=digits(P.wa);if(w.length<10||w.length>11)E.wa='Informe o WhatsApp com DDD.';
  const ig=P.ig.trim().replace(/^@/,'');if(ig&&!/^[A-Za-z0-9._]{1,30}$/.test(ig))E.ig='Use só letras, números, ponto e sublinhado.';
 }
 return E;
}
async function finishSetup(){
 PE=validateSetup();
 const fail=()=>{setupPage(true);const el=$('.xerr');if(el){el.scrollIntoView({block:'center',behavior:'smooth'});el.closest('.xf,.xsvc')?.querySelector('input,select,textarea')?.focus({preventScroll:true})}toast('Confira os campos destacados')};
 if(Object.keys(PE).length){fail();return}
 const was=!needSetup(),out=JSON.parse(JSON.stringify(P));
 out.ig=out.ig.trim().replace(/^@/,'');
 out.services=out.services.map(s=>({n:s.n.trim(),p:parseFloat(String(s.p).replace(',','.')),d:+s.d}));
 try{S.setup=await PUT('/api/me/setup',out);await loadMe()}
 catch(e){if(e.fields&&Object.keys(e.fields).length){PE=e.fields;fail()}else toast(e.message);return}
 toast(was?'Perfil atualizado':'Tudo pronto, '+firstName()+'!');
 go(was?'perfil':'home');
}

const CATS=[
 ['profissionais','Profissionais','user'],['@lojas','Lojas','store'],['@fornecedores','Fornecedores','box'],
 ['@eventos','Eventos','cal'],['@educacao','Cursos e mentorias','cap'],['@marcas','Marcas','tag'],
 ['palestrante','Palestrantes','mic'],['@tecnologia','Tecnologias','cog'],['@campeonatos','Campeonatos','trophy']];
const QUAL=[['rate5','5 estrelas','star',()=>H.rmin===5],['rate4','4+ estrelas','star',()=>H.rmin===4],['ver','Selo verificado','shield',()=>H.ver],['dom','A domicílio','home',()=>H.atend==='domicilio'],['estudio','No estúdio','store',()=>H.atend==='estudio']];
const qualRow=()=>H.cat==='profissionais'?`<div class="xchips qual" role="group" aria-label="Qualificação">${QUAL.map(([k,l,i,on])=>`<button class="xchip lg q-${k}" data-xq="${k}" aria-pressed="${on()}">${ic(i)}${l}</button>`).join('')}</div>`:'';
const HF=()=>({ver:false,atend:'',pmin:'',pmax:'',rmin:0,spec:[],svc:[],city:'',pag:[],dia:[],hoje:false,anos:'',rev:false,novo:false,fotos:false,wa:false,agenda:false});
const H=Object.assign({q:'',cat:'',sort:'near',all:false},HF());
const hCount=()=>{let n=0;if(H.ver)n++;if(H.atend)n++;if(H.pmin!==''||H.pmax!=='')n++;if(H.rmin)n++;if(H.spec.length)n++;if(H.svc.length)n++;if(H.city.trim())n++;if(H.pag.length)n++;if(H.dia.length)n++;if(H.hoje)n++;if(H.anos)n++;if(H.rev)n++;if(H.novo)n++;if(H.fotos)n++;if(H.wa)n++;if(H.agenda)n++;return n};
const minPrice=p=>p.services.length?Math.min(...p.services.map(s=>s.p)):1e9;
let PROS_LIST=[],loadSeq=0;
async function loadPros(){
 const seq=++loadSeq,q=new URLSearchParams();
 if(H.cat)q.set('cat',H.cat);if(H.q.trim())q.set('q',H.q.trim());if(H.ver)q.set('ver','1');q.set('sort',H.sort);
 if(H.atend)q.set('atend',H.atend);if(H.pmin!=='')q.set('pmin',H.pmin);if(H.pmax!=='')q.set('pmax',H.pmax);if(H.rmin)q.set('rmin',H.rmin);
 if(H.spec.length)q.set('spec',H.spec.join(','));if(H.svc.length)q.set('svc',H.svc.join(','));if(H.city.trim())q.set('city',H.city.trim());
 if(H.pag.length)q.set('pag',H.pag.join(','));if(H.dia.length)q.set('dia',H.dia.join(','));if(H.anos)q.set('anos',H.anos);
 ['hoje','rev','novo','fotos','wa','agenda'].forEach(k=>{if(H[k])q.set(k,'1')});
 const r=await GET('/api/pros?'+q);
 if(seq===loadSeq)PROS_LIST=remember(r.items);
}
const homeList=()=>PROS_LIST;
function proCardApp(p){
 const f=S.favs.includes(p.id),top=p.services.slice(0,2).map(s=>s.n.replace('Extensão de cílios – ','')),mp=minPrice(p);
 return `<article class="pc${p.cover?' has-cv':''}" data-xpro="${p.id}" tabindex="0" role="button" aria-label="Ver ${esc(p.name)}">
  ${p.cover?`<img class="pc-cv" src="${esc(p.cover)}" alt="" loading="lazy">`:avatarHTML(p.photo,p.name)}<div class="pc-b"><h3>${esc(p.name)}${p.own?' <em>você</em>':''}</h3><small>${esc(p.role)}${p.verified?` · <span class="verified">${ic('shield')}Verificada</span>`:''}</small>
  <div class="pc-m">${p.rating?`<span class="rate">${ic('star','fill')} ${rateTxt(p)} <span>(${p.reviews})</span></span>`:'<span class="novo">Novo</span>'}<span>${ic('pin')}${esc(p.city)}</span></div>
  <div class="pc-t">${top.map(t=>`<span>${esc(t)}</span>`).join('')}</div></div>
  <div class="pc-r"><button class="pc-fav ${f?'on':''}" data-fav="${p.id}" aria-pressed="${f}" aria-label="${f?'Remover dos favoritos':'Salvar nos favoritos'}">${ic('heart')}</button>${mp<1e9?`<small>a partir de</small><b>${brl0(mp)}</b>`:''}</div></article>`;
}
function homeListHTML(){
 const L=homeList(),show=(H.all||DESK())?L:L.slice(0,4);
 const emp=hCount()?'Nenhuma profissional com esses filtros. Tente remover algum.':H.cat?'Nenhuma profissional nesta categoria por enquanto.':H.sort==='fav'?'Você ainda não favoritou ninguém. Toque no coração de uma profissional para salvar.':'Nenhuma profissional encontrada.';
 return (show.length?show.map(proCardApp).join(''):`<div class="ap-empty">${ic('eyel')}<p>${emp}</p></div>`)+(!H.all&&!DESK()&&L.length>4?`<button class="btn ghost ap-more" data-xall>Ver todas (${L.length})</button>`:'');
}
async function homePage(){
 await act(loadPros);
 const a=myAcc()||{},pro=isPro(a),st=mySetup(),cur=CATS.find(c=>c[0]===H.cat);
 const sorts=[['near','Perto de você'],['fav','Favoritos'],['price','Preço (menor)'],['rate','Melhor avaliação']];
 app().innerHTML=header('home')+`<main class="wrap">
  <section class="ap-hero">${lashArc()}<span class="kk">${greet()}</span><h1>${esc(firstName())}</h1>
   <p>${pro?'Como está o seu estúdio hoje?':'Encontre quem cuida do seu olhar.'}</p>
   <div class="ap-search">${ic('search')}<input id="x-q" type="search" placeholder="Buscar serviço ou profissional" value="${esc(H.q)}" aria-label="Buscar serviço ou profissional"><button class="fl" data-xfilter aria-label="Filtros${hCount()?' ('+hCount()+' ativos)':''}">${ic('sliders')}${hCount()?`<i class="fl-n">${hCount()}</i>`:''}</button></div></section>
  ${pro&&st?`<div class="ap-pro"><div>${ic('eyel')}<span><b>${esc(st.nomeProf||a.nome)}</b><small>${(st.services||[]).length} serviço${(st.services||[]).length===1?'':'s'} · ${esc(st.cidade)} - ${esc(st.uf)}</small></span></div><button class="btn sm ghost" data-go="configurar-perfil">Editar</button></div>`:''}
  <div class="ap-sh"><h2>Explore por categoria</h2></div>
  <div class="tiles">${CATS.map(([k,l,i])=>`<button class="tile" ${k[0]==='@'?`data-go="${k.slice(1)}"`:`data-xcat="${k}" aria-pressed="${H.cat===k}"`}><span class="ti">${ic(i)}</span><span class="tl">${l}</span></button>`).join('')}</div>
  <div id="x-qual">${qualRow()}</div>
  <div class="xchips sorts" role="group" aria-label="Ordenar">${sorts.map(([k,l])=>`<button class="xchip lg" data-xsort="${k}" aria-pressed="${H.sort===k}">${l}</button>`).join('')}</div>
  <div class="ap-sh"><h2>${cur?cur[1]:'Especialistas em destaque'}</h2><button class="lk2" data-xall>${H.all?'Ver menos':'Ver todos'} ${ic('arrow')}</button></div>
  <div id="x-list" class="pcs">${homeListHTML()}</div></main>`+footer();
}
const FSPEC=SPECIALTIES.filter(x=>x!=='Palestrante');
const FSVC=(SERVICES['Cílios']||[]).map(n=>[n.replace('Extensão de cílios – ',''),n.replace('Extensão de cílios – ','')]);
const FCHIP=(items,sel,attr)=>`<div class="xchips">${items.map(([v,l])=>`<button type="button" class="xchip" ${attr}="${esc(v)}" aria-pressed="${sel.includes(v)}">${esc(l)}</button>`).join('')}</div>`;
const FTOG=(k,label)=>`<label class="xck"><input type="checkbox" data-xtog="${k}" ${H[k]?'checked':''}><span>${label}</span></label>`;
function openFilter(){
 const sorts=[['near','Perto de você'],['price','Menor preço'],['rate','Melhor avaliação']];
 openSheet(`${closeBtn}<div class="body xfs"><h2>Filtros</h2>
  <span class="xcap">Ordenar por</span>
  <div class="xchips">${sorts.map(([k,l])=>`<button class="xchip lg" data-xsortf="${k}" aria-pressed="${H.sort===k}">${l}</button>`).join('')}</div>
  <span class="xcap">Tipo de atendimento</span>
  <div class="xchips">${[['','Qualquer'],['estudio','No estúdio'],['domicilio','A domicílio']].map(([v,l])=>`<button type="button" class="xchip" data-xf-atend="${v}" aria-pressed="${H.atend===v}">${l}</button>`).join('')}</div>
  <span class="xcap">Faixa de preço (R$)</span>
  <div class="xrange"><input type="number" inputmode="numeric" min="0" step="10" placeholder="De" data-xf-pmin value="${esc(H.pmin)}" aria-label="Preço mínimo"><span>até</span><input type="number" inputmode="numeric" min="0" step="10" placeholder="Até" data-xf-pmax value="${esc(H.pmax)}" aria-label="Preço máximo"></div>
  <span class="xcap">Avaliação mínima</span>
  <div class="xchips">${[[0,'Todas'],[3,'3+ ★'],[4,'4+ ★'],[4.5,'4,5+ ★'],[5,'5 ★']].map(([v,l])=>`<button type="button" class="xchip" data-xf-rmin="${v}" aria-pressed="${H.rmin===v}">${l}</button>`).join('')}</div>
  <span class="xcap">Especialidade</span>${FCHIP(FSPEC.map(x=>[x,x]),H.spec,'data-xf-spec')}
  <span class="xcap">Serviço oferecido</span>${FCHIP(FSVC,H.svc,'data-xf-svc')}
  <span class="xcap">Cidade ou bairro</span>
  <input class="xin" type="search" placeholder="Ex.: São José de Ribamar" data-xf-city value="${esc(H.city)}" aria-label="Cidade">
  <span class="xcap">Atende nos dias</span>${FCHIP(DIAS.map((d,i)=>[String(i),d]),H.dia.map(String),'data-xf-dia')}
  ${FTOG('hoje','Aberta agora')}
  <span class="xcap">Experiência mínima</span>
  <div class="xchips">${[['','Qualquer'],...ANOS.slice(1).map(a=>[a,a])].map(([v,l])=>`<button type="button" class="xchip" data-xf-anos="${esc(v)}" aria-pressed="${H.anos===v}">${l}</button>`).join('')}</div>
  <span class="xcap">Formas de pagamento aceitas</span>${FCHIP(PAGTO.map(x=>[x,x]),H.pag,'data-xf-pag')}
  <span class="xcap">Perfil</span>
  ${FTOG('ver','Mostrar apenas perfis verificados')}${FTOG('rev','Apenas com avaliações de clientes')}${FTOG('novo','Apenas profissionais novas (sem avaliações)')}${FTOG('fotos','Apenas com fotos no perfil')}${FTOG('wa','Com WhatsApp para contato')}${FTOG('agenda','Com link de agendamento')}
  <div class="row-actions xfa"><button class="btn" data-xf-apply>${xfLabel()}</button><button class="btn ghost" data-xclear>Limpar filtros</button></div></div>`);
}
const xfLabel=()=>PROS_LIST.length?`Ver ${PROS_LIST.length} resultado${PROS_LIST.length===1?'':'s'}`:'Nenhum resultado';
let xfT;
function xfRefresh(now){
 clearTimeout(xfT);
 xfT=setTimeout(async()=>{
  await act(loadPros);
  const b=$('#x-list');if(b)b.innerHTML=homeListHTML();
  const ap=document.querySelector('[data-xf-apply]');if(ap)ap.textContent=xfLabel();
  const fl=document.querySelector('.ap-search .fl');if(fl){const n=hCount();fl.querySelector('.fl-n')?.remove();if(n)fl.insertAdjacentHTML('beforeend',`<i class="fl-n">${n}</i>`)}
 },now?0:300);
}
function xfSet(el,fn){fn();H.all=false;el.closest('.xchips')&&el.closest('.xchips').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',b===el?'true':'false'));xfRefresh(true)}
function xfToggle(el,arr){const v=el.dataset[Object.keys(el.dataset)[0]],i=arr.indexOf(v);i>=0?arr.splice(i,1):arr.push(v);el.setAttribute('aria-pressed',i<0);H.all=false;xfRefresh(true)}
function openMore(){
 const L=[['eventos','Eventos','cal'],['educacao','Educação','cap'],['mercado','Mercado','store'],['network','Network','users'],['radar','Radar','radar'],['favoritos','Favoritos','heart']];
 openSheet(`${closeBtn}<div class="body"><h2>Explorar mais</h2><div class="xmenu">${L.map(([r,t,i])=>`<button data-go="${r}">${ic(i)}<span>${t}</span>${ic('chev')}</button>`).join('')}<button data-logout class="out">${ic('out')}<span>Sair da conta</span></button></div></div>`);
}

function openPro(id){return act(async()=>{
 const p=await GET('/api/pros/'+id);CACHE.set(p.id,p);trackPro(p.id,'view');
 const facts=[['Local',p.city]];
 if(p.atend)facts.push(['Atendimento',(ATEND.find(x=>x[0]===p.atend)||[])[1]+(p.atend!=='estudio'?` (até ${p.raio} km)`:'')]);
 if(p.dias)facts.push(['Horários',p.dias.map(d=>DIAS[d]).join(', ')+' · '+p.abre+' às '+p.fecha]);
 if(p.pagto&&p.pagto.length)facts.push(['Pagamento',p.pagto.join(', ')]);
 if(p.anos)facts.push(['Experiência',p.anos]);
 const ext=(h,l)=>`<a class="btn ghost" href="${esc(h)}" target="_blank" rel="noopener noreferrer">${l}</a>`;
 openSheet(`${closeBtn}<div class="body"><div class="mini">${avatarHTML(p.photo,p.name,'lg')}<div class="grow"><h2 style="padding:0">${esc(p.name)}</h2><small>${esc(p.role)}${p.verified?` · <span class="verified">${ic('shield')}Verificada</span>`:''}</small></div></div>
  ${p.rating?`<span class="rate">${ic('star','fill')} ${rateTxt(p)} <span>(${p.reviews} avaliações)</span></span>`:''}
  ${p.bio?`<p style="margin:0;color:var(--muted)">${esc(p.bio)}</p>`:''}
  ${p.gallery.length?portfolioHTML(p):''}
  <div class="xps">${p.services.map(s=>`<div><span>${esc(s.n)}<small>${durTxt(s.d)}</small></span><b>${brl0(s.p)}</b></div>`).join('')}</div>
  <div class="facts">${facts.map(([a,b])=>`<div class="fact"><small>${a}</small>${esc(b)}</div>`).join('')}</div>
  ${p.reviewList&&p.reviewList.length?`<div class="stack"><b>Avaliações</b>${p.reviewList.map(r=>`<div class="row-card" style="align-items:flex-start"><div class="av">${esc(initials(r.autor))}</div><div><b>${esc(r.autor)}</b> <span class="rate">${ic('star','fill')} ${r.nota}</span> <small>${ago(r.at)}</small>${r.texto?`<p style="margin:2px 0 0">${esc(r.texto)}</p>`:''}</div></div>`).join('')}</div>`:''}
  <div class="row-actions">${p.own?'':`<button class="btn" data-xbook="${id}">Solicitar horário</button><button class="btn ghost" data-msg="${p.acc}">${ic('chat')}Mensagem</button>`}${p.wa?ext('https://wa.me/'+p.wa,ic('chat')+'WhatsApp'):''}${p.ig?ext('https://instagram.com/'+p.ig,'Instagram'):''}${p.agenda?ext(p.agenda,ic('cal')+'Agenda online'):''}</div>
  <div class="row-actions">${favBtn(id)}</div></div>`);
})}
let BOOK=null;
function openBook(id,svcId){
 if(needLogin())return;
 const p=byId(id);if(!p||p.own)return;
 const t=new Date(),iso=isoDate(t);BOOK=id;
 openSheet(`${closeBtn}<div class="body"><h2>Solicitar horário</h2><p style="margin:0;color:var(--muted)">com ${esc(p.name)}</p>
  <div class="form"><div class="f"><label for="b-svc">Serviço</label><select id="b-svc">${p.services.map(s=>`<option value="${s.id}"${String(s.id)===String(svcId)?' selected':''}>${esc(s.n)} · ${brl0(s.p)} · ${durTxt(s.d)}</option>`).join('')}</select><div id="b-ph"></div></div>
  <div class="f"><label for="b-dt">Data</label><input id="b-dt" type="date" min="${iso}" value="${iso}"></div>
  <div class="f"><label for="b-hr">Horário</label><select id="b-hr"><option>Carregando…</option></select><div class="hint" id="b-info"></div></div>
  <div class="wl" id="b-wl" hidden><b>Sem horário nesse dia?</b><p>Entre na fila de espera: avisamos você quando abrir um horário. Quem pedir primeiro leva.</p>
   <div class="wl-d"><div class="f"><label for="wl-a">De</label><input id="wl-a" type="date" min="${iso}"></div><div class="f"><label for="wl-b">Até</label><input id="wl-b" type="date" min="${iso}"></div></div>
   <button class="btn ghost" data-xwl="${id}">Entrar na fila de espera</button></div>
  <button class="btn" data-xconfirm="${id}" id="b-ok" disabled>Enviar solicitação</button></div>
  <p class="note">A profissional recebe a solicitação e confirma ou sugere outro horário. O pagamento do serviço é combinado diretamente com ela.</p></div>`);
 refreshSlots();
}
async function refreshSlots(){
 const sel=$('#b-hr');if(!sel||!BOOK)return;
 const svc=$('#b-svc').value,d=$('#b-dt').value,ok=$('#b-ok'),info=$('#b-info');
 ok.disabled=true;
 const pf=byId(BOOK),ph=pf&&(pf.portfolio||[]).find(g=>String(g.svc)===svc);
 $('#b-ph').innerHTML=ph?`<img class="b-ph" src="${esc(ph.url)}" alt="Foto deste serviço">`:'';
 const wl=$('#b-wl');if(wl)wl.hidden=true;
 if(!d){sel.innerHTML='<option value="">Escolha a data</option>';return}
 sel.innerHTML='<option value="">Carregando…</option>';
 try{
  const r=await GET(`/api/pros/${BOOK}/slots?svc=${svc}&date=${d}`);
  if(!$('#b-hr')||$('#b-dt').value!==d||$('#b-svc').value!==svc)return;
  sel.innerHTML=r.slots.length?r.slots.map(h=>`<option>${h}</option>`).join(''):'<option value="">Sem horários</option>';
  info.textContent=r.slots.length?'':'Sem horários livres neste dia. Tente outra data ou entre na fila de espera.';ok.disabled=!r.slots.length;
  if(!r.slots.length&&wl){wl.hidden=false;const a=$('#wl-a'),b=$('#wl-b');a.value=d;const e=new Date(d+'T12:00:00');e.setDate(e.getDate()+6);b.value=isoDate(e)}
 }catch(e){sel.innerHTML='<option value="">—</option>';info.textContent=e.message}
}
async function confirmBook(id){
 const svc=+$('#b-svc').value,date=$('#b-dt').value,time=$('#b-hr').value;
 if(!date||!time){toast('Escolha a data e o horário');return}
 $('#b-ok').disabled=true;
 try{await POST('/api/appointments',{pro:id,svc,date,time});closeSheet();toast('Solicitação enviada');go('agendamentos')}
 catch(e){toast(e.message);refreshSlots()}
}
const AG_ST={solicitado:'Solicitado',confirmado:'Confirmado',recusado:'Recusado',cancelado:'Cancelado',concluido:'Concluído'};
async function agendaPage(){
 const [AP,WL]=await Promise.all([GET('/api/appointments'),GET('/api/waitlist')]),L=AP.items;window.AGENDA=L;const upcoming=(a,b)=>(a.date+a.time).localeCompare(b.date+b.time);
 const card=x=>{
  const d=pd(x.date),acts=[];
  if(x.role==='pro'){
   if(x.status==='solicitado')acts.push(['confirmado','Confirmar',''],['recusado','Recusar','ghost']);
   if(x.status==='confirmado')acts.push(['concluido','Concluir',''],['cancelado','Cancelar','ghost']);
  }else if(x.status==='solicitado'||x.status==='confirmado')acts.push(['cancelado','Cancelar','ghost']);
  const ph=digits(x.clientPhone);
  return `<article class="pc ag"><div class="dt"><b>${d.getDate()}</b><span>${MON[d.getMonth()]}</span></div><div class="pc-b"><h3>${esc(x.service)}</h3><small>${esc(x.other)} · ${x.time} · ${brl0(x.price)}</small><div class="pc-t"><span class="st-${x.status}">${AG_ST[x.status]}</span></div>
   <div class="row-actions" style="margin-top:8px">${acts.map(([s,l,c])=>`<button class="btn sm ${c}" data-aact="${x.id}:${s}">${l}</button>`).join('')}${x.canReview?`<button class="btn sm" data-review="${x.id}">Avaliar</button>`:''}${ph?`<a class="btn sm ghost" href="https://wa.me/55${ph}?text=${encodeURIComponent(x.status==='confirmado'?`Olá! Seu horário de ${x.service} está confirmado em ${x.date.split('-').reverse().join('/')} às ${x.time}. Até lá! — HAS BEAUTY`:'Olá! Aqui é do HAS BEAUTY.')}" target="_blank" rel="noopener noreferrer">${x.status==='confirmado'?'Confirmar por WhatsApp':'WhatsApp'}</a>`:''}<button class="btn sm ghost" data-msg="${x.otherId}">${ic('chat')}Mensagem</button>${x.canReschedule?`<button class="btn sm ghost" data-resched="${x.id}">${ic('refresh')}Remarcar</button>`:''}${['solicitado','confirmado','concluido'].includes(x.status)?`<a class="btn sm ghost" href="/api/appointments/${x.id}/ics" download>${ic('cal')}Adicionar à agenda</a>`:''}</div></div></article>`;
 };
 const recv=L.filter(x=>x.role==='pro').sort(upcoming),mine=L.filter(x=>x.role==='client').sort(upcoming);
 app().innerHTML=header('agendamentos')+hero({title:'Agendamentos',sub:'Seus horários e as solicitações que você recebeu.'})+`<main class="wrap">
  ${recv.length?`<div class="ap-sh"><h2>Solicitações recebidas</h2></div><div class="pcs">${recv.map(card).join('')}</div>`:''}
  ${WL.forMe.length?`<div class="ap-sh"><h2>Fila de espera (${WL.forMe.length})</h2></div><div class="pcs">${WL.forMe.map(w=>`<div class="wl-row"><div><b>${esc(w.client)}</b><small>${esc(w.service)} · ${pd(w.from).getDate()}/${pd(w.from).getMonth()+1} a ${pd(w.to).getDate()}/${pd(w.to).getMonth()+1}</small></div><span class="st-${w.status==='avisada'?'confirmado':'solicitado'}">${w.status==='avisada'?'Avisada':'Aguardando'}</span></div>`).join('')}</div><p class="note">Quando um horário abrir, avisamos quem entrou primeiro.</p>`:''}
  ${WL.mine.length?`<div class="ap-sh"><h2>Minha fila de espera</h2></div><div class="pcs">${WL.mine.map(w=>`<div class="wl-row"><div><b>${esc(w.pro)}</b><small>${esc(w.service)} · ${pd(w.from).getDate()}/${pd(w.from).getMonth()+1} a ${pd(w.to).getDate()}/${pd(w.to).getMonth()+1}</small>${w.status==='avisada'?'<small class="wl-ok">Abriu um horário! Solicite agora, quem pedir primeiro leva.</small>':''}</div><div class="row-actions">${w.status==='avisada'?`<button class="btn sm" data-xbook="${w.proRef}">Solicitar</button>`:''}<button class="btn sm ghost" data-wlout="${w.id}">Sair</button></div></div>`).join('')}</div>`:''}
  <div class="ap-sh"><h2>${recv.length?'Meus horários como cliente':'Meus horários'}</h2></div>
  <div class="pcs">${mine.length?mine.map(card).join(''):`<div class="ap-empty">${ic('cal')}<p>Você ainda não solicitou nenhum horário.</p><button class="btn" data-go="home">Ver profissionais</button></div>`}</div></main>`+footer();
}
let REV=null;
function openReview(id){
 REV={id,nota:0};
 openSheet(`${closeBtn}<div class="body"><h2>Avaliar atendimento</h2><div class="stars" role="group" aria-label="Nota">${[1,2,3,4,5].map(n=>`<button type="button" data-star="${n}" aria-label="${n} estrela${n>1?'s':''}">${ic('star')}</button>`).join('')}</div>
  <div class="f"><label for="rv-t">Comentário (opcional)</label><textarea id="rv-t" maxlength="600" style="min-height:80px"></textarea></div><div class="err" id="rv-err" role="alert" style="color:var(--bad);font-size:13px"></div>
  <div class="row-actions"><button class="btn" data-sendreview>Enviar avaliação</button></div></div>`);
}
function paintStars(){$$('.stars button').forEach(b=>b.classList.toggle('on',+b.dataset.star<=REV.nota))}

let MSG={cur:null,peer:null,items:[],list:[],lastId:0};
async function msgPage(){
 if(MSG.cur){await openThreadView();return}
 const L=(await GET('/api/conversations')).items;MSG.list=L;
 app().innerHTML=header('mensagens')+hero({title:'Mensagens',sub:'Suas conversas com profissionais e clientes.'})+`<main class="wrap"><div class="stack narrow">${L.length?L.map(c=>`<button class="row-card conv" data-conv="${c.id}">${avatarHTML(c.with.photo,c.with.name)}<div style="flex:1;min-width:0;text-align:left"><b>${esc(c.with.name)}</b><small style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${c.last.mine?'Você: ':''}${esc(c.last.body)}</small></div><small>${ago(c.last.at)}</small>${c.unread?`<span class="cnt inl">${c.unread}</span>`:''}</button>`).join(''):`<div class="ap-empty">${ic('chat')}<p>Nenhuma conversa ainda. Abra o perfil de uma profissional e toque em Mensagem.</p><button class="btn" data-go="home">Ver profissionais</button></div>`}</div></main>`+footer();
}
const bubble=m=>`<div class="bub ${m.mine?'me':''}"><p>${esc(m.body).replace(/\n/g,'<br>')}</p><small>${new Date(m.at).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}${m.mine?'':` · <button type="button" class="bub-rep" data-report="mensagem:${m.id}" aria-label="Denunciar mensagem">${ic('flag')}Denunciar</button>`}</small></div>`;
async function openThreadView(){
 const r=await GET(`/api/conversations/${MSG.cur}/messages`);MSG.peer=r.with;MSG.items=r.items;MSG.lastId=r.items.length?r.items[r.items.length-1].id:0;
 app().innerHTML=header('mensagens')+`<main class="wrap"><div class="thread narrow"><div class="th-h"><button class="btn sm ghost" data-convback>${ic('back')}Conversas</button>${avatarHTML(r.with.photo,r.with.name)}<b>${esc(r.with.name)}</b></div>
  <div class="bubs" id="bubs">${r.items.length?r.items.map(bubble).join(''):'<p class="note" style="text-align:center">Escreva a primeira mensagem.</p>'}</div>
  <form class="th-f" id="msg-form"><textarea id="msg-t" maxlength="2000" rows="1" placeholder="Escreva uma mensagem" aria-label="Mensagem"></textarea><button class="btn" type="submit" aria-label="Enviar">${ic('arrow')}</button></form></div></main>`+footer();
 const b=$('#bubs');if(b)b.scrollTop=b.scrollHeight;
 refreshCounters();
}
async function pollThread(){
 if(CUR!=='mensagens'||!MSG.cur||!$('#bubs'))return;
 const r=await GET(`/api/conversations/${MSG.cur}/messages?after=${MSG.lastId}`);
 if(!r.items.length)return;
 const b=$('#bubs'),atEnd=b.scrollHeight-b.scrollTop-b.clientHeight<60;
 b.querySelector('.note')?.remove();
 b.insertAdjacentHTML('beforeend',r.items.map(bubble).join(''));MSG.lastId=r.items[r.items.length-1].id;
 if(atEnd)b.scrollTop=b.scrollHeight;refreshCounters();
}
async function startConv(accId){
 if(needLogin())return;
 await act(async()=>{const r=await POST('/api/conversations',{to:accId});MSG.cur=r.id;closeSheet();go('mensagens');if(CUR==='mensagens')route()});
}

async function refreshCounters(){
 try{S.counts=await GET('/api/counters')}catch(e){return}
 paintBadges();
}
function paintBadges(){
 $$('[data-xnotif]').forEach(b=>{b.querySelector('.cnt')?.remove();if(S.counts.notif)b.insertAdjacentHTML('beforeend',`<span class="cnt">${S.counts.notif}</span>`)});
 $$('.tbar [data-go="mensagens"]').forEach(b=>{b.querySelector('.cnt')?.remove();if(S.counts.msgs)b.insertAdjacentHTML('beforeend',`<em class="cnt">${S.counts.msgs}</em>`)});
}
let pollT=null,pollMsgT=null;
function startPolling(){
 stopPolling();
 pollT=setInterval(()=>{if(!document.hidden&&S.acc)refreshCounters()},30000);
 pollMsgT=setInterval(()=>{if(!document.hidden&&S.acc)act(pollThread)},5000);
}
function stopPolling(){clearInterval(pollT);clearInterval(pollMsgT)}
async function openNotifs(){
 if(needLogin())return;
 await act(async()=>{
  const items=(await GET('/api/notifications')).items;
  openSheet(`${closeBtn}<div class="body"><h2>Notificações</h2>${items.length?`<div class="row-actions" style="margin:-4px 0 12px"><button class="btn sm ghost" data-notclear>Limpar lidas</button></div>`:''}<div class="stack">${items.length?items.map(n=>`<${n.link?'button data-go="'+esc(n.link)+'"':'div'} class="row-card nrow ${n.read?'':'new'}" style="text-align:left"><div style="flex:1;min-width:0"><span>${esc(n.text)}</span><small style="display:block;color:var(--muted)">${ago(n.created_at)}</small></div></${n.link?'button':'div'}>`).join(''):'<div class="empty-state">Nenhuma notificação por enquanto.</div>'}</div></div>`);
  if(S.counts.notif){await POST('/api/notifications/read');S.counts.notif=0;paintBadges()}
 });
}

function perfilCard(a,s,pro,wk,ed){
 const name=pro?(s.nomeProf||a.nome):a.nome,reg=S.reg,pl=reg&&S.plans&&S.plans[reg.plan],
  ver=!!(reg&&reg.status==='aprovado'&&reg.payOk&&pl&&pl.perms&&pl.perms.selo),
  igh=!ed&&s.ig?String(s.ig).replace(/^@/,''):'',wad=ed?'':digits(s.wa||''),
  sub=ed?(pro?'Profissional':'Cliente'):pro?[s.spec||'Profissional',wk&&wk.cidade?wk.cidade+' - '+wk.uf:''].filter(Boolean).join(' · '):'Cliente',
  lk=(h,l)=>`<a class="pcc-link" href="${esc(h)}" target="_blank" rel="noopener noreferrer">${LINKI}<span>${esc(l)}</span></a>`,
  url=s.banner||'';
 return `<section class="pcc bh">
  <div class="pcc-cover">${url?`<img class="bn-img" src="${esc(url)}" alt="" decoding="async">`:''}<div class="ap-bn-a"><label class="ap-bn-b" for="x-banner">${ic('camera')}<span>${url?'Trocar banner':'Adicionar banner'}</span><input id="x-banner" type="file" accept="image/*" hidden></label>${url?`<button type="button" class="ap-bn-x" data-xdelbanner aria-label="Remover banner">${ic('trash')}</button>`:''}</div></div>
  <div class="pcc-body">
   <div class="pcc-av"><label class="ap-photo" for="x-photo" aria-label="Alterar foto">${avatarHTML(s.photo,a.nome,'xl')}<span class="cam">${ic('camera')}</span><input id="x-photo" type="file" accept="image/*" hidden></label></div>
   ${ed?'':'<button class="pcc-btn" data-go="configurar-perfil">Editar perfil</button>'}
   <h1>${esc(name)}${ver?SEAL:''}</h1>
   <span class="pcc-h">${esc(sub)}</span>
   <span class="pcc-h pcc-mail">${esc(ed?censorDoc(a.doc):censorMail(a.email))}</span>
   ${!ed&&s.bio?`<p class="pcc-bio">${esc(s.bio)}</p>`:''}
   ${ed?'':`<div class="pcc-stats">${pro?`<button type="button" class="pcc-stat" data-flist="followers"><b>${S.fc.followers}</b> seguidores</button>`:''}<button type="button" class="pcc-stat" data-flist="following"><b data-fcount-me>${S.fc.following}</b> seguindo</button></div>`}
   ${igh?lk('https://instagram.com/'+igh,'instagram.com/'+igh):''}
   ${pro&&wad.length>=10?lk('https://wa.me/55'+wad,s.wa):''}
   ${!ed&&pro&&s.agenda?lk(s.agenda,String(s.agenda).replace(/^https?:\/\//,'').replace(/\/$/,'')):''}
  </div></section>`;
}
function perfilPage(){
 const a=myAcc()||{},s=mySetup()||{},pro=isPro(a),wk=(s.atend==='domicilio'||s.mesmo)?s:(s.w||{});
 const row=(l,v)=>v?`<div class="fact"><small>${l}</small>${esc(v)}</div>`:'';
 const addr=o=>[o.rua&&(o.rua+', '+o.num),o.bairro,o.cidade&&(o.cidade+' - '+o.uf),o.cep].filter(Boolean).join(' · ');
 app().innerHTML=header('perfil')+(DESK()?'':hero({title:'Meu perfil',sub:'Seus dados e preferências.'}))+`<main class="wrap mp">${perfilCard(a,s,pro,wk)}<div class="pf2 nc"><div class="pf2-b"><section class="xsec"><h2>Endereço</h2><div class="facts">${row('Endereço',addr(s))}</div></section>
  ${pro?`<section class="xsec"><h2>Serviços</h2>${svcManage(s.services||[],'')}</section>
  <section class="xsec"><h2>Atendimento</h2><div class="facts">${row('Tipo',(ATEND.find(x=>x[0]===s.atend)||[])[1])}${s.atend!=='domicilio'?row('Local de trabalho',addr(wk)):''}${s.atend!=='estudio'?row('Raio a domicílio','até '+s.raio+' km'):''}${row('Horários',(s.dias||[]).map(d=>DIAS[d]).join(', ')+' · '+s.abre+' às '+s.fecha)}${row('Pagamento',(s.pagto||[]).join(', '))}${row('WhatsApp',s.wa)}${row('Instagram',s.ig?'@'+s.ig:'')}</div></section>`
  :`<section class="xsec"><h2>Estilos que você gosta</h2><div class="xchips">${(s.pref||[]).length?s.pref.map(x=>`<span class="xchip" aria-pressed="true">${esc(x)}</span>`).join(''):'<small style="color:var(--muted)">Nenhum estilo escolhido.</small>'}</div></section>`}
  ${pro?`<section class="xsec"><h2>Publicações</h2><p class="xd">Compartilhe novidades com suas clientes, com ou sem foto.</p><div class="row-actions"><button class="btn" data-newpost>${ic('plus')}Nova publicação</button><button class="btn ghost" data-xpro="p${a.id}">Ver meu perfil público</button></div></section>`:''}
  ${pro?`<section class="xsec" id="x-rank"><h2>Como você aparece na busca</h2><div class="sk-col" role="status" aria-label="Carregando">${sk('70%','14px')}${sk('100%','14px')}</div></section>`:''}
  ${pro?`<section class="xsec" id="x-stats"><h2>Estatísticas do perfil</h2><div class="sk-col" role="status" aria-label="Carregando">${sk('70%','14px')}${sk('100%','14px')}</div></section>`:''}
  <section class="xsec"><h2>Plano e divulgação</h2><p class="xd">${S.reg?'Veja o status do seu cadastro, plano e anúncios.':'Escolha um plano para destacar o seu perfil e liberar mais recursos.'}</p><button class="btn ghost" data-go="${regRoute()}">${S.reg?'Ver meu plano':'Escolher plano'}</button></section>
  </div><div class="pf2-c"><section class="xsec"><div class="xmenu">${[['favoritos','Favoritos','heart'],['eventos','Eventos','cal'],['educacao','Educação','cap'],['mercado','Mercado','store'],['network','Network','users']].concat(isAdmin()?[['admin','Painel administrativo','cog']]:[]).map(([r,t,i])=>`<button data-go="${r}">${ic(i)}<span>${t}</span>${ic('chev')}</button>`).join('')}<button data-settings>${ic('cog')}<span>Configurações</span>${ic('chev')}</button><button data-logout class="out">${ic('out')}<span>Sair da conta</span></button></div></section>
  <section class="xsec"><h2>Privacidade</h2><p class="xd">Excluir sua conta apaga seus dados, agendamentos, mensagens e anúncios.</p><button class="btn ghost sm" data-delaccount>Excluir minha conta</button></section></div></div></main>`+footer();
 if(pro){loadRank();loadStats()}
}

async function loadRank(){
 const box=document.getElementById('x-rank');if(!box)return;
 let r;try{r=await GET('/api/me/ranking')}catch(e){box.innerHTML='<h2>Como você aparece na busca</h2><p class="xd">Não foi possível carregar agora.</p>';return}
 if(!r.ready){box.innerHTML='<h2>Como você aparece na busca</h2><p class="xd">Termine o seu perfil para entrar na busca.</p>';return}
 const done=r.items.filter(i=>i.done).length;
 box.innerHTML=`<h2>Como você aparece na busca</h2>
  <div class="rk-pos"><b>${r.position}º</b><span>de ${r.total} em ${esc(r.city)}<small>Mesma regra que a cliente da sua cidade vê, sem filtros.</small></span></div>
  <h3 class="rk-h">O que define a ordem</h3>
  <ol class="rk-f">${r.factors.map(f=>`<li><b>${esc(f.title)}</b><span>${esc(f.text)}</span></li>`).join('')}</ol>
  <h3 class="rk-h">Para aparecer nos filtros <small>${done} de ${r.items.length}</small></h3>
  <div class="rk-bar" role="img" aria-label="${done} de ${r.items.length} itens completos"><i style="width:${Math.round(done/r.items.length*100)}%"></i></div>
  <ul class="rk-i">${r.items.map(i=>`<li class="${i.done?'ok':''}"><span class="rk-c" aria-hidden="true">${i.done?ic('check'):''}</span><div><b>${esc(i.label)}</b><small>${esc(i.why)}</small></div>${i.done?'':`<button class="btn sm ghost" data-go="${i.go}">Ajustar</button>`}</li>`).join('')}</ul>`;
}

let STAT_DAYS=30;
async function loadStats(days){
 STAT_DAYS=days||STAT_DAYS;
 const box=document.getElementById('x-stats');if(!box)return;
 let r;try{r=await GET('/api/me/stats?days='+STAT_DAYS)}catch(e){box.innerHTML='<h2>Estatísticas do perfil</h2><p class="xd">Não foi possível carregar agora.</p>';return}
 const T=r.totals,max=Math.max(1,...r.series.map(d=>d.views)),n=x=>String(x).replace(/\B(?=(\d{3})+(?!\d))/g,'.');
 const tiles=[['Visualizações',T.view],['Pessoas alcançadas',r.people],['Cliques no total',r.clicks],['WhatsApp',T.whatsapp],['Instagram',T.instagram],['Agenda online',T.agenda],['Pedidos de horário',T.book],['Mensagens',T.message]];
 box.innerHTML=`<h2>Estatísticas do perfil</h2><p class="xd">Quantas pessoas viram e clicaram no seu perfil. Suas próprias visitas não contam.</p>
  <div class="xchips" role="group" aria-label="Período">${[7,30,90].map(d=>`<button class="xchip" data-xstat="${d}" aria-pressed="${STAT_DAYS===d}">${d} dias</button>`).join('')}</div>
  <div class="stat-g">${tiles.map(([l,v])=>`<div class="stat-t"><b>${n(v)}</b><small>${l}</small></div>`).join('')}</div>
  <div class="stat-bars" role="img" aria-label="Visualizações por dia">${r.series.map(d=>`<i style="height:${Math.max(3,Math.round(d.views/max*100))}%" title="${d.day.split('-').reverse().join('/')}: ${d.views}"></i>`).join('')}</div>
  <small class="stat-cap">Visualizações por dia · de ${r.series[0].day.split('-').reverse().join('/')} a ${r.series[r.series.length-1].day.split('-').reverse().join('/')}</small>`;
}

document.addEventListener('click',e=>{
 const t=e.target;let el;
 if(t.closest('[data-fav]'))return;
 if(t.closest('[data-xback]')){if(needSetup()){logout();toast('Você saiu da conta')}else go('perfil');return}
 if(t.closest('[data-xnotif]')){openNotifs();return}
 if(t.closest('[data-xmore]')){openMore();return}
 if(t.closest('[data-xdelbanner]')){act(async()=>{await DEL('/api/me/banner');if(P)P.banner='';if(S.setup)S.setup.banner='';bnRerender();toast('Banner removido')});return}
 if(t.closest('[data-xfilter]')){openFilter();return}
 if(el=t.closest('[data-xsortf]')){xfSet(el,()=>{H.sort=el.dataset.xsortf});return}
 if(el=t.closest('[data-xf-atend]')){xfSet(el,()=>{H.atend=el.dataset.xfAtend});return}
 if(el=t.closest('[data-xf-rmin]')){xfSet(el,()=>{H.rmin=+el.dataset.xfRmin});return}
 if(el=t.closest('[data-xf-anos]')){xfSet(el,()=>{H.anos=el.dataset.xfAnos});return}
 if(el=t.closest('[data-xf-spec]')){xfToggle(el,H.spec);return}
 if(el=t.closest('[data-xf-svc]')){xfToggle(el,H.svc);return}
 if(el=t.closest('[data-xf-pag]')){xfToggle(el,H.pag);return}
 if(el=t.closest('[data-xf-dia]')){const v=el.dataset.xfDia,i=H.dia.indexOf(+v);i>=0?H.dia.splice(i,1):H.dia.push(+v);el.setAttribute('aria-pressed',i<0);xfRefresh(true);return}
 if(t.closest('[data-xf-apply]')){closeSheet();homePage();return}
 if(el=t.closest('[data-xcat]')){H.cat=H.cat===el.dataset.xcat?'':el.dataset.xcat;H.all=false;if(H.cat!=='profissionais'){H.rmin=0;H.ver=false;H.atend=''}homePage();return}
 if(el=t.closest('[data-xstat]')){loadStats(+el.dataset.xstat);return}
 if(el=t.closest('[data-xq]')){const k=el.dataset.xq;
  if(k==='rate5')H.rmin=H.rmin===5?0:5;else if(k==='rate4')H.rmin=H.rmin===4?0:4;else if(k==='ver')H.ver=!H.ver;
  else H.atend=H.atend===(k==='dom'?'domicilio':'estudio')?'':(k==='dom'?'domicilio':'estudio');
  H.all=false;homePage();return}
 if(el=t.closest('[data-xsort]')){H.sort=el.dataset.xsort;H.all=false;if(el.hasAttribute('data-xclose'))closeSheet();homePage();return}
 if(t.closest('[data-xall]')){H.all=!H.all;homePage();return}
 if(t.closest('[data-xclear]')){H.sort='near';Object.assign(H,HF());H.cat='';H.q='';H.all=false;closeSheet();homePage();return}
 if(el=t.closest('[data-xpro]')){PP.tab='pubs';closeSheet();go('profissional/'+el.dataset.xpro);return}
 if(el=t.closest('[data-xwl]')){const from=$('#wl-a').value,to=$('#wl-b').value,svc=+$('#b-svc').value;
  act(async()=>{await POST('/api/waitlist',{pro:el.dataset.xwl,svc,from,to});closeSheet();toast('Você está na fila. Avisamos quando abrir um horário.');go('agendamentos')});return}
 if(el=t.closest('[data-wlout]')){act(async()=>{await DEL('/api/waitlist/'+el.dataset.wlout);toast('Você saiu da fila');agendaPage()});return}
 if(el=t.closest('[data-xbook]')){openBook(el.dataset.xbook,el.dataset.xsvc);return}
 if(el=t.closest('[data-xconfirm]')){confirmBook(el.dataset.xconfirm);return}
 if(el=t.closest('[data-xloc]')){useLoc(el.dataset.xloc==='w'?'w':'');return}
 if(el=t.closest('[data-xsug]')){const [g,i]=el.dataset.xsug.split(':'),x=SUG[g][+i];fillAddr(x.address||{},g==='w'?'w':'',+x.lat,+x.lon);setupPage(true,true);return}
 if(el=t.closest('[data-xatend]')){P.atend=el.dataset.xatend;setupPage(true);return}
 if(el=t.closest('[data-xdia]')){const d=+el.dataset.xdia,i=P.dias.indexOf(d);i>=0?P.dias.splice(i,1):P.dias.push(d);P.dias.sort();delete PE.dias;setupPage(true);return}
 if(el=t.closest('[data-xpag]')){const v=el.dataset.xpag,i=P.pagto.indexOf(v);i>=0?P.pagto.splice(i,1):P.pagto.push(v);setupPage(true);return}
 if(el=t.closest('[data-xpref]')){const v=el.dataset.xpref,i=P.pref.indexOf(v);i>=0?P.pref.splice(i,1):P.pref.push(v);setupPage(true);return}
 if(el=t.closest('[data-xaddsvc]')){P.services.push({n:el.dataset.xaddsvc,p:'',d:90});delete PE.services;setupPage(true);return}
 if(t.closest('[data-xcustom]')){const v=$('#x-custom').value.trim();if(v.length<2){toast('Digite o nome do serviço');return}if(P.services.some(s=>norm(s.n)===norm(v))){toast('Esse serviço já está na lista');return}P.services.push({n:v,p:'',d:90});delete PE.services;setupPage(true);return}
 if(el=t.closest('[data-xdelsvc]')){P.services.splice(+el.dataset.xdelsvc,1);PE={};setupPage(true);return}
 if(t.closest('[data-xfinish]')){finishSetup();return}
});
document.addEventListener('input',e=>{
 const t=e.target,d=t.dataset||{};
 if(t.hasAttribute&&t.hasAttribute('data-xf-pmin')){H.pmin=t.value===''?'':String(Math.max(0,+t.value));xfRefresh();return}
 if(t.hasAttribute&&t.hasAttribute('data-xf-pmax')){H.pmax=t.value===''?'':String(Math.max(0,+t.value));xfRefresh();return}
 if(t.hasAttribute&&t.hasAttribute('data-xf-city')){H.city=t.value;xfRefresh();return}
 if(t.id==='x-q'){H.q=t.value;H.all=false;clearTimeout(qT);qT=setTimeout(async()=>{await act(loadPros);const b=$('#x-list');if(b)b.innerHTML=homeListHTML()},250);return}
 if(d.xbusca){clearTimeout(srchT);const q=t.value.trim(),g=d.xbusca;if(q.length<4){const b=$('#x-sug-'+g);if(b)b.innerHTML='';return}srchT=setTimeout(()=>searchAddr(q,g),500);return}
 if(d.xsvc){const [i,f]=d.xsvc.split(':');P.services[+i][f]=t.value;if(f==='p'){delete PE['svc'+i];t.classList.remove('bad');t.closest('.xsvc')?.querySelector('.xerr')?.remove()}return}
 if(d.px){
  const k=d.px;let v=t.type==='checkbox'?t.checked:t.value;
  if(k==='cep'||k==='w.cep')v=t.value=maskCep(v);
  if(k==='wa')v=t.value=maskTel(v);
  if(k==='doc')v=t.value=maskDoc(v,true);
  sp(P,k,v);
  if(k==='bio')$('#x-bio-n').textContent=v.length;
  if(PE[k]){delete PE[k];t.classList.remove('bad');t.closest('.xf')?.querySelector('.xerr')?.remove()}
  if((k==='cep'||k==='w.cep')&&digits(v).length===8){clearTimeout(cepT);cepT=setTimeout(()=>cepLookup(k==='cep'?'':'w'),400)}
 }
});
document.addEventListener('change',e=>{
 const gs=e.target.closest&&e.target.closest('[data-galsvc]');
 if(gs){act(async()=>{await API('PUT','/api/me/gallery/'+gs.dataset.galsvc,{service:+gs.value});await loadMe();toast(+gs.value?'Foto ligada ao serviço':'Ligação removida')});return}
 const t=e.target,d=t.dataset||{};
 if(t.id==='x-photo'){readPhoto(t.files[0]);return}
 if(t.id==='x-banner'){readBanner(t.files[0]);return}
 if(t.id==='b-svc'||t.id==='b-dt'){refreshSlots();return}
 if(d.xver!==undefined){H.ver=t.checked;homePage();return}
 if(d.xtog){H[d.xtog]=t.checked;H.all=false;xfRefresh(true);return}
 if(d.xsvc){const [i,f]=d.xsvc.split(':');P.services[+i][f]=t.value;return}
 if(d.px==='mesmo'){P.mesmo=t.checked;setupPage(true)}
});
document.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.matches&&e.target.matches('.pc[data-xpro]')){e.preventDefault();PP.tab='pubs';go('profissional/'+e.target.dataset.xpro)}});


function followRow(r){
  const sub=[r.spec,r.cidade].filter(Boolean).join(' · ');
  const body=`${avatarHTML(r.photo,r.name)}<div style="flex:1;min-width:0"><b>${esc(r.name)}</b>${sub?`<small style="display:block;color:var(--muted)">${esc(sub)}</small>`:''}</div>`;
  return r.pro?`<button type="button" class="row-card nrow" data-go="profissional/${esc(r.id)}" style="text-align:left;gap:12px;align-items:center">${body}</button>`:`<div class="row-card nrow" style="gap:12px;align-items:center">${body}</div>`;
}
async function openFollowList(kind){
  const mine=kind==='following',title=mine?'Seguindo':'Seguidores';
  let r;
  try{r=await GET('/api/follows/'+(mine?'following':'followers'))}catch(e){toast(e.message||'Algo deu errado.');return}
  const empty_=mine?'Você ainda não segue ninguém. Toque em Seguir no perfil de uma profissional.':'Ninguém seguiu você ainda.';
  openSheet(`${closeBtn}<div class="body"><h2>${title} <small style="color:var(--muted);font-weight:500">(${r.total})</small></h2><div class="stack" id="flist">${r.items.length?r.items.map(followRow).join(''):`<p style="margin:0;color:var(--muted)">${empty_}</p>`}</div>${r.more?`<button class="btn ghost" type="button" id="flist-more" data-off="${r.items.length}" data-k="${kind}">Ver mais</button>`:''}</div>`);
}
document.addEventListener('click',async e=>{
  const b=e.target.closest&&e.target.closest('#flist-more');if(!b)return;
  b.disabled=true;
  try{const r=await GET(`/api/follows/${b.dataset.k==='following'?'following':'followers'}?offset=${b.dataset.off}`);
    $('#flist').insertAdjacentHTML('beforeend',r.items.map(followRow).join(''));
    b.dataset.off=(+b.dataset.off)+r.items.length;if(r.more)b.disabled=false;else b.remove()}
  catch(err){toast(err.message||'Algo deu errado.');b.disabled=false}
});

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

const resizeImg=(file,max)=>prepImage(file,{max});
let MYPOSTS=[];
function postsTab(list){
  MYPOSTS=list;
  const who={name:(S.setup&&S.setup.nomeProf)||(S.acc&&S.acc.nome)||'',photo:S.setup&&S.setup.photo};
  return `${pubForm()}
   <div class="row-actions"><button class="btn sm ghost" data-xpro="p${S.acc.id}">Ver como as clientes veem</button></div>
   ${list.length?`<div class="posts">${list.map(x=>`<div class="post-own">${postCard(x,who)}<div class="row-actions"><button class="btn sm ghost" data-editpost="${x.id}">${ic('edit')}Editar</button><button class="btn sm ghost" data-delpost="${x.id}" aria-label="Excluir publicação">${ic('trash')}Excluir</button></div></div>`).join('')}</div>`:`<p class="note">Você ainda não publicou. A foto é opcional: pode publicar só com texto.</p>`}`;
}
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

let SV={id:0};
function svcManage(list,note){
  return `${list.length?`<div class="xps svc-l">${list.map(v=>`<div><span>${esc(v.n)}<small>${durTxt(v.d)}</small></span><b>${brl0(v.p)}</b>
   <span class="svc-a">${v.id?`<button type="button" class="btn sm ghost" data-svcedit="${v.id}" aria-label="Editar ${esc(v.n)}">${ic('edit')}</button><button type="button" class="btn sm ghost" data-svcdel="${v.id}" aria-label="Excluir ${esc(v.n)}">${ic('trash')}</button>`:''}</span></div>`).join('')}</div>`:'<p class="note">Nenhum serviço cadastrado ainda.</p>'}
   ${note||''}<div class="row-actions"><button type="button" class="btn sm" data-svcnew>${ic('plus')}Novo serviço</button></div>`;
}
function svcSheet(id){
  const s=id?(((S.setup&&S.setup.services)||[]).find(x=>x.id===id)||{}):{};SV.id=id||0;
  openSheet(`${closeBtn}<div class="body"><h2>${id?'Editar serviço':'Novo serviço'}</h2>
   <form id="svc-form" class="form" novalidate>
    <div class="f"><label for="sv-n">Nome do serviço</label><input id="sv-n" maxlength="60" autocomplete="off" value="${esc(s.n||'')}" placeholder="Ex.: Manutenção de cílios"></div>
    <div class="xrow"><div class="xf g"><label for="sv-p">Preço (R$)</label><input id="sv-p" type="number" inputmode="decimal" min="0" step="0.01" value="${esc(s.p==null?'':s.p)}" placeholder="0,00"></div>
    <div class="xf g"><label for="sv-d">Duração</label><select id="sv-d">${DURS.map(d=>`<option value="${d}" ${+(s.d||90)===d?'selected':''}>${durTxt(d)}</option>`).join('')}</select></div></div>
    <div class="err" id="sv-e" role="alert" hidden></div>
    <button class="btn" type="submit" id="sv-s">Salvar</button></form></div>`);
}
const svcRefresh=async()=>{await loadMe();if(CUR==='perfil')perfilPage();else meuPerfil()};
document.addEventListener('click',e=>{
  const t=e.target;let el;
  if(t.closest('[data-svcnew]')){svcSheet(0);return}
  if(el=t.closest('[data-svcedit]')){svcSheet(+el.dataset.svcedit);return}
  if(el=t.closest('[data-svcdel]')){
    if(!el.dataset.sure){el.dataset.sure='1';el.textContent='Confirmar?';return}
    act(async()=>{await DEL('/api/me/services/'+el.dataset.svcdel);toast('Serviço removido');await svcRefresh()});return}
});
document.addEventListener('submit',async e=>{
  if(e.target.id!=='svc-form')return;
  e.preventDefault();
  const btn=$('#sv-s'),box=$('#sv-e'),n=$('#sv-n').value.trim(),p=$('#sv-p').value,d=+$('#sv-d').value;
  const fail=m=>{box.textContent=m;box.hidden=!m};fail('');
  if(n.length<2){fail('Informe o nome do serviço.');return}
  if(!(parseFloat(String(p).replace(',','.'))>0)){fail('Informe o preço.');return}
  btn.disabled=true;btn.textContent='Salvando…';
  try{
    if(SV.id)await PUT('/api/me/services/'+SV.id,{n,p,d});else await POST('/api/me/services',{n,p,d});
    closeSheet();toast(SV.id?'Serviço atualizado':'Serviço adicionado');await svcRefresh();
  }catch(er){fail(er.message||'Não consegui salvar. Tente de novo.');btn.disabled=false;btn.textContent='Salvar'}
});

/* ===== Barra inferior: vidro líquido + bolha que viaja entre as abas =====
   A barra é uma forma desenhada em código (path): o recorte onde a bolha fica "afunda" na barra,
   fecha, uma onda corre até a aba nova e o recorte abre de novo com a bolha saltando para fora. */
const TBICONS={
 home:'<path d="M3.5 10.8 12 3.6l8.5 7.2"/><path d="M5.6 9.6V19a1.6 1.6 0 0 0 1.6 1.6h9.6a1.6 1.6 0 0 0 1.6-1.6V9.6"/><path d="M9.6 20.6v-4.9a2.4 2.4 0 0 1 4.8 0v4.9"/>',
 cal:'<rect x="3.5" y="4.6" width="17" height="16" rx="3.6"/><path d="M3.5 9.6h17M8 2.9v3.4M16 2.9v3.4"/><path d="m9 14.7 2.2 2.2 3.8-4"/>',
 chat:'<path d="M12 3.6c4.7 0 8.5 3.2 8.5 7.3s-3.8 7.3-8.5 7.3c-1 0-1.9-.14-2.8-.4L4.6 20l1.1-3.6c-1.3-1.3-2.2-3-2.2-5.5 0-4.1 3.8-7.3 8.5-7.3Z"/><path d="M8.4 11h.01M12 11h.01M15.6 11h.01" stroke-width="2.4"/>',
 user:'<circle cx="12" cy="8.2" r="3.9"/><path d="M4.6 20.3c.6-3.7 3.6-5.9 7.4-5.9s6.8 2.2 7.4 5.9"/>'
};
const tbIcon=n=>`<svg class="tbi" viewBox="0 0 24 24" aria-hidden="true">${TBICONS[n]||''}</svg>`;
const TB={R:24,RN:29,CY:8,BR:24,PAD:14,F:16};
const tbClamp=v=>v<0?0:v>1?1:v;
const tbEaseIn=t=>t*t*t,tbEaseOut=t=>1-Math.pow(1-t,3),tbEaseIO=t=>t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;
const tbBack=t=>{const c=1.5;return 1+(c+1)*Math.pow(t-1,3)+c*Math.pow(t-1,2)};
const TB_CLIP=!!(window.CSS&&CSS.supports&&CSS.supports('clip-path','path("M0 0L1 1Z")'));
function tbShape(W,H,x,s,amp,rx){
 const R=TB.R,P=TB.PAD,rn=TB.RN*s,cy=TB.CY*s,F=TB.F*(.35+.65*s),pts=[];
 for(let i=0,n=Math.ceil(W/2);i<=n;i++){
  const px=Math.min(W,i*2);let c=0;
  if(px<R)c=R-Math.sqrt(Math.max(0,R*R-(R-px)*(R-px)));else if(px>W-R){const d=px-(W-R);c=R-Math.sqrt(Math.max(0,R*R-d*d))}
  let nn=0;
  if(s>.002){const dx=Math.abs(px-x);if(dx<rn)nn=cy+Math.sqrt(rn*rn-dx*dx);else if(dx<rn+F)nn=cy*(1+Math.cos(Math.PI*(dx-rn)/F))/2}
  let r=0;if(amp>.01){const d=px-rx;r=amp*Math.exp(-d*d/4800)*Math.cos(d/10)}
  pts.push(px.toFixed(1)+' '+(P+Math.max(c,nn)+r).toFixed(1));
 }
 const edge='M'+pts.join('L'),b=(P+H).toFixed(1);
 return {edge,fill:edge+'L'+W+' '+b+'L0 '+b+'Z'};
}
function tbInit(pi,ci){
 const el=document.querySelector('.tbar:not([data-r])');if(!el)return;
 el.dataset.r='1';
 const bg=el.querySelector('.tb-bg'),paths=[...el.querySelectorAll('.tb-p')],bub=el.querySelector('.tb-bub'),btns=[...el.querySelectorAll('.tb-row button')];
 const still=matchMedia('(prefers-reduced-motion:reduce)').matches;
 let W=el.clientWidth||360,st={x:0,s:0,a:0,rx:0,rot:0,k:1},shown=-2;
 const cx=i=>(i+.5)*W/4;
 const setIcon=i=>{if(i===shown)return;shown=i;bub.innerHTML=i>=0?btns[i].querySelector('svg').outerHTML:''};
 function draw(){
  const sp=tbShape(W,el.offsetHeight,st.x,st.s,st.a,st.rx);
  paths.forEach(p=>p.setAttribute('d',sp.edge));
  if(TB_CLIP)bg.style.clipPath='path("'+sp.fill+'")';
  const bs=Math.max(0,st.s),ic=bub.firstElementChild;
  bub.style.transform=`translate3d(${st.x-24}px,${TB.CY*bs-24}px,0) scale(${bs})`;
  if(ic)ic.style.transform=`rotate(${st.rot}deg) scale(${st.k})`;
 }
 function rest(i){st={x:i>=0?cx(i):0,s:i>=0?1:0,a:0,rx:0,rot:0,k:1};setIcon(i);draw()}
 function play(from,to){
  const t0=performance.now(),xf=from>=0?cx(from):cx(to),xt=to>=0?cx(to):xf;
  const CL=from>=0?260:0,OP=to>=0?(from>=0?330:0):1e9,T=to>=0?OP+480:CL+40;
  setIcon(from>=0?from:to);
  (function f(now){
   if(!el.isConnected)return;
   const t=now-t0;
   if(t>=T){rest(to);return}
   let s=0,x=xf,a=0,rx=xf,rot=0,k=1;
   if(t<OP){if(from>=0)s=1-tbEaseIn(tbClamp(t/CL));x=xf}
   else{const u=tbClamp((t-OP)/480);s=tbBack(u);x=xt;rot=-170*(1-tbEaseOut(u));k=.35+.65*tbEaseOut(u);if(shown!==to)setIcon(to)}
   if(from>=0&&to>=0&&from!==to){a=6*Math.sin(Math.PI*tbClamp((t-60)/580));rx=xf+(xt-xf)*tbEaseIO(tbClamp((t-100)/460))}
   st={x,s:Math.max(0,s),a,rx,rot,k};draw();requestAnimationFrame(f);
  })(t0);
 }
 if(still||pi===ci||pi==null||(pi<0&&ci<0))rest(ci);else{rest(pi);play(pi,ci)}
 if(window.ResizeObserver)new ResizeObserver(()=>{const w=el.clientWidth;if(w&&w!==W){W=w;if(!el.dataset.busy)rest(ci)}}).observe(el);
 el.classList.add('tb-ok');
}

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

async function shareLink(title,text,url){
 try{if(navigator.share){await navigator.share({title,text,url});return}}catch(e){if(e&&e.name==='AbortError')return}
 try{await navigator.clipboard.writeText(url);toast('Link copiado')}
 catch(e){openSheet(`${closeBtn}<div class="body"><h2>Compartilhar</h2><div class="f"><label for="sh-u">Copie o link</label><input id="sh-u" type="text" readonly value="${esc(url)}"></div></div>`);const i=$('#sh-u');if(i)i.select()}
}
const proUrl=id=>location.origin+'/#profissional/'+id;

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

function openRevReply(id,txt){
 openSheet(`${closeBtn}<div class="body"><h2>${txt?'Editar resposta':'Responder avaliação'}</h2><p class="note">Sua resposta fica visível no seu perfil. Seja gentil: é um cartão de visitas.</p>
  <form class="form" id="revreply-form" data-id="${esc(id)}" novalidate><div class="f"><label for="rr-t">Sua resposta</label><textarea id="rr-t" maxlength="600" style="min-height:110px">${esc(txt||'')}</textarea></div>
  <div class="err" id="rr-err" role="alert"></div><div class="row-actions"><button class="btn" type="submit">Publicar resposta</button>${txt?`<button class="btn ghost" type="button" data-revreply-del="${esc(id)}">Apagar resposta</button>`:''}</div></form></div>`);
}
const revReplyHTML=(r,own)=>r.reply?`<div class="rev-reply"><b>${ic('reply')}Resposta da profissional</b><p>${esc(r.reply.texto)}</p><small>${ago(r.reply.at)}</small>${own?`<button class="linkbtn" data-revreply="${r.id}" data-txt="${esc(r.reply.texto)}">Editar resposta</button>`:''}</div>`:own?`<button class="btn sm ghost rev-btn" data-revreply="${r.id}" data-txt="">${ic('reply')}Responder</button>`:'';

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

let wasOff=false;
addEventListener('offline',()=>{wasOff=true;toast('Você está sem internet. Algumas telas podem não carregar.')});
addEventListener('online',()=>{if(wasOff){wasOff=false;toast('Conexão de volta.')}});
if('serviceWorker' in navigator&&location.protocol==='https:'||location.hostname==='localhost'){
 addEventListener('load',()=>{try{navigator.serviceWorker.register('/sw.js').catch(()=>{})}catch(e){}});
}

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

const MOD_TIPO={perfil:'Perfil',anuncio:'Anúncio',post:'Publicação',thread:'Pergunta',resposta:'Resposta',avaliacao:'Avaliação',mensagem:'Mensagem'};
const MOD_DEC={APPROVED:'Denúncia procede',REJECTED:'Sem violação',REPORTER_ABUSE:'Denúncia de má-fé',NEEDS_REVIEW:'Precisa de revisão'};
const MOD_KIND={advertencia:'Advertência',suspensao:'Suspensão',banimento:'Banimento'};
const MOD_SEV={leve:'Leve',media:'Média',grave:'Grave'};
const MOD_EV={caso_aberto:'Caso aberto',denuncia:'Nova denúncia',analise:'Análise da IA',enviado_para_revisao:'Enviado para revisão',falha_ia:'Falha na IA',decidido:'Decisão',decidido_no_painel_de_denuncias:'Decidido em Denúncias',punicao:'Punição aplicada',punicao_retirada:'Punição retirada',reanalise_pedida:'Reanálise pedida',contestacao:'Contestação enviada',contestacao_aceita:'Contestação aceita',contestacao_negada:'Contestação negada'};
const modMotivo=m=>(MOTIVOS.find(x=>x[0]===m)||[])[1]||m;
const modDays=n=>`${n} ${n===1?'dia':'dias'}`;
const modPunText=(k,d)=>MOD_KIND[k]+(k==='suspensao'?' de '+modDays(d):'');
const modWhen=iso=>iso?new Date(iso).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}):'';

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

const ROUTES=['home','eventos','educacao','campeonatos','lojas','fornecedores','marcas','tecnologia','network','mercado','radar','busca','favoritos','cadastro','meu-perfil','admin','entrar','criar-conta','completar-conta','configurar-perfil','agendamentos','mensagens','perfil','profissional'];
let routeSeq=0;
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
  if(el=t.closest('[data-tipo]')){D.tipo=el.dataset.tipo;stepRender();return}
  if(t.closest('[data-snext]')){nextStep();return}
  if(t.closest('[data-sback]')){D.step--;D.err={};stepRender();return}
  if(el=t.closest('[data-cycle]')){D.cycle=el.dataset.cycle;stepRender();return}
  if(el=t.closest('[data-plan]')){D.plano=el.dataset.plan;stepRender();return}
  if(t.closest('[data-sfinish]')){finishSignup();return}
  if(el=t.closest('[data-ptab]')){PT=el.dataset.ptab;meuPerfil();return}
  if(el=t.closest('[data-delphoto]')){act(async()=>{await DEL('/api/me/gallery/'+el.dataset.delphoto);await loadMe();toast('Foto removida');meuPerfil()});return}
  if(t.closest('[data-delete-profile]')){const b=t.closest('[data-delete-profile]');if(b.dataset.sure){act(async()=>{await POST('/api/registration/delete');await loadMe();D=newDraft();toast('Cadastro excluído');meuPerfil()})}else{b.dataset.sure='1';b.textContent='Toque de novo para confirmar a exclusão'}return}
  if(t.closest('[data-delaccount]')){openSheet(`${closeBtn}<div class="body"><h2>Excluir minha conta</h2><p style="margin:0;color:var(--muted)">Isso apaga seus dados, agendamentos, mensagens e anúncios, e não pode ser desfeito. ${S.acc&&S.acc.hasPassword===false?'Confirme digitando o e-mail da sua conta.':'Confirme com a sua senha.'}</p><form class="form" id="delete-form" novalidate><div class="f"><label for="dl-s">${S.acc&&S.acc.hasPassword===false?'E-mail da conta':'Senha'}</label><input id="dl-s" type="${S.acc&&S.acc.hasPassword===false?'email':'password'}" autocomplete="${S.acc&&S.acc.hasPassword===false?'email':'current-password'}" autocapitalize="none" spellcheck="false"></div><div class="err" id="dl-err" role="alert" style="color:var(--bad);font-size:13px"></div><button class="btn" type="submit">Excluir definitivamente</button></form></div>`);return}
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
MQ.addEventListener('change',()=>{
  setDev();
  if(AUTHY.includes(CUR))return;
  const y=scrollY;
  if(CUR==='configurar-perfil'&&P)setupPage(true);else route();
  scrollTo(0,y);
});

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

(()=>{
  const root=document.documentElement,app=document.getElementById('app');
  const calm=matchMedia('(prefers-reduced-motion:reduce)');
  const cores=navigator.hardwareConcurrency||8, mem=navigator.deviceMemory||8, net=navigator.connection||{};
  const weak=cores<=6||mem<=4||!!net.saveData||/(^|-)(2g|3g)$/.test(net.effectiveType||''); /* poucos núcleos, pouca memória, economia de dados ou rede lenta */
  let pref='';try{const q=new URLSearchParams(location.search).get('fx');if(q==='lite'||q==='full'||q==='auto')localStorage.setItem('bh-fx',q==='auto'?'':q);pref=localStorage.getItem('bh-fx')||''}catch(e){}
  if(pref!=='full'&&(weak||pref==='lite'||calm.matches))root.classList.add('fx-lite');
  if(calm.matches)return; /* quem pediu menos movimento fica sem nada disto (o CSS também respeita) */
  root.classList.add('fx-on');

  if(!root.classList.contains('fx-lite')&&pref!=='full'&&'requestAnimationFrame' in window){
    const stress=()=>{
      if(document.hidden)return setTimeout(stress,3000); /* aba em segundo plano mede errado: tenta depois */
      const box=document.createElement('div');
      box.setAttribute('aria-hidden','true');
      box.style.cssText='position:fixed;left:0;top:0;width:100vw;height:100vh;z-index:-1;pointer-events:none;overflow:hidden;opacity:.02';
      const bg=document.createElement('div');bg.style.cssText='position:absolute;inset:-20%;background:conic-gradient(#f0a,#0af,#fa0,#f0a);will-change:transform';
      const gl=document.createElement('div');gl.style.cssText='position:absolute;left:10%;top:10%;width:80%;height:80%;border-radius:32px;-webkit-backdrop-filter:blur(24px) saturate(1.8);backdrop-filter:blur(24px) saturate(1.8)';
      box.append(bg,gl);document.body.appendChild(box);
      try{bg.animate([{transform:'rotate(0deg)'},{transform:'rotate(360deg)'}],{duration:700})}catch(e){}
      const ds=[],t0=performance.now();let last=0;
      const tick=t=>{
        if(last)ds.push(t-last);last=t;
        if(t-t0<700)return requestAnimationFrame(tick);
        box.remove();ds.sort((x,y)=>x-y);
        const p75=ds[Math.floor(ds.length*.75)]||16;
        if(p75>22){root.classList.add('fx-lite');try{localStorage.setItem('bh-fx','lite')}catch(e){}}
      };
      requestAnimationFrame(tick);
    };
    addEventListener('load',()=>setTimeout(stress,1200),{once:true});
  }

  const REVEAL='.sec-h,.xsec,.pp-info,.pp-box,.pp-rec,.pp-h,.row-card,.post-own,.stat,.facts,.empty-state,.ap-sh,.pubf,.xmenu,.pf2-a>*,.pf2-b>*,.pf2-c>*';
  const io='IntersectionObserver' in window?new IntersectionObserver(es=>{
    for(const e of es)if(e.isIntersecting){e.target.classList.add('fx-in');io.unobserve(e.target)}
  },{rootMargin:'0px 0px -8% 0px',threshold:.08}):null;
  function tag(scope){
    if(!io)return;
    let n=0;
    scope.querySelectorAll(REVEAL).forEach(el=>{
      if(el.dataset.fx)return;el.dataset.fx='1';
      el.classList.add('fx-r');el.style.setProperty('--fx-d',(Math.min(n++,6)*45)+'ms');io.observe(el);
    });
  }

  function imgs(scope){
    scope.querySelectorAll('img:not([data-fxi])').forEach(im=>{
      im.dataset.fxi='1';
      if(im.complete&&im.naturalWidth)return;
      im.classList.add('fx-ld');
      const ok=()=>im.classList.remove('fx-ld');
      im.addEventListener('load',ok,{once:true});im.addEventListener('error',ok,{once:true});setTimeout(ok,4000);
    });
  }

  let lastMut=0,outT=0;
  let mq=0;
  const mo=new MutationObserver(ms=>{
    lastMut=performance.now();
    clearTimeout(outT);
    if(app.classList.contains('fx-out')){app.classList.remove('fx-out');}
    if(mq)return; /* várias trocas no mesmo quadro viram uma só */
    mq=requestAnimationFrame(()=>{
      mq=0;
      const main=app.querySelector('main')||app;
      main.classList.remove('fx-page');
      requestAnimationFrame(()=>main.classList.add('fx-page')); /* reinicia a animação sem forçar layout síncrono */
      tag(app);imgs(app);
    });
  });
  mo.observe(app,{childList:true});
  addEventListener('hashchange',()=>{
    if(performance.now()-lastMut<60)return; /* a tela nova já foi desenhada: nada a fazer */
    app.classList.add('fx-out');clearTimeout(outT);outT=setTimeout(()=>app.classList.remove('fx-out'),1400);
  },true);
  setTimeout(()=>document.querySelectorAll('.fx-r:not(.fx-in)').forEach(e=>e.classList.add('fx-in')),3500);
  addEventListener('load',()=>{tag(app);imgs(app)});
  tag(app);imgs(app);
  const ov=document.getElementById('ov');
  if(ov)new MutationObserver(()=>imgs(ov)).observe(ov,{childList:true});

  let sc=false,ticking=false;
  addEventListener('scroll',()=>{
    if(ticking)return;ticking=true;
    requestAnimationFrame(()=>{
      ticking=false;
      const on=scrollY>12;if(on===sc)return;sc=on;
      document.querySelectorAll('.hdr,.ap-top').forEach(h=>h.classList.toggle('fx-scrolled',on));
    });
  },{passive:true});
  new MutationObserver(()=>{if(sc)document.querySelectorAll('.hdr,.ap-top').forEach(h=>h.classList.add('fx-scrolled'))}).observe(app,{childList:true});

  const RIPPLE='.btn,.ib,.xchip,.tabbar button,.nav button,.tile,.xmenu button,.pcc-btn,.tabs button,.lk2,.fl';
  addEventListener('pointerdown',e=>{
    const t=e.target.closest&&e.target.closest(RIPPLE);if(!t||t.disabled||t.querySelector('.cnt,.fl-n'))return; /* sem onda onde há selo de contagem (ela cortaria o selo) */
    const r=t.getBoundingClientRect(),d=Math.max(r.width,r.height)*2.1,s=document.createElement('span');
    s.className='fx-rip';s.style.cssText=`width:${d}px;height:${d}px;left:${e.clientX-r.left-d/2}px;top:${e.clientY-r.top-d/2}px`;
    if(getComputedStyle(t).position==='static')t.style.position='relative';
    t.querySelectorAll('.fx-rip').forEach(o=>o.remove());t.classList.add('fx-rip-h');t.appendChild(s);s.addEventListener('animationend',()=>s.remove(),{once:true});setTimeout(()=>s.remove(),900);
  },{passive:true});

  if(!root.classList.contains('fx-lite')&&matchMedia('(hover:hover) and (pointer:fine)').matches){
    const GLOW='.btn,.hdr,.ap-top,.pcc-cover,.pcc-btn,.pc,.tile';
    let raf=0,px=0,py=0,pt=null;
    const paint=()=>{raf=0;if(!pt)return;const r=pt.getBoundingClientRect();pt.style.setProperty('--mx',(px-r.left)+'px');pt.style.setProperty('--my',(py-r.top)+'px');pt.style.setProperty('--ma','1')};
    const move=e=>{
      const t=e.target.closest&&e.target.closest(GLOW);
      if(pt&&pt!==t){pt.style.setProperty('--ma','0')}
      pt=t;if(!t)return;px=e.clientX;py=e.clientY;if(!raf)raf=requestAnimationFrame(paint);
    };
    addEventListener('pointermove',move,{passive:true});
    addEventListener('pointerdown',move,{passive:true});
    addEventListener('pointerup',e=>{if(e.pointerType!=='mouse'&&pt){const p=pt;setTimeout(()=>p.style.setProperty('--ma','0'),350)}},{passive:true});
    document.addEventListener('pointerleave',()=>{if(pt)pt.style.setProperty('--ma','0')});
  }

  if(matchMedia('(hover:hover)').matches&&!root.classList.contains('fx-lite')){
    let card=null,rf=0,ex=0,ey=0;
    const tilt=()=>{rf=0;if(!card)return;const r=card.getBoundingClientRect(),x=(ex-r.left)/r.width-.5,y=(ey-r.top)/r.height-.5;
      card.style.transform=`perspective(900px) rotateX(${(-y*4).toFixed(2)}deg) rotateY(${(x*5).toFixed(2)}deg)`};
    addEventListener('pointermove',e=>{
      const c=e.target.closest&&e.target.closest('.pcc');
      if(card&&card!==c){card.style.transform='';card.classList.remove('fx-tilt')}
      card=c;if(!c)return;c.classList.add('fx-tilt');ex=e.clientX;ey=e.clientY;if(!rf)rf=requestAnimationFrame(tilt);
    },{passive:true});
    document.documentElement.addEventListener('mouseleave',()=>{if(card){card.style.transform='';card.classList.remove('fx-tilt');card=null}});
  }
})();

(()=>{const app=document.getElementById('app');if(!app||!window.MutationObserver)return;let q=0;
  const fix=()=>{q=0;app.querySelectorAll('.tabs').forEach(t=>{const a=t.querySelector('[aria-selected="true"]');if(a&&t.scrollWidth>t.clientWidth+2&&(a.offsetLeft<t.scrollLeft||a.offsetLeft+a.offsetWidth>t.scrollLeft+t.clientWidth))t.scrollLeft=Math.max(0,a.offsetLeft-(t.clientWidth-a.offsetWidth)/2)})};
  new MutationObserver(()=>{if(!q)q=requestAnimationFrame(fix)}).observe(app,{childList:true,subtree:true});fix()})();
