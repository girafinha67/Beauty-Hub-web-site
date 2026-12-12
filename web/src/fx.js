/* ===== Efeitos de interface: entradas, saídas, revelar ao rolar, brilho que segue o dedo, ondas ao toque ===== */
(()=>{
  const root=document.documentElement,app=document.getElementById('app');
  const calm=matchMedia('(prefers-reduced-motion:reduce)');
  /* --- aparelho fraco: o vidro líquido (desfoque do fundo) é o efeito mais pesado, então sai sozinho --- */
  const cores=navigator.hardwareConcurrency||8, mem=navigator.deviceMemory||8, net=navigator.connection||{};
  const weak=cores<=6||mem<=4||!!net.saveData||/(^|-)(2g|3g)$/.test(net.effectiveType||''); /* poucos núcleos, pouca memória, economia de dados ou rede lenta */
  let pref='';try{const q=new URLSearchParams(location.search).get('fx');if(q==='lite'||q==='full'||q==='auto')localStorage.setItem('bh-fx',q==='auto'?'':q);pref=localStorage.getItem('bh-fx')||''}catch(e){}
  /* pref: 'full' = a pessoa quis o visual completo (?fx=full) · 'lite' = modo leve (?fx=lite, ou o teste de fluidez abaixo) · '' = automático (?fx=auto) */
  if(pref!=='full'&&(weak||pref==='lite'||calm.matches))root.classList.add('fx-lite');
  if(calm.matches)return; /* quem pediu menos movimento fica sem nada disto (o CSS também respeita) */
  root.classList.add('fx-on');

  /* --- teste de fluidez com vidro de verdade: anima um vidro desfocado por ~0,7 s e mede os quadros; abaixo de ~45 fps liga o modo leve e lembra --- */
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

  /* --- revelar ao rolar: blocos que não são listas (as listas já entram em sequência pelo CSS) --- */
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

  /* --- imagens aparecem suavemente quando terminam de carregar --- */
  function imgs(scope){
    scope.querySelectorAll('img:not([data-fxi])').forEach(im=>{
      im.dataset.fxi='1';
      if(im.complete&&im.naturalWidth)return;
      im.classList.add('fx-ld');
      const ok=()=>im.classList.remove('fx-ld');
      im.addEventListener('load',ok,{once:true});im.addEventListener('error',ok,{once:true});setTimeout(ok,4000);
    });
  }

  /* --- troca de tela: o conteúdo antigo sai e o novo entra --- */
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
  /* rede de segurança: se algo ficar escondido, mostra tudo */
  setTimeout(()=>document.querySelectorAll('.fx-r:not(.fx-in)').forEach(e=>e.classList.add('fx-in')),3500);
  addEventListener('load',()=>{tag(app);imgs(app)});
  tag(app);imgs(app);
  /* janelas (sheet) também ganham entrada em sequência e imagens suaves */
  const ov=document.getElementById('ov');
  if(ov)new MutationObserver(()=>imgs(ov)).observe(ov,{childList:true});

  /* --- cabeçalho: ganha profundidade ao rolar --- */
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

  /* --- onda ao toque (botões, ícones, abas, chips) --- */
  const RIPPLE='.btn,.ib,.xchip,.tabbar button,.nav button,.tile,.xmenu button,.pcc-btn,.tabs button,.lk2,.fl';
  addEventListener('pointerdown',e=>{
    const t=e.target.closest&&e.target.closest(RIPPLE);if(!t||t.disabled||t.querySelector('.cnt,.fl-n'))return; /* sem onda onde há selo de contagem (ela cortaria o selo) */
    const r=t.getBoundingClientRect(),d=Math.max(r.width,r.height)*2.1,s=document.createElement('span');
    s.className='fx-rip';s.style.cssText=`width:${d}px;height:${d}px;left:${e.clientX-r.left-d/2}px;top:${e.clientY-r.top-d/2}px`;
    if(getComputedStyle(t).position==='static')t.style.position='relative';
    t.querySelectorAll('.fx-rip').forEach(o=>o.remove());t.classList.add('fx-rip-h');t.appendChild(s);s.addEventListener('animationend',()=>s.remove(),{once:true});setTimeout(()=>s.remove(),900);
  },{passive:true});

  /* --- brilho de vidro que acompanha o ponteiro/dedo --- */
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

  /* --- inclinação leve do cartão de perfil (só com mouse) --- */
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

/* abas em carrossel: depois de cada tela montada, a aba escolhida fica visível no meio da fileira (sem mexer na página) */
(()=>{const app=document.getElementById('app');if(!app||!window.MutationObserver)return;let q=0;
  const fix=()=>{q=0;app.querySelectorAll('.tabs').forEach(t=>{const a=t.querySelector('[aria-selected="true"]');if(a&&t.scrollWidth>t.clientWidth+2&&(a.offsetLeft<t.scrollLeft||a.offsetLeft+a.offsetWidth>t.scrollLeft+t.clientWidth))t.scrollLeft=Math.max(0,a.offsetLeft-(t.clientWidth-a.offsetWidth)/2)})};
  new MutationObserver(()=>{if(!q)q=requestAnimationFrame(fix)}).observe(app,{childList:true,subtree:true});fix()})();
