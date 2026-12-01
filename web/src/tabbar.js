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
/* contorno da barra: cantos redondos, recorte circular com bordas suaves e uma onda opcional */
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
