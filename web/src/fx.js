/* ===== Efeitos de interface: entradas, saídas, revelar ao rolar, brilho que segue o dedo, ondas ao toque ===== */
(()=>{
  const root=document.documentElement,app=document.getElementById('app');
  const calm=matchMedia('(prefers-reduced-motion:reduce)');
  if(calm.matches)return; /* quem pediu menos movimento fica sem nada disto (o CSS também respeita) */
  const lite=(navigator.hardwareConcurrency||8)<=4||(navigator.deviceMemory||8)<=2; /* aparelho simples: sem brilho de ponteiro e com menos vidro */
  let saved='';try{saved=localStorage.getItem('bh-fx')||''}catch(e){}
  if(lite||saved==='lite')root.classList.add('fx-lite');
  root.classList.add('fx-on');

  /* --- sonda de fluidez: mede os quadros logo após a abertura; se o aparelho não segura ~50 fps, passa para o modo leve (e lembra) --- */
  if(!root.classList.contains('fx-lite')&&'requestAnimationFrame' in window){
    const probe=()=>{
      const ds=[];let last=0,n=0;
      const tick=t=>{
        if(document.hidden){return setTimeout(probe,3000)} /* aba em segundo plano mede errado: tenta depois */
        if(last)ds.push(t-last);last=t;
        if(++n<70)return requestAnimationFrame(tick);
        ds.sort((a,b)=>a-b);const med=ds[Math.floor(ds.length/2)]||16;
        if(med>20){root.classList.add('fx-lite');try{localStorage.setItem('bh-fx','lite')}catch(e){}}
      };
      requestAnimationFrame(tick);
    };
    addEventListener('load',()=>setTimeout(probe,1200),{once:true});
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
  if(!lite&&matchMedia('(hover:hover) and (pointer:fine)').matches){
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
  if(matchMedia('(hover:hover)').matches&&!lite){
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
