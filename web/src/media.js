/* ===== Fotos: preparo no aparelho antes de enviar (um só lugar para foto de perfil, banner, galeria e publicações) ===== */
const uid=()=>window.crypto&&crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+Math.random().toString(36).slice(2);
async function decodeImg(file){
  if(window.createImageBitmap){try{return await createImageBitmap(file,{imageOrientation:'from-image'})}catch(e){}}
  return new Promise((ok,no)=>{const u=URL.createObjectURL(file),im=new Image();
    im.onload=()=>{URL.revokeObjectURL(u);ok(im)};
    im.onerror=()=>{URL.revokeObjectURL(u);no(new Error('Não consegui abrir essa imagem. Tente uma foto JPG ou PNG.'))};im.src=u});
}
/* opções: {max} lado maior | {square} recorte quadrado | {cover:[largura,altura]} recorte da faixa; {limit} tamanho-alvo em bytes */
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
