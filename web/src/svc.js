/* ===== Serviços da profissional: adicionar, editar e remover um a um (sem precisar salvar o perfil inteiro) ===== */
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
